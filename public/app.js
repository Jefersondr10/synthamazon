'use strict';
// Inicialização do painel: menu móvel, diálogos, seletor de lojas e init().
// Carregado por último (ver index.html); depende de public/app/*.js.
const refundManagementHelpers = { escape, icon, money, date, number, colorBadge, orderDisplayStatusMarkup, returnedOrderMetadata, orderTrackingMarkup, applyReviewColors, copyOrderNumber, openOrder, openFinancialCase, openRelatedReturns, openCustomerReturnGroup, openReturnedToSeller, showMessage, storeName, prepareTables, refundFormSteps };
const mobileNavigationQuery = window.matchMedia('(max-width: 720px)');
function setMobileMenuOpen(open, restoreFocus = false) {
  open = Boolean(open && mobileNavigationQuery.matches);
  $('.app-header').classList.toggle('mobile-menu-open', open);
  const toggle = $('#mobile-menu-toggle');
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
  toggle.innerHTML = icon(open ? 'close' : 'menu');
  if (restoreFocus) toggle.focus({ preventScroll: true });
}
$('#mobile-menu-toggle').addEventListener('click', () => {
  closeFilterMenus();
  setMobileMenuOpen($('#mobile-menu-toggle').getAttribute('aria-expanded') !== 'true');
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $('.app-header').classList.contains('mobile-menu-open')) {
    event.preventDefault(); setMobileMenuOpen(false, true);
  }
});
document.addEventListener('click', event => {
  const path = event.composedPath();
  if (!path.includes($('#primary-navigation')) && !path.includes($('#mobile-menu-toggle'))) setMobileMenuOpen(false);
});
document.addEventListener('focusin', event => {
  if (!event.target.closest('#primary-navigation, #mobile-menu-toggle')) setMobileMenuOpen(false);
});
mobileNavigationQuery.addEventListener('change', () => {
  const restoreFocus = mobileNavigationQuery.matches && $('#primary-navigation').contains(document.activeElement);
  setMobileMenuOpen(false, restoreFocus);
});
document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
window.addEventListener('hashchange', () => { const requested = location.hash.slice(1), view = canonicalView(requested); if (state.bootstrap && Object.hasOwn(titles, view) && (view !== state.view || requested !== view)) setView(view); });
$('.brand').addEventListener('click', event => { event.preventDefault(); setView('dashboard'); });
$('#close-fba-stock').addEventListener('click', () => $('#fba-stock-dialog').close());
$('#fba-stock-dialog').addEventListener('close', () => { fbaStockRequest++; });
$('#close-composition').addEventListener('click', () => $('#composition-dialog').close());
$('#composition-dialog').addEventListener('close', () => { compositionRequest++; compositionSelection = null; });
$('#composition-dialog').addEventListener('click', event => { if (event.target === $('#composition-dialog')) { const box = event.target.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) event.target.close(); } });
$('#close-dialog').addEventListener('click', () => $('#order-dialog').close());
$('#order-dialog').addEventListener('close', () => { orderDetailRequest++; });
$('#close-financial-case').addEventListener('click', () => $('#financial-case-dialog').close());
$('#close-bulk-review').addEventListener('click', () => { if (!bulkReviewSaving) $('#bulk-review-dialog').close(); });
$('#bulk-review-dialog').addEventListener('cancel', event => { if (bulkReviewSaving) event.preventDefault(); });
$('#close-customer-return').addEventListener('click', () => $('#customer-return-dialog').close());
$('#close-safe-t').addEventListener('click', () => $('#safe-t-dialog').close());
$('#customer-return-dialog').addEventListener('close', () => { customerReturnRequest++; });
$('#close-local-review').addEventListener('click', () => $('#local-review-dialog').close());
$('#local-review-dialog').addEventListener('close', () => { localReviewRequest++; localReviewSelection = null; });
$('#financial-case-dialog').addEventListener('close', () => { financialCaseRequest++; financialCaseSelection = null; });
$('#financial-case-dialog').addEventListener('click', event => { if (event.target === $('#financial-case-dialog')) { const box = event.target.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) event.target.close(); } });
$('#order-dialog').addEventListener('click', event => { if (event.target === $('#order-dialog')) { const box = event.target.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) event.target.close(); } });
function storeInitials(label, storeId) {
  const words = label.trim().split(/\s+/);
  return isMultipleStores(storeId) ? 'BR' : words[0]?.length === 2 ? words[0].toUpperCase() : words.slice(0, 2).map(word => word[0]).join('').toUpperCase();
}
function storeSelectionLabel(selection = state.storeId) {
  return selection === 'all' ? 'Todas as lojas' : (parseStoreSelection(selection) || []).map(storeName).join(' + ');
}
let storeDraft = new Set();
function renderStoreDraft(focusId) {
  const stores = state.bootstrap?.stores || [], allSelected = storeDraft.size === stores.length;
  const option = (id, label, selected, all = false) => `<button type="button" class="store-option${all ? ' store-option-all' : ''}" role="checkbox" tabindex="0" aria-checked="${selected}" aria-label="${escape(label)}" data-store-value="${escape(id)}" data-store-label="${escape(label)}"><span class="store-option-mark" aria-hidden="true">${all ? icon('dashboard') : escape(storeInitials(label,id))}</span><span class="store-option-text"><strong>${escape(label)}</strong><small>${all ? 'Visão consolidada' : 'Amazon Brasil'}</small></span><span class="store-option-check" aria-hidden="true">${icon('check')}</span></button>`;
  $('#store-options').innerHTML = stores.map(store => option(store.storeId, store.name || store.displayName || store.storeId, storeDraft.has(store.storeId))).join('') + (stores.length > 1 ? option('all','Todas as lojas',allSelected,true) : '');
  $('#store-selection-count').textContent = storeDraft.size ? counted(storeDraft.size, 'loja selecionada', 'lojas selecionadas') : 'Selecione pelo menos uma loja';
  $('#apply-stores').disabled = storeDraft.size === 0;
  if (focusId) [...$('#store-options').children].find(button => button.dataset.storeValue === focusId)?.focus({preventScroll:true});
}
function updateStoreIdentity() {
  const label = storeSelectionLabel(), ids = parseStoreSelection(state.storeId);
  const compact = ids?.length > 1 ? `${ids.length} lojas selecionadas` : label;
  $('#header-store-name').textContent = label;
  $('#header-store-name').title = label;
  const avatar = document.querySelector('.avatar');
  if (avatar) { avatar.textContent = storeInitials(label,state.storeId); avatar.setAttribute('aria-label',label); }
  const trigger = $('#store-trigger');
  trigger.disabled = !state.bootstrap?.stores?.length;
  trigger.setAttribute('aria-label', `Selecionar lojas: ${label}`); trigger.title = label;
  trigger.innerHTML = `<span class="store-trigger-icon">${icon('store')}</span><span class="store-trigger-label">${escape(compact)}</span>${icon('chevron')}`;
  // Keep the legacy hidden select consistent for navigation to an individual order.
  $('#store').innerHTML = (state.bootstrap?.stores || []).map(store => `<option value="${escape(store.storeId)}">${escape(store.name || store.displayName || store.storeId)}</option>`).join('') + `<option value="all">Todas as lojas</option>` + (ids?.length > 1 ? `<option value="${escape(state.storeId)}">${escape(compact)}</option>` : '');
  $('#store').value = state.storeId;
}
function openStoreMenu(last = false) {
  closeFilterMenus();
  const stores = state.bootstrap?.stores || [];
  if (!stores.length) return;
  storeDraft = new Set(parseStoreSelection(state.storeId) || stores.map(store => store.storeId));
  renderStoreDraft();
  $('#store-menu').hidden = false; $('#store-trigger').setAttribute('aria-expanded','true');
  const options = [...$('#store-options').children];
  (last ? options.at(-1) : options.find(option => option.getAttribute('aria-checked') === 'true') || options[0])?.focus({preventScroll:true});
}
function applyStoreSelection(selection) {
  const checked = restoreStoreSelection(selection,(state.bootstrap?.stores || []).map(store => store.storeId));
  if (!checked) return;
  closeFilterMenus();
  if (checked !== state.storeId) {
    state.storeId = checked; state.page = 0; salesAlertsState.offset = 0;
    try { localStorage.setItem('synthamazon-store',state.storeId); } catch {}
    updateStoreIdentity(); updateSync(); loadView();
  }
  $('#store-trigger').focus({preventScroll:true});
}
$('#store-trigger').addEventListener('click', () => $('#store-menu').hidden ? openStoreMenu() : closeFilterMenus());
$('#store-trigger').addEventListener('keydown', event => {
  if (['ArrowDown','ArrowUp'].includes(event.key)) { event.preventDefault(); openStoreMenu(event.key === 'ArrowUp'); }
});
$('#store-options').addEventListener('click', event => {
  const option = event.target.closest('[data-store-value]'); if (!option) return;
  event.stopPropagation();
  const id = option.dataset.storeValue, stores = state.bootstrap.stores.map(store => store.storeId);
  if (id === 'all') storeDraft = new Set(storeDraft.size === stores.length ? [] : stores);
  else if (storeDraft.has(id)) storeDraft.delete(id); else storeDraft.add(id);
  renderStoreDraft(id);
});
$('#apply-stores').addEventListener('click', () => {
  if (storeDraft.size) applyStoreSelection([...storeDraft].sort().join(','));
});
$('#store-menu').addEventListener('keydown', event => {
  const options = [...$('#store-options').children], index = options.indexOf(document.activeElement);
  if (event.key === 'Escape') {
    event.preventDefault(); event.stopPropagation(); closeFilterMenus(); $('#store-trigger').focus({preventScroll:true});
  } else if (index >= 0 && ['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
    options[next]?.focus({preventScroll:true});
  } else if (index >= 0 && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && event.key !== ' ') {
    const candidates = [...options.slice(index + 1),...options.slice(0,index + 1)];
    candidates.find(option => option.dataset.storeLabel.toLocaleLowerCase('pt-BR').startsWith(event.key.toLocaleLowerCase('pt-BR')))?.focus({preventScroll:true});
  }
});
$('.store-picker').addEventListener('focusout', event => {
  // A draft render temporarily removes the focused button; explicit focus is restored above.
  if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) closeFilterMenus();
});
function refreshStoreSelector() {
  const stores = state.bootstrap?.stores || [], allowed = stores.map(store => store.storeId);
  let saved = ''; try { saved = localStorage.getItem('synthamazon-store') || ''; } catch {}
  state.storeId = restoreStoreSelection(state.storeId,allowed) || restoreStoreSelection(saved,allowed) || (allowed.includes('origem-comercio') ? 'origem-comercio' : allowed[0] || '');
  updateStoreIdentity();
}
$('#store').addEventListener('change', event => applyStoreSelection(event.target.value));

$('#apply-period').addEventListener('click', applyPeriod);
document.querySelectorAll('[data-period]').forEach(button => button.addEventListener('click', () => setPeriodPreset(button.dataset.period)));
$('#reload').addEventListener('click', async () => {
  const button = $('#reload'); button.disabled = true;
  try { const result = await api('/api/reload', { method: 'POST', headers: { 'x-csrf-token': state.csrf } }); if (result.bootstrap) { state.bootstrap = result.bootstrap; rememberReviewSettings(state.bootstrap.reviewStatuses); state.csrf = result.bootstrap.meta?.csrfToken || state.csrf; refreshStoreSelector(); } updateSync(); await loadView(); showMessage(result.ok === false ? 'Algumas coletas locais não puderam ser importadas. Os dados disponíveis continuam visíveis; a base permanece incompleta.' : state.bootstrap.meta?.accountEmail ? 'Painel atualizado com os dados já importados.' : 'Os arquivos locais foram reimportados. Esta ação não faz uma nova consulta à Amazon.', result.ok === false ? 'warning' : ''); }
  catch (error) { showMessage(error.message, 'error'); }
  finally { button.disabled = false; }
});
async function init() {
  try {
    ({parseStoreSelection,isMultipleStores,matchesStoreSelection,restoreStoreSelection,selectedCollectionTimes} = await storeSelectionReady);
    layout = await layoutReady;
    selectMenus = await selectMenusReady;
    selectMenus.observeSelectMenus(document.body, {
      beforeChange: (select, trigger) => { if (select.closest('.table-filters')) pendingFilterFocus = trigger.id; },
      colorForOption: (select, option) => {
        if (!option) return null;
        if (['DBA','FBA','MFN'].includes(option.value)) return {DBA:'#397fc4',FBA:'#259177',MFN:'#9163bf'}[option.value];
        if (select.name === 'status' || /status|review/.test(select.id || select.dataset.rmFilter || '')) {
          const color = reviewDefinition(option.value)?.color;
          return reviewColorHex[color] || color;
        }
        return null;
      },
    });
    ({ loadAllRecords, loadRecordPage, loadInventoryRecords, fetchReadWithRetry, createReadScope, inventoryQuantities } = await listDataReady);
    state.pageSize = 10;
    state.bootstrap = await api('/api/bootstrap'); rememberReviewSettings(state.bootstrap.reviewStatuses); state.csrf = state.bootstrap.meta?.csrfToken || '';
    if (state.bootstrap.meta?.accountEmail) {
      $('#account-logout').hidden = false;
      $('#mobile-account-logout').hidden = false;
      $('#account-logout').title = `Sair de ${state.bootstrap.meta.accountEmail}`;
    }
    refreshStoreSelector();
    updateSync();
    const initialView = canonicalView(location.hash.slice(1));
    setView(Object.hasOwn(titles, initialView) ? initialView : 'dashboard');
  } catch (error) { showMessage(error.message, 'error'); $('#last-sync').textContent = 'Não foi possível concluir a conexão'; $('#content').innerHTML = empty('Não foi possível abrir a operação', location.protocol === 'https:' ? 'Atualize a página para tentar novamente.' : 'Abra o endereço de acesso local fornecido ao iniciar o sistema.'); $('#content').setAttribute('aria-busy', 'false'); }
}
setInterval(() => {
  if (state.bootstrap && state.view === 'returns' && document.visibilityState === 'visible' && !$('#order-dialog').open && !$('#local-review-dialog').open && !document.querySelector('dialog[open], [data-return-select]:checked') && !$('#content').contains(document.activeElement) && $('#content').getAttribute('aria-busy') !== 'true') loadView(false, { preserveContent: true }).catch(() => {});
}, 60000);
init();
