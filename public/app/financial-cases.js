'use strict';
// Reembolsos e cobranças: listas, seleção em massa e detalhes do caso.
// Scripts clássicos carregados em ordem por index.html; compartilham o escopo global.
function financialCaseAmounts(row) {
  if (financialExcluded(row)) return pendingPaymentMarkup();
  const values = row.byCurrency?.length ? row.byCurrency : [{ currency: row.currency, totalCents: row.totalCents }];
  const credit = row.kind === 'charges' && row.financialEffect === 'credit' ? '<small>Crédito/ajuste vinculado à cobrança</small>' : '';
  const uncertain = row.amountUncertain ? '<small>Valor em conferência: movimentos vinculados divergentes</small>' : '';
  return values.map(value => `${amount(value.totalCents, value.currency)}${value.unknownAmountCount > 0 ? '<small>Há valores não informados</small>' : ''}`).join('<br>') + credit + uncertain;
}
function financialCaseDates(row, kind) {
  if (!row.eventDateKnown) return `<span class="muted">${kind === 'refunds' ? 'Data original não disponível ou incompleta' : 'Data do lançamento não disponível ou incompleta'}</span>${row.firstEventAt ? `<small>Primeira data conhecida: ${escape(date(row.firstEventAt, true))}</small>` : ''}${row.lastEventAt && row.lastEventAt !== row.firstEventAt ? `<small>Última data conhecida: ${escape(date(row.lastEventAt, true))}</small>` : ''}`;
  return `<span>${escape(date(row.firstEventAt, true))}</span>${row.lastEventAt && row.lastEventAt !== row.firstEventAt ? `<small>Último evento: ${escape(date(row.lastEventAt, true))}</small>` : ''}`;
}
function financialCaseOrder(row) {
  const ids = Array.isArray(row.orderIds) ? row.orderIds : [];
  const linked = row.order;
  const identity = ids.length ? ids.map(id => `<span class="order-id-control">${linked?.orderId === id ? `<button class="order-link" data-case-order="${escape(id)}" data-store="${escape(row.storeId)}">${escape(id)}</button>` : `<span>${escape(id)}</span>`}<button class="copy-order" type="button" data-copy-order="${escape(id)}" aria-label="Copiar número do pedido ${escape(id)}">${icon('copy')}<span class="copy-label">Copiar número</span></button></span>`).join('<br>') : '<span class="muted">Sem pedido vinculado</span>';
  return `${identity}${linked ? `<small class="product-name">${escape(linked.title || 'Produto sem descrição')}</small><small>${escape(linked.sku || 'SKU não informado')}</small>${linked.mode ? modeBadge(linked.mode) : ''}` : ids.length ? '<small>Pedido não encontrado na base importada</small>' : ''}`;
}
function financialCaseOrderStatus(row) { return row.order ? orderDisplayStatusMarkup(row.order) : orderStatusBadge(null); }
function financialReturnGroups(row) {
  const groups = new Map(), orderIds = new Set(row.orderIds || []);
  const groupFor = orderId => {
    if (typeof orderId !== 'string' || !orderId || !orderIds.has(orderId)) return null;
    if (!groups.has(orderId)) groups.set(orderId, { orderId, customerReturnIds: new Set(), returnedToSeller: false });
    return groups.get(orderId);
  };
  for (const link of row.returnLinks?.customerReturns || []) {
    if (typeof link.returnId === 'string' && link.returnId) groupFor(link.orderId)?.customerReturnIds.add(link.returnId);
  }
  for (const link of row.returnLinks?.returnedToSeller || []) {
    const group = groupFor(link.orderId);
    if (group) group.returnedToSeller = true;
  }
  return [...groups.values()];
}
function financialReturnLinksMarkup(row, detail = false) {
  const groups = financialReturnGroups(row);
  const link = (view, orderId, label) => `<button type="button" class="case-return-link" data-related-returns="${view}" data-related-order="${escape(orderId)}" data-store="${escape(row.storeId)}" aria-label="Abrir ${escape(label)} do pedido ${escape(orderId)}">${escape(label)}${icon('arrow')}</button>`;
  const content = groups.length ? groups.map(group => `<div class="case-return-link-group">${detail || groups.length > 1 ? `<small>Pedido ${escape(group.orderId)}</small>` : ''}${group.customerReturnIds.size ? link('customer-returns', group.orderId, `Devoluções (${number(group.customerReturnIds.size)})`) : ''}${group.returnedToSeller ? link('returns', group.orderId, 'Devolvido ao vendedor') : ''}</div>`).join('') : '<span class="muted">Sem registro identificado</span><small>Nos dados importados</small>';
  return detail ? `<section class="detail-section"><h3>Registros relacionados</h3><p class="detail-info">Registros da mesma loja em todo o histórico importado. Os atalhos abrem o menu filtrado pelo pedido; não alteram o status da análise nem a situação na Amazon.</p><div class="case-return-links case-return-links-detail">${content}</div></section>` : `<div class="case-return-links">${content}</div>`;
}
function financialCaseTypeMarkup(row) {
  const hasStorage = nodes => (nodes || []).some(node => ['StorageBillingFee', 'FBAStorageFee'].includes(node.kind) || hasStorage(node.children));
  const storage = row.kind === 'charges' && (row.transactions || []).some(tx => hasStorage(tx.breakdowns) || (tx.items || []).some(item => hasStorage(item.breakdowns)));
  return `${escape(row.typeLabel || financialTypeLabel(row.type, row.kind))}${row.kind === 'charges' && row.type === 'Refund' ? '<small>Investigar vínculo com o pedido</small>' : ''}${storage ? '<small>Armazenamento</small>' : ''}`;
}
function reimbursementMarkup(row) {
  if (financialExcluded(row)) return pendingPaymentMarkup();
  const reimbursement = row.reimbursement;
  if (!reimbursement?.identified) return '<span class="muted">Não identificado</span><small>Nos dados importados</small>';
  const types = (reimbursement.types || []).map(type => reimbursementLabels[type.code] || type.label || type.code);
  return `${types.length ? types.map(type => badge(type, 'good')).join(' ') : badge('Crédito identificado', 'good')}<small>${currencyValues(reimbursement.byCurrency, 'totalCents')}</small>${reimbursement.lastCreditAt ? `<small>Último crédito: ${escape(date(reimbursement.lastCreditAt, true))}</small>` : '<small>Data do crédito não informada</small>'}`;
}
function reimbursementDetailMarkup(row) {
  if (financialExcluded(row)) return `<section class="detail-section"><h3>Ressarcimento</h3>${pendingPaymentMarkup()}</section>`;
  const reimbursement = row.reimbursement;
  const credits = reimbursement?.credits || [];
  return `<section class="detail-section"><h3>Ressarcimento</h3><div class="detail-info">${reimbursementMarkup(row)}</div>${reimbursement?.identified ? `<p class="detail-info">Crédito registrado na Amazon. Não confirma cobertura integral nem depósito bancário.</p>${credits.map(credit => `<div class="detail-product"><div><p>${escape(reimbursementLabels[credit.type] || credit.label || credit.type || 'Crédito identificado')}</p><small>Lançamento: ${escape(date(credit.postedAt, true))}</small><small>Situação financeira: ${escape(statusLabels[credit.status] || credit.status || 'Não informada')}</small></div><div>${amount(credit.totalCents, credit.currency)}</div></div><p class="transaction-id">Identificador: ${escape(credit.transactionId || 'Não informado')}</p>`).join('')}` : '<p class="detail-info">Nenhum crédito SAFE-T ou Easy Ship vinculado ao pedido foi identificado nos dados importados.</p>'}<p class="detail-info">O status da análise é mantido manualmente e não muda pela identificação de um crédito.</p></section>`;
}
function financialFilterMarkup(id, label, options, selected, selectedLabel, allLabel, kind) {
  const rows = (options || []).filter(option => typeof option.code === 'string' && option.code !== 'all');
  const displayLabel = option => id === 'case-status-filter' ? option.label || reviewLabel(option.code, kind) : kind === 'charges' && option.code === 'Refund' ? 'Reembolso sem pedido' : txLabels[option.code] || option.label || option.code;
  const missing = selected !== 'all' && !rows.some(option => option.code === selected);
  const missingLabel = (id === 'case-type-filter' ? kind === 'charges' && selected === 'Refund' ? 'Reembolso sem pedido' : txLabels[selected] : null) || selectedLabel || 'Filtro selecionado';
  return `<label><span class="sr-only">${escape(label)}</span><select id="${id}" aria-label="${escape(label)}" data-count-unit="casos"><option value="all" ${selected === 'all' ? 'selected' : ''}>${escape(allLabel)}</option>${rows.map(option => `<option value="${escape(option.code)}" data-label="${escape(displayLabel(option))}" ${selected === option.code ? 'selected' : ''}>${escape(displayLabel(option))} (${number(option.count)})</option>`).join('')}${missing ? `<option value="${escape(selected)}" data-label="${escape(missingLabel)}" selected>${escape(missingLabel)} (0)</option>` : ''}</select></label>`;
}
const reimbursementChoices = [['identified', 'Com ressarcimento'], ['safe_t', 'SAFE-T'], ['easy_ship', 'Easy Ship'], ['unidentified', 'Sem ressarcimento']];
function reimbursementChoicesMarkup(data) {
  const selected = new Set(filterCodes(state.caseReimbursement));
  const counts = new Map((data.reimbursementOptions || []).map(option => [option.code, Number.isSafeInteger(option.count) && option.count >= 0 ? option.count : 0]));
  const allCount = counts.has('identified') && counts.has('unidentified') ? counts.get('identified') + counts.get('unidentified') : null;
  const choices = [['all', 'Todos'], ...reimbursementChoices];
  return `<div class="refund-reimbursement-bar"><span class="filter-field-label">Ressarcimento</span><div class="reimbursement-choices" role="group" aria-label="Ressarcimento: selecione uma ou mais opções">${choices.map(([code, label]) => {
    const pressed = code === 'all' ? selected.size === 0 : selected.has(code);
    const count = code === 'all' ? allCount : counts.get(code) ?? 0;
    return `<button class="reimbursement-choice" id="reimbursement-${code}" type="button" data-reimbursement-choice="${code}" aria-pressed="${pressed}" aria-label="${escape(label)}${count === null ? '' : `, ${counted(count, 'caso', 'casos')}`}"${code === 'unidentified' ? ' title="Sem ressarcimento identificado nos dados importados"' : ''}><span>${escape(label)}</span>${count === null ? '' : `<span class="filter-option-count" aria-hidden="true">${number(count)}</span>`}</button>`;
  }).join('')}</div></div>`;
}
const refundSelection = new Map();
let refundSelectionScope = '', bulkReviewSaving = false;
const refundKey = row => JSON.stringify([row.storeId, row.caseId]);
function syncRefundSelectionScope() {
  const scope = JSON.stringify([state.view, state.storeId, state.from, state.to, state.query, state.mode, state.orderStatus, state.caseStatus, state.caseType, state.caseReimbursement]);
  if (scope !== refundSelectionScope) { refundSelection.clear(); refundSelectionScope = scope; updateRefundSelectionControls(); }
}
function selectableRefund(row) { return typeof row.caseId === 'string' && typeof row.storeId === 'string' && Number.isSafeInteger(row.review?.version) && row.review.version >= 0; }
function refundCheckboxMarkup(row) {
  return `<td class="selection-cell"><input type="checkbox" data-refund-select="${escape(row.caseId)}" data-store="${escape(row.storeId)}" aria-label="Selecionar reembolso ${escape(row.orderIds?.join(', ') || row.caseId)}" ${refundSelection.has(refundKey(row)) ? 'checked' : ''} ${selectableRefund(row) ? '' : 'disabled'}></td>`;
}
function refundBulkToolbar() {
  if (!state.refundBulkMode) return '<div class="bulk-selection-bar bulk-mode-entry"><button class="button compact" id="enter-refund-bulk" type="button">Gerenciar em massa</button></div>';
  return `<div class="bulk-selection-bar"><span id="refund-selected-count" role="status" aria-live="polite">${counted(refundSelection.size, 'selecionado', 'selecionados')}</span><span class="muted">Seleção por página · máximo de 100</span><button class="button compact" id="clear-refund-selection" type="button" ${refundSelection.size ? '' : 'disabled'}>Limpar seleção</button><button class="button compact primary" id="manage-refund-selection" type="button" ${refundSelection.size ? '' : 'disabled'}>Gerenciar selecionados</button><button class="button compact" id="exit-refund-bulk" type="button">Sair do gerenciamento</button></div>`;
}
function setRefundBulkMode(enabled) {
  if (state.view !== 'refunds' || !state.data) return;
  closeFilterMenus(); refundSelection.clear(); state.refundBulkMode = enabled;
  $('#content').innerHTML = financialCasesMarkup(state.data, 'refunds'); bindContent();
  $(enabled ? '#exit-refund-bulk' : '#enter-refund-bulk')?.focus({ preventScroll: true });
}
function updateRefundSelectionControls() {
  const inputs = [...document.querySelectorAll('#content [data-refund-select]')];
  for (const input of inputs) input.checked = refundSelection.has(refundKey({ storeId: input.dataset.store, caseId: input.dataset.refundSelect }));
  const eligible = inputs.filter(input => !input.disabled), checked = eligible.filter(input => input.checked).length;
  const page = $('#select-refund-page');
  if (page) { page.checked = eligible.length > 0 && checked === eligible.length; page.indeterminate = checked > 0 && checked < eligible.length; page.disabled = eligible.length === 0; }
  if ($('#refund-selected-count')) $('#refund-selected-count').textContent = counted(refundSelection.size, 'selecionado', 'selecionados');
  for (const id of ['clear-refund-selection', 'manage-refund-selection']) if ($(`#${id}`)) $(`#${id}`).disabled = refundSelection.size === 0;
}
function bindRefundSelection() {
  if (state.view !== 'refunds') return;
  $('#enter-refund-bulk')?.addEventListener('click', () => setRefundBulkMode(true));
  $('#exit-refund-bulk')?.addEventListener('click', () => setRefundBulkMode(false));
  if (!state.refundBulkMode) return;
  const rows = (state.data?.items || []).filter(selectableRefund);
  const add = row => refundSelection.set(refundKey(row), { storeId: row.storeId, caseId: row.caseId, expectedVersion: row.review.version });
  document.querySelectorAll('#content [data-refund-select]').forEach(input => input.addEventListener('change', () => {
    const row = rows.find(item => item.caseId === input.dataset.refundSelect && item.storeId === input.dataset.store);
    if (!row) return;
    if (!input.checked) refundSelection.delete(refundKey(row));
    else if (refundSelection.size >= 100 && !refundSelection.has(refundKey(row))) showMessage('Selecione até 100 reembolsos por vez.', 'warning');
    else if (!refundSelection.has(refundKey(row))) add(row);
    updateRefundSelectionControls();
  }));
  $('#select-refund-page')?.addEventListener('change', event => {
    const missing = rows.filter(row => !refundSelection.has(refundKey(row)));
    if (!event.target.checked) for (const row of rows) refundSelection.delete(refundKey(row));
    else if (refundSelection.size + missing.length > 100) showMessage('Esta página ultrapassaria o limite de 100 selecionados. Selecione os reembolsos individualmente ou limpe a seleção.', 'warning');
    else for (const row of missing) add(row);
    updateRefundSelectionControls();
  });
  $('#clear-refund-selection')?.addEventListener('click', () => { refundSelection.clear(); updateRefundSelectionControls(); });
  $('#manage-refund-selection')?.addEventListener('click', openBulkReview);
  updateRefundSelectionControls();
}
async function openBulkReview() {
  syncRefundSelectionScope();
  const items = [...refundSelection.values()].map(item => ({ ...item }));
  if (!items.length || items.length > 100 || state.view !== 'refunds' || !state.refundBulkMode) return;
  const scope = refundSelectionScope, dialog = $('#bulk-review-dialog');
  if (dialog.open) return;
  $('#bulk-review-body').innerHTML = '<div class="loading-state"><span class="spinner"></span>Carregando status disponíveis…</div>';
  dialog.showModal();
  try { await refreshReviewSettings(); }
  catch { if (dialog.open) $('#bulk-review-body').innerHTML = '<div class="notice error">Não foi possível carregar os status. Feche e tente novamente.</div>'; return; }
  if (!dialog.open || scope !== refundSelectionScope) return;
  $('#bulk-review-body').innerHTML = `<p>${counted(items.length, 'reembolso selecionado', 'reembolsos selecionados')} ${items.length === 1 ? 'receberá' : 'receberão'} o status escolhido.</p><p class="detail-info">Somente o status do acompanhamento será alterado. Anotações individuais e valores financeiros serão preservados. Não envia solicitações à Amazon.</p><div id="bulk-review-message" role="status" aria-live="polite"></div><form id="bulk-review-form" class="case-review-form"><label for="bulk-review-status">Novo status<select id="bulk-review-status" required><option value="" selected>Escolha o status</option>${reviewChoices('refunds').map(item => `<option value="${escape(item.code)}">${escape(item.label)}</option>`).join('')}</select></label><p id="bulk-review-confirmation" class="detail-info">Escolha um status para conferir a alteração.</p><div class="bulk-review-actions"><button class="button" type="button" id="cancel-bulk-review">Cancelar</button><button class="button primary" type="submit" id="apply-bulk-review" disabled>Aplicar status</button></div></form>`;
  $('#bulk-review-status').addEventListener('change', event => {
    const valid = reviewChoiceValid('refunds', event.target.value);
    $('#apply-bulk-review').disabled = !valid;
    $('#bulk-review-confirmation').textContent = valid ? `Aplicar “${reviewLabel(event.target.value, 'refunds')}” a ${counted(items.length, 'reembolso', 'reembolsos')}.` : 'Escolha um status para conferir a alteração.';
  });
  $('#cancel-bulk-review').addEventListener('click', () => { if (!bulkReviewSaving) dialog.close(); });
  $('#bulk-review-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget, status = $('#bulk-review-status').value;
    if (bulkReviewSaving || !reviewChoiceValid('refunds', status)) return;
    syncRefundSelectionScope();
    if (scope !== refundSelectionScope) { dialog.close(); showMessage('Os filtros mudaram. Selecione novamente os reembolsos.', 'warning'); return; }
    bulkReviewSaving = true; $('#close-bulk-review').disabled = true;
    for (const control of form.elements) control.disabled = true;
    $('#apply-bulk-review').textContent = 'Salvando…';
    try {
      const result = await api('/api/reviews/bulk', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': state.csrf }, body: JSON.stringify({ kind: 'refunds', items, status }) });
      refundSelection.clear(); dialog.close(); await loadView();
      showMessage(`${counted(result.updatedCount ?? items.length, 'reembolso atualizado', 'reembolsos atualizados')}.${result.unchangedCount ? ` ${counted(result.unchangedCount, 'já estava', 'já estavam')} nesse status.` : ''}`);
    } catch (error) {
      if (error.code === 'REVIEW_CONFLICT' || error.code === 'BULK_NOT_FOUND') {
        refundSelection.clear(); dialog.close(); await loadView();
        showMessage(`${error.code === 'REVIEW_CONFLICT' ? 'Um dos acompanhamentos foi alterado em outra sessão.' : 'Um dos casos não está mais disponível.'} Nenhum reembolso foi alterado nesta operação. A lista foi recarregada; selecione novamente os casos.`, 'warning');
      } else {
        $('#bulk-review-message').innerHTML = '<p class="inline-warning">Não foi possível concluir a alteração. Confira a lista antes de tentar novamente; as versões serão verificadas ao salvar.</p>';
        for (const control of form.elements) control.disabled = false;
        $('#apply-bulk-review').textContent = 'Aplicar status';
      }
    } finally { bulkReviewSaving = false; $('#close-bulk-review').disabled = false; }
  });
  $('#bulk-review-status').focus();
}
function financialCasesMarkup(data, kind) {
  const rows = data.items || [], total = data.total ?? rows.length, summary = data.summary || {};
  const refund = kind === 'refunds', amountLabel = refund ? 'Reembolso' : 'Desconto registrado';
  const caseDateLabel = refund ? 'data original do reembolso' : 'data do lançamento financeiro';
  const periodExplanation = `Todos os casos importados, incluindo os que estão sem ${caseDateLabel}. Os valores mostram o caso inteiro.`;
  return `${coverageNotice()}${summary.excludedPendingCaseCount > 0 ? `<div class="notice">${icon('clock')}<span>${counted(summary.excludedPendingCaseCount, 'caso com pagamento pendente fora', 'casos com pagamento pendente fora')} dos indicadores financeiros. O acompanhamento local foi preservado.</span></div>` : ''}<div class="notice">${icon('info')}<span>${periodExplanation} Status e anotações são controles locais.</span></div>
  ${summary.undatedExcludedCount > 0 ? `<div class="notice warning">${icon('info')}<span>${counted(summary.undatedExcludedCount, 'caso', 'casos')} sem ${caseDateLabel} conhecida ${summary.undatedExcludedCount === 1 ? 'ficou' : 'ficaram'} fora do período.${refund ? ' A data de liberação financeira não substitui a data original.' : ''}<br><button class="button compact" type="button" data-financial-all>Ver todos, incluindo sem data</button></span></div>` : ''}
  <section class="metric-grid" aria-label="Resumo dos casos selecionados">${metric('Casos encontrados', number(summary.caseCount ?? total), `${counted(summary.eventCount, 'evento', 'eventos')} · ${counted(summary.movementCount, 'movimento', 'movimentos')}`, refund ? 'refund' : 'money')}${metric(amountLabel, currencyValues(summary.byCurrency, 'totalCents'), 'Total dos casos selecionados · moedas separadas', 'money', true, (summary.byCurrency?.length || 0) > 1)}${metric(refund ? 'Novos' : 'Pendentes', number(summary.pendingCount), `${number(summary.inReviewCount)} em análise · ${number(summary.waitingAmazonCount)} aguardando Amazon`, 'clock')}${metric('Resolvidos', number(summary.resolvedCount), refund ? `${counted(summary.requestSafeTCount, 'marcado', 'marcados')} para solicitar SAFE-T` : 'Situação registrada no acompanhamento local', 'check')}</section>
  ${summary.unknownEventDateCount > 0 ? `<p class="footnote">${counted(summary.unknownEventDateCount, 'caso selecionado tem', 'casos selecionados têm')} ${caseDateLabel} incompleta.</p>` : ''}
  <section class="panel"><div class="table-toolbar"><label class="search-box">${icon('search')}<span class="sr-only">Pesquisar pedido, produto, SKU ou identificador</span><input id="search" type="search" maxlength="200" placeholder="Pesquisar pedido, produto, SKU ou identificador" value="${escape(state.query)}" autocomplete="off"></label><div class="table-filters">${financialFilterMarkup('case-status-filter', 'Status da análise', data.statusOptions, state.caseStatus, state.caseStatusLabel, 'Todos os status', kind)}${!refund ? financialFilterMarkup('case-type-filter', 'Tipo de lançamento', data.typeOptions, state.caseType, state.caseTypeLabel, 'Todos os tipos', kind) : ''}<span class="result-count">${number(total)} ${total === 1 ? 'caso' : 'casos'}</span></div></div>
  ${refund ? reimbursementChoicesMarkup(data) + refundBulkToolbar() : ''}
  ${rows.length ? `<div class="table-scroll"><table><thead><tr>${refund && state.refundBulkMode ? '<th class="selection-cell"><input id="select-refund-page" type="checkbox" aria-label="Selecionar todos os reembolsos desta página"></th>' : ''}<th>${refund ? 'Reembolso original' : 'Data do lançamento'}</th><th>Pedido / produto</th>${refund ? '<th>Status do pedido</th>' : ''}<th>Tipo</th><th class="numeric">${amountLabel}</th>${refund ? '<th>Ressarcimento</th>' : ''}<th>Status da análise</th><th>Acompanhamento</th></tr></thead><tbody>${rows.map(row => `<tr>${refund && state.refundBulkMode ? refundCheckboxMarkup(row) : ''}<td>${financialCaseDates(row, kind)}${isMultipleStores(state.storeId) ? `<small>${escape(storeName(row.storeId))}</small>` : ''}</td><td class="product-cell">${financialCaseOrder(row)}</td>${refund ? `<td>${financialCaseOrderStatus(row)}${financialReturnLinksMarkup(row)}</td>` : ''}<td>${financialCaseTypeMarkup(row)}<small>${counted(refund ? row.refundCount : row.eventCount, refund ? 'reembolso' : 'evento', refund ? 'reembolsos' : 'eventos')} · ${counted(row.movementCount, 'movimento', 'movimentos')}</small></td><td class="numeric">${financialCaseAmounts(row)}${row.allocation === 'multiple-orders-unallocated' ? '<small>Vários pedidos · sem rateio</small>' : ''}</td>${refund ? `<td>${reimbursementMarkup(row)}</td>` : ''}<td>${reviewBadge(row.review, kind)}${row.review?.updatedAt ? `<small>Atualizado em ${escape(date(row.review.updatedAt, true))}</small>` : ''}</td><td><button class="button compact" data-financial-case="${escape(row.caseId)}" data-case-kind="${kind}" data-store="${escape(row.storeId)}">Detalhes / gerenciar</button></td></tr>`).join('')}</tbody></table></div>` : empty(refund ? 'Nenhum reembolso encontrado' : 'Nenhuma cobrança não identificada', 'Ajuste a busca ou os filtros. A ausência se refere somente aos dados importados.')}${pagination(total, rows.length)}</section>
  <p class="footnote">${refund ? 'Reembolso original e liberação financeira vinculados contam como um único fato. O impacto líquido inclui os componentes informados pela Amazon; não é confirmação de depósito bancário.' : 'Este menu reúne cobranças ainda não identificadas. Armazenamento FBA e publicidade (ADS) são exibidos no Dashboard. O desconto registrado preserva o sinal e a moeda informados pela Amazon. Comissões e fretes incluídos nas vendas continuam no detalhe do pedido.'}</p>${coverageMarkup(data)}`;
}
function financialCaseTransactions(row, kind) {
  if (financialExcluded(row)) return pendingPaymentMarkup();
  const transactions = [...(row.transactions || [])].sort((a, b) => String(a.postedAt || '').localeCompare(String(b.postedAt || '')));
  if (!transactions.length) return '<p class="detail-info">Nenhum movimento disponível para detalhamento.</p>';
  return transactions.map(tx => financialExcluded(tx) ? `<div class="transaction">${pendingPaymentMarkup()}</div>` : `<details class="transaction"><summary><span class="transaction-heading"><strong>${escape(tx.isReleaseMovement ? 'Liberação financeira' : kind === 'refunds' ? 'Reembolso original' : financialTypeLabel(tx.type, kind))}</strong><small>${tx.originalPostedAt ? `Data original: ${escape(date(tx.originalPostedAt, true))}` : 'Data original não disponível'}${tx.isReleaseMovement ? ` · Movimento: ${escape(date(tx.postedAt, true))}` : ''}</small></span>${amount(tx.totalCents, tx.currency)}</summary><div class="transaction-body"><p class="detail-info">Situação financeira: ${escape(statusLabels[tx.status] || tx.status || 'Não informada')}.</p>${tx.isReleaseMovement ? '<p class="inline-warning">Liberação financeira do mesmo evento; não representa um novo reembolso ou cobrança.</p>' : ''}${tx.countsInTotal === false || tx.superseded ? '<p class="inline-warning">Este movimento não é somado novamente ao total do caso.</p>' : ''}${tree(tx.breakdowns)}${tx.items?.length ? `<details><summary class="detail-info">Detalhamento por item</summary>${tx.items.map(item => `<div class="detail-product"><span>${escape(item.sku || item.asin || 'Item sem identificador')}</span>${amount(item.totalCents, item.currency)}</div>${tree(item.breakdowns)}`).join('')}</details>` : ''}<p class="transaction-id">Identificador: ${escape(tx.transactionId)}</p></div></details>`).join('');
}
function financialReviewHistory(row, kind) {
  const history = [...(row.reviewHistory || [])].sort((a, b) => b.version - a.version);
  return `<section class="detail-section"><h3>Histórico do acompanhamento</h3>${history.length ? history.map(entry => `<details class="transaction"><summary><span class="transaction-heading"><strong>${escape(reviewLabel(entry.status, kind))}</strong><small>${escape(date(entry.changedAt, true))}${entry.previousStatus && entry.previousStatus !== entry.status ? ` · Antes: ${escape(reviewLabel(entry.previousStatus, kind))}` : ' · Anotações atualizadas'}</small></span></summary><div class="transaction-body"><p class="detail-info">${entry.notes ? escape(entry.notes).replace(/\n/g, '<br>') : 'Sem anotações nesta revisão.'}</p></div></details>`).join('') : '<p class="detail-info">Nenhuma alteração de acompanhamento registrada.</p>'}</section>`;
}
function financialCaseReviewSection(row, kind) {
  const review = row.review || {}, validVersion = Number.isSafeInteger(review.version) && review.version >= 0;
  if (kind === 'refunds') return `<section class="detail-section"><h3>Acompanhamento em Gerenciar reembolsos</h3><p class="detail-info">Este detalhe financeiro e o histórico anterior ficam disponíveis somente para consulta. O acompanhamento atual é feito em Gerenciar reembolsos.</p>${(row.orderIds || []).map(orderId => `<button type="button" class="button compact" data-manage-refund-order="${escape(orderId)}" data-store="${escape(row.storeId)}">Gerenciar pedido ${escape(orderId)}</button>`).join(' ')}${!row.orderIds?.length ? '<p class="detail-info">O vínculo com um pedido ainda não foi identificado nos dados importados. Investigue o lançamento em Cobranças.</p>' : ''}<h3>Anotações anteriores</h3><p class="detail-info">${review.notes ? escape(review.notes).replace(/\n/g, '<br>') : 'Sem anotações anteriores.'}</p></section>`;
  return `<section class="detail-section"><h3>Acompanhamento local</h3><p class="detail-info">Organização interna. Não envia solicitações à Amazon.</p><div id="case-review-message" role="status" aria-live="polite"></div><form id="case-review-form" class="case-review-form"><label for="case-review-status">Status da análise<select id="case-review-status" name="status" required>${reviewOptionsMarkup(kind, review)}</select></label><label for="case-review-notes">Anotações<textarea id="case-review-notes" name="notes" rows="6" maxlength="2000" aria-describedby="case-notes-help">${escape(review.notes || '')}</textarea></label><p id="case-notes-help" class="detail-info">Até 2.000 caracteres. Registre o que foi conferido e os próximos passos.</p><button id="case-review-save" class="button primary" type="submit" ${validVersion ? '' : 'disabled'}>Salvar acompanhamento</button></form>${validVersion ? '' : '<p class="inline-warning">A versão do acompanhamento não está disponível. Recarregue o caso antes de editar.</p>'}</section>`;
}
function legacyFinancialReviewSections(row) {
  return (row.legacyReviews || []).map(legacy => `<section class="detail-section"><h3>${legacy.kind === 'charges' ? 'Histórico anterior em Cobranças' : 'Histórico anterior do reembolso'}</h3><p class="detail-info">Registro preservado somente para consulta; independente do acompanhamento atual.</p>${reviewBadge(legacy.review, legacy.kind || 'refunds')}<p class="detail-info">${legacy.review?.notes ? escape(legacy.review.notes).replace(/\n/g, '<br>') : 'Sem anotações anteriores.'}</p></section>${financialReviewHistory({ reviewHistory: legacy.history || [] }, legacy.kind || 'refunds')}`).join('');
}
function financialCaseDetailMarkup(row, kind) {
  const refund = kind === 'refunds', review = row.review || {};
  const validVersion = Number.isSafeInteger(review.version) && review.version >= 0;
  return `<div class="detail-meta"><span>${escape(storeName(row.storeId))}</span>${refund ? `<span>Histórico anterior: ${reviewBadge(review, kind)}</span>` : reviewBadge(review, kind)}</div><section class="detail-section"><h3>${refund ? 'Reembolso' : row.type === 'Refund' ? 'Reembolso sem pedido' : row.financialEffect === 'credit' ? 'Crédito/ajuste vinculado à cobrança' : 'Desconto registrado'}</h3><div>${financialCaseAmounts(row)}</div><p class="detail-info">${counted(refund ? row.refundCount : row.eventCount, refund ? 'reembolso identificado' : 'evento identificado', refund ? 'reembolsos identificados' : 'eventos identificados')} · ${counted(row.movementCount, 'movimento financeiro', 'movimentos financeiros')}.</p><div class="detail-info">${financialCaseDates(row, kind)}</div>${row.lastMovementAt ? `<p class="detail-info">Última movimentação financeira: ${escape(date(row.lastMovementAt, true))}.</p>` : ''}${!row.eventDateKnown ? '<p class="inline-warning">Há data original não disponível. A movimentação financeira posterior não define a data original.</p>' : ''}${row.allocation === 'multiple-orders-unallocated' ? '<p class="inline-warning">Este caso está associado a vários pedidos. O valor não foi rateado entre eles.</p>' : ''}</section>
  <section class="detail-section"><h3>Pedido vinculado</h3>${!refund && row.type === 'Refund' ? '<p class="detail-info">Pedido não identificado nos dados importados. Confira o vínculo deste reembolso antes de concluir a análise.</p>' : ''}<div class="detail-info">${financialCaseOrder(row)}</div>${refund ? `<p class="detail-info">Status do pedido</p>${financialCaseOrderStatus(row)}` : ''}</section>
  ${refund ? financialReturnLinksMarkup(row, true) + reimbursementDetailMarkup(row) : ''}
  ${financialCaseReviewSection(row, kind)}
  <section class="detail-section"><h3>Movimentos financeiros</h3><p class="detail-info">Os componentes explicam o total; não são somados novamente entre si. Valores de moedas diferentes permanecem separados.</p>${financialCaseTransactions(row, kind)}</section>${financialReviewHistory(row, kind)}${legacyFinancialReviewSections(row)}<p class="transaction-id">Caso: ${escape(row.caseId)}</p>`;
}
