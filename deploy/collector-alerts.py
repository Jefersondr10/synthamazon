"""Watchdog do coletor Amazon: avisa por Telegram e/ou e-mail quando ele para ou falha.

Roda no host da VPS por um timer do systemd, fora do Docker, porque o serviço
`app` fica numa rede sem saída para a internet. Lê apenas os arquivos
`data/<loja>/monitor-status.json` e o estado do contêiner, nunca o banco.

Configuração por variáveis de ambiente (veja `deploy/collector-alerts.env.example`).
Segredos ficam em `secrets/collector-alerts.env`, fora do repositório.

Problemas detectados:
- contêiner do coletor ausente, parado ou reiniciando em ciclo;
- loja sem coleta concluída há mais de SYNTHAMAZON_ALERT_STALE_MINUTES;
- loja com SYNTHAMAZON_ALERT_FAILURES rodadas seguidas terminando em erro.

Cada problema gera um aviso quando aparece, um lembrete a cada
SYNTHAMAZON_ALERT_REMIND_HOURS enquanto continuar e um aviso quando se resolve.
"""
from email.message import EmailMessage
from pathlib import Path
import datetime
import json
import os
import smtplib
import ssl
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request

ROOT = Path(os.environ.get('SYNTHAMAZON_ROOT', '/docker/synthamazon'))
STATE_FILE = Path(os.environ.get('SYNTHAMAZON_ALERT_STATE',
                                 '/var/lib/synthamazon-collector-alerts/state.json'))
CONTAINER = os.environ.get('SYNTHAMAZON_COLLECTOR_CONTAINER', 'synthamazon-collector-1')


class Settings:
    def __init__(self, env):
        self.stale_minutes = positive_int(env, 'SYNTHAMAZON_ALERT_STALE_MINUTES', 120)
        self.running_minutes = positive_int(env, 'SYNTHAMAZON_ALERT_RUNNING_MINUTES', 240)
        self.failures = positive_int(env, 'SYNTHAMAZON_ALERT_FAILURES', 2)
        self.remind_hours = positive_int(env, 'SYNTHAMAZON_ALERT_REMIND_HOURS', 6)
        self.stores = [item.strip() for item in env.get('SYNTHAMAZON_ALERT_STORES', '').split(',') if item.strip()]
        self.telegram_token = env.get('SYNTHAMAZON_TELEGRAM_BOT_TOKEN', '').strip()
        self.telegram_chat = env.get('SYNTHAMAZON_TELEGRAM_CHAT_ID', '').strip()
        self.smtp_host = env.get('SYNTHAMAZON_ALERT_SMTP_HOST', '').strip()
        self.smtp_port = positive_int(env, 'SYNTHAMAZON_ALERT_SMTP_PORT', 587)
        self.smtp_user = env.get('SYNTHAMAZON_ALERT_SMTP_USER', '').strip()
        self.smtp_password = env.get('SYNTHAMAZON_ALERT_SMTP_PASSWORD', '')
        self.email_from = env.get('SYNTHAMAZON_ALERT_EMAIL_FROM', '').strip() or self.smtp_user
        self.email_to = [item.strip() for item in env.get('SYNTHAMAZON_ALERT_EMAIL_TO', '').split(',') if item.strip()]

    def channels(self):
        found = []
        if self.telegram_token and self.telegram_chat:
            found.append('telegram')
        if self.smtp_host and self.email_from and self.email_to:
            found.append('email')
        return found


def positive_int(env, name, default):
    raw = env.get(name, '').strip()
    if not raw:
        return default
    value = int(raw)
    if value < 1:
        raise ValueError(f'{name} precisa ser maior que zero')
    return value


def parse_time(value):
    if not isinstance(value, str) or not value:
        return None
    try:
        parsed = datetime.datetime.fromisoformat(value.replace('Z', '+00:00'))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=datetime.timezone.utc)


def iso(moment):
    return moment.astimezone(datetime.timezone.utc).isoformat().replace('+00:00', 'Z')


def describe_age(delta):
    minutes = int(delta.total_seconds() // 60)
    if minutes < 120:
        return f'{minutes} min'
    hours, rest = divmod(minutes, 60)
    return f'{hours} h {rest:02d} min'


def configured_stores(root, settings):
    if settings.stores:
        return settings.stores
    stores = []
    for path in sorted((root / 'config').glob('*.json')):
        try:
            store_id = json.loads(path.read_text(encoding='utf-8')).get('storeId')
        except (OSError, ValueError, AttributeError):
            continue
        if isinstance(store_id, str) and store_id:
            stores.append(store_id)
    return stores


def container_state(container, run=subprocess.run):
    """Return (problem message or None)."""
    try:
        result = run(['docker', 'inspect', '--format',
                      '{{.State.Status}} {{.State.Restarting}} {{.RestartCount}}', container],
                     capture_output=True, text=True, timeout=30, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return 'Não foi possível consultar o Docker para verificar o coletor.'
    if result.returncode != 0:
        return f'O contêiner do coletor ({container}) não existe. O coletor não está rodando.'
    status, restarting, _count = (result.stdout.strip().split() + ['', '', ''])[:3]
    if restarting == 'true' or status == 'restarting':
        return f'O contêiner do coletor ({container}) está reiniciando em ciclo.'
    if status != 'running':
        return f'O contêiner do coletor ({container}) está parado (estado: {status or "desconhecido"}).'
    return None


def read_status(root, store_id):
    try:
        value = json.loads((root / 'data' / store_id / 'monitor-status.json').read_text(encoding='utf-8'))
    except FileNotFoundError:
        return None
    except (OSError, ValueError):
        return {'unreadable': True}
    return value if isinstance(value, dict) else {'unreadable': True}


def check_store(store_id, status, memory, settings, now):
    """Update the per-store memory and return a list of (key, message) problems."""
    problems = []
    memory.setdefault('firstSeenAt', iso(now))
    if status is None:
        status = {}
    if status.get('unreadable'):
        problems.append((f'{store_id}:status', f'{store_id}: arquivo de status do coletor ilegível.'))
        status = {}

    started = parse_time(status.get('lastStartedAt'))
    completed = parse_time(status.get('lastCompletedAt'))
    error_code = status.get('lastErrorCode')
    state = status.get('state')

    if completed and not error_code:
        known = parse_time(memory.get('lastSuccessAt'))
        if not known or completed > known:
            memory['lastSuccessAt'] = iso(completed)
        memory['consecutiveFailures'] = 0
        memory.pop('lastFailedStartedAt', None)
    elif error_code and state == 'stopped' and started:
        if memory.get('lastFailedStartedAt') != iso(started):
            memory['lastFailedStartedAt'] = iso(started)
            memory['consecutiveFailures'] = int(memory.get('consecutiveFailures', 0)) + 1
        memory['lastErrorCode'] = str(error_code)[:64]

    failures = int(memory.get('consecutiveFailures', 0))
    if failures >= settings.failures:
        problems.append((f'{store_id}:failing',
                         f'{store_id}: {failures} rodadas seguidas falharam (último erro: {memory.get("lastErrorCode")}).'))

    reference = parse_time(memory.get('lastSuccessAt')) or parse_time(memory['firstSeenAt'])
    age = now - reference
    if age > datetime.timedelta(minutes=settings.stale_minutes):
        label = 'sem coleta concluída há' if memory.get('lastSuccessAt') else 'nenhuma coleta concluída observada em'
        problems.append((f'{store_id}:stale', f'{store_id}: {label} {describe_age(age)}.'))

    if state == 'running' and started and not completed and now - started > datetime.timedelta(minutes=settings.running_minutes):
        problems.append((f'{store_id}:stuck',
                         f'{store_id}: rodada em andamento há {describe_age(now - started)}, possivelmente travada.'))
    return problems


def evaluate(root, settings, state, now, inspect=container_state):
    problems = []
    container_problem = inspect(CONTAINER)
    if container_problem:
        problems.append(('container', container_problem))
    stores = state.setdefault('stores', {})
    for store_id in configured_stores(root, settings):
        problems.extend(check_store(store_id, read_status(root, store_id), stores.setdefault(store_id, {}), settings, now))
    return problems


def plan_notifications(problems, state, settings, now):
    """Return (new, reminders, resolved) and update the open-problem memory."""
    open_problems = state.setdefault('open', {})
    current = dict(problems)
    new, reminders, resolved = [], [], []
    for key, message in problems:
        entry = open_problems.get(key)
        if entry is None:
            open_problems[key] = {'since': iso(now), 'notifiedAt': iso(now), 'message': message}
            new.append(message)
            continue
        entry['message'] = message
        last = parse_time(entry.get('notifiedAt')) or now
        if now - last >= datetime.timedelta(hours=settings.remind_hours):
            entry['notifiedAt'] = iso(now)
            since = parse_time(entry.get('since')) or now
            reminders.append(f'{message} (problema aberto há {describe_age(now - since)})')
    for key in list(open_problems):
        if key not in current:
            resolved.append(open_problems.pop(key)['message'])
    return new, reminders, resolved


def compose(new, reminders, resolved):
    parts = []
    if new:
        parts.append('🚨 SynthAmazon: problema no coletor Amazon\n' + '\n'.join(f'• {item}' for item in new))
    if reminders:
        parts.append('⏰ Continua sem solução:\n' + '\n'.join(f'• {item}' for item in reminders))
    if resolved:
        parts.append('✅ Resolvido:\n' + '\n'.join(f'• {item}' for item in resolved))
    return '\n\n'.join(parts)


def send_telegram(settings, text, opener=urllib.request.urlopen):
    body = urllib.parse.urlencode({'chat_id': settings.telegram_chat, 'text': text,
                                   'disable_web_page_preview': 'true'}).encode()
    url = f'https://api.telegram.org/bot{settings.telegram_token}/sendMessage'
    with opener(urllib.request.Request(url, data=body, method='POST'), timeout=20) as response:
        if response.status != 200:
            raise RuntimeError(f'Telegram respondeu HTTP {response.status}')


def send_email(settings, text, smtp_factory=smtplib.SMTP):
    message = EmailMessage()
    message['Subject'] = 'SynthAmazon: ' + text.split('\n', 1)[0].lstrip('🚨⏰✅ ').strip()
    message['From'] = settings.email_from
    message['To'] = ', '.join(settings.email_to)
    message.set_content(text)
    with smtp_factory(settings.smtp_host, settings.smtp_port, timeout=30) as smtp:
        smtp.starttls(context=ssl.create_default_context())
        if settings.smtp_user:
            smtp.login(settings.smtp_user, settings.smtp_password)
        smtp.send_message(message)


def deliver(settings, text, senders=None):
    senders = senders or {'telegram': send_telegram, 'email': send_email}
    delivered = 0
    for channel in settings.channels():
        try:
            senders[channel](settings, text)
            delivered += 1
        except Exception as error:  # noqa: BLE001 - one channel must not block the other
            # Never print the URL: it carries the bot token.
            print(f'Falha ao enviar alerta por {channel}: {type(error).__name__}', file=sys.stderr)
    return delivered


def load_state(path):
    try:
        value = json.loads(path.read_text(encoding='utf-8'))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def save_state(path, state):
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary = tempfile.mkstemp(dir=path.parent, prefix='.state-', suffix='.tmp')
    with os.fdopen(descriptor, 'w', encoding='utf-8') as handle:
        json.dump(state, handle)
    os.replace(temporary, path)


def main(argv=None, env=None, now=None, root=ROOT, state_file=STATE_FILE, inspect=container_state, senders=None):
    argv = sys.argv[1:] if argv is None else argv
    env = os.environ if env is None else env
    now = now or datetime.datetime.now(datetime.timezone.utc)
    settings = Settings(env)
    if not settings.channels():
        print('Nenhum canal de alerta configurado (Telegram ou e-mail).', file=sys.stderr)
        return 2
    if '--test' in argv:
        sent = deliver(settings, '🔔 SynthAmazon: teste de alerta do coletor. Se você recebeu esta mensagem, os avisos estão funcionando.', senders)
        return 0 if sent else 1
    state = load_state(state_file)
    problems = evaluate(root, settings, state, now, inspect)
    pending = state.get('pending')
    new, reminders, resolved = plan_notifications(problems, state, settings, now)
    text = compose(new, reminders, resolved)
    # A message that could not be delivered is retried on the next run.
    if pending:
        text = '\n\n'.join(item for item in (pending, text) if item)
    if text:
        if deliver(settings, text, senders):
            state.pop('pending', None)
        else:
            state['pending'] = text[-3500:]
    save_state(state_file, state)
    print(f'{len(problems)} problema(s) aberto(s).')
    return 0


if __name__ == '__main__':
    sys.exit(main())
