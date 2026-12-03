'use strict';
// Base do painel: módulos, estado, formatação, tema, status de análise e acesso à API.
// Scripts clássicos carregados em ordem por index.html; compartilham o escopo global.
const storeSelectionReady = import('/store-selection.js');
let parseStoreSelection, isMultipleStores, matchesStoreSelection, restoreStoreSelection, selectedCollectionTimes;
const layoutReady = import('/layout.js');
const selectMenusReady = import('/select-menus.js');
async function loadScreenModule(url) {
  try { return await import(url); }
  catch {
    // A failed module URL can remain cached by the browser. A fragment gives
    // one fresh attempt without changing the server's asset allowlist.
    try { return await import(`${url}#retry-${Date.now()}`); }
    catch { throw new Error('Não foi possível abrir esta tela. Confira a conexão e tente atualizar o painel.'); }
  }
}
let selectMenus;
const listDataReady = import('/list-data.js');
const inventoryPlanningReady = import('/inventory-planning.js');
let inventoryPlanning, inventoryPreferences;
let productSalesModule, productSalesState, productSalesData, productSalesCleanup;
let salesAlertsModule, salesAlertsCleanup;
let productPanelModule, productPanelState, productPanelData, productPanelCleanup;
let productLinksSettingsModule, productLinksSettingsCleanup;
const productLinksListState = {query:'',mode:'ALL',linkStatus:'all',limit:50,offset:0,storeId:null};
const salesAlertsState = {status:'new',mode:'all',type:'all',query:'',limit:24,offset:0,loading:false};
let loadAllRecords, loadRecordPage, loadInventoryRecords, fetchReadWithRetry, createReadScope, inventoryQuantities;
let viewReadScope;
const returnedPageSize = 100;
let layout;
function prepareTables(root) { layout?.prepareTables(root); applyCopiedOrderHighlight(root); }
function refundFormSteps(form) { layout?.refundFormSteps(form); }

const $ = (selector, root = document) => root.querySelector(selector);
const iconPaths = {
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  logout: '<path d="M9 4H4v16h5M9 12h12m-4-4 4 4-4 4"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  chart: '<path d="M4 4v16h16M8 15V9m5 6V5m5 10v-3"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.3"/><rect x="14" y="3" width="7" height="7" rx="1.3"/><rect x="3" y="14" width="7" height="7" rx="1.3"/><rect x="14" y="14" width="7" height="7" rx="1.3"/>',
  orders: '<path d="M7 4h10l3 4v12H4V8l3-4Z"/><path d="M4 8h16M9 12h6M9 16h4"/>',
  store: '<path d="M4 10v11h16V10M3 6l2-3h14l2 3v4a3 3 0 0 1-4 0 3 3 0 0 1-5 0 3 3 0 0 1-5 0 3 3 0 0 1-4 0V6ZM3 6h18M9 21v-7h6v7"/>',
  inventory: '<path d="m12 3 9 5v9l-9 5-9-5V8l9-5Zm0 9v10M3 8l9 4 9-4M8 5l9 5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18M8 15h2m4 0h2"/>',
  refresh: '<path d="M20 8a8 8 0 0 0-14-3L3 8m0-5v5h5M4 16a8 8 0 0 0 14 3l3-3m0 5v-5h-5"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  arrowLeft: '<path d="M19 12H5m5-5-5 5 5 5"/>',
  money: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.01M18 12h.01"/>',
  refund: '<path d="M4 10h10a5 5 0 0 1 0 10h-3M8 6l-4 4 4 4"/>',
  transfer: '<path d="M4 7h15l-4-4m4 4-4 4M20 17H5l4-4m-4 4 4 4"/>',
  search: '<circle cx="10" cy="10" r="6.5"/><path d="m15 15 5.5 5.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>',
  moon: '<path d="M20.7 13a9 9 0 0 1-9.7-9.7A9 9 0 1 0 20.7 13Z"/>',
};
function icon(name) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || iconPaths.info}</svg>`; }
document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
function applyTheme(theme, save = false) {
  const dark = theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const toggle = $('#theme-toggle');
  const label = dark ? 'Tema claro' : 'Tema escuro';
  toggle.innerHTML = `${icon(dark ? 'sun' : 'moon')}<span class="theme-label">${label}</span>`;
  toggle.setAttribute('aria-label', `Ativar ${label.toLowerCase()}`);
  toggle.setAttribute('aria-pressed', String(dark));
  toggle.title = `Ativar ${label.toLowerCase()}`;
  if (save) {
    try { localStorage.setItem('synthamazon-theme', dark ? 'dark' : 'light'); } catch {}
    document.cookie = `synthamazon_theme=${dark ? 'dark' : 'light'}; Path=/; Max-Age=31536000; SameSite=Strict`;
  }
}
let savedTheme = document.cookie.split(';').map(value => value.trim()).find(value => value.startsWith('synthamazon_theme='))?.split('=')[1];
if (!['dark', 'light'].includes(savedTheme)) { try { savedTheme = localStorage.getItem('synthamazon-theme'); } catch {} }
applyTheme(savedTheme);
$('#theme-toggle').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true));
function escape(value) { return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])); }
const numberFormat = new Intl.NumberFormat('pt-BR');
const number = value => value === null || value === undefined ? '—' : numberFormat.format(value);
const counted = (value, singular, plural) => `${number(value)} ${value === 1 ? singular : plural}`;
function inventoryAsinLink(asin, fallback = 'ASIN não informado') {
  const value = typeof asin === 'string' ? asin.trim().toUpperCase() : '';
  if (!/^[A-Z0-9]{10}$/.test(value)) return escape(value || fallback);
  return `<a class="amazon-asin-link" href="https://www.amazon.com.br/dp/${encodeURIComponent(value)}" target="_blank" rel="noopener noreferrer" title="Abrir anúncio na Amazon (nova aba)" aria-label="ASIN ${escape(value)}: abrir anúncio na Amazon em nova aba">${escape(value)} <span aria-hidden="true">↗</span></a>`;
}
function money(cents, currency) {
  if (cents === null || cents === undefined || !/^-?\d+$/.test(String(cents))) return 'Não informado';
  const value = BigInt(cents), abs = value < 0n ? -value : value;
  const prefix = currency === 'BRL' ? 'R$' : currency || 'Moeda não informada';
  return `${value < 0n ? '−' : ''}${prefix} ${numberFormat.format(abs / 100n)},${String(abs % 100n).padStart(2, '0')}`;
}
function amount(cents, currency, extra = '') { return `<span class="amount ${String(cents).startsWith('-') ? 'negative' : ''} ${extra}">${escape(money(cents, currency))}</span>`; }
const dateFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
function date(value, withTime = false) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value.split('-').reverse().join('/') : 'Não informado';
  }
  if (!value || Number.isNaN(Date.parse(value))) return 'Não informado';
  return (withTime ? timeFormat : dateFormat).format(new Date(value));
}
const localDayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
function localDay(value) { if (!value || Number.isNaN(Date.parse(value))) return ''; const p = localDayFormat.formatToParts(new Date(value)); return ['year', 'month', 'day'].map(type => p.find(x => x.type === type).value).join('-'); }
function addDays(day, days) { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); }
const state = { safeTStatus: 'all', safeTStatusLabels: {}, view: 'dashboard', storeId: '', from: '', to: '', query: '', mode: 'all', orderNet: 'all', orderStatus: 'all', orderStatusLabel: '', orderStatusLabels: {}, stock: 'all', returnStatus: 'all', customerRefund: 'all', caseStatus: 'all', caseStatusLabel: '', reviewStatus: 'all', reviewStatusLabel: '', caseType: 'all', caseTypeLabel: '', caseReimbursement: 'all', refundBulkMode: false, page: 0, pageSize: 20, version: 0, bootstrap: null, csrf: '', data: null, inventoryData: null };
let refundManagementModule, refundManagementState, refundManagementCleanup, returnedManagementModule;
const titles = {
  dashboard: 'Visão geral',
  orders: 'Pedidos',
  'product-sales': 'Vendas por produto',
  'product-panel': 'Painel de produtos',
  'sales-alerts': 'Alertas de vendas',
  'refund-management': 'Gerenciar reembolsos',
  charges: 'Cobranças',
  'customer-returns': 'Gerenciar Devoluções',
  returns: 'Devolvido ao vendedor',
  inventory: 'Estoque FBA',
  settings: 'Configurações',
};
const txLabels = { Shipment: 'Vendas · líquido dos lançamentos', Refund: 'Reembolsos', ServiceFee: 'Cobranças de serviços', StorageBillingFee: 'Armazenamento', AdvertisingFee: 'Publicidade', ProductAdsPayment: 'Publicidade', FBAInventoryReimbursement: 'Restituição de estoque FBA', Adjustment: 'Ajustes e restituições', Transfer: 'Movimentos de repasse' };
const canonicalView = view => ['refunds', 'safe-t'].includes(view) ? 'refund-management' : view;
const financialTypeLabel = (type, kind) => kind === 'charges' && type === 'Refund' ? 'Reembolso sem pedido' : txLabels[type] || type || 'Não informado';
const reviewStatusLabels = { pending: 'Novo', in_review: 'Em análise', request_safe_t: 'Solicitar SAFE-T', waiting_amazon: 'Aguardando Amazon', resolved: 'Resolvido' };
const reviewColors = { neutral: 'Neutro', blue: 'Azul', amber: 'Amarelo', good: 'Verde', red: 'Vermelho' };
const reviewColorHex = { neutral: '#64748b', blue: '#2563eb', amber: '#d97706', good: '#15803d', red: '#dc2626' };
const validReviewHex = color => typeof color === 'string' && color.length === 7 && /^#[0-9a-f]{6}$/i.test(color);
function colorBadge(label, color) {
  return validReviewHex(color)
    ? `<span class="badge custom-color" data-status-color="${color.toLowerCase()}">${escape(label)}</span>`
    : badge(label, Object.hasOwn(reviewColors, color) ? color : 'neutral');
}
function applyReviewColor(element, color) {
  element.className = `badge ${validReviewHex(color) ? 'custom-color' : Object.hasOwn(reviewColors, color) ? color : 'neutral'}`;
  if (!validReviewHex(color)) { element.style.removeProperty('background-color'); element.style.removeProperty('color'); element.style.removeProperty('--status-color'); return; }
  element.style.setProperty('--status-color', color);
  if (document.documentElement.dataset.design) {
    element.style.backgroundColor = 'color-mix(in srgb, var(--status-color) 14%, var(--surface))';
    element.style.color = 'color-mix(in srgb, var(--status-color) 40%, var(--ink))';
    return;
  }
  const linear = [1, 3, 5].map(offset => {
    const value = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  element.style.backgroundColor = color;
  element.style.color = luminance > 0.179 ? '#000000' : '#ffffff';
}
function applyReviewColors(root = document) {
  root.querySelectorAll('[data-status-color]').forEach(element => applyReviewColor(element, element.dataset.statusColor));
}
let reviewSettings = { items: [], menus: [] };
function rememberReviewSettings(value) {
  const items = Array.isArray(value) ? value : value?.items;
  if (Array.isArray(items)) reviewSettings.items = items;
  if (Array.isArray(value?.menus)) reviewSettings.menus = value.menus;
  return reviewSettings;
}
async function refreshReviewSettings(read = api) { return rememberReviewSettings(await read('/api/settings/statuses')); }
function reviewDefinition(code) { return reviewSettings.items.find(item => item.code === code); }
function reviewChoices(menu, current) {
  const options = reviewSettings.items.filter(item => item.active === true && !item.automatic && !item.readOnly && item.menus?.includes(menu));
  if (current?.status && !options.some(item => item.code === current.status)) options.push({ ...(reviewDefinition(current.status) || {}), code: current.status, label: current.label || reviewLabel(current.status, menu), preserved: true });
  return options;
}
function reviewChoiceValid(menu, code, current) { return typeof code === 'string' && (code === current?.status || reviewChoices(menu).some(item => item.code === code)); }
function reviewOptionsMarkup(menu, current) {
  return `${current?.status ? '' : '<option value="" selected>Escolha o status</option>'}${reviewChoices(menu, current).map(item => `<option value="${escape(item.code)}" ${current?.status === item.code ? 'selected' : ''}>${escape(item.label || item.code)}${item.preserved ? ' (status atual preservado)' : ''}</option>`).join('')}`;
}
const reimbursementLabels = { identified: 'Com ressarcimento', unidentified: 'Sem ressarcimento identificado', safe_t: 'SAFE-T', easy_ship: 'Easy Ship' };
const statusLabels = { RELEASED: 'Liberado', DEFERRED: 'Diferido', DEFERRED_RELEASED: 'Diferido liberado', IN_TRANSIT: 'Em trânsito', DELIVERED: 'Entregue', PICKED_UP: 'Coleta realizada', RETURNING_TO_SELLER: 'Devolvendo ao vendedor', RETURNED_TO_SELLER: 'Devolvido ao vendedor', UNDELIVERABLE: 'Não entregue', PENDING: 'Pendente', SHIPPED: 'Enviado', CANCELED: 'Cancelado', CANCELLED: 'Cancelado', UNSHIPPED: 'Não enviado', PARTIALLY_SHIPPED: 'Enviado parcialmente' };
const componentLabels = { Expenses: 'Despesas', Base: 'Base', AmazonForAllFee: 'Tarifa Amazon For All', Sales: 'Vendas', ProductCharges: 'Cobranças do produto', Principal: 'Valor do produto', Tax: 'Imposto', Shipping: 'Frete', ShippingTax: 'Imposto sobre frete', GiftWrap: 'Embalagem para presente', AmazonFees: 'Taxas Amazon', StorageBillingFee: 'Tarifa de armazenamento', AdvertisingFee: 'Publicidade', Commission: 'Comissão', ShippingChargeback: 'Desconto de frete', FBAFees: 'Taxas FBA', FBAPerUnitFulfillmentFee: 'Tarifa logística FBA', RefundCommission: 'Comissão de reembolso', Promotions: 'Promoções', PromotionalRebates: 'Descontos promocionais', Other: 'Outros', Total: 'Total', SAFETReimbursement: 'Restituição SAFE-T', ProductTax: 'Imposto do produto', MarketplaceFacilitatorTax: 'Impostos do marketplace', ShippingHB: 'Frete' };

async function api(path, options = {}) {
  const response = await fetchReadWithRetry(path, { credentials: 'same-origin', ...options });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      if (location.protocol === 'https:') {
        if (response.status === 401) location.assign('/oauth2/sign_in');
        throw Object.assign(new Error('Acesso não autorizado. Entre novamente com a conta autorizada.'), { status: response.status });
      }
      throw Object.assign(new Error('A sessão local expirou. Abra novamente o endereço fornecido ao iniciar o sistema.'), { status: response.status });
    }
    if (path.startsWith('/api/refund-management') || path === '/api/returns/manage') {
      const result = await response.json().catch(() => ({}));
      const code = typeof result.error?.code === 'string' ? result.error.code : 'REFUND_MANAGEMENT_ERROR';
      const message = typeof result.error?.message === 'string' ? result.error.message : 'Não foi possível atualizar o acompanhamento. Recarregue os dados e tente novamente.';
      throw Object.assign(new Error(message), { code, status: response.status });
    }
    if (response.status === 409 && ['/api/reviews', '/api/reviews/bulk', '/api/local-reviews', '/api/sales-alerts'].includes(path)) throw Object.assign(new Error('Este acompanhamento foi alterado em outra sessão. Atualize o painel antes de salvar novamente.'), { code: 'REVIEW_CONFLICT' });
    if (response.status === 409 && path === '/api/settings/statuses') {
      const result = await response.json().catch(() => ({}));
      const duplicate = result.error?.code === 'DUPLICATE_STATUS';
      throw Object.assign(new Error(duplicate ? 'Já existe um status com esse nome. Escolha outro nome.' : 'Este status foi alterado em outra sessão. Recarregue antes de salvar.'), { code: duplicate ? 'DUPLICATE_STATUS' : 'STATUS_CONFLICT' });
    }
    if (response.status === 400 && path === '/api/settings/statuses') throw Object.assign(new Error('Confira o nome, a cor e os menus selecionados.'), { code: 'INVALID_STATUS' });
    if (response.status === 404 && path === '/api/reviews/bulk') throw Object.assign(new Error('Um dos casos não está mais disponível.'), { code: 'BULK_NOT_FOUND' });
    throw new Error('Não foi possível carregar os dados. Tente recarregar esta página.');
  }
  if (path === '/api/sales-alerts' && (options.method || 'GET').toUpperCase() !== 'GET') invalidateSalesAlertCount();
  return response.json();
}
function params(extra = {}) { const p = new URLSearchParams(); Object.entries({ storeId: state.storeId, from: state.from, to: state.to, ...extra }).forEach(([key, value]) => { if (value !== '' && value !== null && value !== undefined) p.set(key, value); }); return p; }
