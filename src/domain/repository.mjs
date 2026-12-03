import { parseStoreSelection, canonicalStoreSelection, storeArgs } from './store-filter.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { ensureReturnSchema, returnsView, latestTrackingIndex, mergeTrackingPackages, hasReturnedOrder } from './returns.mjs';
import { saveReturnedManagement, validateReturnedAction, syncReturnedSafeTGranted } from './returned-management.mjs';
import { readMonitorStatus } from './monitor-status.mjs';
import { decorateOrderStatus } from './order-status.mjs';
import { ensureFinancialCaseSchema, buildFinancialCases, getFinancialCase, saveFinancialCaseReview, saveFinancialCaseReviews, reimbursementIndex, refundEventCount } from './financial-cases.mjs';
import { ensureCustomerReturnSchema, customerReturnsView } from './customer-returns.mjs';
import { platformExpenses } from './platform-expenses.mjs';
import { salesRevenue } from './sales-revenue.mjs';
import { ProductCostReader, inventoryCost, inventoryCostSummary } from './product-costs.mjs';
import { ensureProductCostSchema } from './order-cost-ledger.mjs';
import { productCostLink, saveProductCostLink, productCostGroup, saveProductCostGroup } from './product-cost-links.mjs';
import { productSkuList } from './product-sku-list.mjs';
import { ensureReviewStatusSchema, reviewStatusSettings, saveReviewStatus, availableReviewStatuses, statusDefinition } from './review-statuses.mjs';
import { ensureLocalReviewSchema, getLocalReview as readLocalReview, getLocalReviewHistory, saveLocalReview as writeLocalReview } from './local-reviews.mjs';
import { projectLocalReviews, localReviewOptions } from './review-projection.mjs';
import { linkRefundReturns } from './refund-return-links.mjs';
import { buildSafeTCases } from './safe-t-cases.mjs';
import { ensureRefundManagementSchema, syncRefundManagement, refundManagementView, refundManagementDetail } from './refund-management.mjs';
import { mutateRefundManagement, validateManagementAction } from './refund-management-actions.mjs';
import { orderFinancialEligibility, transactionFinancialEligibility } from './financial-eligibility.mjs';
import { ensureAccountBalanceSchema, accountBalanceView } from './account-balances.mjs';
import { productSales } from './product-sales.mjs';
import { productPanel, panelRange } from './product-panel.mjs';
import { ensureSalesAlertSchema, syncSalesAlerts, salesAlertsView, saveSalesAlert } from './sales-alerts.mjs';
import { SAFE_ID, UUID, NORMALIZERS, money, searchText, withProductCost, requireStoreId, entityId, inPeriod, orderStatusFilter, matchesOrder, isReleased, txKey, effectiveTransactions, financeTotals, financeSeries, inventorySummary, pageItems } from './repository-helpers.mjs';
import { importRun, observeRecord } from './repository-import.mjs';
import { inventorySnapshot } from './repository-inventory.mjs';

/** Local read model. Raw API pages remain the immutable source of evidence. */
export class Repository {
  // One bounded store catalogue shared by filters and pagination. Both this
  // connection's writes and external imports invalidate it before reuse.
  #ordersCache = null;
  #salesOrdersCache = null;
  #productPanelCache = new Map();
  #inventoryCache = new Map();
  #productSkuCache = {};

  #ordersRevision() {
    return `${this.db.prepare('PRAGMA data_version').get().data_version}:${this.db.prepare('SELECT total_changes() AS count').get().count}`;
  }

  constructor({ dbPath, rootDir, stores = [] }) {
    if (typeof rootDir !== 'string' || !rootDir) throw new TypeError('rootDir is required.');
    this.rootDir = path.resolve(rootDir);
    const databasePath = dbPath ?? path.join(this.rootDir, 'synthamazon.sqlite');
    if (databasePath !== ':memory:') mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
    this.db = new DatabaseSync(databasePath);
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
    const version = this.db.prepare('PRAGMA user_version').get().user_version;
    if (version > 1) { this.db.close(); throw new Error('Database version is newer than this application.'); }
    this.db.exec(`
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
      PRAGMA user_version=1;
    `);
    for (const store of stores) this.registerStore(store);
    ensureReturnSchema(this.db);
    ensureFinancialCaseSchema(this.db);
    ensureCustomerReturnSchema(this.db);
    ensureReviewStatusSchema(this.db);
    ensureLocalReviewSchema(this.db);
    ensureRefundManagementSchema(this.db);
    ensureAccountBalanceSchema(this.db);
    ensureSalesAlertSchema(this.db);
    ensureProductCostSchema(this.db);
    this.productCosts = new ProductCostReader(this.rootDir, this.db);
  }

  productCostGroup(input) { return productCostGroup(this.db, this.productCosts, input, this.#productSkuCache); }
  saveProductCostGroup(input) { return saveProductCostGroup(this.db, this.productCosts, input); }
  productCostLink(input) { return productCostLink(this.db, this.productCosts, input); }
  productSkuList(input) { return productSkuList(this.db, this.productCosts, input, this.#productSkuCache); }
  saveProductCostLink(input) { return saveProductCostLink(this.db, this.productCosts, input); }

  registerStore({ storeId, name, displayName, marketplaceId }) {
    requireStoreId(storeId);
    this.db.prepare(`INSERT INTO stores(store_id,name,marketplace_id) VALUES(?,?,?)
      ON CONFLICT(store_id) DO UPDATE SET name=excluded.name,
      marketplace_id=COALESCE(excluded.marketplace_id,stores.marketplace_id)`)
      .run(storeId, name || displayName || storeId, marketplaceId ?? null);
  }

  async loadWorkspace({ storeId } = {}) {
    if (storeId !== undefined) requireStoreId(storeId);
    const result = { imported: 0, skipped: 0, errors: [] };
    let directories;
    try { directories = await readdir(this.rootDir, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return result; throw error; }
    const pending = [];
    for (const directory of directories) {
      if (!directory.isDirectory() || !SAFE_ID.test(directory.name) || storeId && directory.name !== storeId) continue;
      let files;
      try { files = await readdir(path.join(this.rootDir, directory.name, 'runs')); }
      catch (error) { if (error.code === 'ENOENT') continue; throw error; }
      for (const filename of files) {
        if (!filename.endsWith('.json') || !UUID.test(filename.slice(0, -5))) continue;
        try {
          const manifest = JSON.parse(await readFile(path.join(this.rootDir, directory.name, 'runs', filename), 'utf8'));
          if (manifest.storeId !== directory.name || manifest.id?.toLowerCase() !== filename.slice(0, -5).toLowerCase()) throw new Error('Manifest identity mismatch.');
          pending.push(manifest);
        } catch { result.errors.push({ storeId: directory.name, runId: filename.slice(0, -5), code: 'INVALID_MANIFEST' }); }
      }
    }
    pending.sort((a, b) => String(a.finishedAt ?? a.startedAt).localeCompare(String(b.finishedAt ?? b.startedAt)));
    for (const manifest of pending) {
      try {
        const imported = await this.importRun(manifest);
        if (imported.imported) result.imported++; else result.skipped++;
      } catch { result.errors.push({ storeId: manifest.storeId, runId: manifest.id, code: 'IMPORT_FAILED' }); }
    }
    if (pending.length) this.syncRefundManagement(storeId ? { storeId } : {});
    return result;
  }

  async importRun(manifest) { return importRun(this, (...args) => this.#observe(...args), manifest); }

  #observe(manifest, source, record, lastCompleteAt) { return observeRecord(this, manifest, source, record, lastCompleteAt); }

  #records(source, filters = {}, active = true) {
    const storeId = canonicalStoreSelection(filters.storeId);
    parseStoreSelection(storeId);
    const trackingIndex = source === 'orders' ? latestTrackingIndex(this.db, storeId) : null;
    const stores = parseStoreSelection(storeId) || this.listStores().map(store => store.storeId).sort();
    const rows = this.db.prepare(`SELECT payload_json FROM entities WHERE store_id=? AND source=?${active ? ' AND active=1' : ''}`);
    const result = [];
    for (const id of stores) for (const row of rows.iterate(id,source)) {
      const item = JSON.parse(row.payload_json);
      if (source !== 'orders') { result.push(item); continue; }
      item.financialEligibility = orderFinancialEligibility(item);
      const tracking = trackingIndex.get(JSON.stringify([item.storeId, item.orderId]));
      if (!tracking || tracking.observedAt <= item.observedAt) { result.push(decorateOrderStatus(item)); continue; }
      const packages = mergeTrackingPackages(item.packages ?? [], tracking.packages);
      result.push(decorateOrderStatus({ ...item, packages, trackingObservedAt: tracking.observedAt }));
    }
    return result;
  }

  #coverage(filters = {}) {
    const storeId = canonicalStoreSelection(filters.storeId);
    parseStoreSelection(storeId);
    return this.db.prepare(`SELECT store_id AS storeId,run_id AS runId,source,status,date_basis AS dateBasis,
      from_at AS "from",to_at AS "to",observed_at AS observedAt,records_observed AS recordsObserved,pages_count AS pagesCount
      FROM coverage WHERE (? IS NULL OR store_id IN (SELECT value FROM json_each(?))) ORDER BY observed_at DESC`).all(...storeArgs(storeId)).map(row => ({ ...row }));
  }

  listStores() {
    return this.db.prepare('SELECT store_id AS storeId,name,marketplace_id AS marketplaceId FROM stores ORDER BY name').all().map(row => ({ ...row }));
  }

  getBootstrap({ storeId, synchronize = true } = {}) {
    if (storeId !== undefined) requireStoreId(storeId);
    if (synchronize) this.syncRefundManagement(storeId ? { storeId } : {});
    const coverage = this.#coverage({ storeId });
    return { stores: this.listStores().filter(store => !storeId || store.storeId === storeId), coverage, reviewStatuses: this.reviewStatusSettings(),
      latestSync: coverage.find(source => source.status === 'api-pages-complete')?.observedAt ?? null,
      latestAttemptAt: coverage[0]?.observedAt ?? null };
  }

  #orderFinancial(order, linked, eligibility) {
    const allocated = linked.filter(transaction => new Set(transaction.orderIds).size === 1);
    const included = allocated.filter(transaction => !eligibility.excludedKeys.has(JSON.stringify([transaction.storeId,transaction.transactionId])));
    return { ...financeTotals(orderFinancialEligibility(order).included ? included : []), financialEligibility: orderFinancialEligibility(order),
      // Retain references for the visible page; never recalculate revenue for
      // the entire order history merely to show twenty product costs.
      costTransactions: included.filter(item => item.type === 'Shipment' || item.type === 'ServiceFee'),
      excludedPendingTransactionCount: linked.filter(transaction => eligibility.excludedKeys.has(JSON.stringify([transaction.storeId,transaction.transactionId]))).length,
      linkedTransactionCount: linked.length, unallocatedTransactionCount: linked.length - allocated.length };
  }

  #orderCatalogue(filters) {
    const key = canonicalStoreSelection(filters.storeId);
    parseStoreSelection(key);
    const revision = this.#ordersRevision();
    if (this.#ordersCache?.key === key && this.#ordersCache.revision === revision) return this.#ordersCache.data;
    const transactions = this.#records('transactions', filters);
    const allOrders = this.#records('orders', filters), eligibility = transactionFinancialEligibility(transactions, allOrders);
    const linkedByOrder = new Map();
    for (const transaction of transactions) {
      for (const orderId of new Set(transaction.orderIds ?? [])) {
        const identity = JSON.stringify([transaction.storeId, orderId]);
        const linked = linkedByOrder.get(identity) ?? [];
        linked.push(transaction); linkedByOrder.set(identity, linked);
      }
    }
    const financialOrders = allOrders.map(order => ({ ...order,
      financial: this.#orderFinancial(order, linkedByOrder.get(JSON.stringify([order.storeId, order.orderId])) ?? [], eligibility) }));
    const projection = projectLocalReviews(this.db, 'orders', financialOrders, row => row.orderId);
    const data = { items: projection.items.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))
      || a.orderId.localeCompare(b.orderId) || a.storeId.localeCompare(b.storeId)), reviewStatuses: projection.reviewStatuses,
      coverage: this.#coverage(filters) };
    // Do not cache a list built while an external collector was committing.
    if (revision === this.#ordersRevision()) this.#ordersCache = { key, revision, data };
    else this.#ordersCache = null;
    return data;
  }

  orders(filters = {}) {
    const statuses = orderStatusFilter(filters.status);
    const net = filters.net ?? 'all', reviewStatus = filters.reviewStatus ?? 'all';
    if (!['all', 'positive', 'receivable'].includes(net)) throw new TypeError('Invalid order net filter.');
    if (typeof reviewStatus !== 'string' || reviewStatus !== 'all' && !statusDefinition(this.db, reviewStatus)) {
      throw Object.assign(new TypeError('Invalid review filter.'), { code: 'INVALID_PARAMETERS' });
    }
    const catalogue = this.#orderCatalogue(filters);
    const scoped = catalogue.items.filter(order => matchesOrder(order, filters, null)
      && (net === 'all' || order.financial.byCurrency.some(row => money(row[net === 'receivable' ? 'deferredCents' : 'netCents']) > 0n)));
    const reviewed = scoped.filter(order => reviewStatus === 'all' || order.review.status === reviewStatus);
    const statusCounts = new Map();
    for (const order of reviewed) {
      const { code, label } = order.displayStatus;
      const option = statusCounts.get(code) ?? { code, label, count: 0 };
      option.count++; statusCounts.set(code, option);
    }
    const statusOptions = [...statusCounts.values()].sort((a, b) => a.code === 'UNKNOWN' ? 1 : b.code === 'UNKNOWN' ? -1 : a.label.localeCompare(b.label, 'pt-BR'));
    const matchesStatus = order => !statuses || statuses.has(String(order.displayStatus?.code ?? 'UNKNOWN').toUpperCase());
    const reviewStatusOptions = localReviewOptions(scoped.filter(matchesStatus));
    const page = pageItems(reviewed.filter(matchesStatus), filters), catalogueCosts = this.productCosts.read();
    return structuredClone({ ...page, items: page.items.map(order => withProductCost(order, catalogueCosts, this.db)), statusOptions, reviewStatusOptions,
      reviewStatuses: catalogue.reviewStatuses, coverage: catalogue.coverage, financialDateBasis: 'all-known-postings-for-selected-orders' });
  }

  reviewStatusSettings() { return reviewStatusSettings(this.db); }

  saveReviewStatus(input) {
    const status = saveReviewStatus(this.db, input);
    return { status, settings: this.reviewStatusSettings() };
  }

  #requireLocalReviewEntity({ menu, storeId, entityId }) {
    // Validate the identity before any lookup, including the specific store.
    readLocalReview(this.db, { menu, storeId, entityId });
    const exists = menu === 'customer-returns'
      ? this.db.prepare('SELECT payload_json FROM customer_return_records WHERE store_id=? AND return_id=?').get(storeId, entityId)
      : menu === 'orders'
        ? this.db.prepare("SELECT 1 FROM entities WHERE store_id=? AND source='orders' AND source_id=?").get(storeId, entityId)
        : hasReturnedOrder(this.db, storeId, entityId);
    if (!exists) throw Object.assign(new Error('Caso não encontrado.'), { code: 'CASE_NOT_FOUND' });
    return { orderId: menu === 'customer-returns' ? JSON.parse(exists.payload_json).orderId ?? null : entityId };
  }

  localReview(input) {
    const reference = this.#requireLocalReviewEntity(input);
    return { menu: input.menu, storeId: input.storeId, entityId: input.entityId, ...reference,
      review: readLocalReview(this.db, input), reviewHistory: getLocalReviewHistory(this.db, input),
      reviewStatuses: availableReviewStatuses(this.db, input.menu) };
  }

  saveLocalReview(input) {
    this.#requireLocalReviewEntity(input);
    return writeLocalReview(this.db, input);
  }

  saveReturnedManagement(input) {
    validateReturnedAction(input);
    for (const item of input.items) this.#requireLocalReviewEntity({ menu: 'returns', storeId: item.storeId, entityId: item.orderId });
    return saveReturnedManagement(this.db, input);
  }

  financialCases(kind, filters = {}) {
    const result = buildFinancialCases({ db: this.db, kind, transactions: this.#records('transactions', filters), orders: this.#records('orders', filters), filters });
    return { ...result, ...(kind === 'refunds' ? { items: linkRefundReturns(this.db, result.items) } : {}), coverage: this.#coverage(filters) };
  }

  #safeTEvidence(storeId, now = new Date()) {
    const scope = { storeId };
    const orders = this.#records('orders', scope), transactions = this.#records('transactions', scope);
    const allPages = read => {
      const items = []; let offset = 0, page;
      do { page = read(offset); items.push(...page.items); offset += page.limit; } while (page.hasMore);
      return items;
    };
    // Build complete evidence first. Filters and pagination apply only after
    // every source has been joined by store and order, never by a global order ID.
    const refundCases = allPages(offset => buildFinancialCases({ db: this.db, kind: 'refunds', transactions, orders,
      filters: { ...scope, limit: 500, offset } }));
    const returnedToSeller = allPages(offset => returnsView({ db: this.db, filters: { ...scope, limit: 500, offset }, now }));
    const selection = canonicalStoreSelection(storeId);
    const customerReturns = this.db.prepare(`SELECT store_id,return_id,observed_at,payload_json FROM customer_return_records
      WHERE (? IS NULL OR store_id IN (SELECT value FROM json_each(?)))`).all(...storeArgs(selection)).map(row => ({ ...JSON.parse(row.payload_json),
        storeId: row.store_id, returnId: row.return_id, observedAt: row.observed_at }));
    return { orders, transactions, refundCases, customerReturns, returnedToSeller };
  }

  safeTCases(filters = {}) {
    return { ...buildSafeTCases({ ...this.#safeTEvidence(filters.storeId), filters }), coverage: this.#coverage({ storeId: filters.storeId }) };
  }

  syncRefundManagement({ storeId = 'all', now = new Date() } = {}) {
    parseStoreSelection(storeId);
    const storeIds = parseStoreSelection(storeId) || this.listStores().map(item => item.storeId);
    const rows = [];
    // Reuse the same complete source evidence throughout this synchronous run.
    // Rebuilding it for every SAFE-T page multiplies full-history work by the
    // number of pages and needlessly repeats it after management writes.
    const evidence = this.#safeTEvidence(storeId, now);
    let offset = 0, page;
    do {
      page = buildSafeTCases({ ...evidence, filters: { storeId, limit: 500, offset } });
      rows.push(...page.items.filter(item => item.refund?.source === 'financial-transactions'));
      offset += page.limit;
    } while (page.hasMore);
    const result = syncRefundManagement({ db: this.db, rows, storeIds, now, creditIndex: reimbursementIndex(evidence.transactions),
      financialCaseIndex: new Map(evidence.refundCases.map(item => [JSON.stringify([item.storeId,item.caseId]),item])) });
    syncReturnedSafeTGranted(this.db, evidence.returnedToSeller, now);
    return result;
  }

  refundManagement(filters = {}) { return refundManagementView(this.db, filters); }
  refundManagementDetail(storeId, managementId) { return refundManagementDetail(this.db, storeId, managementId); }
  saveRefundManagement(input) {
    const checked = validateManagementAction(input);
    // Confirm exactly the imported evidence reviewed by the user. The collector
    // reconciles new credits and increments row versions; the atomic mutation
    // rejects stale versions and later credits reopen a finalized case.
    return mutateRefundManagement({ db: this.db, input: checked });
  }

  #financialCase(kind, storeId, caseId) {
    requireStoreId(storeId);
    return getFinancialCase({ db: this.db, kind, caseId, transactions: this.#records('transactions', { storeId }), orders: this.#records('orders', { storeId }), filters: { storeId } });
  }

  financialCaseDetail(kind, storeId, caseId) {
    const item = this.#financialCase(kind, storeId, caseId);
    return item && kind === 'refunds' ? linkRefundReturns(this.db, [item])[0] : item;
  }

  saveFinancialReview(input) {
    if (!this.#financialCase(input.kind, input.storeId, input.caseId)) throw Object.assign(new Error('Caso não encontrado.'), { code: 'CASE_NOT_FOUND' });
    return saveFinancialCaseReview({ db: this.db, ...input });
  }

  saveFinancialReviews(input) {
    if (input?.kind !== 'refunds' || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 100) throw Object.assign(new Error('Lote inválido.'), { code: 'INVALID_REVIEW' });
    for (const item of input.items) {
      if (!item || !this.#financialCase('refunds', item.storeId, item.caseId)) throw Object.assign(new Error('Caso não encontrado.'), { code: 'CASE_NOT_FOUND' });
    }
    return saveFinancialCaseReviews({ db: this.db, ...input });
  }

  customerReturns(filters = {}, returnId) {
    const transactions = this.#records('transactions', filters), orders = this.#records('orders', filters);
    const refundCases = [];
    let offset = 0, page;
    do {
      page = buildFinancialCases({ db: this.db, kind: 'refunds', transactions, orders, filters: { storeId: filters.storeId, limit: 500, offset } });
      refundCases.push(...page.items); offset += page.limit;
    } while (page.hasMore);
    return customerReturnsView({ db: this.db, orders, refundCases, filters, returnId });
  }

  orderDetail(storeId, orderId) {
    requireStoreId(storeId);
    const orders = this.#records('orders', { storeId });
    const order = orders.find(item => item.orderId === orderId);
    if (!order) return null;
    const allTransactions = this.#records('transactions', { storeId });
    const eligibility = transactionFinancialEligibility(allTransactions, orders);
    const transactions = allTransactions.filter(item => item.orderIds?.includes(orderId))
      .sort((a, b) => String(a.postedAt ?? '').localeCompare(String(b.postedAt ?? '')))
      .map(item => ({ ...item, allocation: new Set(item.orderIds).size === 1 ? 'order' : 'multiple-orders-unallocated',
        financialEligibility: eligibility.excludedKeys.has(JSON.stringify([item.storeId,item.transactionId]))
          ? { included:false,reason:'payment-pending' } : { included:true,reason:null } }));
    const effective = effectiveTransactions(transactions);
    for (const item of transactions) item.supersededByRelease = effective.superseded.has(txKey(item));
    const detail = { ...order, review: readLocalReview(this.db, { menu: 'orders', storeId, entityId: orderId }),
      financial: this.#orderFinancial(order, transactions, eligibility), transactions, coverage: this.#coverage({ storeId }) };
    return withProductCost(detail, this.productCosts.read(), this.db);
  }

  async returns(filters = {}) {
    const result = returnsView({ db: this.db, filters });
    const storeIds = parseStoreSelection(filters.storeId) || this.listStores().map(store => store.storeId);
    return { ...result, monitor: await readMonitorStatus({ rootDir: this.rootDir, storeIds }) };
  }

  syncSalesAlerts(filters = {}, now = new Date()) {
    const storeId=canonicalStoreSelection(filters.storeId);
    parseStoreSelection(storeId);
    const storeIds=parseStoreSelection(storeId) || this.listStores().map(s=>s.storeId);
    const since=new Date(Number(new Date(now))-62*86400000).toISOString();
    const orders=this.db.prepare("SELECT payload_json FROM entities WHERE source='orders' AND active=1 AND ((CASE WHEN json_valid(payload_json) THEN json_extract(payload_json,'$.createdAt') END)>=? OR (CASE WHEN json_valid(payload_json) THEN json_extract(payload_json,'$.createdAt') END) IS NULL) AND (? IS NULL OR store_id IN (SELECT value FROM json_each(?)))").all(since,...storeArgs(storeId)).map(row=>JSON.parse(row.payload_json));
    return syncSalesAlerts(this.db,{orders,inventory:this.#records('fba-inventory',filters),coverage:this.#coverage(filters),storeIds,now});
  }

  salesAlerts(filters = {}) { return salesAlertsView(this.db,filters); }
  saveSalesAlert(input) { return saveSalesAlert(this.db,input); }

  #salesOrders(filters = {}) {
    const storeId = canonicalStoreSelection(filters.storeId);
    parseStoreSelection(storeId);
    const storeIds = parseStoreSelection(storeId) || this.listStores().map(store => store.storeId);
    const revision = this.#ordersRevision();
    if (this.#salesOrdersCache?.storeId !== storeId || this.#salesOrdersCache.revision !== revision) {
      const orders = [];
      for (const row of this.db.prepare("SELECT payload_json FROM entities WHERE source='orders' AND active=1 AND (? IS NULL OR store_id IN (SELECT value FROM json_each(?)))").iterate(...storeArgs(storeId))) {
        const {storeId,orderId,createdAt,status,fulfillmentMode,items} = JSON.parse(row.payload_json);
        orders.push({storeId,orderId,createdAt,status,fulfillmentMode,items});
      }
      this.#salesOrdersCache = {storeId, revision, orders};
    }
    return {orders:this.#salesOrdersCache.orders, storeIds};
  }

  productSales(filters = {}) {
    const {orders,storeIds} = this.#salesOrders(filters);
    return productSales({orders,coverage:this.#coverage({storeId:filters.storeId}),storeIds,channels:filters.channels?.split(','),from:filters.from,to:filters.to});
  }

  productPanel(filters = {}) {
    const storeId = canonicalStoreSelection(filters.storeId);
    const now = new Date(), range = panelRange({...filters,now});
    const revision = this.#ordersRevision(), key = JSON.stringify([storeId,filters.channels,range.from,range.to]);
    const cached = this.#productPanelCache.get(key);
    if (cached?.revision === revision && cached.expiresAt > Number(now)) return cached.data;
    const {orders,storeIds} = this.#salesOrders({storeId});
    const returns = this.db.prepare('SELECT store_id,return_id,payload_json FROM customer_return_records WHERE (? IS NULL OR store_id IN (SELECT value FROM json_each(?)))')
      .iterate(...storeArgs(storeId));
    function* records() { for (const row of returns) yield {...JSON.parse(row.payload_json),storeId:row.store_id,returnId:row.return_id}; }
    const returnJobs = this.db.prepare('SELECT store_id AS storeId,report_type AS reportType,status,from_at AS "from",to_at AS "to",warning_count AS warningCount FROM customer_return_report_jobs WHERE (? IS NULL OR store_id IN (SELECT value FROM json_each(?)))').all(...storeArgs(storeId));
    const data = productPanel({orders,storeIds,returns:records(),returnJobs,coverage:this.#coverage({storeId}),channels:filters.channels?.split(','),from:range.from,to:range.to,now});
    if (revision === this.#ordersRevision()) {
      for (const [id,value] of this.#productPanelCache) if(value.revision !== revision || value.expiresAt <= Number(now))this.#productPanelCache.delete(id);
      if (this.#productPanelCache.size >= 8) this.#productPanelCache.delete(this.#productPanelCache.keys().next().value);
      this.#productPanelCache.set(key,{revision,expiresAt:Number(now)+60_000,data});
    }
    return data;
  }

  inventory(filters = {}) {
    const storeId = canonicalStoreSelection(filters.storeId);
    parseStoreSelection(storeId);
    const revision = this.#ordersRevision(), now = Date.now();
    const cacheKey = JSON.stringify([storeId, filters.forecast === 'true']);
    let snapshot = this.#inventoryCache.get(cacheKey);
    if (!snapshot || snapshot.revision !== revision || snapshot.expiresAt <= now) {
      snapshot = { revision, expiresAt: now + 60_000, ...this.#inventorySnapshot(storeId, filters.forecast === 'true') };
      // Imports invalidate every scope, including commits by the collector.
      // Never retain a calculation spanning an external database change.
      if (this.#ordersRevision() === revision) {
        for (const [key, cached] of this.#inventoryCache) {
          if (cached.revision !== revision || cached.expiresAt <= now) this.#inventoryCache.delete(key);
        }
        this.#inventoryCache.delete(cacheKey);
        this.#inventoryCache.set(cacheKey, snapshot);
        if (this.#inventoryCache.size > 8) this.#inventoryCache.delete(this.#inventoryCache.keys().next().value);
      }
    }
    const query = searchText(filters.query);
    const catalogueCosts = this.productCosts.read();
    const items = snapshot.items.filter(item => !query || searchText([item.sellerSku, item.asin, item.fnSku, item.title].filter(Boolean).join(' ')).includes(query))
      .map(item => ({ ...item, cost: inventoryCost(item, catalogueCosts) }));
    const summary = inventorySummary(items);
    if (!snapshot.hasCompleteSnapshot) {
      for (const key of Object.keys(summary.unknownByField)) {
        summary[key] = null;
        summary.unknownByField[key] += Math.max(1, snapshot.missingStoreIds.length);
      }
      summary.unknownQuantities = Object.values(summary.unknownByField).reduce((sum, count) => sum + count, 0);
    }
    const { revision: ignoredRevision, expiresAt: ignoredExpiry, items: ignoredItems, ...metadata } = snapshot;
    return structuredClone({ ...pageItems(items, filters), ...metadata, summary,
      costSummary: inventoryCostSummary(items, catalogueCosts, snapshot.hasCompleteSnapshot) });
  }

  #inventorySnapshot(storeId, includeForecast) { return inventorySnapshot(this, storeId, includeForecast); }

  #dashboardScope(filters = {}) {
    const statuses = orderStatusFilter(filters.status);
    const allOrders = this.#records('orders', filters);
    const orders = allOrders.filter(order => matchesOrder(order, filters, statuses));
    const scopedOrders = new Set(allOrders.filter(order => matchesOrder(order, { ...filters, from: null, to: null }, statuses)).map(order => `${order.storeId}\u0000${order.orderId}`));
    const transactionScopeNeeded = (filters.mode && filters.mode !== 'all') || (filters.query && String(filters.query).trim()) || statuses !== null;
    const eligibility = transactionFinancialEligibility(this.#records('transactions', filters), allOrders);
    const periodTransactions = effectiveTransactions(eligibility.included).items.filter(transaction => inPeriod(transaction.postedAt, filters));
    const excludedPeriodTransactions = effectiveTransactions(eligibility.excluded).items.filter(transaction => inPeriod(transaction.postedAt, filters));
    let unallocatedFilteredTransactionCount = 0;
    const matchesFinancialScope = (transaction, countUnallocated = false) => {
      if (!transactionScopeNeeded) return true;
      const orderIds = [...new Set(transaction.orderIds ?? [])];
      const matched = orderIds.filter(orderId => scopedOrders.has(`${transaction.storeId}\u0000${orderId}`));
      if (countUnallocated && matched.length && matched.length !== orderIds.length) unallocatedFilteredTransactionCount++;
      return orderIds.length > 0 && matched.length === orderIds.length;
    };
    const transactions = periodTransactions.filter(transaction => matchesFinancialScope(transaction, true));
    const excludedTransactions = excludedPeriodTransactions.filter(transaction => matchesFinancialScope(transaction));
    return { orders, allOrders, transactions, excludedTransactions, eligibility, unallocatedFilteredTransactionCount };
  }

  dashboard(filters = {}) {
    const { orders, allOrders, transactions, excludedTransactions, eligibility, unallocatedFilteredTransactionCount } = this.#dashboardScope(filters);
    const sales = new Map();
    const nonCancelledOrders = orders.filter(order => !['CANCELLED', 'CANCELED'].includes(String(order.status ?? '').trim().toUpperCase()));
    const financialOrders = nonCancelledOrders.filter(order => orderFinancialEligibility(order).included);
    let ordersWithoutAmount = 0;
    for (const order of financialOrders) {
      const amount = money(order.grandTotalCents);
      if (amount === null || !order.currency) { ordersWithoutAmount++; continue; }
      const row = sales.get(order.currency) ?? { currency: order.currency, grandTotalCents: 0n, orderCount: 0 };
      row.grandTotalCents += amount;
      row.orderCount++;
      sales.set(order.currency, row);
    }
    const knownOrders = new Set(allOrders.map(order => `${order.storeId}\u0000${order.orderId}`));
    const financial = financeTotals(transactions);
    const refunds = transactions.filter(transaction => transaction.type === 'Refund');
    return {
      counts: { orders: orders.length, transactions: transactions.length, inventorySkus: this.#records('fba-inventory', filters).length, ordersWithoutAmount,
        refunds: refundEventCount(refunds), refundedOrders: new Set(refunds.flatMap(transaction => (transaction.orderIds || []).map(id => JSON.stringify([transaction.storeId, id])))).size,
        ordersWithoutTotal: ordersWithoutAmount, ordersWithoutCosts: financialOrders.length, cancelledOrders: orders.length - nonCancelledOrders.length, unallocatedFilteredTransactionCount,
        excludedPendingOrders: orders.filter(order => !orderFinancialEligibility(order).included).length,
        excludedPendingTransactions: excludedTransactions.length,
        mixedPendingTransactions: excludedTransactions.filter(transaction => eligibility.mixedKeys.has(JSON.stringify([transaction.storeId,transaction.transactionId]))).length,
        transactionsWithoutKnownOrder: transactions.filter(item => !item.orderIds?.some(orderId => knownOrders.has(`${item.storeId}\u0000${orderId}`))).length },
      salesByCurrency: [...sales.values()].map(row => ({ ...row, grandTotalCents: row.grandTotalCents.toString(), grossCents: row.grandTotalCents.toString(), knownOrderCount: row.orderCount })),
      salesRevenue: salesRevenue(financialOrders, effectiveTransactions(eligibility.included).items),
      financeByCurrency: financial.byCurrency, financial, platformExpenses: platformExpenses(transactions),
      accountBalance: accountBalanceView(this.db, parseStoreSelection(filters.storeId) || this.listStores().map(store => store.storeId)),
      ...financeSeries(transactions),
      dateBasis: { sales: 'order-created-at', financial: 'transaction-posted-at', inventory: 'current-observed-snapshot' },
      temporalModel: 'latest-known-state-by-posted-date',
      coverage: this.#coverage(filters), costCents: null, profitCents: null, cashReceivedCents: null,
    };
  }

  dashboardTransactions(filters = {}) {
    const bucket = filters.bucket ?? 'net';
    if (!['type', 'net', 'released', 'deferred'].includes(bucket)
      || (bucket === 'type' && (typeof filters.type !== 'string' || !filters.type))
      || (bucket !== 'type' && filters.type !== undefined)
      || (filters.currency !== undefined && !/^[A-Z]{3}$/.test(filters.currency))) throw new TypeError('Invalid composition filter.');
    const { transactions, allOrders } = this.#dashboardScope(filters);
    const selected = transactions.filter(transaction => {
      if (money(transaction.totalCents) === null || !transaction.currency) return false;
      if (filters.currency && transaction.currency !== filters.currency) return false;
      if (bucket === 'type') return (transaction.type ?? 'Unknown') === filters.type;
      if (String(transaction.type ?? '').toLowerCase() === 'transfer') return false;
      if (bucket === 'released') return isReleased(transaction);
      if (bucket === 'deferred') return String(transaction.status ?? '').toUpperCase() === 'DEFERRED';
      return true;
    }).sort((a, b) => String(b.postedAt ?? '').localeCompare(String(a.postedAt ?? ''))
      || a.storeId.localeCompare(b.storeId) || a.transactionId.localeCompare(b.transactionId));
    const totals = new Map();
    for (const transaction of selected) {
      const total = totals.get(transaction.currency) ?? { currency: transaction.currency, totalCents: 0n, count: 0 };
      total.totalCents += money(transaction.totalCents); total.count++;
      totals.set(transaction.currency, total);
    }
    const knownOrders = new Set(allOrders.map(order => `${order.storeId}\u0000${order.orderId}`));
    const page = pageItems(selected, filters);
    return { ...page, items: page.items.map(transaction => ({ ...transaction,
      linkedOrders: [...new Set(transaction.orderIds ?? [])].map(orderId => ({ orderId,
        available: knownOrders.has(`${transaction.storeId}\u0000${orderId}`) })),
    })), totals: [...totals.values()].map(row => ({ ...row, totalCents: row.totalCents.toString() })),
    dateBasis: 'transaction-posted-at', bucket };
  }

  getEntityHistory(storeId, source, sourceId) {
    requireStoreId(storeId);
    if (!Object.hasOwn(NORMALIZERS, source)) throw new TypeError('Invalid source.');
    return this.db.prepare(`SELECT run_id AS runId,observed_at AS observedAt,page_hash AS pageHash,version_hash AS versionHash,payload_json AS payload
      FROM observations WHERE store_id=? AND source=? AND source_id=? ORDER BY observed_at,run_id`).all(storeId, source, sourceId).map(row => ({ ...row, payload: JSON.parse(row.payload) }));
  }

  getData(filters = {}) { return filters.view === 'sales' ? this.orders(filters) : filters.view === 'inventory' ? this.inventory(filters) : this.dashboard(filters); }
  getSummary(filters = {}) { return this.dashboard(filters); }
  getOrders(filters = {}) { return this.orders(filters); }
  getOrderDetail(storeId, orderId) { return this.orderDetail(storeId, orderId); }
  getInventory(filters = {}) { return this.inventory(filters); }
  close() { this.db.close(); }
}
