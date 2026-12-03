// Importação de execuções de coleta para o Repository: validação do manifesto,
// gravação dos snapshots e observação de cada registro.
import { SnapshotStore } from '../storage.mjs';
import { validateTargetedOrderRun } from '../order-enrichment.mjs';
import { validateRefundHistoryRun, refundHistoryRecords } from '../refund-history-enrichment.mjs';
import { UUID, NORMALIZERS, iso, hash, requireStoreId, entityId, recordHash, isReleased } from './repository-helpers.mjs';

export async function importRun(repository, observe, manifest) {
  if (!manifest || !UUID.test(manifest.id ?? '') || !Array.isArray(manifest.sources)) throw new TypeError('Invalid run manifest.');
  requireStoreId(manifest.storeId);
  const targetedRefunds = validateRefundHistoryRun(manifest);
  const targetedOrders = targetedRefunds ? false : validateTargetedOrderRun(manifest);
  const manifestHash = hash(JSON.stringify(manifest));
  const previousRun = repository.db.prepare('SELECT manifest_hash FROM runs WHERE store_id=? AND run_id=?').get(manifest.storeId, manifest.id);
  if (previousRun) {
    if (previousRun.manifest_hash !== manifestHash) throw new Error('Run manifest changed after import.');
    return { imported: false, runId: manifest.id };
  }
  const snapshotStore = new SnapshotStore({ rootDir: repository.rootDir, storeId: manifest.storeId });
  const staged = [];
  const seenSources = new Set();
  for (const source of manifest.sources) {
    if (!Object.hasOwn(NORMALIZERS, source.source) || seenSources.has(source.source) || !Array.isArray(source.pages)) throw new TypeError('Invalid run source.');
    if (!targetedOrders && source.operation === 'getOrder') throw new TypeError('Missing targeted import marker.');
    seenSources.add(source.source);
    const partitionedOrders = source.source === 'orders' && source.requestedFulfilledBy !== undefined;
    if (partitionedOrders && (!Array.isArray(source.requestedFulfilledBy)
      || source.requestedFulfilledBy.length !== 2
      || !['AMAZON', 'MERCHANT'].every(value => source.requestedFulfilledBy.includes(value)))) {
      throw new TypeError('Invalid order fulfillment partitions.');
    }
    const cancellationQueries = source.requestedFulfillmentStatuses !== undefined;
    if (cancellationQueries && (!partitionedOrders || !Array.isArray(source.requestedFulfillmentStatuses)
      || source.requestedFulfillmentStatuses.length !== 1 || source.requestedFulfillmentStatuses[0] !== 'CANCELLED')) {
      throw new TypeError('Invalid cancellation query provenance.');
    }
    const observedAt = iso(source.finishedAt) ?? iso(manifest.finishedAt) ?? iso(source.startedAt) ?? iso(manifest.startedAt);
    if (!observedAt) throw new TypeError('Run has no valid observation timestamp.');
    const records = [];
    const partitionLastPages = new Map();
    for (const page of source.pages) {
      const pageObservedAt = iso(page.observedAt) ?? observedAt;
      let fulfilledByQuery;
      let fulfillmentStatusesQuery;
      if (partitionedOrders) {
        const filters = page.requestFilters;
        if (!filters || Object.keys(filters).some(key => !['fulfilledBy', 'fulfillmentStatuses'].includes(key)) || !Array.isArray(filters.fulfilledBy)
          || filters.fulfilledBy.length !== 1 || !['AMAZON', 'MERCHANT'].includes(filters.fulfilledBy[0])) {
          throw new TypeError('Missing order query provenance.');
        }
        fulfilledByQuery = filters.fulfilledBy;
        if (filters.fulfillmentStatuses !== undefined) {
          if (!cancellationQueries || !Array.isArray(filters.fulfillmentStatuses) || filters.fulfillmentStatuses.length !== 1 || filters.fulfillmentStatuses[0] !== 'CANCELLED') {
            throw new TypeError('Invalid cancellation page provenance.');
          }
          fulfillmentStatusesQuery = filters.fulfillmentStatuses;
        }
        partitionLastPages.set(`${fulfilledByQuery[0]}:${fulfillmentStatusesQuery ? 'CANCELLED' : 'BASE'}`, page.hasNextPage);
      } else if (page.requestFilters !== undefined) {
        throw new TypeError('Unexpected query provenance.');
      }
      const rawBody = await snapshotStore.readPage({ source: source.source, hash: page.hash });
      let normalized = NORMALIZERS[source.source](rawBody, { storeId: manifest.storeId, observedAt: pageObservedAt,
        ...(targetedOrders ? { envelope: 'individual', expectedOrderId: page.requestedOrderId } : {}),
        ...(fulfilledByQuery ? { fulfilledByQuery } : {}), ...(fulfillmentStatusesQuery ? { fulfillmentStatusesQuery } : {}) });
      if (targetedOrders && (normalized.length !== 1 || normalized[0].marketplaceId
        && normalized[0].marketplaceId !== manifest.marketplaceId)) throw new TypeError('Targeted order identity mismatch.');
      if (targetedRefunds) {
        if (normalized.length !== page.records) throw new TypeError('Targeted transaction count mismatch.');
        normalized = refundHistoryRecords(normalized, manifest.importMode);
        if (normalized.some(item => item.orderIds.length !== 1 || item.orderIds[0] !== source.requestedOrderId
          || item.marketplaceId && item.marketplaceId !== manifest.marketplaceId)) throw new TypeError('Targeted refund identity mismatch.');
      }
      for (const item of normalized) {
        if (item.storeId !== manifest.storeId) throw new Error('Normalized store mismatch.');
        records.push({ item, id: entityId(source.source, item), pageHash: page.hash, observedAt: pageObservedAt, versionHash: recordHash(item) });
      }
    }
    const expectedPartitions = ['AMAZON', 'MERCHANT'].flatMap(value => [`${value}:BASE`, ...(cancellationQueries ? [`${value}:CANCELLED`] : [])]);
    const allPartitionsComplete = !partitionedOrders || expectedPartitions.every(value => partitionLastPages.has(value) && partitionLastPages.get(value) === false);
    const complete = !targetedOrders && !targetedRefunds && source.status === 'api-pages-complete' && source.pages.length > 0 && source.pages.at(-1).hasNextPage === false && allPartitionsComplete;
    staged.push({ source, records, observedAt, complete });
  }
  let insertedOrders = 0, skippedExistingOrders = 0;
  repository.db.exec('BEGIN IMMEDIATE');
  try {
    if (!repository.db.prepare('SELECT 1 FROM stores WHERE store_id=?').get(manifest.storeId)) repository.registerStore({ storeId: manifest.storeId, marketplaceId: manifest.marketplaceId });
    repository.db.prepare('INSERT INTO runs VALUES(?,?,?,?,?,?)').run(manifest.storeId, manifest.id, manifestHash, iso(manifest.startedAt), iso(manifest.finishedAt), manifest.status ?? 'unknown');
    for (const { source, records, observedAt, complete } of staged) {
      repository.db.prepare('INSERT INTO coverage VALUES(?,?,?,?,?,?,?,?,?,?)').run(
        manifest.storeId, manifest.id, source.source, complete ? 'api-pages-complete' : source.status === 'api-pages-complete' ? 'partial' : source.status ?? 'unknown',
        source.dateBasis ?? null, source.requestedWindow?.from ?? null, source.requestedWindow?.to ?? null,
        observedAt, records.length, source.pages.length,
      );
      const lastCompleteAt = repository.db.prepare('SELECT last_complete_at FROM source_state WHERE store_id=? AND source=?').get(manifest.storeId, source.source)?.last_complete_at;
      for (const record of records) {
        // Recheck under the write lock: the monitor may have imported this
        // order while its individual response was being fetched or staged.
        if (targetedOrders && repository.db.prepare("SELECT 1 FROM entities WHERE store_id=? AND source='orders' AND source_id=?").get(manifest.storeId, record.id)) {
          skippedExistingOrders++; continue;
        }
        observe(manifest, source.source, record, lastCompleteAt);
        if (targetedOrders) insertedOrders++;
      }
      if (complete && (!lastCompleteAt || observedAt >= lastCompleteAt)) {
        if (source.source === 'fba-inventory') {
          const seen = new Set(records.map(record => record.id));
          for (const current of repository.db.prepare('SELECT source_id, observed_at FROM entities WHERE store_id=? AND source=?').all(manifest.storeId, source.source)) {
            if (current.observed_at <= observedAt) repository.db.prepare('UPDATE entities SET active=? WHERE store_id=? AND source=? AND source_id=?').run(seen.has(current.source_id) ? 1 : 0, manifest.storeId, source.source, current.source_id);
          }
        }
        repository.db.prepare(`INSERT INTO source_state VALUES(?,?,?) ON CONFLICT(store_id,source) DO UPDATE SET last_complete_at=excluded.last_complete_at`).run(manifest.storeId, source.source, observedAt);
      }
    }
    repository.db.exec('COMMIT');
  } catch (error) { repository.db.exec('ROLLBACK'); throw error; }
  return { imported: true, runId: manifest.id, ...(targetedOrders ? { insertedOrders, skippedExistingOrders } : {}) };
}

export function observeRecord(repository, manifest, source, record, lastCompleteAt) {
  const { item, id, pageHash, observedAt, versionHash } = record;
  let latestItem = item;
  let payload = JSON.stringify(item);
  let latestHash = versionHash;
  repository.db.prepare('INSERT OR IGNORE INTO observations VALUES(?,?,?,?,?,?,?,?)')
    .run(manifest.storeId, source, id, manifest.id, observedAt, pageHash, versionHash, payload);
  const current = repository.db.prepare('SELECT * FROM entities WHERE store_id=? AND source=? AND source_id=?').get(manifest.storeId, source, id);
  if (current) {
    if (observedAt > current.last_seen_at) repository.db.prepare('UPDATE entities SET last_seen_at=? WHERE store_id=? AND source=? AND source_id=?').run(observedAt, manifest.storeId, source, id);
    // Do not let an older observation overwrite a newer state. At equal
    // timestamps a released financial record wins over a deferred snapshot.
    if (observedAt < current.observed_at || (observedAt === current.observed_at && source === 'transactions' && isReleased(current) && !isReleased(item))) return;
    // Missing status on an unfiltered response is not evidence that a known
    // cancellation or pending payment has ended. Preserve its provenance.
    if (source === 'orders' && !item.status && ['CANCELLED','PENDING','PENDING_AVAILABILITY'].includes(String(current.status ?? '').trim().toUpperCase()) && !item.warnings?.some(warning => warning.code === 'CONFLICTING_STATUS_FILTER')) {
      const previous = JSON.parse(current.payload_json);
      latestItem = { ...item, status: previous.status, statusEvidence: previous.statusEvidence };
      payload = JSON.stringify(latestItem);
      latestHash = recordHash(latestItem);
    }
  }
  const active = source !== 'fba-inventory' || !lastCompleteAt || observedAt >= lastCompleteAt ? 1 : (current?.active ?? 0);
  repository.db.prepare(`INSERT INTO entities VALUES(?,?,?,?,?,?,?,?,?)
    ON CONFLICT(store_id,source,source_id) DO UPDATE SET observed_at=excluded.observed_at,
    last_seen_at=MAX(entities.last_seen_at,excluded.last_seen_at),version_hash=excluded.version_hash,
    status=excluded.status,active=excluded.active,payload_json=excluded.payload_json`)
    .run(manifest.storeId, source, id, observedAt, observedAt, latestHash, latestItem.status ?? null, active, payload);
}
