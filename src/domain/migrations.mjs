// Migrações numeradas do banco SQLite.
//
// A versão aplicada fica em PRAGMA user_version (como antes), e cada migração
// aplicada também é registrada em schema_migrations para diagnóstico.
//
// Regras para quem for mudar o esquema:
//  - Nunca edite uma migração já publicada. Acrescente uma nova ao fim da lista,
//    com o próximo número.
//  - Cada migração roda dentro de uma transação junto com a troca de
//    user_version: ou tudo é aplicado, ou nada é.
//  - Prefira SQL idempotente (IF NOT EXISTS, checar PRAGMA table_info antes de
//    ALTER TABLE): bancos antigos podem ter recebido parte do esquema pelos
//    ensure*Schema() de antes deste padrão.
import { ensureReturnSchema } from './returns.mjs';
import { ensureFinancialCaseSchema } from './financial-cases.mjs';
import { ensureCustomerReturnSchema } from './customer-returns.mjs';
import { ensureReviewStatusSchema } from './review-statuses.mjs';
import { ensureLocalReviewSchema } from './local-reviews.mjs';
import { ensureRefundManagementSchema } from './refund-management.mjs';
import { ensureAccountBalanceSchema } from './account-balances.mjs';
import { ensureSalesAlertSchema } from './sales-alerts.mjs';
import { ensureProductCostSchema } from './order-cost-ledger.mjs';

export const MIGRATIONS = Object.freeze([
  {
    version: 1,
    name: 'esquema-base',
    // Mesmo SQL que o construtor do Repository executava antes (user_version=1).
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS stores (
          store_id TEXT PRIMARY KEY, name TEXT NOT NULL, marketplace_id TEXT
        );
        CREATE TABLE IF NOT EXISTS runs (
          store_id TEXT NOT NULL, run_id TEXT NOT NULL, manifest_hash TEXT NOT NULL,
          started_at TEXT, finished_at TEXT, status TEXT NOT NULL,
          PRIMARY KEY (store_id, run_id), FOREIGN KEY (store_id) REFERENCES stores(store_id)
        );
        CREATE TABLE IF NOT EXISTS coverage (
          store_id TEXT NOT NULL, run_id TEXT NOT NULL, source TEXT NOT NULL,
          status TEXT NOT NULL, date_basis TEXT, from_at TEXT, to_at TEXT,
          observed_at TEXT NOT NULL, records_observed INTEGER NOT NULL, pages_count INTEGER NOT NULL,
          PRIMARY KEY (store_id, run_id, source), FOREIGN KEY (store_id, run_id) REFERENCES runs(store_id, run_id)
        );
        CREATE TABLE IF NOT EXISTS entities (
          store_id TEXT NOT NULL, source TEXT NOT NULL, source_id TEXT NOT NULL,
          observed_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, version_hash TEXT NOT NULL,
          status TEXT, active INTEGER NOT NULL DEFAULT 1, payload_json TEXT NOT NULL,
          PRIMARY KEY (store_id, source, source_id), FOREIGN KEY (store_id) REFERENCES stores(store_id)
        );
        CREATE TABLE IF NOT EXISTS observations (
          store_id TEXT NOT NULL, source TEXT NOT NULL, source_id TEXT NOT NULL, run_id TEXT NOT NULL,
          observed_at TEXT NOT NULL, page_hash TEXT NOT NULL, version_hash TEXT NOT NULL, payload_json TEXT NOT NULL,
          PRIMARY KEY (store_id, source, source_id, run_id, version_hash),
          FOREIGN KEY (store_id, run_id) REFERENCES runs(store_id, run_id)
        );
        CREATE TABLE IF NOT EXISTS source_state (
          store_id TEXT NOT NULL, source TEXT NOT NULL, last_complete_at TEXT NOT NULL,
          PRIMARY KEY (store_id, source), FOREIGN KEY (store_id) REFERENCES stores(store_id)
        );
        CREATE INDEX IF NOT EXISTS idx_entities_source ON entities(store_id, source, active);
        CREATE INDEX IF NOT EXISTS idx_coverage_observed ON coverage(store_id, observed_at);
      `);
    },
  },
  {
    version: 2,
    name: 'esquema-dos-modulos',
    // Linha de base: as tabelas que cada módulo criava sozinho a cada abertura.
    // Todas as funções são idempotentes, então bancos de produção que já têm
    // essas tabelas (inteiras ou em parte) passam por aqui sem perder dados.
    up: ensureModuleSchemas,
  },
]);

/**
 * Esquema que cada módulo garante sozinho. Além de criar tabelas, essas funções
 * aquecem caches por conexão (por exemplo, os status de revisão), e por isso
 * continuam rodando em toda abertura do Repository: sem isso, a primeira
 * leitura de um worker tentaria gravar e falharia com "database is locked"
 * enquanto outro processo escreve. Não acrescente mudanças de esquema aqui:
 * crie uma nova migração.
 */
export function ensureModuleSchemas(db) {
  ensureReturnSchema(db);
  ensureFinancialCaseSchema(db);
  ensureCustomerReturnSchema(db);
  ensureReviewStatusSchema(db);
  ensureLocalReviewSchema(db);
  ensureRefundManagementSchema(db);
  ensureAccountBalanceSchema(db);
  ensureSalesAlertSchema(db);
  ensureProductCostSchema(db);
}

export const LATEST_VERSION = MIGRATIONS.at(-1).version;

function schemaVersion(db) {
  return db.prepare('PRAGMA user_version').get().user_version;
}

function checkMigrations(migrations) {
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1 || typeof migration.up !== 'function' || !migration.name) {
      throw new Error(`Migração inválida na posição ${index + 1}: os números devem ser 1, 2, 3... em ordem.`);
    }
  });
}

/**
 * Leva o banco até a última versão conhecida. Seguro com vários processos
 * abrindo o mesmo arquivo: cada passo usa BEGIN IMMEDIATE e relê a versão.
 * Retorna { from, to, applied } com os números aplicados nesta chamada.
 */
export function runMigrations(db, migrations = MIGRATIONS) {
  checkMigrations(migrations);
  const latest = migrations.length;
  const from = schemaVersion(db);
  if (from > latest) throw new Error('Database version is newer than this application.');
  const applied = [];
  if (from < latest || !hasMigrationLog(db)) {
    db.exec('BEGIN IMMEDIATE');
    try {
      ensureMigrationLog(db, migrations);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  for (const migration of migrations) {
    if (migration.version <= from) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      // Outro processo pode ter aplicado esta migração enquanto esperávamos.
      const current = schemaVersion(db);
      if (current > latest) throw new Error('Database version is newer than this application.');
      if (current >= migration.version) { db.exec('COMMIT'); continue; }
      if (current !== migration.version - 1) throw new Error(`Migração ${migration.version} fora de ordem (banco na versão ${current}).`);
      migration.up(db);
      db.prepare('INSERT OR REPLACE INTO schema_migrations(version,name,applied_at) VALUES(?,?,?)')
        .run(migration.version, migration.name, new Date().toISOString());
      db.exec(`PRAGMA user_version=${migration.version}`);
      db.exec('COMMIT');
      applied.push(migration.version);
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }
  return { from, to: schemaVersion(db), applied };
}

function hasMigrationLog(db) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get());
}

// Bancos criados antes deste padrão já estão em user_version=1 sem registro:
// anotamos as versões já presentes para o histórico ficar completo.
function ensureMigrationLog(db, migrations) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`);
  const current = schemaVersion(db);
  const insert = db.prepare('INSERT OR IGNORE INTO schema_migrations(version,name,applied_at) VALUES(?,?,?)');
  for (const migration of migrations) {
    if (migration.version <= current) insert.run(migration.version, migration.name, 'anterior-ao-registro');
  }
}
