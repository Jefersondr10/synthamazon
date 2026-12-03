'use strict';
// Troca de tela, menus de filtro e cópia do número do pedido.
// Scripts clássicos carregados em ordem por index.html; compartilham o escopo global.
function setView(view, { preservePeriod = false, query = '' } = {}) {
  view = canonicalView(view);
  if (!titles[view]) return;
  const fromMobileMenu = $('#primary-navigation').contains(document.activeElement) && mobileNavigationQuery.matches;
  setMobileMenuOpen(false);
  if (fromMobileMenu) $('#main').focus({ preventScroll: true });
  clearTimeout(searchTimer);
  refundManagementCleanup?.(); refundManagementCleanup = null;
  if (view === 'refund-management' && refundManagementModule) { refundManagementState = refundManagementModule.createRefundManagementState(); refundManagementState.query = query; if (query) refundManagementState.workflow = 'all'; }
  state.view = view; state.returnWorkflow = query ? 'all' : 'active'; state.query = query; state.safeTStatus = 'all'; state.safeTStatusLabels = {}; state.page = 0; state.mode = 'all'; state.orderNet = 'all'; state.orderStatus = 'all'; state.orderStatusLabel = ''; state.orderStatusLabels = {}; state.stock = 'all'; state.returnStatus = 'all'; state.customerRefund = 'all'; state.caseStatus = 'all'; state.caseStatusLabel = ''; state.reviewStatus = 'all'; state.reviewStatusLabel = ''; state.caseType = 'all'; state.caseTypeLabel = ''; state.caseReimbursement = 'all'; state.refundBulkMode = false;
  state.returnCard = 'all';
  if (!preservePeriod && !['refunds', 'refund-management', 'charges', 'customer-returns'].includes(view)) setPeriodPreset('today', false);
  history.replaceState(null, '', `#${view}`);
  document.body.dataset.view = view;
  $('#page-context').textContent = ({ dashboard: 'PAINEL DA OPERAÇÃO', orders: 'CONSULTA DE PEDIDOS', 'product-panel': 'VENDAS E DEVOLUÇÕES', 'product-sales': 'DESEMPENHO POR CANAL', charges: 'CONFERÊNCIA FINANCEIRA', 'customer-returns': 'ACOMPANHAMENTO', returns: 'LOGÍSTICA REVERSA', inventory: 'POSIÇÃO DE ESTOQUE', settings: 'SEU ESPAÇO DE TRABALHO' })[view] || 'ACOMPANHAMENTO';
  document.querySelectorAll('[data-view]').forEach(button => { button.classList.toggle('active', button.dataset.view === view); button.setAttribute('aria-current', button.dataset.view === view ? 'page' : 'false'); });
  $('#page-title').textContent = titles[view]; $('#breadcrumb-current').textContent = titles[view];
  $('#period-bar').hidden = ['sales-alerts', 'product-panel', 'inventory', 'product-sales', 'returns', 'settings', 'refunds', 'refund-management', 'charges', 'customer-returns'].includes(view);
  $('.page-heading').hidden = view === 'refund-management';
  document.querySelectorAll('[data-history-period]').forEach(button => { button.hidden = !['orders', 'refunds', 'charges', 'customer-returns', 'safe-t'].includes(view); });
  document.title = `${titles[view]} · SynthAmazon`;
  loadView();
}
let searchTimer, copyTimer, pendingFilterFocus;
function closeFilterMenus() {
  document.querySelectorAll('.filter-menu').forEach(menu => { menu.dispatchEvent(new Event('filter-menu-close')); menu.hidden = true; });
  document.querySelectorAll('.filter-trigger').forEach(button => button.setAttribute('aria-expanded', 'false'));
}
document.addEventListener('click', event => { if (!event.target.closest('.filter-select')) closeFilterMenus(); });
function enhanceMultiFilter(select) {
  const label = select.getAttribute('aria-label') || 'Filtrar';
  const choices = [...select.options], specific = choices.filter(option => option.value !== 'all');
  const applied = () => new Set(specific.filter(option => option.selected).map(option => option.value));
  let draft = applied();
  const selected = specific.filter(option => option.selected);
  const selectedLabel = selected.length > 1 ? `${number(selected.length)} selecionados` : selected[0]?.dataset.label || 'Todos';
  const host = document.createElement('div'); host.className = 'filter-select filter-multiple';
  const trigger = document.createElement('button'); trigger.type = 'button'; trigger.className = 'filter-trigger';
  trigger.id = `${select.id}-trigger`; trigger.setAttribute('aria-haspopup', 'dialog'); trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', `${select.id}-menu`); trigger.setAttribute('aria-label', `${label}: ${selectedLabel}`);
  trigger.innerHTML = `<span><small class="filter-trigger-label">${escape(label)}</small><span class="filter-selected-value">${escape(selectedLabel)}</span></span>${icon('chevron')}`;
  const menu = document.createElement('div'); menu.className = 'filter-menu filter-multiple-menu'; menu.id = `${select.id}-menu`; menu.hidden = true;
  menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-label', label); menu.setAttribute('aria-describedby', `${select.id}-hint`);
  const hint = document.createElement('p'); hint.className = 'filter-multiple-hint'; hint.id = `${select.id}-hint`;
  hint.textContent = 'Escolha uma ou mais opções. Todos remove as restrições.';
  const list = document.createElement('div'); list.className = 'filter-multiple-options';
  const checkboxes = [];
  const renderDraft = () => {
    for (const entry of checkboxes) {
      entry.input.checked = entry.value === 'all' ? draft.size === 0 : draft.has(entry.value);
      entry.row.classList.toggle('selected', entry.input.checked);
    }
  };
  for (const option of choices) {
    const row = document.createElement('label'); row.className = 'filter-option filter-checkbox-option';
    const input = document.createElement('input'); input.type = 'checkbox'; input.value = option.value;
    const optionLabel = option.dataset.label || option.textContent;
    const count = option.dataset.label ? option.textContent.match(/\(([\d.,]+)\)$/)?.[1] : null;
    input.setAttribute('aria-label', `${optionLabel}${count !== null ? `, ${count} ${select.dataset.countUnit || 'casos'}` : ''}`);
    const text = document.createElement('span'); text.className = 'filter-option-label'; text.textContent = optionLabel;
    row.append(input, text);
    if (count !== null) { const pill = document.createElement('span'); pill.className = 'filter-option-count'; pill.textContent = count; row.append(pill); }
    input.addEventListener('change', () => {
      if (option.value === 'all') draft.clear();
      else if (input.checked) draft.add(option.value);
      else draft.delete(option.value);
      renderDraft();
    });
    checkboxes.push({ input, row, value: option.value }); list.append(row);
  }
  const actions = document.createElement('div'); actions.className = 'filter-multiple-actions';
  const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'button compact'; cancel.textContent = 'Cancelar';
  const apply = document.createElement('button'); apply.type = 'button'; apply.className = 'button compact primary'; apply.textContent = 'Aplicar';
  actions.append(cancel, apply); menu.append(hint, list, actions);
  menu.addEventListener('filter-menu-close', () => { draft = applied(); renderDraft(); });
  const dismiss = () => { closeFilterMenus(); trigger.focus({ preventScroll: true }); };
  cancel.addEventListener('click', dismiss);
  apply.addEventListener('click', () => {
    const before = selectedFilterCsv(select);
    for (const option of choices) option.selected = option.value === 'all' ? draft.size === 0 : draft.has(option.value);
    const changed = before !== selectedFilterCsv(select);
    dismiss();
    if (changed) { pendingFilterFocus = trigger.id; select.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  const open = (last = false) => {
    closeFilterMenus(); draft = applied(); renderDraft(); menu.hidden = false; trigger.setAttribute('aria-expanded', 'true');
    const target = last ? checkboxes.at(-1)?.input : checkboxes.find(entry => entry.input.checked)?.input || checkboxes[0]?.input;
    target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: 'nearest' });
  };
  trigger.addEventListener('click', () => menu.hidden ? open() : dismiss());
  trigger.addEventListener('keydown', event => {
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); open(event.key === 'ArrowUp'); }
    else if (event.key === 'Escape' && !menu.hidden) { event.preventDefault(); dismiss(); }
  });
  menu.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(); } });
  host.addEventListener('focusout', event => { if (!menu.hidden && !host.contains(event.relatedTarget)) closeFilterMenus(); });
  const oldLabel = select.closest('label');
  if (oldLabel) oldLabel.replaceWith(host); else select.replaceWith(host);
  select.hidden = true; select.tabIndex = -1; select.setAttribute('aria-hidden', 'true');
  host.append(select, trigger, menu); renderDraft();
}
function enhanceFilters() {
  const search = $('#search');
  if (search && !search.closest('.search-field')) {
    const label = search.closest('label');
    label.classList.add('search-field');
    const fieldLabel = document.createElement('span'); fieldLabel.className = 'filter-field-label'; fieldLabel.textContent = 'Buscar';
    const wrap = document.createElement('span'); wrap.className = 'search-input-wrap';
    while (label.firstChild) wrap.append(label.firstChild);
    label.append(fieldLabel, wrap);
  }
  document.querySelectorAll('.table-filters select').forEach(select => {
    if (select.dataset.filterMultiple === 'true' && !select.hidden) enhanceMultiFilter(select);
  });
  selectMenus?.enhanceSelectMenus($('#content'));
}

let lastCopiedOrder = null, copyInteraction = 0;
function copiedOrderIdentity(element) {
  const card = element.closest('[data-order-card]');
  const orderId = element.closest('[data-copy-order]')?.dataset.copyOrder || card?.dataset.orderCard;
  const storeId = element.closest('[data-store]')?.dataset.store || card?.dataset.store || (!isMultipleStores(state.storeId) ? state.storeId : '');
  return orderId && storeId ? JSON.stringify([storeId, orderId]) : null;
}
function applyCopiedOrderHighlight(root = document) {
  root.querySelectorAll('[data-order-card]').forEach(card => {
    const active = lastCopiedOrder !== null && copiedOrderIdentity(card) === lastCopiedOrder;
    card.classList.toggle('order-last-copied', active);
    const label = card.querySelector('.copy-highlight-label');
    if (!active) label?.remove();
    else if (!label) {
      const host = card.querySelector('.rm-order-identity') || card.querySelector('.order-id-control')?.parentElement;
      if (host) { const marker = document.createElement('span'); marker.className = 'copy-highlight-label'; marker.textContent = 'Último copiado'; host.append(marker); }
    }
  });
}
function clearCopiedOrderOnOtherOrder(event) {
  if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
  if (event.target.closest('[data-copy-order]')) return;
  const identity = copiedOrderIdentity(event.target);
  if (!identity) return;
  copyInteraction++;
  if (lastCopiedOrder && identity !== lastCopiedOrder) { lastCopiedOrder = null; applyCopiedOrderHighlight(); }
}
document.addEventListener('click', clearCopiedOrderOnOtherOrder, true);
document.addEventListener('keydown', clearCopiedOrderOnOtherOrder, true);
async function writeOrderClipboard(orderId, button) {
  if (typeof orderId !== 'string' || !orderId) throw new Error('MISSING_ORDER_NUMBER');
  try { await navigator.clipboard.writeText(orderId); }
  catch {
    const input = document.createElement('textarea'); input.value = orderId; input.className = 'sr-only'; input.setAttribute('readonly', '');
    const previousFocus = document.activeElement;
    const container = button.closest('dialog[open]') || document.body;
    let copied;
    try {
      container.append(input); input.focus({ preventScroll: true }); input.select(); input.setSelectionRange(0, input.value.length);
      if (document.activeElement !== input || input.selectionStart !== 0 || input.selectionEnd !== input.value.length) throw new Error('COPY_SELECTION_FAILED');
      copied = document.execCommand('copy');
    } finally {
      input.remove();
      const focusTarget = previousFocus?.isConnected ? previousFocus : button;
      focusTarget.focus({ preventScroll: true });
    }
    if (!copied) throw new Error('COPY_FAILED');
  }
}
