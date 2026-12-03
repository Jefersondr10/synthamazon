import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MIGRATIONS, LATEST_VERSION, runMigrations } from '../src/domain/migrations.mjs';
import { Repository } from '../src/domain/repository.mjs';

const version = db => db.prepare('PRAGMA user_version').get().user_version;
const tables = db => new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name));
const log = db => db.prepare('SELECT version,name,applied_at FROM schema_migrations ORDER BY version').all().map(row => ({ ...row }));

test('banco novo recebe todas as migrações em ordem e registra cada uma', () => {
  const db = new DatabaseSync(':memory:');
  const result = runMigrations(db);
  assert.deepEqual(result, { from: 0, to: LATEST_VERSION, applied: MIGRATIONS.map(m => m.version) });
  assert.equal(version(db), LATEST_VERSION);
  for (const name of ['stores', 'entities', 'refund_management', 'sales_alerts', 'review_status_catalog', 'order_product_costs']) assert.ok(tables(db).has(name), name);
  assert.deepEqual(log(db).map(row => row.version), MIGRATIONS.map(m => m.version));
  assert.ok(log(db).every(row => !Number.isNaN(Date.parse(row.applied_at))));
  assert.deepEqual(runMigrations(db), { from: LATEST_VERSION, to: LATEST_VERSION, applied: [] });
});

test('banco de produção antigo (user_version=1) mantém os dados e sobe para a última versão', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'migrations-'));
  try {
    const file = path.join(dir, 'old.sqlite');
    // Simula um banco criado pela versão anterior: esquema base, parte dos
    // módulos (sem as colunas novas) e user_version=1, sem schema_migrations.
    const old = new DatabaseSync(file);
    MIGRATIONS[0].up(old);
    old.exec(`PRAGMA user_version=1;
      INSERT INTO stores VALUES('store-a','Loja A',NULL);
      CREATE TABLE account_balances (store_id TEXT PRIMARY KEY, observed_at TEXT, groups_json TEXT, attempted_at TEXT NOT NULL, error_code TEXT);
      INSERT INTO account_balances VALUES('store-a','2026-01-01','[]','2026-01-01',NULL);`);
    old.close();

    const repo = new Repository({ rootDir: dir, dbPath: file });
    assert.equal(version(repo.db), LATEST_VERSION);
    assert.equal(repo.db.prepare('SELECT name FROM stores').get().name, 'Loja A');
    const balance = repo.db.prepare('SELECT * FROM account_balances').get();
    assert.equal(balance.groups_json, '[]');
    assert.ok('deferred_json' in balance);
    const rows = log(repo.db);
    assert.deepEqual(rows.map(row => row.version), MIGRATIONS.map(m => m.version));
    assert.equal(rows[0].applied_at, 'anterior-ao-registro');
    repo.db.close();

    const again = new Repository({ rootDir: dir, dbPath: file });
    assert.equal(log(again.db).length, MIGRATIONS.length);
    again.db.close();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('banco com versão mais nova que o aplicativo é recusado', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'migrations-'));
  try {
    const file = path.join(dir, 'future.sqlite');
    const db = new DatabaseSync(file);
    db.exec(`PRAGMA user_version=${LATEST_VERSION + 1}`);
    db.close();
    assert.throws(() => new Repository({ rootDir: dir, dbPath: file }), /newer than this application/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('migração com falha não altera a versão nem deixa tabelas pela metade', () => {
  const db = new DatabaseSync(':memory:');
  const migrations = [
    { version: 1, name: 'ok', up: d => d.exec('CREATE TABLE a (id INTEGER)') },
    { version: 2, name: 'falha', up: d => { d.exec('CREATE TABLE b (id INTEGER)'); throw new Error('boom'); } },
  ];
  assert.throws(() => runMigrations(db, migrations), /boom/);
  assert.equal(version(db), 1);
  assert.ok(tables(db).has('a'));
  assert.ok(!tables(db).has('b'));
  assert.deepEqual(log(db).map(row => row.version), [1]);
});

test('lista de migrações precisa ser numerada em sequência', () => {
  const db = new DatabaseSync(':memory:');
  assert.throws(() => runMigrations(db, [{ version: 2, name: 'pulo', up() {} }]), /em ordem/);
});
