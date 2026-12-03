'use strict';
// Detalhes de pedido e de casos financeiros, vínculos de custo.
// Scripts clássicos carregados em ordem por index.html; compartilham o escopo global.
function tree(nodes) { if (!nodes?.length) return ''; return `<ul class="financial-tree">${nodes.map(node => `<li><div class="tree-row"><span>${escape(componentLabels[node.kind] || node.kind || 'Componente')}</span>${amount(node.amountCents, node.currency)}</div>${tree(node.children)}</li>`).join('')}</ul>`; }
function transactionNotice(transaction) {
  const messages = [];
  if (transaction.supersededByRelease) messages.push('Este evento diferido foi substituído por sua liberação e não é somado novamente ao líquido.');
  if (transaction.allocation === 'multiple-orders-unallocated') messages.push('Lançamento ligado a vários pedidos. O valor não foi rateado nem incluído integralmente no líquido deste pedido.');
  if (transaction.type === 'Transfer') messages.push('Movimento de repasse apresentado separadamente do líquido operacional.');
  return messages.map(message => `<p class="inline-warning">${escape(message)}</p>`).join('');
}
function returnedOrderMetadata(order) {
  return `<section class="detail-section returned-order-metadata" aria-label="Resumo do pedido"><dl><div><dt>Modalidade</dt><dd>${modeBadge(order.fulfillmentMode)}</dd></div><div><dt>Status do pedido</dt><dd>${orderDisplayStatusMarkup(order)}</dd></div><div><dt>Data do pedido</dt><dd>${escape(date(order.createdAt, true))}</dd></div><div><dt>Loja</dt><dd>${escape(storeName(order.storeId))}</dd></div></dl></section>`;
}
function orderTrackingMarkup(order) {
  return `${order.packages?.length ? order.packages.map(pkg => `<div class="tracking-card"><div>${badge(statusLabels[pkg.detailedStatus] || pkg.detailedStatus || statusLabels[pkg.status] || pkg.status || 'Status não informado', pkg.status === 'DELIVERED' ? 'good' : 'blue')} <span>${escape(pkg.carrier || 'Transportadora não informada')}</span></div><div class="tracking-number">Código: ${escape(pkg.trackingNumber || 'Não informado')}</div>${pkg.detailedStatus && pkg.detailedStatus !== pkg.status ? `<small class="detail-info">${escape(statusLabels[pkg.status] || pkg.status || '')}</small>` : ''}</div>`).join('') : '<p class="detail-info">Rastreio ainda não informado pela Amazon.</p>'}<p class="footnote">Última consulta: ${escape(date(order.trackingObservedAt || order.observedAt, true))}.</p>`;
}
function detailMarkup(order, { includeMetadata = true, includeTracking = true } = {}) {
  const excluded = financialExcluded(order), financial = getOrderFinancial(order), transactions = excluded ? [] : order.transactions || [];
  const hasOrderTotal = order.grandTotalCents !== null && order.grandTotalCents !== undefined;
  return `${includeMetadata ? `<div class="detail-meta">${modeBadge(order.fulfillmentMode)}<span class="detail-order-status"><span>Status do pedido:</span> ${orderDisplayStatusMarkup(order)}</span><span>${escape(date(order.createdAt, true))}</span><span>· ${escape(storeName(order.storeId))}</span></div>` : ''}${excluded ? '' : `<div class="detail-summary">${metric('Valor da venda', hasOrderTotal ? escape(money(order.grandTotalCents, order.currency)) : 'Valor não informado', 'Informado pela Amazon', 'orders', false, !hasOrderTotal)}${metric('Líquido dos lançamentos', currencyValues(financial, 'netCents'), `${counted(transactions.length, 'lançamento', 'lançamentos')} · todas as datas`, 'money', true)}</div>`}
  ${orderCostDetail(order)}<section class="detail-section order-products"><h3>Produtos do pedido</h3>${(order.items || []).map((item, index) => `<div class="detail-product"><div><p>${escape(item.title || 'Produto sem descrição')}</p><small>SKU ${escape(item.sku || 'não informado')} · ASIN ${escape(item.asin || 'não informado')}</small><small>Quantidade: ${number(item.quantityOrdered)}</small><small data-item-cost-index="${index}">${order.cost?.items?.[index]?.unitCostCents != null ? `Custo unitário: ${money(order.cost.items[index].unitCostCents, 'BRL')} · ${escape(costBasis(order.cost.items[index]))}` : 'Custo pendente'}</small>${order.cost?.items?.[index]?.linkAvailable ? `<button type="button" class="button compact cost-link-trigger" data-cost-link="${index}">${icon('inventory')} ${order.cost?.items?.[index]?.fixed ? 'Conferir vínculo' : 'Vincular produto'}</button>` : ''}</div>${excluded ? '' : `<div>${amount(item.proceedsCents, item.proceedsCurrency)}<small>Total informado do item</small></div>`}</div>`).join('')}${!excluded && order.breakdowns?.length ? `<details><summary class="detail-info">Composição do valor do pedido</summary>${tree(order.breakdowns)}</details>` : ''}</section>
  <section class="detail-section order-transactions"><h3>Lançamentos financeiros</h3>${excluded ? `<p class="detail-info">${pendingPaymentMarkup()}</p>` : transactions.length ? transactions.map(tx => financialExcluded(tx) ? `<div class="transaction">${pendingPaymentMarkup()}</div>` : `<details class="transaction"><summary><span class="transaction-heading"><strong>${escape(txLabels[tx.type] || tx.type || 'Lançamento')}</strong><small>${escape(date(tx.postedAt, true))} · ${escape(statusLabels[tx.status] || tx.status || 'Status não informado')}</small></span>${amount(tx.totalCents, tx.currency)}</summary><div class="transaction-body">${transactionNotice(tx)}${tree(tx.breakdowns)}${tx.items?.length ? `<details><summary class="detail-info">Detalhamento por item</summary>${tx.items.map(item => `<div class="detail-product"><span>${escape(item.sku || item.asin || 'Item sem identificador')}</span>${amount(item.totalCents, item.currency)}</div>${tree(item.breakdowns)}`).join('')}</details>` : ''}<p class="transaction-id">Identificador: ${escape(tx.transactionId)}</p></div></details>`).join('') : '<p class="detail-info">Nenhum lançamento importado para este pedido.</p>'}</section>
  ${includeTracking ? `<section class="detail-section order-tracking"><h3>Rastreamento</h3>${orderTrackingMarkup(order)}</section>` : ''}`;
}

function orderReviewNotes(order) {
  const review = order.review;
  if (!review?.version && !review?.notes && (!review?.status || review.status === 'pending') && !order.reviewHistory?.length) return '';
  return `<details class="order-review-notes"><summary>Anotações da análise ${reviewBadge(review, 'orders')}</summary>${review?.notes ? `<p class="detail-info">${escape(review.notes).replace(/\n/g, '<br>')}</p>` : ''}${order.reviewHistory?.length ? financialReviewHistory(order, 'orders') : ''}</details>`;
}

let financialCaseSelection = null, financialCaseRequest = 0;
function leaveFinancialCase(action, trigger) {
  const dialog = $('#financial-case-dialog'), selected = financialCaseSelection;
  if (!dialog.open) { action(); return; }
  if (selected?.saving) { showCaseReviewMessage('Aguarde o acompanhamento terminar de salvar antes de abrir outro registro.', 'warning'); return; }
  const snapshot = selected?.formSnapshot;
  const dirty = snapshot && ($('#case-review-status')?.value !== snapshot.status || $('#case-review-notes')?.value !== snapshot.notes);
  if (!dirty) { dialog.close(); action(); return; }
  $('#case-navigation-confirmation')?.remove();
  const notice = document.createElement('div');
  notice.id = 'case-navigation-confirmation'; notice.className = 'notice warning case-navigation-confirmation'; notice.setAttribute('role', 'alert');
  notice.innerHTML = '<div><p>Você alterou o status ou as anotações e ainda não salvou. Sair agora descarta essa edição.</p><div class="row-actions"><button type="button" class="button compact" data-keep-case-editing>Continuar editando</button><button type="button" class="button compact" data-leave-case-unsaved>Sair sem salvar</button></div></div>';
  (trigger.closest('.detail-section') || $('#financial-case-detail')).append(notice);
  $('[data-keep-case-editing]', notice).addEventListener('click', () => { notice.remove(); if (trigger.isConnected) trigger.focus({ preventScroll: true }); });
  $('[data-leave-case-unsaved]', notice).addEventListener('click', () => {
    if (financialCaseSelection !== selected || selected.saving) return;
    dialog.close(); action();
  });
  $('[data-keep-case-editing]', notice).focus({ preventScroll: true });
}
function openRelatedReturns(view, storeId, orderId) {
  if (!['customer-returns', 'returns'].includes(view) || !orderId || !state.bootstrap.stores?.some(store => store.storeId === storeId)) return;
  clearTimeout(searchTimer); closeFilterMenus(); pendingFilterFocus = 'search';
  state.storeId = storeId; $('#store').value = storeId;
  updateStoreIdentity();
  setPeriodPreset('all', false);
  setView(view, { preservePeriod: true, query: orderId });
}
function bindFinancialCaseOrders(root) {
  if (root.id === 'financial-case-detail') root.querySelectorAll('[data-copy-order]').forEach(button => button.addEventListener('click', () => copyOrderNumber(button)));
  root.querySelectorAll('[data-case-order]').forEach(button => button.addEventListener('click', () => leaveFinancialCase(() => openOrder(button.dataset.store, button.dataset.caseOrder), button)));
  root.querySelectorAll('[data-related-returns]').forEach(button => button.addEventListener('click', () => leaveFinancialCase(() => openRelatedReturns(button.dataset.relatedReturns, button.dataset.store, button.dataset.relatedOrder), button)));
  root.querySelectorAll('[data-manage-refund-order]').forEach(button => button.addEventListener('click', () => leaveFinancialCase(() => {
    if (!state.bootstrap?.stores?.some(store => store.storeId === button.dataset.store)) return;
    state.storeId = button.dataset.store; $('#store').value = state.storeId;
    updateStoreIdentity();
    setView('refund-management', { preservePeriod: true, query: button.dataset.manageRefundOrder });
  }, button)));
}
function showCaseReviewMessage(message, kind = '', canReload = false) {
  const target = $('#case-review-message');
  if (!target) return;
  target.innerHTML = `<div class="notice ${escape(kind)}"><span>${escape(message)}${canReload ? '<br><button class="button compact" type="button" id="reload-case-review">Recarregar revisão</button>' : ''}</span></div>`;
  $('#reload-case-review')?.addEventListener('click', () => {
    const selected = financialCaseSelection;
    if (selected) openFinancialCase(selected.kind, selected.storeId, selected.caseId);
  });
}
async function openFinancialCase(kind, storeId, caseId, { message = '' } = {}) {
  if (!['refunds', 'charges'].includes(kind)) return;
  const request = ++financialCaseRequest, dialog = $('#financial-case-dialog');
  financialCaseSelection = { kind, storeId, caseId, request, detail: null, saving: false, conflict: false };
  if ($('#order-dialog').open) $('#order-dialog').close();
  $('#financial-case-kind').textContent = kind === 'refunds' ? 'REEMBOLSOS' : 'COBRANÇAS';
  $('#financial-case-title').textContent = kind === 'refunds' ? 'Detalhes do reembolso' : 'Acompanhar cobrança';
  $('#financial-case-detail').innerHTML = '<div class="loading-state"><span class="spinner"></span>Carregando caso…</div>';
  if (!dialog.open) dialog.showModal();
  try {
    const [row] = await Promise.all([api(`/api/${kind}/${encodeURIComponent(caseId)}?${new URLSearchParams({ storeId })}`), refreshReviewSettings()]);
    if (!dialog.open || request !== financialCaseRequest) return;
    if (row.caseId !== caseId || row.storeId !== storeId || (row.kind && row.kind !== kind)) throw new Error('INVALID_CASE_RESPONSE');
    financialCaseSelection.detail = row;
    $('#financial-case-detail').innerHTML = financialCaseDetailMarkup(row, kind);
    layout.organizeDetails($('#financial-case-detail'));
    applyReviewColors($('#financial-case-detail'));
    financialCaseSelection.formSnapshot = kind === 'charges' ? { status: $('#case-review-status').value, notes: $('#case-review-notes').value } : null;
    bindFinancialCaseOrders($('#financial-case-detail'));
    $('#case-review-form')?.addEventListener('submit', saveFinancialReview);
    if (message) showCaseReviewMessage(message);
  } catch {
    if (!dialog.open || request !== financialCaseRequest) return;
    $('#financial-case-detail').innerHTML = '<div class="notice error">Não foi possível carregar o caso. Confira sua sessão local e tente novamente.</div><button id="retry-financial-case" class="button" type="button">Tentar novamente</button>';
    $('#retry-financial-case').addEventListener('click', () => openFinancialCase(kind, storeId, caseId));
  }
}
async function saveFinancialReview(event) {
  event.preventDefault();
  const refreshSaved = savedViewRefresh();
  const selected = financialCaseSelection;
  if (!selected?.detail || selected.kind !== 'charges' || selected.saving || selected.conflict) return;
  const form = event.currentTarget, status = $('#case-review-status').value, notes = $('#case-review-notes').value;
  const expectedVersion = selected.detail.review?.version;
  if (!reviewChoiceValid(selected.kind, status, selected.detail.review) || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || notes.length > 2000) {
    showCaseReviewMessage('Confira o status e limite as anotações a 2.000 caracteres antes de salvar.', 'warning');
    return;
  }
  selected.saving = true;
  for (const control of form.elements) control.disabled = true;
  $('#case-review-save').textContent = 'Salvando…';
  try {
    await api('/api/reviews', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': state.csrf }, body: JSON.stringify({ kind: selected.kind, storeId: selected.storeId, caseId: selected.caseId, status, notes, expectedVersion }) });
  } catch (error) {
    if (selected.request === financialCaseRequest && $('#financial-case-dialog').open) {
      selected.conflict = error.code === 'REVIEW_CONFLICT';
      showCaseReviewMessage(selected.conflict ? 'Este acompanhamento foi alterado em outra sessão. Sua edição foi mantida nesta tela. Copie as notas que quiser preservar e recarregue a revisão antes de salvar novamente.' : 'Não foi possível salvar o acompanhamento. Suas anotações continuam nesta tela; tente novamente.', selected.conflict ? 'warning' : 'error', selected.conflict);
      for (const control of form.elements) control.disabled = false;
      $('#case-review-save').disabled = selected.conflict;
      $('#case-review-save').textContent = 'Salvar acompanhamento';
    }
    selected.saving = false;
    return;
  }
  selected.saving = false;
  const refreshed = await refreshSaved().then(() => true, () => { showMessage('Salvo. Não foi possível atualizar a lista.', 'warning'); return false; });
  if (selected.request === financialCaseRequest && $('#financial-case-dialog').open) await openFinancialCase(selected.kind, selected.storeId, selected.caseId, { message: 'Acompanhamento salvo.' });
  else if (refreshed) showMessage('Acompanhamento salvo.');
}
async function bindProductCostLinks(container, order, isCurrent) {
  container.querySelectorAll('[data-cost-link]').forEach(button => button.addEventListener('click', async () => {
    const index = Number(button.dataset.costLink), item = order.items[index], refresh = savedViewRefresh();
    button.disabled = true;
    try {
      const module = await loadScreenModule('/product-cost-links.js');
      if (!isCurrent()) return;
      await module.openProductCostLink({storeId:order.storeId, orderId:order.orderId, sku:item.sku}, { api, csrf:state.csrf,
        onSaved: async result => {
          showMessage(result.syncPending ? 'Vínculo salvo. Os custos pendentes serão preenchidos na próxima atualização.' : 'Vínculo salvo. Custos já registrados foram preservados.');
          try {
            const fresh = await api(`/api/orders/${encodeURIComponent(order.orderId)}?${new URLSearchParams({storeId:order.storeId})}`);
            if (isCurrent()) {
              container.querySelector('.order-costs').outerHTML = orderCostDetail(fresh);
              container.querySelectorAll('[data-cost-link]').forEach(trigger => { trigger.innerHTML = `${icon('inventory')} ${fresh.cost?.items?.[Number(trigger.dataset.costLink)]?.fixed ? 'Conferir vínculo' : 'Vincular produto'}`; });
              container.querySelectorAll('[data-item-cost-index]').forEach(element => {
                const cost = fresh.cost?.items?.[Number(element.dataset.itemCostIndex)];
                element.textContent = cost?.unitCostCents != null ? `Custo unitário: ${money(cost.unitCostCents, 'BRL')} · ${costBasis(cost)}` : 'Custo pendente';
              });
            }
            await refresh();
          } catch { showMessage('Vínculo salvo. Atualize o painel para conferir os custos.'); }
        }
      });
    } catch (error) { showMessage(error.message, 'error'); }
    finally { button.disabled = false; }
  }));
}

let orderDetailRequest = 0;
function openReturnedToSeller(storeId, orderId) {
  return openOrder(storeId, orderId, { showReturn: true });
}
async function openOrder(storeId, orderId, { showReturn = false, mountCaseEditor = null } = {}) {
  showReturn ||= state.view === 'returns';
  const cachedReturn = showReturn && state.view === 'returns' ? state.data?.items?.find(row => row.storeId === storeId && row.orderId === orderId) : null;
  const cachedPolicy = cachedReturn ? state.data.policy : null;
  const request = ++orderDetailRequest, dialog = $('#order-dialog');
  const current = () => dialog.open && request === orderDetailRequest;
  $('#detail-title').textContent = orderId;
  $('.eyebrow', dialog).textContent = showReturn ? 'DEVOLVIDO AO VENDEDOR' : 'DETALHES DO PEDIDO';
  dialog.classList.toggle('compact-order-dialog', !showReturn);
  dialog.classList.toggle('returned-order-dialog', showReturn);
  $('#order-detail').innerHTML = `<div class="loading-state"><span class="spinner"></span>${showReturn ? 'Carregando devolução…' : 'Carregando pedido…'}</div>`;
  if (!dialog.open) dialog.showModal();
  try {
    const [order, returns] = await Promise.all([
      api(`/api/orders/${encodeURIComponent(orderId)}?${new URLSearchParams({ storeId })}`),
      showReturn && !cachedReturn ? api(`/api/returns?${new URLSearchParams({ storeId, query: orderId, limit: '500' })}`) : Promise.resolve(null),
    ]);
    if (!current()) return;
    if (order.orderId !== orderId || order.storeId !== storeId) throw new Error('Não foi possível conferir os dados do pedido. Atualize a lista e tente novamente.');
    const returnedOrder = cachedReturn || returns?.items?.find(row => row.storeId === storeId && row.orderId === orderId);
    const returnDetails = returnedOrder
      ? localReviewSummary(returnedOrder, 'returns', orderId, { compact: true }) + returnDetailMarkup(returnedOrder, cachedPolicy || returns?.policy, order)
      : '<div class="notice">O registro de devolvido ao vendedor não está disponível na base atual. Atualize a lista para conferir.</div>';
    $('#order-detail').innerHTML = (showReturn ? returnedOrderMetadata(order) + returnDetails : '') + detailMarkup(order, { includeMetadata: !showReturn, includeTracking: !showReturn || !returnedOrder });
    if (showReturn) layout.organizeDetails($('#order-detail'));
    else layout.organizeOrderOverview($('#order-detail'));
    bindLocalReviewButtons($('#order-detail'));
    bindProductCostLinks($('#order-detail'), order, current);
    if (mountCaseEditor) await mountCaseEditor($('#order-detail'), { isCurrent: current, close: () => { if (current()) dialog.close(); } });
  } catch (error) { if (current()) $('#order-detail').innerHTML = `<div class="notice error">${escape(error.message)}</div>`; }
}
