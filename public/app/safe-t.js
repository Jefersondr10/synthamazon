'use strict';
// Conferência e abertura de solicitações SAFE-T.
// Scripts clássicos carregados em ordem por index.html; compartilham o escopo global.
const safeTClaimUrl = 'https://sellercentral.amazon.com.br/safet-claims/create-v2?ref_=ag_sfdcf_cont_safet';
function safeTClaimLink(row) {
  return `<a class="button compact" href="${safeTClaimUrl}" target="_blank" rel="noopener noreferrer" data-safe-t-claim="${escape(row.orderId)}" aria-label="Solicitar SAFE-T do pedido ${escape(row.orderId)} na Amazon, em nova aba">Solicitar SAFE-T ${icon('arrow')}</a>`;
}
function safeTOrderNumber(row) {
  return `<span class="order-id-control">${row.order ? `<button type="button" class="order-link" data-safe-t-order="${escape(row.orderId)}" data-store="${escape(row.storeId)}">${escape(row.orderId)}</button>` : `<span>${escape(row.orderId)}</span>`}<button class="copy-order" type="button" data-copy-order="${escape(row.orderId)}" aria-label="Copiar número do pedido ${escape(row.orderId)}">${icon('copy')}<span class="copy-label">Copiar número</span></button></span>`;
}
function safeTProductMarkup(product) {
  return `<span class="product-name">${escape(product?.title || 'Produto não informado')}</span><small>SKU: ${escape(product?.sku || 'Não informado')}</small>${product?.asin ? `<small>ASIN: ${escape(product.asin)}</small>` : ''}<span class="product-quantity"><span>Quantidade</span><strong>${number(product?.quantityOrdered)}</strong></span>`;
}
function safeTRefundDate(refund) {
  if (!refund?.dateKnown) return `<span class="muted">Data original não disponível${refund?.latestPostedAt ? ' ou incompleta' : ''}</span>${refund?.latestPostedAt ? `<small>Última data conhecida: ${escape(date(refund.latestPostedAt, true))}</small>` : ''}`;
  return escape(date(refund.latestPostedAt, true));
}
function safeTRefundMarkup(refund, row) {
  if (financialExcluded(row) || financialExcluded(refund)) return pendingPaymentMarkup();
  const unallocated = refund?.allocation === 'multiple-orders-unallocated';
  return `${unallocated ? '<span class="muted">Valor não rateado por pedido</span>' : currencyValues(refund?.byCurrency, 'totalCents')}${refund?.source === 'return-report' ? '<small>Informado no relatório de devolução</small>' : ''}${Number.isSafeInteger(refund?.count) ? `<small>${counted(refund.count, 'reembolso identificado', 'reembolsos identificados')}</small>` : ''}`;
}
function safeTCategoryOptions(data) {
  const choices = [], seen = new Set();
  for (const item of data.statusOptions || []) {
    if (typeof item.code !== 'string' || item.code.toLowerCase() === 'all' || seen.has(item.code)) continue;
    seen.add(item.code); choices.push(item);
  }
  for (const code of filterCodes(state.safeTStatus)) if (!seen.has(code)) choices.push({ code, label: state.safeTStatusLabels[code] || code, count: 0 });
  return choices;
}
function safeTCategoriesMarkup(data) {
  const selected = new Set(filterCodes(state.safeTStatus));
  const allCount = data.summary?.availableOrderCount ?? data.statusOptions?.find(item => item.code === 'all')?.count ?? (selected.size ? null : data.total);
  const choices = [{ code: 'all', label: 'Todos', count: allCount }, ...safeTCategoryOptions(data)];
  return `<div class="refund-reimbursement-bar safe-t-categories"><span class="filter-field-label">Situações identificadas</span><div class="reimbursement-choices" role="group" aria-label="Situações: selecione uma ou mais opções">${choices.map(item => `<button class="reimbursement-choice" id="safe-t-category-${escape(item.code)}" type="button" data-safe-t-category="${escape(item.code)}" aria-pressed="${item.code === 'all' ? selected.size === 0 : selected.has(item.code)}"><span>${escape(item.label || item.code)}</span>${Number.isSafeInteger(item.count) ? `<span class="filter-option-count">${number(item.count)}</span>` : ''}</button>`).join('')}</div><small class="muted">Um pedido pode aparecer em mais de uma situação. A lista reúne as opções selecionadas sem duplicar pedidos.</small></div>`;
}
function safeTMarkup(data) {
  const rows = data.items || [], total = data.total ?? rows.length;
  return `${coverageNotice()}<div class="notice">${icon('info')}<span>Esta lista ajuda na conferência; não confirma elegibilidade ao SAFE-T. O botão abre a Amazon e tenta copiar o pedido. Confira a conta e os requisitos antes de preencher. Nenhuma solicitação é enviada automaticamente.</span></div><p class="footnote">${state.from || state.to ? 'O período considera as datas originais de reembolso conhecidas. Casos sem data podem ser encontrados em Todo histórico.' : 'Todo o histórico importado, incluindo os pedidos sem data original de reembolso.'} Valores preservam o sinal informado e não confirmam depósito bancário.</p>${data.summary?.withoutDateCount > 0 ? `<p class="footnote">${counted(data.summary.withoutDateCount, 'pedido tem', 'pedidos têm')} data original de reembolso não disponível ou incompleta. ${state.from || state.to ? '<button type="button" class="button compact" data-financial-all>Ver todo o histórico</button>' : ''}</p>` : ''}<section class="panel"><div class="table-toolbar"><label class="search-box">${icon('search')}<span class="sr-only">Pesquisar pedido, produto, SKU ou ASIN</span><input id="search" type="search" maxlength="200" placeholder="Pesquisar pedido, produto, SKU ou ASIN" value="${escape(state.query)}" autocomplete="off"></label><div class="table-filters"><label><span class="sr-only">Modalidade de envio</span><select id="mode-filter" aria-label="Modalidade de envio"><option value="all">Todas as modalidades</option>${[['FBA', 'FBA'], ['DBA', 'DBA'], ['MFN', 'Envio próprio'], ['unknown', 'Não identificada']].map(([code, label]) => `<option value="${code}" ${state.mode === code ? 'selected' : ''}>${label}</option>`).join('')}</select></label><span class="result-count">${counted(total, 'pedido', 'pedidos')}</span></div></div>${safeTCategoriesMarkup(data)}${rows.length ? `<div class="table-scroll"><table class="safe-t-table"><thead><tr><th>Pedido</th><th>Data do reembolso</th><th>Produto</th><th>Envio</th><th>Status do pedido</th><th class="numeric">Reembolso</th><th>Ações</th></tr></thead><tbody>${rows.map(row => `<tr><td>${safeTOrderNumber(row)}${isMultipleStores(state.storeId) ? `<small>${escape(storeName(row.storeId))}</small>` : ''}</td><td>${safeTRefundDate(row.refund)}</td><td class="product-cell">${safeTProductMarkup(row.products?.[0])}${row.products?.length > 1 ? `<small>+${number(row.products.length - 1)} ${row.products.length === 2 ? 'produto' : 'produtos'}</small>` : ''}</td><td>${modeBadge(row.fulfillmentMode)}</td><td>${orderDisplayStatusMarkup({ ...row.order, displayStatus: row.displayStatus || row.order?.displayStatus })}</td><td class="numeric">${safeTRefundMarkup(row.refund, row)}</td><td><div class="safe-t-actions"><button type="button" class="button compact" data-safe-t-detail="${escape(row.orderId)}" data-store="${escape(row.storeId)}">Detalhes</button>${safeTClaimLink(row)}</div></td></tr>`).join('')}</tbody></table></div>` : empty('Nenhum pedido encontrado neste recorte', 'Ajuste o período, a busca ou as situações. A ausência se refere somente aos dados importados.')}${pagination(total, rows.length)}</section>`;
}
function safeTDetailMarkup(row) {
  const refundCases = row.refundCaseIds || [], returns = row.customerReturns || [];
  return `<div class="detail-meta"><span>${escape(storeName(row.storeId))}</span>${modeBadge(row.fulfillmentMode)}${orderDisplayStatusMarkup({ ...row.order, displayStatus: row.displayStatus || row.order?.displayStatus })}</div><section class="detail-section"><h3>Pedido</h3>${safeTOrderNumber(row)}${!row.order ? '<p class="detail-info">O pedido ainda não está disponível na base de pedidos importada.</p>' : ''}${(row.products?.length ? row.products : [null]).map(product => `<div class="safe-t-detail-product">${safeTProductMarkup(product)}</div>`).join('')}</section><section class="detail-section"><h3>Reembolso</h3>${safeTRefundMarkup(row.refund, row)}<p class="detail-info">${safeTRefundDate(row.refund)}</p><p class="detail-info">Os valores preservam a fonte e a moeda informadas; não confirmam depósito bancário.${row.refund?.allocation === 'multiple-orders-unallocated' ? ' O caso financeiro reúne vários pedidos; o valor não foi dividido entre eles.' : ''}</p>${refundCases.map((caseId, index) => `<button type="button" class="button compact" data-safe-t-refund="${escape(caseId)}" data-store="${escape(row.storeId)}">${refundCases.length > 1 ? `Ver reembolso ${index + 1}` : 'Ver reembolso'}</button>`).join(' ')}</section><section class="detail-section"><h3>Registros de devolução</h3>${returns.length ? returns.map((item, index) => `<div class="safe-t-related-record"><div><strong>Devolução ${index + 1}</strong><small>Status informado: ${escape(item.returnStatus || 'Não informado')}</small>${customerReturnDates(item)}</div><button type="button" class="button compact" data-safe-t-return="${escape(item.returnId)}" data-store="${escape(row.storeId)}">Ver devolução</button></div>`).join('') : '<p class="detail-info">Nenhum registro identificado em Devoluções nos dados importados.</p>'}${row.returnedToSeller ? `<div class="safe-t-related-record"><div><strong>Devolvido ao vendedor</strong><small>Detectado em ${escape(date(row.returnedToSeller.detectedAt, true))}</small>${row.returnedToSeller.returnStatusChanged ? '<small>O rastreio mudou após essa detecção.</small>' : ''}</div><button type="button" class="button compact" data-safe-t-returned="${escape(row.orderId)}" data-store="${escape(row.storeId)}">Ver registro</button></div>` : '<p class="detail-info">Nenhum registro identificado em Devolvido ao vendedor nos dados importados.</p>'}</section><section class="detail-section"><h3>Abrir solicitação na Amazon</h3><p class="detail-info">Confira a conta, o pedido e os requisitos na Amazon. Este atalho não confirma elegibilidade, não envia a solicitação e não altera o acompanhamento local.</p><div id="safe-t-action-message" role="status" aria-live="polite"></div>${safeTClaimLink(row)}</section>`;
}
function openSafeTDetail(storeId, orderId) {
  const row = state.view === 'safe-t' ? state.data?.items?.find(item => item.storeId === storeId && item.orderId === orderId) : null;
  if (!row) return;
  $('#safe-t-title').textContent = `Pedido ${orderId}`;
  $('#safe-t-detail').innerHTML = safeTDetailMarkup(row);
  bindSafeTButtons($('#safe-t-detail'));
  $('#safe-t-detail').querySelectorAll('[data-copy-order]').forEach(button => button.addEventListener('click', () => copyOrderNumber(button)));
  $('#safe-t-dialog').showModal();
}
function bindSafeTButtons(root) {
  const leave = action => { if ($('#safe-t-dialog').open) $('#safe-t-dialog').close(); action(); };
  root.querySelectorAll('[data-safe-t-claim]').forEach(link => link.addEventListener('click', () => openSafeTClaim(link)));
  root.querySelectorAll('[data-safe-t-detail]').forEach(button => button.addEventListener('click', () => openSafeTDetail(button.dataset.store, button.dataset.safeTDetail)));
  root.querySelectorAll('[data-safe-t-order]').forEach(button => button.addEventListener('click', () => leave(() => openOrder(button.dataset.store, button.dataset.safeTOrder))));
  root.querySelectorAll('[data-safe-t-return]').forEach(button => button.addEventListener('click', () => leave(() => openCustomerReturn(button.dataset.store, button.dataset.safeTReturn))));
  root.querySelectorAll('[data-safe-t-refund]').forEach(button => button.addEventListener('click', () => leave(() => openFinancialCase('refunds', button.dataset.store, button.dataset.safeTRefund))));
  root.querySelectorAll('[data-safe-t-returned]').forEach(button => button.addEventListener('click', () => leave(() => openRelatedReturns('returns', button.dataset.store, button.dataset.safeTReturned))));
}
async function openSafeTClaim(link) {
  // The real link opens through the user's click with noopener/noreferrer; no form is submitted.
  let copied = false;
  try { await writeOrderClipboard(link.dataset.safeTClaim, link); copied = true; } catch {}
  const message = copied ? 'Pedido copiado. Cole o número no campo Número do pedido e clique em Verificar Elegibilidade.' : 'Não foi possível copiar o pedido. Copie o número manualmente, cole no campo Número do pedido e clique em Verificar Elegibilidade.';
  const target = $('#safe-t-dialog').open ? $('#safe-t-action-message') : null;
  if (target) target.innerHTML = `<p class="${copied ? 'detail-info' : 'inline-warning'}">${escape(message)}</p>`;
  else showMessage(message, copied ? '' : 'warning');
  $('#copy-announcement').textContent = message;
}
