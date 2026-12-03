// Leitura consolidada do estoque FBA para o Repository.
import { parseStoreSelection } from './store-filter.mjs';
import { inventoryForecast } from './inventory-forecast.mjs';

export function inventorySnapshot(repository, storeId, includeForecast) {
  const selectedStoreIds = parseStoreSelection(storeId) || repository.listStores().map(store => store.storeId);
  // An exact store/source lookup uses the existing index. An all-store OR
  // predicate made SQLite scan unrelated financial and order payloads.
  const stockRows = repository.db.prepare("SELECT payload_json FROM entities WHERE store_id=? AND source='fba-inventory' AND active=1");
  let items = selectedStoreIds.flatMap(id => stockRows.all(id).map(row => JSON.parse(row.payload_json)))
    .sort((a, b) => String(a.sellerSku).localeCompare(String(b.sellerSku)));
  const observationDates = [...new Set(items.map(item => item.observedAt).filter(Boolean))].sort();
  const coverageRows = repository.db.prepare(`SELECT store_id AS storeId,run_id AS runId,source,status,date_basis AS dateBasis,
    from_at AS "from",to_at AS "to",observed_at AS observedAt,records_observed AS recordsObserved,pages_count AS pagesCount
    FROM coverage WHERE store_id=? AND source IN ('orders','fba-inventory')`);
  const allCoverage = selectedStoreIds.flatMap(id => coverageRows.all(id)).sort((a,b) => b.observedAt.localeCompare(a.observedAt));
  const coverage = allCoverage.filter(item => item.source === 'fba-inventory');
  let forecast = null;
  if (includeForecast) {
    // Stream only compact FBA sales fields for stores that actually have stock
    // records. Full order payloads and other fulfillment channels stay in SQLite.
    const salesRows = repository.db.prepare(`SELECT store_id AS storeId,
      json_extract(payload_json,'$.createdAt') AS createdAt,json_extract(payload_json,'$.status') AS status,
      json_extract(payload_json,'$.items') AS items FROM entities
      WHERE store_id=? AND source='orders' AND active=1 AND json_extract(payload_json,'$.fulfillmentMode')='FBA'`);
    function* sales() {
      for (const id of new Set(items.map(item => item.storeId))) {
        for (const row of salesRows.iterate(id)) yield { storeId: row.storeId, createdAt: row.createdAt, status: row.status, fulfillmentMode: 'FBA', items: JSON.parse(row.items || '[]') };
      }
    }
    const result = inventoryForecast({ items, orders: sales(), coverage: allCoverage });
    items = result.items; forecast = { generatedAt: result.generatedAt, periods: result.periods };
  }
  const storeStates = selectedStoreIds.map(storeId => {
    const attempts = coverage.filter(source => source.storeId === storeId);
    const complete = attempts.find(source => source.status === 'api-pages-complete');
    const usable = attempts.find(source => source.pagesCount > 0);
    return { storeId, hasCompleteSnapshot: Boolean(complete),
      state: !usable ? 'missing' : attempts[0].status === 'failed' ? 'stale' : attempts[0].status === 'api-pages-complete' ? 'complete' : 'partial' };
  });
  const missingStoreIds = storeStates.filter(store => !store.hasCompleteSnapshot).map(store => store.storeId);
  const hasCompleteSnapshot = storeStates.length > 0 && !missingStoreIds.length;
  const state = !storeStates.length || storeStates.every(store => store.state === 'missing') ? 'missing'
    : missingStoreIds.length ? 'incomplete' : storeStates.some(store => store.state === 'partial') ? 'partial'
    : storeStates.some(store => store.state === 'stale') ? 'stale' : 'complete';
  return { items, state, hasCompleteSnapshot, missingStoreIds, coverage, ...(forecast ? { forecast } : {}), dateBasis: 'current-observed-snapshot',
    observationRange: { from: observationDates[0] ?? null, to: observationDates.at(-1) ?? null }, mixedObservationTimes: observationDates.length > 1 };
}
