'use strict';
// Eventos do conteúdo da tela e paginação das listas.
// Scripts clássicos carregados em ordem por index.html; compartilham o escopo global.
function bindContent() {
  if(state.view==='sales-alerts'&&salesAlertsModule) {
    salesAlertsCleanup?.();
    salesAlertsCleanup=salesAlertsModule.bindSalesAlerts($('#content'),state.data,salesAlertsState,{refresh:()=>loadView(false,{preserveContent:true}),api,csrf:state.csrf,isCurrent:(()=>{const storeId=state.storeId,version=state.version;return()=>state.view==='sales-alerts'&&state.storeId===storeId&&state.version===version;})(),message:showMessage,updateCount:updateSalesAlertCount});
    return;
  }
  if(state.view==='product-panel'&&productPanelModule){productPanelCleanup?.();productPanelCleanup=productPanelModule.bindProductPanel($('#content'),productPanelData,productPanelState,{change:updateProductPanel,redraw:renderProductPanel});return;}
  if (state.view === 'product-sales' && productSalesModule) { productSalesCleanup?.(); productSalesCleanup=productSalesModule.bindProductSales($('#content'),productSalesData,productSalesState,renderProductSales,changeProductSalesChannels,changeProductSalesDates); return; }
  prepareTables($('#content'));
  if (state.view === 'dashboard') layout.tabbedSections($('#content'), node => node.matches('.current-balances') || node.getAttribute('aria-label') === 'Resultado do período' ? 'Resumo' : 'Detalhamento financeiro', { remember: true, label: 'Seções da visão geral' });
  if (state.view === 'settings') {
    layout.tabbedSections($('#content'), node => node.id === 'product-links-settings' ? 'Vinculação de produtos' : node.id === 'status-editor' ? 'Cadastrar / editar status' : 'Status cadastrados', { remember:true, label: 'Seções das configurações' });
    productLinksSettingsCleanup?.();
    const workspace = $('[data-sku-workspace]');
    if (workspace && productLinksSettingsModule) {
      const storeId = state.storeId, version = state.version;
      productLinksSettingsCleanup = productLinksSettingsModule.mountProductLinksSettings(workspace, productLinksListState, {api,csrf:state.csrf,storeId,isCurrent:()=>state.view==='settings'&&state.storeId===storeId&&state.version===version});
    }
    const list = $('#content table')?.closest('.panel');
    if (list) layout.paginateNodes(list, 'tbody tr', 6);
  }
  $('#content').querySelector('[data-open-fba-stock]')?.addEventListener('click', openFbaStock);
  $('#content').querySelectorAll('[data-composition-bucket]').forEach(button => button.addEventListener('click', () => openComposition(button)));
  if (state.view === 'refund-management') {
    refundManagementCleanup = refundManagementModule.bindRefundManagement($('#content'), {
      state: refundManagementState, data: state.data, storeId: state.storeId, api, csrf: state.csrf,
      reload: loadView, afterSave: savedViewRefresh(), refreshSource: () => $('#reload').click(), helpers: refundManagementHelpers,
    });
    return;
  }
  applyReviewColors($('#content'));
  if (state.view === 'returns') returnedManagementModule.bindReturnedManagement($('#content'), { data: state.data, state, reload: loadView, afterSave: savedViewRefresh(), api, csrf: state.csrf, helpers: { applyReviewColors, showMessage } });
  enhanceFilters();
  bindClearFilters();
  bindRefundSelection();
  bindSafeTButtons($('#content'));
  if (state.view === 'settings') bindSettings();
  bindLocalReviewButtons($('#content'));
  $('#content').querySelectorAll('[data-customer-return]').forEach(button => button.addEventListener('click', () => openCustomerReturn(button.dataset.store, button.dataset.customerReturn)));
  $('#content').querySelectorAll('[data-financial-all]').forEach(button => button.addEventListener('click', () => setPeriodPreset('all')));
  $('#content').querySelectorAll('[data-financial-case]').forEach(button => button.addEventListener('click', () => openFinancialCase(button.dataset.caseKind, button.dataset.store, button.dataset.financialCase)));
  bindFinancialCaseOrders($('#content'));
  $('#content').querySelectorAll('[data-copy-order]').forEach(button => button.addEventListener('click', () => copyOrderNumber(button)));
  document.querySelectorAll('[data-go]').forEach(button => button.addEventListener('click', () => setView(button.dataset.go, { preservePeriod: true })));
  document.querySelectorAll('[data-order]').forEach(button => button.addEventListener('click', () => openOrder(button.dataset.store, button.dataset.order)));
  $('#content').querySelectorAll('[data-order-row]').forEach(row => {
    const open = () => openOrder(row.dataset.store, row.dataset.orderRow);
    row.addEventListener('click', event => {
      if (event.target.closest('button, a, input, select, textarea, summary') || window.getSelection()?.toString()) return;
      open();
    });
    row.addEventListener('keydown', event => {
      if (event.target === row && ['Enter', ' '].includes(event.key)) { event.preventDefault(); open(); }
    });
  });
  $('#mode-filter')?.addEventListener('change', event => { state.mode = event.target.value; state.page = 0; loadView(); });
  $('#order-net-filter')?.addEventListener('change', event => { state.orderNet = event.target.value; state.page = 0; loadView(); });
  $('#order-status-filter')?.addEventListener('change', event => {
    state.orderStatus = selectedFilterCsv(event.target);
    for (const option of event.target.options) if (option.value !== 'all') state.orderStatusLabels[option.value.toLowerCase()] = option.dataset.label || option.value;
    state.orderStatusLabel = [...event.target.selectedOptions].filter(option => option.value !== 'all').map(option => option.dataset.label || option.value).join(', ');
    state.page = 0; loadView();
  });
  $('#return-status-filter')?.addEventListener('change', event => { state.returnStatus = event.target.value; state.page = 0; loadView(); });
  $('#case-status-filter')?.addEventListener('change', event => { state.caseStatus = event.target.value; state.caseStatusLabel = event.target.selectedOptions[0]?.dataset.label || ''; state.page = 0; loadView(); });
  $('#local-review-filter')?.addEventListener('change', event => { state.reviewStatus = event.target.value; state.reviewStatusLabel = event.target.selectedOptions[0]?.dataset.label || ''; state.page = 0; loadView(); });
  $('#case-type-filter')?.addEventListener('change', event => { state.caseType = event.target.value; state.caseTypeLabel = event.target.selectedOptions[0]?.dataset.label || ''; state.page = 0; loadView(); });
  $('#content').querySelectorAll('[data-reimbursement-choice]').forEach(button => button.addEventListener('click', () => {
    const code = button.dataset.reimbursementChoice, selected = new Set(filterCodes(state.caseReimbursement));
    if (code === 'all') selected.clear();
    else if (reimbursementChoices.some(([value]) => value === code)) { if (selected.has(code)) selected.delete(code); else selected.add(code); }
    else return;
    const value = reimbursementChoices.map(([choice]) => choice).filter(choice => selected.has(choice)).join(',') || 'all';
    if (value === state.caseReimbursement) return;
    clearTimeout(searchTimer); state.caseReimbursement = value; state.page = 0;
    pendingFilterFocus = button.id; loadView();
  }));
  $('#content').querySelectorAll('[data-safe-t-category]').forEach(button => button.addEventListener('click', () => {
    const code = button.dataset.safeTCategory, selected = new Set(filterCodes(state.safeTStatus));
    const choices = safeTCategoryOptions(state.data);
    for (const item of choices) state.safeTStatusLabels[item.code] = item.label || item.code;
    if (code === 'all') selected.clear();
    else if (choices.some(item => item.code === code)) { if (selected.has(code)) selected.delete(code); else selected.add(code); }
    else return;
    const value = choices.map(item => item.code).filter(item => selected.has(item)).join(',') || 'all';
    if (value === state.safeTStatus) return;
    clearTimeout(searchTimer); state.safeTStatus = value; state.page = 0;
    pendingFilterFocus = button.id; loadView();
  }));
  $('#customer-refund-filter')?.addEventListener('change', event => { state.customerRefund = event.target.value; state.page = 0; loadView(); });
  $('#stock-filter')?.addEventListener('change', event => { state.stock = event.target.value; state.page = 0; renderInventory(); });
  $('#download-inventory-report')?.addEventListener('click', downloadInventoryReport);
  if (state.view === 'inventory' && inventoryPlanning) inventoryPlanning.bindInventoryPlanning(document, inventoryPreferences, () => { state.page = 0; renderInventory(); });
  document.querySelectorAll('[data-inventory-duration-sort]').forEach(button => button.addEventListener('click', () => {
    state.inventoryDurationSort = state.inventoryDurationSort === 'asc' ? 'desc' : 'asc'; state.page = 0; renderInventory();
    document.querySelector(`[data-inventory-duration-sort="${button.dataset.inventoryDurationSort}"]`)?.focus({preventScroll:true});
  }));
  $('#prev-page')?.addEventListener('click', () => changeListPage(-1));
  $('#next-page')?.addEventListener('click', () => changeListPage(1));
  $('#search')?.addEventListener('input', event => { state.query = event.target.value; state.page = 0; syncRefundSelectionScope(); clearTimeout(searchTimer); searchTimer = setTimeout(() => state.view === 'inventory' ? renderInventory(true) : loadView(true), 300); });
  if (pendingFilterFocus) { document.getElementById(pendingFilterFocus)?.focus({ preventScroll: true }); pendingFilterFocus = null; }
}
async function changeListPage(direction) {
  if ($('#content').getAttribute('aria-busy') === 'true') return;
  const previousPage = state.page;
  state.page = Math.max(0, previousPage + direction);
  if (state.view === 'inventory') { renderInventory(); return; }
  if (!['orders', 'returns'].includes(state.view)) { loadView(); return; }
  const buttons = ['prev-page', 'next-page'].map(id => ({ element: document.getElementById(id), disabled: document.getElementById(id)?.disabled }));
  buttons.forEach(({ element }) => { if (element) element.disabled = true; });
  const loading = document.createElement('span'); loading.className = 'page-loading'; loading.setAttribute('role', 'status'); loading.textContent = 'Atualizando pedidos…';
  $('#content .pagination')?.prepend(loading);
  const version = state.version + 1;
  try {
    await loadView(false, { preserveContent: true });
    if (state.version === version) document.getElementById(direction > 0 ? 'next-page' : 'prev-page')?.focus({ preventScroll: true });
  } catch (error) {
    if (state.version === version) { state.page = previousPage; showMessage(error.message, 'error'); }
  } finally {
    loading.remove();
    // Only restore the original controls if this request still owns the view.
    if (state.version === version) buttons.forEach(({ element, disabled }) => { if (element?.isConnected) element.disabled = disabled; });
  }
}
