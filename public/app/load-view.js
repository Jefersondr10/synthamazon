'use strict';
// Carregamento de cada tela e seleção de período.
// Scripts clássicos carregados em ordem por index.html; compartilham o escopo global.
function renderInventory(restoreSearch = false) { const position = $('#search')?.selectionStart; $('#content').innerHTML = inventoryMarkup(state.inventoryData); bindContent(); if (restoreSearch) { $('#search')?.focus(); try { $('#search')?.setSelectionRange(position, position); } catch {} } }
// Keep a completed save scoped to the screen on which it began. A late reply
// must never replace another store or a newer filter/navigation request.
function savedViewRefresh() {
  const view = state.view, storeId = state.storeId, version = state.version;
  return (options = {}) => state.view === view && state.storeId === storeId && state.version === version
    ? loadView(false, { preserveContent: true, refundFinalized: options.refundFinalized === true }) : Promise.resolve();
}
async function loadView(restoreSearch = false, { preserveContent = false, refundFinalized = false } = {}) {
  productPanelCleanup?.(); productPanelCleanup=null;
  productSalesCleanup?.(); productSalesCleanup=null;
  salesAlertsCleanup?.(); salesAlertsCleanup=null;
  productLinksSettingsCleanup?.(); productLinksSettingsCleanup=null;
  syncRefundSelectionScope();
  viewReadScope?.cancel();
  viewReadScope = createReadScope(api);
  const readApi = viewReadScope.api;
  const version = ++state.version, view = state.view;
  const managementSearch = view === 'refund-management' && document.activeElement?.matches('[data-rm-search]');
  const alertSearch = view === 'sales-alerts' && document.activeElement?.matches('[data-alert-search]');
  const alertPosition = alertSearch ? document.activeElement.selectionStart : null;
  const managementPosition = managementSearch ? document.activeElement.selectionStart : null;
  if (!preserveContent) { refundManagementCleanup?.(); refundManagementCleanup = null; }
  const position = restoreSearch ? $('#search')?.selectionStart : null;
  $('#content').setAttribute('aria-busy', 'true');
  if (!restoreSearch && !preserveContent) $('#content').innerHTML = '<div class="loading-state"><span class="spinner"></span>Carregando dados…</div>';
  if (!preserveContent) showMessage('');
  try {
    let html;
    if (view === 'refund-management') {
      refundManagementModule ||= await loadScreenModule('/refund-management.js');
      if (version !== state.version) return;
      if (!refundManagementState) { refundManagementState = refundManagementModule.createRefundManagementState(); refundManagementState.query = state.query; if (state.query) refundManagementState.workflow = 'all'; }
      let data = await loadAllRecords(readApi, '/api/refund-management', refundManagementModule.refundManagementParams(refundManagementState, state.storeId), () => version === state.version);
      if (version !== state.version) return;
      if (refundFinalized && refundManagementState.payment === 'pending' && data.total === 0) {
        const nextParams = refundManagementModule.refundManagementParams(refundManagementState, state.storeId);
        nextParams.set('payment', 'all');
        data = await loadAllRecords(readApi, '/api/refund-management', nextParams, () => version === state.version);
        if (version !== state.version) return;
        refundManagementState.payment = 'all';
      }
      state.data = data; html = refundManagementModule.renderRefundManagement(data, refundManagementState, refundManagementHelpers);
    } else if (view === 'dashboard') {
      const [dashboard, inventory] = await Promise.all([readApi(`/api/dashboard?${params()}`), readApi(`/api/inventory?${params({ from: null, to: null, limit: 1 })}`)]);
      if (version !== state.version) return;
      state.data = dashboard; html = dashboardMarkup(dashboard, inventory);
    } else if (view === 'sales-alerts') {
      salesAlertsModule ||= await loadScreenModule('/sales-alerts.js');
      const data=await readApi(`/api/sales-alerts?${params({from:null,to:null,...salesAlertsState,loading:null})}`);
      if(version!==state.version)return;
      state.data=data;html=salesAlertsModule.renderSalesAlerts(data,salesAlertsState,{storeName,inventoryAsinLink});
      updateSalesAlertCountFromView(data, salesAlertsState);
    } else if (view === 'product-panel') {
      productPanelModule ||= await loadScreenModule('/product-panel.js');
      if(version!==state.version)return;
      productPanelState ||= productPanelModule.createProductPanelState();
      if(productPanelState.period!=='custom')Object.assign(productPanelState,productPanelModule.panelDates(productPanelState.period));
      const data=await readApi(`/api/product-panel?${params({from:productPanelState.from,to:productPanelState.to,channels:productPanelState.channels.join(',')})}`);
      if(version!==state.version)return;
      productPanelData=data;state.data=data;
      html=productPanelModule.renderProductPanel(data,productPanelState,productPanelHelpers);
    } else if (view === 'product-sales') {
      productSalesModule ||= await loadScreenModule('/product-sales.js');
      productSalesState ||= productSalesModule.createProductSalesState();
      const data = await readApi(`/api/product-sales?${params({from:productSalesState.customFrom||null,to:productSalesState.customTo||null,channels:productSalesState.channels.join(',')})}`);
      if (version !== state.version) return;
      productSalesState.channels = data.channels; productSalesState.loading = false;
      productSalesData = data; html = productSalesModule.renderProductSales(data,productSalesState,{storeName,inventoryAsinLink});
    } else if (view === 'orders') {
      const data = await readApi(`/api/orders?${params({ query: state.query, mode: state.mode, status: state.orderStatus, net: state.orderNet, limit: state.pageSize, offset: state.page * state.pageSize })}`);
      if (version !== state.version) return;
      state.data = data; html = ordersTable(data);
    } else if (view === 'returns') {
      returnedManagementModule ||= await loadScreenModule('/returned-management.js');
      if (version !== state.version) return;
      const data = await loadRecordPage(readApi, '/api/returns', params({ from: null, to: null, query: state.query, status: state.returnStatus, workflow: state.returnWorkflow || 'active', card: state.returnCard || 'all', reviewStatus: state.reviewStatus }), { page: state.page, pageSize: returnedPageSize, isCurrent: () => version === state.version });
      if (version !== state.version) return;
      state.page = Math.floor(data.offset / returnedPageSize);
      state.data = data; html = returnsMarkup(data);
    } else if (view === 'customer-returns') {
      const data = await readApi(`/api/customer-returns?${params({ from: null, to: null, query: state.query, mode: state.mode, refund: state.customerRefund, reviewStatus: state.reviewStatus, limit: state.pageSize, offset: state.page * state.pageSize })}`);
      if (version !== state.version) return;
      state.data = data; html = customerReturnsMarkup(data);
    } else if (view === 'refunds' || view === 'charges') {
      const data = await readApi(`/api/${view}?${params({ from: null, to: null, query: state.query, status: state.caseStatus, type: view === 'charges' ? state.caseType : undefined, reimbursement: view === 'refunds' ? state.caseReimbursement : undefined, limit: state.pageSize, offset: state.page * state.pageSize })}`);
      if (version !== state.version) return;
      state.data = data; html = financialCasesMarkup(data, view);
    } else if (view === 'safe-t') {
      const data = await readApi(`/api/safe-t?${params({ query: state.query, mode: state.mode, status: state.safeTStatus, limit: state.pageSize, offset: state.page * state.pageSize })}`);
      if (version !== state.version) return;
      state.data = data; html = safeTMarkup(data);
    } else if (view === 'settings') {
      [productLinksSettingsModule] = await Promise.all([loadScreenModule('/product-links-settings.js'), refreshReviewSettings(readApi)]);
      if (version !== state.version) return;
      html = settingsMarkup();
    } else {
      inventoryPlanning ||= await inventoryPlanningReady;
      inventoryPreferences ||= inventoryPlanning.inventoryPlanningPreferences();
      const inventory = await loadInventoryRecords(readApi, params({ from: null, to: null }), {
        isCurrent: () => version === state.version,
        onStock: data => {
          state.inventoryData = data;
          renderInventory(restoreSearch);
          $('#content').setAttribute('aria-busy', 'false');
        },
      });
      if (version !== state.version) return;
      state.inventoryData = inventory;
      html = inventoryMarkup(state.inventoryData);
    }
    const inventorySearch = view === 'inventory' && document.activeElement?.id === 'search';
    const inventoryPosition = inventorySearch ? $('#search')?.selectionStart : null;
    const scroll = preserveContent || view === 'inventory' ? { top: window.scrollY, left: window.scrollX } : null;
    if (preserveContent) { refundManagementCleanup?.(); refundManagementCleanup = null; }
    $('#content').innerHTML = html; bindContent();
    updateSync(view === 'inventory' ? state.inventoryData : state.data);
    if(view!=='sales-alerts')refreshSalesAlertCount();
    if(alertSearch) { const input=$('[data-alert-search]');input?.focus({preventScroll:true});try{input?.setSelectionRange(alertPosition,alertPosition);}catch{} }
    if (scroll) window.scrollTo({ ...scroll, behavior: 'instant' });
    if (inventorySearch) { $('#search')?.focus({ preventScroll: true }); try { $('#search')?.setSelectionRange(inventoryPosition, inventoryPosition); } catch {} }
    if (managementSearch) { const input = $('[data-rm-search]'); input?.focus(); try { input?.setSelectionRange(managementPosition, managementPosition); } catch {} }
    if (restoreSearch) { $('#search')?.focus(); try { $('#search')?.setSelectionRange(position, position); } catch {} }
  } catch (error) { if (version === state.version) { if (preserveContent) throw error; showMessage(error.message, 'error'); $('#content').innerHTML = empty('Os dados não puderam ser carregados', 'Use “Atualizar painel” para tentar novamente.'); } }
  finally { if (version === state.version) $('#content').setAttribute('aria-busy', 'false'); }
}
function updatePeriodButtons(preset) {
  document.querySelectorAll('[data-period]').forEach(button => {
    const selected = button.dataset.period === preset;
    button.classList.toggle('active', selected); button.setAttribute('aria-pressed', String(selected));
  });
}
function setPeriodPreset(preset, refresh = true) {
  if (preset === 'all') {
    if (!['orders', 'refunds', 'charges', 'inventory', 'returns', 'customer-returns', 'safe-t'].includes(state.view)) return;
    state.from = ''; state.to = ''; state.page = 0;
    $('#date-from').value = ''; $('#date-to').value = '';
    updatePeriodButtons('all');
    if (refresh) loadView();
    return;
  }
  const to = localDay(new Date().toISOString());
  const from = preset === 'today' ? to : preset === 'month' ? `${to.slice(0, 7)}-01` : preset === 'year' ? `${to.slice(0, 4)}-01-01` : addDays(to, -Number(preset) + 1);
  state.from = from; state.to = to; state.page = 0;
  $('#date-from').value = from; $('#date-to').value = to;
  updatePeriodButtons(preset);
  if (refresh) loadView();
}
function applyPeriod() {
  const from = $('#date-from').value, to = $('#date-to').value;
  if (!from || !to || from > to) { showMessage('Informe um período válido, com a data inicial anterior ou igual à data final.', 'warning'); return; }
  state.from = from; state.to = to; state.page = 0;
  const today = localDay(new Date().toISOString());
  updatePeriodButtons(to === today && from === today ? 'today' : to === today && from === `${today.slice(0, 7)}-01` ? 'month' : null);
  loadView();
}
