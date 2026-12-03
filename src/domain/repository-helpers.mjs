// Funções auxiliares sem estado usadas pelo Repository.
import { createHash } from 'node:crypto';
import { normalizeOrders, normalizeTransactions, normalizeInventory } from './normalize.mjs';
import { salesRevenue } from './sales-revenue.mjs';
import { orderCost } from './product-costs.mjs';
import { readOrderCosts } from './order-cost-ledger.mjs';
import { inventoryQuantities } from '../../public/inventory-quantities.js';

export const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const NORMALIZERS = { orders: normalizeOrders, transactions: normalizeTransactions, 'fba-inventory': normalizeInventory };
export const iso = value => Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
export const hash = value => createHash('sha256').update(value).digest('hex');
export const money = value => typeof value === 'string' && /^-?\d+$/.test(value) ? BigInt(value) : null;
export const searchText = value => String(value ?? '').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('pt-BR');

export function withProductCost(order, catalogue, db) {
  const { costTransactions = [], ...financial } = order.financial;
  const projected = { ...order, financial: { ...financial, saleRevenue: salesRevenue([order], effectiveTransactions(costTransactions).items) } };
  return { ...projected, cost: orderCost(projected, catalogue, readOrderCosts(db,order.storeId,order.orderId)) };
}

export function requireStoreId(storeId) {
  if (typeof storeId !== 'string' || !SAFE_ID.test(storeId)) throw new TypeError('Invalid storeId.');
}

export function entityId(source, item) {
  if (source === 'orders' && item.orderId) return item.orderId;
  if (source === 'transactions' && item.transactionId) return item.transactionId;
  if (source === 'fba-inventory' && (item.sellerSku || item.asin)) {
    return JSON.stringify([item.sellerSku ? 'sku' : 'asin', item.sellerSku ?? item.asin, item.fnSku ?? null, item.condition ?? null]);
  }
  throw new Error('Normalized record has no stable identifier.');
}

export function recordHash(item) {
  const { observedAt, warnings, ...content } = item;
  return hash(JSON.stringify(content));
}

export function boundary(value, end = false) {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00-03:00`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new TypeError('Invalid date filter.');
    return new Date(parsed.getTime() + (end ? 86_400_000 : 0)).toISOString();
  }
  const parsed = iso(value);
  if (!parsed) throw new TypeError('Invalid date filter.');
  return parsed;
}

export function inPeriod(value, filters) {
  const from = boundary(filters.from);
  const to = boundary(filters.to, true);
  if (from && to && from >= to) throw new TypeError('Invalid date range.');
  if (!from && !to) return true;
  const timestamp = iso(value);
  return Boolean(timestamp && (!from || timestamp >= from) && (!to || timestamp < to));
}

export function orderStatusFilter(value) {
  if (value === undefined) return null;
  const invalid = () => Object.assign(new TypeError('Invalid order status filter.'), { code: 'INVALID_PARAMETERS' });
  if (typeof value !== 'string' || value.length > 2549) throw invalid();
  const values = value.split(',');
  if (values.length > 50 || values.some(code => !/^[A-Za-z_]{1,50}$/.test(code))) throw invalid();
  const selected = new Set(values.map(code => code.toUpperCase()));
  if (selected.size !== values.length || selected.has('ALL') && selected.size !== 1) throw invalid();
  return selected.has('ALL') ? null : selected;
}

export function matchesOrder(order, filters, statuses) {
  const mode = String(filters.mode ?? 'all').toUpperCase();
  if (mode !== 'ALL' && String(order.fulfillmentMode ?? 'unknown').toUpperCase() !== mode) return false;
  if (statuses && !statuses.has(String(order.displayStatus?.code ?? order.status ?? 'unknown').toUpperCase())) return false;
  const query = searchText(filters.query);
  const searchable = searchText([order.orderId, ...(order.items ?? []).flatMap(item => [item.sku, item.asin, item.title]), ...(order.packages ?? []).map(item => item.trackingNumber)]
    .filter(Boolean).join(' '));
  return (!query || searchable.includes(query)) && inPeriod(order.createdAt, filters);
}

export const isReleased = transaction => ['RELEASED', 'DEFERRED_RELEASED'].includes(String(transaction.status ?? '').toUpperCase());
export const txKey = transaction => `${transaction.storeId}\u0000${transaction.transactionId}`;

export function effectiveTransactions(transactions) {
  const byId = new Map(transactions.map(transaction => [txKey(transaction), transaction]));
  const superseded = new Set();
  for (const transaction of transactions) {
    if (isReleased(transaction)) {
      for (const id of transaction.deferredTransactionIds ?? []) {
        const deferred = byId.get(`${transaction.storeId}\u0000${id}`);
        if (deferred && ['DEFERRED', 'DEFERRED_RELEASED'].includes(deferred.status)) superseded.add(txKey(deferred));
      }
    }
    if (['DEFERRED', 'DEFERRED_RELEASED'].includes(transaction.status)) {
      for (const id of transaction.releaseTransactionIds ?? []) {
        const released = byId.get(`${transaction.storeId}\u0000${id}`);
        if (released && isReleased(released)) superseded.add(txKey(transaction));
      }
    }
  }
  return { items: transactions.filter(transaction => !superseded.has(txKey(transaction))), superseded };
}

export function financeTotals(transactions) {
  const effective = effectiveTransactions(transactions);
  const currencies = new Map();
  let missingMoneyCount = 0;
  for (const transaction of effective.items) {
    const amount = money(transaction.totalCents);
    if (amount === null || !transaction.currency) { missingMoneyCount++; continue; }
    const currency = transaction.currency;
    const row = currencies.get(currency) ?? {
      currency, netCents: 0n, releasedCents: 0n, deferredCents: 0n, otherCents: 0n,
      shipmentCents: 0n, refundCents: 0n, otherChargesCents: 0n, transferCents: 0n,
      serviceFeeCents: 0n, adjustmentCents: 0n, transactionCount: 0,
    };
    const type = String(transaction.type ?? '').toLowerCase();
    if (type === 'transfer') row.transferCents += amount;
    else {
      row.netCents += amount;
      const status = String(transaction.status ?? '').toUpperCase();
      if (isReleased(transaction)) row.releasedCents += amount;
      else if (status === 'DEFERRED') row.deferredCents += amount;
      else row.otherCents += amount;
      if (transaction.countsAsSales === true) row.shipmentCents += amount;
      else if (type === 'refund') row.refundCents += amount;
      else if (type === 'servicefee') row.serviceFeeCents += amount;
      else row.adjustmentCents += amount;
      if (type !== 'refund' && !transaction.countsAsSales && amount < 0n) row.otherChargesCents += amount;
    }
    row.transactionCount++;
    currencies.set(currency, row);
  }
  return {
    byCurrency: [...currencies.values()].map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'bigint' ? value.toString() : value]))),
    transactionCount: transactions.length, effectiveTransactionCount: effective.items.length,
    supersededDeferredCount: effective.superseded.size, missingMoneyCount,
    cashReceivedCents: null, costCents: null, profitCents: null,
    costStatus: 'not-connected', reconciliationStatus: 'not-reconciled',
  };
}

export function financeSeries(transactions) {
  const daily = new Map();
  const types = new Map();
  for (const transaction of effectiveTransactions(transactions).items) {
    const amount = money(transaction.totalCents);
    if (amount === null || !transaction.currency) continue;
    const type = transaction.type ?? 'Unknown';
    const typeKey = `${transaction.currency}\u0000${type}`;
    const typeRow = types.get(typeKey) ?? { type, currency: transaction.currency, totalCents: 0n, count: 0 };
    typeRow.totalCents += amount; typeRow.count++; types.set(typeKey, typeRow);
    if (!transaction.postedAt || type.toLowerCase() === 'transfer') continue;
    const date = new Date(Date.parse(transaction.postedAt) - 3 * 3600000).toISOString().slice(0, 10);
    const key = `${date}\u0000${transaction.currency}`;
    const row = daily.get(key) ?? { date, currency: transaction.currency, netCents: 0n, shipmentCents: 0n, refundCents: 0n, serviceFeeCents: 0n };
    row.netCents += amount;
    if (transaction.countsAsSales) row.shipmentCents += amount;
    else if (type.toLowerCase() === 'refund') row.refundCents += amount;
    else if (type.toLowerCase() === 'servicefee') row.serviceFeeCents += amount;
    daily.set(key, row);
  }
  const serialize = row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'bigint' ? value.toString() : value]));
  return { daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date) || a.currency.localeCompare(b.currency)).map(serialize), byType: [...types.values()].map(serialize) };
}

export function inventorySummary(items) {
  const fields = {
    totalQuantity: item => item.totalQuantity,
    usableQuantity: item => inventoryQuantities(item).usableQuantity,
    internalMovementQuantity: item => inventoryQuantities(item).internalMovement,
    fulfillableQuantity: item => item.inventoryDetails?.fulfillableQuantity,
    reservedQuantity: item => item.inventoryDetails?.reservedQuantity?.totalReservedQuantity,
    unfulfillableQuantity: item => item.inventoryDetails?.unfulfillableQuantity?.totalUnfulfillableQuantity,
    researchingQuantity: item => item.inventoryDetails?.researchingQuantity?.totalResearchingQuantity,
    inboundQuantity: item => {
      const values = ['inboundWorkingQuantity', 'inboundShippedQuantity', 'inboundReceivingQuantity'].map(key => item.inventoryDetails?.[key]);
      return values.every(Number.isSafeInteger) && Number.isSafeInteger(values.reduce((sum, value) => sum + value, 0)) ? values.reduce((sum, value) => sum + value, 0) : null;
    },
  };
  const summary = { unknownQuantities: 0, unknownByField: {} };
  for (const [key, getter] of Object.entries(fields)) {
    const values = items.map(getter);
    const unknown = values.filter(value => !Number.isSafeInteger(value)).length;
    summary.unknownByField[key] = unknown;
    summary.unknownQuantities += unknown;
    const sum = values.filter(Number.isSafeInteger).reduce((total, value) => total + BigInt(value), 0n);
    summary[key] = unknown || sum > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(sum);
  }
  return summary;
}

export function pageItems(items, filters) {
  const offset = Math.max(0, Number.isSafeInteger(Number(filters.offset)) ? Number(filters.offset) : 0);
  const limit = Math.max(1, Math.min(500, Number.isSafeInteger(Number(filters.limit)) && Number(filters.limit) > 0 ? Number(filters.limit) : 100));
  return { items: items.slice(offset, offset + limit), total: items.length, offset, limit, hasMore: offset + limit < items.length };
}
