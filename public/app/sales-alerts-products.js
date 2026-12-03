'use strict';
// Contador de alertas de vendas, painel de produtos e vendas por produto.
// Scripts clássicos carregados em ordem por index.html; compartilham o escopo global.
let alertCountStore = '', alertCountUpdatedAt = 0, alertCountVersion = 0, alertCountRequest;
function updateSalesAlertCount(count) {
  alertCountStore = state.storeId; alertCountUpdatedAt = Date.now(); alertCountVersion++;
  const badge=$('#sales-alert-count');badge.textContent=count>99?'99+':String(count);badge.hidden=!count;badge.setAttribute('aria-label',`${count} alertas novos`);
}
function invalidateSalesAlertCount() {
  alertCountUpdatedAt = -Infinity; alertCountVersion++;
  alertCountRequest?.scope.cancel(); alertCountRequest = null;
}
function updateSalesAlertCountFromView(data, filters) {
  // Channel, type and search narrow the screen counters, but never the nav badge.
  if (filters.mode === 'all' && filters.type === 'all' && !filters.query?.trim()) {
    updateSalesAlertCount(data.counts.new);
    return;
  }
  return refreshSalesAlertCount();
}
async function refreshSalesAlertCount() {
  const storeId=state.storeId;if(!storeId||!state.bootstrap)return;
  if (alertCountStore === storeId && Date.now() - alertCountUpdatedAt < 180000) return;
  if (alertCountRequest?.storeId === storeId) return alertCountRequest.promise;
  alertCountRequest?.scope.cancel();
  const scope = createReadScope(api), version = alertCountVersion;
  const request = { storeId, scope };
  alertCountRequest = request;
  request.promise = (async () => {
    try {
      const data=await scope.api(`/api/sales-alerts?${new URLSearchParams({storeId,limit:'1'})}`);
      if(storeId===state.storeId && version === alertCountVersion)updateSalesAlertCount(data.counts.new);
    } catch {} finally { if (alertCountRequest === request) alertCountRequest = null; }
  })();
  return request.promise;
}
setInterval(()=>{if(!document.hidden)refreshSalesAlertCount();},180000);
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-copy-asin]');if(!button)return;
  const asin=button.dataset.copyAsin;if(!/^[A-Z0-9]{10}$/.test(asin))return;
  try{
    await writeOrderClipboard(asin,button);
    button.classList.add('copied');button.setAttribute('aria-label',`ASIN ${asin} copiado`);button.innerHTML=`${icon('check')}<span class="copy-label">Copiado!</span>`;
    const feedback=$('#copy-feedback');feedback.textContent=`ASIN ${asin} copiado`;feedback.hidden=false;$('#copy-announcement').textContent=feedback.textContent;
    clearTimeout(copyTimer);copyTimer=setTimeout(()=>{feedback.hidden=true;},3000);
    setTimeout(()=>{if(button.isConnected){button.classList.remove('copied');button.setAttribute('aria-label',`Copiar ASIN ${asin}`);button.innerHTML=`${icon('copy')}<span class="copy-label">Copiar ASIN</span>`;}},2500);
  }catch{showMessage('Não foi possível copiar o ASIN. Selecione o código para copiá-lo.','warning');}
});
async function copyOrderNumber(button) {
  const orderId = button.dataset.copyOrder, identity = copiedOrderIdentity(button), interaction = ++copyInteraction;
  try {
    await writeOrderClipboard(orderId, button);
    if (interaction === copyInteraction) { lastCopiedOrder = identity; applyCopiedOrderHighlight(); }
    button.classList.add('copied'); button.innerHTML = `${icon('check')}<span class="copy-label">Copiado!</span>`;
    button.setAttribute('aria-label', `Número do pedido ${orderId} copiado`);
    const feedback = $('#copy-feedback'); feedback.textContent = `Pedido ${orderId} copiado`; feedback.hidden = false;
    $('#copy-announcement').textContent = feedback.textContent;
    clearTimeout(copyTimer); copyTimer = setTimeout(() => { feedback.hidden = true; }, 3000);
    setTimeout(() => { $('#copy-announcement').textContent = ''; if (button.isConnected) { button.classList.remove('copied'); button.setAttribute('aria-label', `Copiar número do pedido ${orderId}`); button.innerHTML = `${icon('copy')}<span class="copy-label">Copiar número</span>`; } }, 2500);
  } catch { showMessage('Não foi possível copiar. Selecione o número do pedido para copiá-lo.', 'warning'); }
}
function clearViewFilters() {
  if (!['orders', 'refunds', 'charges', 'inventory', 'returns', 'customer-returns', 'safe-t'].includes(state.view)) return;
  clearTimeout(searchTimer); searchTimer = undefined;
  closeFilterMenus();
  if (state.view === 'inventory' && inventoryPreferences) inventoryPreferences.alert = 'all';
  Object.assign(state, { safeTStatus: 'all', safeTStatusLabels: {}, query: '', mode: 'all', orderNet: 'all', orderStatus: 'all', orderStatusLabel: '', orderStatusLabels: {}, stock: 'all', returnStatus: 'all', customerRefund: 'all', caseStatus: 'all', caseStatusLabel: '', reviewStatus: 'all', reviewStatusLabel: '', caseType: 'all', caseTypeLabel: '', caseReimbursement: 'all', page: 0 });
  state.returnCard = 'all';
  if (!['refunds', 'charges', 'customer-returns'].includes(state.view)) setPeriodPreset('all', false);
  pendingFilterFocus = 'clear-filters';
  loadView();
}
function bindClearFilters() {
  if (!['orders', 'refunds', 'charges', 'inventory', 'returns', 'customer-returns', 'safe-t'].includes(state.view)) return;
  const filters = $('#content .table-toolbar .table-filters');
  if (!filters) return;
  const button = document.createElement('button'); button.type = 'button'; button.id = 'clear-filters'; button.className = 'button compact clear-filters';
  button.textContent = 'Limpar filtros';
  button.title = 'Limpar busca e filtros e mostrar todo o histórico importado, mantendo a loja selecionada';
  button.addEventListener('click', clearViewFilters);
  filters.insertBefore(button, filters.querySelector('.result-count'));
}
function renderProductPanel() {
  productPanelCleanup?.(); productPanelCleanup=null;
  $('#content').innerHTML=productPanelModule.renderProductPanel(productPanelData,productPanelState,productPanelHelpers);
  bindContent();
}
const productPanelHelpers = {storeName,inventoryAsinLink,reasonLabel:code=>customerReturnReasons[code]||(code==='NOT_PROVIDED'?'Motivo não informado':code)};
async function updateProductPanel(changes) {
  const next={...productPanelState,...changes},version=++state.version,root=$('#content');
  root.setAttribute('aria-busy','true');
  root.querySelectorAll('button,input').forEach(b=>{b.disabled=true;});
  showMessage('Atualizando indicadores…');
  try {
    const data=await api(`/api/product-panel?${params({from:next.from,to:next.to,channels:next.channels.join(',')})}`);
    if(version!==state.version||state.view!=='product-panel')return;
    productPanelState=next;productPanelData=data;state.data=data;showMessage('');renderProductPanel();
  } catch(error) {if(version===state.version&&state.view==='product-panel')showMessage(error.message,'error');}
  finally {if(version===state.version&&state.view==='product-panel'){root.setAttribute('aria-busy','false');root.querySelectorAll('button,input').forEach(b=>{b.disabled=false;});}}
}
function renderProductSales() { productSalesCleanup?.(); productSalesCleanup=null; $('#content').innerHTML = productSalesModule.renderProductSales(productSalesData, productSalesState, {storeName,inventoryAsinLink}); bindContent(); }
async function updateProductSales({channels=productSalesState.channels,from=productSalesState.customFrom,to=productSalesState.customTo,period,focus}) {
  const version = ++state.version;
  productSalesState.loading = true;
  showMessage('');
  renderProductSales();
  try {
    const data = await api(`/api/product-sales?${params({from:from||null,to:to||null,channels:channels.join(',')})}`);
    if (version !== state.version || state.view !== 'product-sales') return;
    productSalesData = data;
    productSalesState.channels = data.channels;
    productSalesState.customFrom=from; productSalesState.customTo=to;
    if(period) { productSalesState.period=period; productSalesState.dateOpen=false; }
    productSalesState.visible = 20;
  } catch (error) {
    if (version === state.version) showMessage(error.message, 'error');
  } finally {
    if (version === state.version && state.view === 'product-sales') {
      productSalesState.loading = false;
      renderProductSales();
      $(focus)?.focus({preventScroll:true});
    }
  }
}
const changeProductSalesChannels = (channels,code) => updateProductSales({channels,focus:`[data-sales-channel="${code}"]`});
const changeProductSalesDates = (from,to) => updateProductSales({from,to,period:'custom',focus:'[data-sales-date-trigger]'});
