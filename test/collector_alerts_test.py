"""Run with python3 -m unittest discover -s test -p collector_alerts_test.py."""
from contextlib import redirect_stderr, redirect_stdout
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from types import SimpleNamespace
import datetime
import io
import json
import tempfile
import unittest

spec = spec_from_file_location('synthamazon_collector_alerts',
                               Path(__file__).resolve().parents[1] / 'deploy' / 'collector-alerts.py')
alerts = module_from_spec(spec)
spec.loader.exec_module(alerts)

T0 = datetime.datetime(2026, 12, 3, 12, 0, tzinfo=datetime.timezone.utc)
ENV = {'SYNTHAMAZON_TELEGRAM_BOT_TOKEN': 'token', 'SYNTHAMAZON_TELEGRAM_CHAT_ID': '42',
       'SYNTHAMAZON_ALERT_STORES': 'loja-a'}


def minutes(value):
    return T0 + datetime.timedelta(minutes=value)


class CollectorAlertTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='synthamazon-alerts-test-')
        self.root = Path(self.temporary.name)
        (self.root / 'data' / 'loja-a').mkdir(parents=True)
        self.state_file = self.root / 'state' / 'state.json'
        self.sent = []
        self.container = None
        self.output = io.StringIO()

    def tearDown(self):
        self.temporary.cleanup()

    def write_status(self, **status):
        (self.root / 'data' / 'loja-a' / 'monitor-status.json').write_text(json.dumps(status))

    def run_at(self, moment, env=ENV, argv=(), fail_send=False):
        def telegram(settings, text):
            if fail_send:
                raise OSError('offline')
            self.sent.append(text)
        with redirect_stdout(self.output), redirect_stderr(self.output):
            return alerts.main(list(argv), dict(env), moment, self.root, self.state_file,
                               lambda _name: self.container, {'telegram': telegram, 'email': telegram})

    def success(self, completed):
        self.write_status(state='running', lastStartedAt=alerts.iso(completed - datetime.timedelta(minutes=5)),
                          lastCompletedAt=alerts.iso(completed), lastErrorCode=None)

    def failure(self, started, code='RATE_LIMITED'):
        self.write_status(state='stopped', lastStartedAt=alerts.iso(started), lastCompletedAt=None, lastErrorCode=code)

    def test_healthy_collector_sends_nothing(self):
        self.success(minutes(0))
        self.assertEqual(self.run_at(minutes(10)), 0)
        self.assertEqual(self.sent, [])

    def test_requires_a_channel(self):
        self.assertEqual(self.run_at(minutes(0), env={}), 2)

    def test_single_failure_is_tolerated_then_repeated_failures_alert_and_recover(self):
        self.success(minutes(0))
        self.run_at(minutes(5))
        self.failure(minutes(20))
        self.run_at(minutes(25))
        self.run_at(minutes(30))  # Same failed round observed again: still one failure.
        self.assertEqual(self.sent, [])
        self.failure(minutes(40))
        self.run_at(minutes(45))
        self.assertEqual(len(self.sent), 1)
        self.assertIn('2 rodadas seguidas falharam', self.sent[0])
        self.assertIn('RATE_LIMITED', self.sent[0])
        self.run_at(minutes(50))
        self.assertEqual(len(self.sent), 1)  # No duplicate before the reminder interval.
        self.success(minutes(60))
        self.run_at(minutes(65))
        self.assertEqual(len(self.sent), 2)
        self.assertIn('Resolvido', self.sent[1])

    def test_stale_store_alerts_even_while_a_round_runs(self):
        self.success(minutes(0))
        self.run_at(minutes(5))
        self.write_status(state='running', lastStartedAt=alerts.iso(minutes(20)), lastCompletedAt=None, lastErrorCode=None)
        self.run_at(minutes(100))
        self.assertEqual(self.sent, [])
        self.run_at(minutes(125))
        self.assertEqual(len(self.sent), 1)
        self.assertIn('sem coleta concluída há 2 h 05 min', self.sent[0])

    def test_stopped_container_alerts_and_reminds(self):
        self.success(minutes(0))
        self.container = 'O contêiner do coletor está parado.'
        self.run_at(minutes(5))
        self.assertEqual(len(self.sent), 1)
        self.assertIn('parado', self.sent[0])
        self.run_at(minutes(60))
        self.assertEqual(len(self.sent), 1)
        self.success(minutes(359))
        self.run_at(minutes(365))
        self.assertEqual(len(self.sent), 2)
        self.assertIn('Continua sem solução', self.sent[1])

    def test_undelivered_alert_is_retried(self):
        self.success(minutes(0))
        self.container = 'O contêiner do coletor está parado.'
        self.run_at(minutes(5), fail_send=True)
        self.assertEqual(self.sent, [])
        self.run_at(minutes(10))
        self.assertEqual(len(self.sent), 1)
        self.assertIn('parado', self.sent[0])

    def test_test_flag_sends_a_message(self):
        self.assertEqual(self.run_at(minutes(0), argv=['--test']), 0)
        self.assertIn('teste de alerta', self.sent[0])

    def test_container_state_parsing(self):
        def fake(output, code=0):
            return lambda *args, **kwargs: SimpleNamespace(returncode=code, stdout=output)
        self.assertIsNone(alerts.container_state('c', fake('running false 0')))
        self.assertIn('parado', alerts.container_state('c', fake('exited false 3')))
        self.assertIn('reiniciando', alerts.container_state('c', fake('restarting true 9')))
        self.assertIn('não existe', alerts.container_state('c', fake('', 1)))

    def test_telegram_request_shape(self):
        captured = {}

        class Response:
            status = 200
            def __enter__(self): return self
            def __exit__(self, *args): return False

        def opener(request, timeout):
            captured['url'] = request.full_url
            captured['body'] = request.data.decode()
            return Response()
        settings = alerts.Settings(ENV)
        alerts.send_telegram(settings, 'olá', opener)
        self.assertEqual(captured['url'], 'https://api.telegram.org/bottoken/sendMessage')
        self.assertIn('chat_id=42', captured['body'])

    def test_stores_default_to_config_files(self):
        (self.root / 'config').mkdir()
        (self.root / 'config' / 'a.json').write_text(json.dumps({'storeId': 'loja-a'}))
        (self.root / 'config' / 'erp-costs.json').write_text(json.dumps({'company': 'x'}))
        settings = alerts.Settings({})
        self.assertEqual(alerts.configured_stores(self.root, settings), ['loja-a'])


if __name__ == '__main__':
    unittest.main()
