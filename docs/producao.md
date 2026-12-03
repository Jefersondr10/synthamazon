# SynthAmazon em produção

## Arquitetura

A aplicação é publicada em `https://synthamazon.nucleodeoperacao.com.br/`, no diretório `/docker/synthamazon` da VPS Hostinger. O login usa Google por meio do OAuth2 Proxy, com lista explícita de contas autorizadas.

`deploy/compose.yml` define os serviços:

- `app`: servidor Node.js, interface e SQLite persistente, em rede interna.
- `login`: OAuth2 Proxy, conectado à rede interna e ao gateway HTTPS.
- `collector`: coletor Amazon separado, com uma execução por loja e checkpoints persistidos.

A próxima rodada de cada loja é planejada para 15 minutos após o término da anterior. Limites e demora da Amazon podem ampliar o intervalo real. A interface consulta dados já importados; atualizar a tela não dispara uma coleta completa.

## Arquivos fora do repositório

- `data/`: banco SQLite, arquivos auxiliares, coletas, histórico e snapshots de custos.
- `secrets/oauth2.cfg`, `secrets/google-client-secret`, `secrets/cookie-secret` e `secrets/proxy-password`.
- `secrets/amazon/<storeId>.json`: uma autorização independente por loja.
- `config/erp-costs.json`: configuração privada da empresa e do escopo da integração de custos.
- Backups e logs de operação.

Os arquivos de segredo montados no Docker precisam ser legíveis pelo UID 1000, com acesso restrito. Use o modelo `deploy/oauth2.cfg.example` para configurar o login. As credenciais locais DPAPI do Windows não são portáveis para o Linux.

## Publicação

Um commit ou push no GitHub **não altera a produção automaticamente**. A publicação continua sendo uma etapa separada, após revisar e testar a versão.

```sh
node --test
docker compose -f deploy/compose.yml build app
docker compose -f deploy/compose.yml up -d --no-deps app
docker compose -f deploy/compose.yml --profile collect ps
```

Antes de publicar, preserve uma versão anterior da imagem e confira quais serviços usam os arquivos alterados. Alterações somente na interface não exigem reiniciar login ou coletor. Mudanças no coletor precisam de uma transição controlada, sem importação concorrente para a mesma loja. Não sobrescreva `data/`, `secrets/` nem configurações privadas ao atualizar o código.

O upstream do login é `http://synthamazon-backend:3000/`. O aplicativo valida a identidade recebida do proxy junto com o segredo privado, Host, HTTPS e, nas gravações, Origin e CSRF. Preserve esse contrato. A rede confiável do proxy deve corresponder à rede real do gateway.

## Backups e restauração

`deploy/backup.py` e os arquivos `synthamazon-backup.service` e `.timer` fazem parte da rotina de cópias consistentes do SQLite. Os dados e as credenciais precisam ser preservados separadamente do código. Uma cópia mantida apenas na mesma VPS não protege contra a perda completa do servidor.

A rotina fixa uma transação de leitura WAL durante a cópia, permitindo novas gravações sem reiniciar cada lote. Há pausas entre lotes, prazo de 25 minutos, limite de crescimento do WAL e publicação atômica após `quick_check`. Essa verificação estrutural não substitui a auditoria completa dos índices com `integrity_check`, obrigatória antes de uma restauração. O serviço limita a CPU a 20% de um núcleo, usa prioridade baixa e interrompe execuções após 30 minutos. Falhas preservam as sete cópias completas anteriores. Ao atualizar a rotina, instale também a unidade do serviço e recarregue o systemd.

Para restaurar o SQLite, pare todos os escritores, preserve uma cópia consistente do estado atual, valide `PRAGMA integrity_check` na cópia escolhida e só então substitua a base. Trate WAL/SHM com os escritores parados e confira permissões antes de reiniciar. Não restaure uma base antiga sobre anotações recentes sem reconciliação.

## Alertas do coletor

`deploy/collector-alerts.py`, com `synthamazon-collector-alerts.service` e `.timer`, verifica o coletor a cada cinco minutos e avisa por Telegram, e-mail ou ambos. Roda no host, fora do Docker, porque o serviço `app` não tem saída para a internet. Lê apenas `data/<loja>/monitor-status.json` e o estado do contêiner `synthamazon-collector-1`, nunca o banco.

O aviso sai quando:

- o contêiner do coletor não existe, está parado ou reinicia em ciclo;
- uma loja fica 120 minutos sem coleta concluída;
- uma loja tem duas rodadas seguidas com erro (uma falha isolada é tolerada, porque o coletor tenta de novo);
- uma rodada fica mais de 4 horas em andamento.

Cada problema gera um aviso quando aparece, um lembrete a cada 6 horas enquanto continuar e um aviso de resolvido. Se o envio falhar, a mensagem é reenviada na verificação seguinte. Os limites podem ser ajustados no arquivo de configuração.

Instalação:

```sh
cp deploy/collector-alerts.env.example secrets/collector-alerts.env
chmod 600 secrets/collector-alerts.env   # preencha o token do bot e o chat_id, ou o SMTP
cp deploy/synthamazon-collector-alerts.service deploy/synthamazon-collector-alerts.timer /etc/systemd/system/
systemctl daemon-reload
set -a; . secrets/collector-alerts.env; set +a; python3 deploy/collector-alerts.py --test
systemctl enable --now synthamazon-collector-alerts.timer
```

O `--test` envia uma mensagem de teste por todos os canais configurados. Para pausar os avisos durante uma manutenção planejada do coletor, use `systemctl stop synthamazon-collector-alerts.timer` e reative ao final. O estado dos avisos fica em `/var/lib/synthamazon-collector-alerts/`. Testes: `python3 -m unittest discover -s test -p collector_alerts_test.py`.

## Integração de custos

Os arquivos `export-erp-costs.py`, `erp-cost-history.sql` e `synthamazon-erp-costs.*` mantêm a integração com o ERP. O exportador confere empresa e lojas autorizadas antes de gerar um snapshot mínimo e atômico. Os vínculos explícitos do ERP são preservados e os custos já registrados nas vendas não são recalculados quando o custo atual muda.
