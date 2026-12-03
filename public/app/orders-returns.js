'use strict';
// Pedidos, devoluções de clientes e itens devolvidos ao vendedor.
// Scripts clássicos carregados em ordem por index.html; compartilham o escopo global.
function orderQuantity(order) {
  const values = (order.items || []).map(item => item.quantityOrdered);
  if (!values.length || values.some(value => !Number.isSafeInteger(value) || value < 0)) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  return Number.isSafeInteger(total) ? total : null;
}
function orderNumberMarkup(order) {
  return `<span class="order-id-control"><button class="order-link" data-order="${escape(order.orderId)}" data-store="${escape(order.storeId)}">${escape(order.orderId)}</button><button class="copy-order" type="button" data-copy-order="${escape(order.orderId)}" data-store="${escape(order.storeId)}" aria-label="Copiar número do pedido ${escape(order.orderId)}">${icon('copy')}<span class="copy-label">Copiar número</span></button></span>`;
}
function costBasis(cost) {
  return cost?.basis === 'initial' ? 'Custo fixado · base inicial' : 'Custo fixado na venda';
}
function costPending(cost) {
  return !cost?.connected ? 'Conexão de custos pendente' : cost.reason === 'store-unlinked' ? 'Loja sem vínculo de custo' : cost.reason === 'product-unlinked' ? 'Vincular produto no estoque' : cost.reason === 'awaiting-capture' ? 'Aguardando registro do custo' : 'Custo não registrado';
}
function productCostMarkup(cost, inventory = false) {
  if (cost?.totalCents == null) return `<span class="muted">Custo pendente</span><small>${escape(!inventory && cost?.reason === 'product-unlinked' ? 'Vincular nos detalhes do pedido' : costPending(cost))}</small>`;
  return `<span class="product-cost-value">${amount(cost.totalCents, 'BRL')}</span><small>${inventory ? 'Valor do estoque apto' : escape(costBasis(cost))}</small>${inventory && cost.unitCostCents != null ? `<small>${money(cost.unitCostCents, 'BRL')} / unidade</small>` : ''}${cost.stale ? '<small class="inline-warning">Atualização de custo pendente</small>' : ''}`;
}
function orderResultMarkup(cost) {
  if (cost?.resultCents == null) return '<span class="muted">—</span><small>Aguardando custo ou líquido da venda</small>';
  return `${amount(cost.resultCents, 'BRL')}<small>Após custo fixado do produto</small>`;
}
function stockCostSummary(cost) {
  if (!cost?.connected || cost.itemCount > 0 && cost.missingCount === cost.itemCount) return '<span class="muted">Custo pendente</span><small>Vincule os produtos e seus custos no Estoque Origem</small>';
  if (!cost.stockComplete && !cost.itemCount) return '<span class="muted">Estoque incompleto</span>';
  const partial = cost.totalCents === null;
  return `${amount(partial ? cost.knownTotalCents : cost.totalCents, 'BRL')}${partial ? `<small>Valor parcial · ${cost.missingCount ? counted(cost.missingCount, 'produto com custo pendente', 'produtos com custo pendente') : 'estoque incompleto'}</small>` : '<small>Custo médio · Estoque Origem</small>'}${cost.stale ? '<small class="inline-warning">Atualização de custos pendente</small>' : ''}`;
}
function orderCostDetail(order) {
  const cost = order.cost;
  return `<section class="detail-section order-costs"><h3>Custo e resultado da venda</h3><div class="cost-detail-grid"><div><span>Custo dos produtos</span>${productCostMarkup(cost)}</div><div><span>Resultado da venda</span>${orderResultMarkup(cost)}</div></div><p class="detail-info">${cost?.totalCents == null ? (cost?.reason === 'store-unlinked' ? 'A origem dos custos desta loja ainda não foi configurada.' : 'Há produtos com custo pendente. Use “Vincular produto” abaixo para conferir os vínculos. Os custos vêm do sistema de estoque.') : cost?.basis === 'initial' ? 'Custo atual registrado como base inicial para este pedido. Alterações futuras no estoque não mudam esse custo.' : 'Custo registrado conforme o valor vigente na data da venda. Alterações futuras no estoque não mudam esse custo.'} O resultado desconta o custo dos produtos do líquido da venda, com taxas e frete. Reembolsos, ADS, armazenamento e despesas gerais ficam fora deste resultado.</p>${cost?.observedAt ? `<small class="detail-info">Custos consultados em ${escape(date(cost.observedAt, true))}.</small>` : ''}</section>`;
}
function ordersTable(data) {
  const items = data.items || [], total = data.total ?? items.length;
  return `${coverageNotice()}<section class="panel"><div class="table-toolbar"><label class="search-box">${icon('search')}<span class="sr-only">Pesquisar pedido, produto, SKU ou ASIN</span><input id="search" type="search" maxlength="200" placeholder="Pesquisar pedido, produto, SKU ou ASIN" value="${escape(state.query)}" autocomplete="off"></label><div class="table-filters"><label><span class="sr-only">Modalidade de envio</span><select id="mode-filter" aria-label="Modalidade de envio"><option value="all">Todas as modalidades</option><option value="DBA" ${state.mode === 'DBA' ? 'selected' : ''}>DBA</option><option value="FBA" ${state.mode === 'FBA' ? 'selected' : ''}>FBA</option><option value="MFN" ${state.mode === 'MFN' ? 'selected' : ''}>Envio próprio</option><option value="unknown" ${state.mode === 'unknown' ? 'selected' : ''}>Não identificada</option></select></label>${orderStatusFilterMarkup(data)}<label><span class="sr-only">Líquido do pedido</span><select id="order-net-filter" aria-label="Líquido do pedido">${[['all', 'Todos os pedidos'], ['positive', 'Líquido positivo'], ['receivable', 'A receber — não liberado']].map(([value, label]) => `<option value="${value}" ${state.orderNet === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label><span class="result-count">${number(total)} ${total === 1 ? 'pedido' : 'pedidos'}</span></div></div>
    ${items.length ? `<div class="table-scroll"><table class="orders-table"><thead><tr><th>Pedido / data</th><th>Produto</th><th>Status</th><th>Envio</th><th class="numeric">Valor da venda</th><th class="numeric">${state.orderNet === 'receivable' ? 'Líquido a receber' : 'Líquido registrado'}</th><th>Custo dos produtos</th><th>Resultado da venda</th></tr></thead><tbody>${items.map(order => { const first = order.items?.[0], fin = getOrderFinancial(order), excluded = financialExcluded(order); return `<tr data-order-card="${escape(order.orderId)}" data-order-row="${escape(order.orderId)}" data-store="${escape(order.storeId)}" tabindex="0" aria-label="Ver detalhes do pedido ${escape(order.orderId)}"><td>${orderNumberMarkup(order)}<small>${escape(date(order.createdAt, true))}</small>${isMultipleStores(state.storeId) ? `<small>${escape(storeName(order.storeId))}</small>` : ''}</td><td class="product-cell"><span class="product-name">${escape(first?.title || 'Produto sem descrição')}</span><small>${escape(first?.sku || first?.asin || 'Identificador não informado')}${order.items.length > 1 ? ` · +${order.items.length - 1} itens` : ''}</small><span class="product-quantity"><span>Quantidade</span><strong>${number(orderQuantity(order))}</strong></span></td><td>${orderDisplayStatusMarkup(order)}</td><td>${modeBadge(order.fulfillmentMode)}</td><td class="numeric">${excluded ? pendingPaymentMarkup() : order.grandTotalCents !== null && order.grandTotalCents !== undefined ? amount(order.grandTotalCents, order.currency) : '<span class="muted">Valor não informado</span>'}</td><td class="numeric">${excluded ? pendingPaymentMarkup() : `${fin.length ? fin.map(row => amount(state.orderNet === 'receivable' ? row.deferredCents : row.netCents, row.currency)).join('<br>') : '<span class="muted">Sem lançamento</span>'}<small>${number(order.financial?.linkedTransactionCount ?? order.financial?.transactionCount ?? 0)} eventos encontrados</small>`}</td><td class="product-cost-cell">${productCostMarkup(order.cost)}</td><td class="product-cost-cell">${orderResultMarkup(order.cost)}</td></tr>`; }).join('')}</tbody></table></div>` : empty('Nenhum pedido encontrado', 'Tente outro período, termo de pesquisa, modalidade ou status. Um período sem dados importados não comprova ausência de vendas.')}
    ${pagination(total, items.length)}</section><p class="footnote">A lista usa a data de criação do pedido. ${state.orderNet === 'receivable' ? 'A receber considera somente o saldo positivo de lançamentos ainda não liberados pela Amazon.' : 'O líquido reúne os lançamentos conhecidos desse pedido, inclusive os de outras datas.'} Sem lançamento significa ausência na base importada. O custo de cada pedido fica fixado. Pedidos anteriores à integração usam o custo registrado na vinculação inicial. O resultado da venda não inclui reembolsos nem despesas gerais.</p>${coverageMarkup(data)}`;
}
function customerReturnOrder(row) {
  const id = row.orderId;
  return `${id ? `<span class="order-id-control"><span class="order-link">${escape(id)}</span><button class="copy-order" type="button" data-copy-order="${escape(id)}" aria-label="Copiar número do pedido ${escape(id)}">${icon('copy')}<span class="copy-label">Copiar número</span></button></span>` : '<span class="muted">Pedido não informado</span>'}<small class="product-name">${escape(row.productName || 'Produto não informado')}</small><small>SKU: ${escape(row.sku || 'Não informado')}</small>${row.asin ? `<small>ASIN: ${escape(row.asin)}</small>` : ''}`;
}
function customerReturnDates(row) {
  return `${row.requestedAt ? `<span>Solicitação: ${escape(date(row.requestedAt))}</span>` : ''}${row.receivedAt ? `<small>Recebimento: ${escape(date(row.receivedAt))}</small>` : ''}${!row.requestedAt && !row.receivedAt ? '<span class="muted">Não informado</span>' : ''}`;
}
function customerReturnTracking(row) {
  const tracking = row.tracking || {};
  const label = tracking.label || statusLabels[tracking.status] || tracking.status;
  const code = String(row.trackingNumber || '').trim().toUpperCase();
  const correios = /correios/i.test(row.carrier || '') && /^[A-Z]{2}\d{9}[A-Z]{2}$/.test(code);
  const reference = correios
    ? `<a class="tracking-external-link" href="https://www.linkcorreios.com.br/${encodeURIComponent(code)}" target="_blank" rel="noopener noreferrer" title="Consultar no Link Correios — abre em nova aba" aria-label="Rastrear ${escape(code)} no Link Correios">${escape(row.trackingNumber)} <span aria-hidden="true">↗</span></a><small>Consultar no Link Correios</small>`
    : row.trackingNumber ? `<span>Código: ${escape(row.trackingNumber)}</span>` : '<span class="muted">Código de rastreio não informado</span>';
  return `${reference}${row.carrier ? `<small>${escape(row.carrier)}</small>` : ''}${label ? `<small>Status do rastreio: ${escape(label)}</small>` : '<small>Sem atualização de rastreio disponível</small>'}${tracking.updatedAt ? `<small>Evento em: ${escape(date(tracking.updatedAt, true))}</small>` : ''}${tracking.observedAt ? `<small>Consultado em: ${escape(date(tracking.observedAt, true))}</small>` : ''}`;
}
// Display translations only; the imported reasonCode remains unchanged for analysis.
const customerReturnReasons = {
  'CR-DEFECTIVE': 'Produto com defeito ou mau funcionamento',
  'CR-UNWANTED_ITEM': 'Cliente não deseja mais o produto',
  'CR-ORDERED_WRONG_ITEM': 'Compra realizada por engano',
  'CR-SWITCHEROO': 'Produto diferente do pedido',
  'CR-NOT_COMPATIBLE': 'Produto incompatível com o uso pretendido',
  'CR-QUALITY_UNACCEPTABLE': 'Qualidade ou desempenho insatisfatório',
  'AMZ-PG-BAD-DESC': 'Produto diferente da descrição do anúncio',
  'CR-MISSING_PARTS': 'Peças faltando ou quebradas',
  'CR-FOUND_BETTER_PRICE': 'Encontrou preço melhor',
  'CR-DAMAGED_BY_FC': 'Dano associado à embalagem inadequada',
  'CR-DAMAGED_BY_CARRIER': 'Dano durante o transporte',
  'CR-MISSED_ESTIMATED_DELIVERY': 'Prazo estimado de entrega não cumprido',
  'CR-NO_REASON_GIVEN': 'Motivo não informado pelo cliente',
  DEFECTIVE: 'Produto com defeito', UNWANTED_ITEM: 'Cliente não deseja mais o produto',
  QUALITY_UNACCEPTABLE: 'Qualidade insatisfatória', FOUND_BETTER_PRICE: 'Encontrou preço melhor',
  UNDELIVERABLE_UNKNOWN: 'Entrega não realizada — motivo não informado',
};
function customerReturnReason(row, detail = false) {
  const code = row.reasonCode;
  if (!code) return '<span class="muted">Não informado pela Amazon</span>';
  const label = customerReturnReasons[code];
  if (detail) return `<div class="return-reason-detail"><span class="return-reason">${escape(label || code)}</span>${label ? `<div class="return-reason-code"><span>Código original</span><code>${escape(code)}</code></div>` : ''}</div>`;
  return `<span class="return-reason" title="${escape(code)}">${escape(label || code)}</span>`;
}
function customerReturnField(label, value, wide = false) {
  return `<div class="return-fact${wide ? ' return-fact-wide' : ''}"><dt>${escape(label)}</dt><dd>${value}</dd></div>`;
}
function customerReturnRefund(row, detail = false) {
  if (financialExcluded(row) || financialExcluded(row.refund)) return pendingPaymentMarkup();
  const refund = row.refund;
  if (refund?.status !== 'recorded') return '<span class="muted">Não identificado nos dados importados</span>';
  const reported = refund.source === 'return-report';
  const count = refund.source === 'financial-transactions' && Number.isFinite(refund.count) && refund.count >= 0 ? `<small>${counted(refund.count, 'reembolso identificado', 'reembolsos identificados')}</small>` : '';
  const dates = refund.latestPostedAt ? `<small>Lançamento: ${escape(date(refund.latestPostedAt, true))}</small>${refund.hasUnknownOriginalDate ? '<small>Há data original não disponível</small>' : ''}` : '<small>Data original não disponível</small>';
  if (detail) return `<div class="return-refund-top">${badge(reported ? 'Informado no relatório de devolução' : 'Reembolso registrado', 'good')}<div class="return-refund-amount">${currencyValues(refund.byCurrency, 'totalCents')}</div></div><dl class="return-facts return-refund-facts">${customerReturnField('Data do lançamento', refund.latestPostedAt ? `${escape(date(refund.latestPostedAt, true))}${refund.hasUnknownOriginalDate ? '<small>Há data original não disponível</small>' : ''}` : '<span class="muted">Data original não disponível</span>')}${count ? customerReturnField('Lançamentos identificados', number(refund.count)) : ''}</dl>`;
  return `${badge(reported ? 'Informado no relatório de devolução' : 'Reembolso registrado', 'good')}<small>${currencyValues(refund.byCurrency, 'totalCents')}</small>${dates}${count}`;
}
function customerReturnCoverage(coverage) {
  const missing = !coverage || coverage.state === 'missing';
  const text = missing ? 'Devoluções ainda não consultadas: os relatórios necessários não estão disponíveis na base importada. Isso não significa ausência de devoluções.' : coverage.state === 'partial' ? 'Cobertura parcial: algumas fontes de devoluções ainda não estão disponíveis. A lista mostra somente os registros importados.' : 'A lista contém as devoluções dos relatórios importados. A cobertura de cada modalidade depende das fontes disponíveis.';
  const sourceStatusLabels = { IMPORTED: 'Importado', IN_QUEUE: 'Na fila de consulta', IN_PROGRESS: 'Consulta em andamento', DONE: 'Pronto para importar', CANCELLED: 'Consulta cancelada', FATAL: 'Consulta não concluída', FAILED: 'Consulta não concluída', NOT_COLLECTED: 'Não consultado', AVAILABLE: 'Disponível', MISSING: 'Não consultado', NOT_REQUESTED: 'Não consultado', PENDING: 'Pendente', ERROR: 'Consulta não concluída' };
  return `<div class="notice ${missing || coverage?.state === 'partial' ? 'warning' : ''}">${icon('info')}<span>${text}</span></div>${coverage?.sources?.length ? `<details class="coverage-details"><summary>Fontes de devoluções</summary>${coverage.sources.map(source => `<p>${escape(source.label || source.reportType || 'Fonte não informada')} · ${escape(sourceStatusLabels[String(source.status || '').toUpperCase()] || source.status || 'Não informado')}${Number.isSafeInteger(source.importedWindows) && Number.isSafeInteger(source.totalWindows) && source.totalWindows > 0 ? ` · Períodos importados: ${number(source.importedWindows)} de ${number(source.totalWindows)}` : ''}${source.observedAt ? ` · Consultado em ${escape(date(source.observedAt, true))}` : ''}</p>`).join('')}</details>` : ''}`;
}
function customerReturnsMarkup(data) {
  const rows = data.items || [], total = data.total ?? rows.length, summary = data.summary || {};
  const missing = !data.coverage || data.coverage.state === 'missing';
  return `${customerReturnCoverage(data.coverage)}<p class="footnote">Todo o histórico de devoluções importado, incluindo registros sem data. O status da devolução e o rastreio são informações separadas.</p><section class="panel"><div class="table-toolbar"><label class="search-box">${icon('search')}<span class="sr-only">Pesquisar pedido, produto, SKU, ASIN ou rastreio</span><input id="search" type="search" maxlength="200" placeholder="Pesquisar pedido, produto, SKU ou rastreio" value="${escape(state.query)}" autocomplete="off"></label><div class="table-filters"><label><span class="sr-only">Modalidade de envio</span><select id="mode-filter" aria-label="Modalidade de envio"><option value="all">Todas as modalidades</option>${[['FBA', 'FBA'], ['DBA', 'DBA'], ['MFN', 'Envio próprio'], ['unknown', 'Não identificada']].map(([code, label]) => `<option value="${code}" ${state.mode === code ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label><span class="sr-only">Reembolso ao cliente</span><select id="customer-refund-filter" aria-label="Reembolso ao cliente"><option value="all">Todos</option><option value="recorded" ${state.customerRefund === 'recorded' ? 'selected' : ''}>Com reembolso registrado</option><option value="not_found" ${state.customerRefund === 'not_found' ? 'selected' : ''}>Sem reembolso identificado</option></select></label>${localReviewFilterMarkup(data, 'customer-returns')}<span class="result-count">${counted(total, 'devolução', 'devoluções')}</span></div></div>${rows.length ? `<div class="table-scroll"><table><thead><tr><th>Data</th><th>Pedido / produto</th><th>Envio</th><th>Rastreio da devolução</th><th>Status da devolução</th><th>Motivo da devolução</th><th>Reembolso ao cliente</th><th>Status da análise</th><th>Acompanhamento</th></tr></thead><tbody>${rows.map(row => `<tr><td>${customerReturnDates(row)}${isMultipleStores(state.storeId) ? `<small>${escape(storeName(row.storeId))}</small>` : ''}</td><td class="product-cell">${customerReturnOrder(row)}<small>Quantidade: ${number(row.quantity)}</small></td><td>${modeBadge(row.fulfillmentMode)}</td><td>${customerReturnTracking(row)}</td><td>${badge(row.returnStatus || 'Não informado')}<small>${escape(row.sourceLabel || 'Fonte não informada')}</small></td><td class="return-reason-cell">${customerReturnReason(row)}</td><td>${customerReturnRefund(row)}</td><td>${reviewBadge(row.review, 'customer-returns')}</td><td><div class="row-actions">${localReviewButton('customer-returns', row.storeId, row.returnId)}<button type="button" class="button compact" data-customer-return="${escape(row.returnId)}" data-store="${escape(row.storeId)}">Detalhes</button></div></td></tr>`).join('')}</tbody></table></div>` : empty(missing ? 'Devoluções ainda não consultadas' : 'Nenhuma devolução encontrada nos dados importados', missing ? 'A consulta dos relatórios permitirá exibir os registros disponíveis.' : 'Confira a busca e os filtros. A ausência se refere somente às fontes importadas.')}<div class="bulk-selection-bar"><span>${counted(summary.refundedCount ?? 0, 'com reembolso registrado', 'com reembolso registrado')}</span><span>${counted(summary.withoutRefundCount ?? 0, 'sem reembolso identificado', 'sem reembolso identificado')}</span></div>${pagination(total, rows.length)}</section>`;
}
function customerReturnDetailMarkup(row) {
  const dates = `${row.requestedAt ? customerReturnField('Data da solicitação', escape(date(row.requestedAt))) : ''}${row.receivedAt ? customerReturnField('Data do recebimento', escape(date(row.receivedAt))) : ''}${!row.requestedAt && !row.receivedAt ? customerReturnField('Data da devolução', '<span class="muted">Não informada</span>') : ''}`;
  return `<section class="detail-section returned-order-metadata" aria-label="Resumo da devolução"><dl><div><dt>Modalidade</dt><dd>${modeBadge(row.fulfillmentMode)}</dd></div><div><dt>Status da devolução</dt><dd>${badge(row.returnStatus || 'Não informado')}</dd></div><div><dt>Quantidade</dt><dd>${number(row.quantity)}</dd></div><div><dt>Loja</dt><dd>${escape(storeName(row.storeId))}</dd></div></dl></section>
  <div class="customer-return-essentials" data-return-section="Devolução e rastreio">
  <section class="detail-section return-detail-panel customer-return-facts"><h3>Devolução</h3><dl class="return-facts">${dates}${customerReturnField('Tipo de devolução', escape(row.returnType || 'Não informado'))}${customerReturnField('Autorização de devolução (RMA)', `<span class="return-reference">${escape(row.rmaId || 'Não informado')}</span>`)}${customerReturnField('Motivo informado pela Amazon', customerReturnReason(row, true), true)}</dl></section>
  <section class="detail-section return-detail-panel customer-return-tracking"><h3>Rastreio da devolução</h3><div class="return-tracking-summary">${customerReturnTracking(row)}</div><details class="customer-return-tracking-help"><summary>Sobre este rastreio</summary><p class="detail-info">O rastreio é exibido apenas quando vinculado ao código desta devolução. O status da solicitação não representa um evento de transporte.</p></details></section>
  </div><div class="customer-return-accounting" data-return-section="Reembolso e pedido"><div class="customer-return-pair">
  <section class="detail-section return-detail-panel"><h3>Reembolso ao cliente</h3>${customerReturnRefund(row, true)}${financialExcluded(row) ? '' : `<p class="detail-info return-detail-note">${row.refund?.source === 'return-report' ? 'Informação de reembolso fornecida pelo relatório de devolução.' : row.refund?.source === 'financial-transactions' ? 'Lançamentos financeiros identificados para o pedido.' : 'A identificação depende dos dados importados.'} Não confirma depósito bancário nem ressarcimento ao vendedor.</p>`}</section>
  <section class="detail-section return-detail-panel"><h3>Pedido e produto</h3><div class="return-product-summary">${customerReturnOrder(row)}</div></section></div>
  ${localReviewSummary(row, 'customer-returns', row.returnId, { compact: true })}
  <p class="footnote customer-return-source">Fonte: ${escape(row.sourceLabel || 'Não informada')} · Consultado em ${escape(date(row.observedAt, true))}.</p></div>`;
}
let customerReturnRequest = 0;
function openCustomerReturnGroup(storeId, orderId, records) {
  const returns = [...new Map(records.filter(row => row.orderId === orderId && row.returnId).map(row => [row.returnId, row])).values()];
  if (!returns.length) { showMessage('O registro da devolução não está disponível. Atualize a lista e tente novamente.', 'warning'); return; }
  return openCustomerReturn(storeId, returns[0].returnId, { orderId, returns });
}
async function openCustomerReturn(storeId, returnId, related = null) {
  const request = ++customerReturnRequest, dialog = $('#customer-return-dialog');
  $('#customer-return-title').textContent = 'Detalhes da devolução';
  $('#customer-return-detail').innerHTML = '<div class="loading-state"><span class="spinner"></span>Carregando devolução…</div>';
  if (!dialog.open) dialog.showModal();
  try {
    const row = await api(`/api/customer-returns/${encodeURIComponent(returnId)}?${new URLSearchParams({ storeId })}`);
    if (!dialog.open || request !== customerReturnRequest) return;
    if (row.returnId !== returnId || row.storeId !== storeId || related && row.orderId !== related.orderId) throw new Error('INVALID_RETURN_RESPONSE');
    $('#customer-return-title').textContent = row.orderId ? `Pedido ${row.orderId}` : 'Detalhes da devolução';
    const choices = related?.returns?.length > 1 ? `<nav class="return-detail-choices" aria-label="Devoluções deste pedido">${related.returns.map((item, index) => `<button type="button" class="button compact ${item.returnId === returnId ? 'primary' : ''}" data-related-return-detail="${escape(item.returnId)}" aria-pressed="${item.returnId === returnId}">Devolução ${index + 1}${item.requestedAt || item.receivedAt ? ` · ${escape(date(item.requestedAt || item.receivedAt))}` : ''}</button>`).join('')}</nav>` : '';
    $('#customer-return-detail').innerHTML = choices + customerReturnDetailMarkup(row);
    layout.tabbedSections($('#customer-return-detail'), node => node.dataset.returnSection, { label: 'Informações da devolução' });
    $('#customer-return-detail').querySelectorAll('[data-related-return-detail]').forEach(button => button.addEventListener('click', () => openCustomerReturn(storeId, button.dataset.relatedReturnDetail, related)));
    bindLocalReviewButtons($('#customer-return-detail'));
    $('#customer-return-detail').querySelectorAll('[data-copy-order]').forEach(button => button.addEventListener('click', () => copyOrderNumber(button)));
  } catch (error) { if (dialog.open && request === customerReturnRequest) $('#customer-return-detail').innerHTML = `<div class="notice error">${escape(error.message)}</div>`; }
}
function returnDetectionMarkup(row) {
  if (row.detectionKind !== 'transition' || !row.transitionDetectedAt || !Number.isFinite(Date.parse(row.transitionDetectedAt))) return '';
  return `<strong>Mudança detectada em</strong><span>${escape(date(row.transitionDetectedAt, true))}</span><small>Observação do sistema; não é a hora exata da transportadora.</small>`;
}
function returnRefundMarkup(refund, row) {
  if (financialExcluded(row) || financialExcluded(refund)) return pendingPaymentMarkup();
  if (refund?.status !== 'recorded') return `<span class="muted">Não encontrado nos dados importados</span>`;
  const unknownOriginal = refund.hasUnknownOriginalDate || refund.hasUndatedTransactions;
  const originalDate = refund.latestPostedAt ? `<small>${unknownOriginal ? 'Última data original conhecida' : 'Último reembolso original'}: ${escape(date(refund.latestPostedAt, true))}</small>` : '<small>Data original não disponível</small>';
  const movementDate = refund.latestMovementPostedAt && refund.latestMovementPostedAt !== refund.latestPostedAt ? `<small>Última movimentação financeira: ${escape(date(refund.latestMovementPostedAt, true))}</small>` : '';
  return `${badge('Reembolso registrado', 'good')}${originalDate}${unknownOriginal && refund.latestPostedAt ? '<small>Há reembolso com data original não disponível.</small>' : ''}${movementDate}<small>${number(refund.count)} ${refund.count === 1 ? 'reembolso identificado' : 'reembolsos identificados'}</small>`;
}
function returnAlertMarkup(row) {
  if (financialExcluded(row)) return pendingPaymentMarkup();
  const alert = row.alert || {};
  if (row.detectionKind !== 'transition') return `${badge('Conferir data na Amazon', 'amber')}<small>Sem contagem iniciada: data da alteração não identificada.</small>`;
  if (row.refund?.status === 'recorded' && (!row.refund.latestPostedAt || row.refund.hasUnknownOriginalDate || row.refund.hasUndatedTransactions)) return `${badge('Conferir data na Amazon', 'amber')}<small>Data original do reembolso não disponível. Sem contagem iniciada.</small>`;
  if (alert.state === 'needs-confirmation') return `${badge('Conferir data na Amazon', 'amber')}<small>Referência do alerta ainda não confirmada. Sem contagem iniciada.</small>`;
  if (alert.state === 'pending-refund') return `${badge('Acompanhar reembolso', 'neutral')}<small>Reembolso não encontrado nos dados importados.</small>`;
  if (alert.basis !== 'internal-observation' || !alert.dueAt || Number.isNaN(Date.parse(alert.dueAt))) return `${badge('Conferir referência', 'amber')}<small>Data para o alerta interno não disponível.</small>`;
  const states = { open: ['Em acompanhamento', 'blue'], 'due-today': ['Alerta para hoje', 'amber'], overdue: ['Alerta interno vencido', 'red'] };
  const [label, color] = states[alert.state] || ['Conferir referência', 'neutral'];
  const remaining = Number.isInteger(alert.daysRemaining) && alert.daysRemaining > 0 ? `<small>${number(alert.daysRemaining)} ${alert.daysRemaining === 1 ? 'dia restante' : 'dias restantes'} na referência interna</small>` : '';
  return `${badge(label, color)}<small>Data interna: ${escape(date(alert.dueAt))}</small>${remaining}`;
}
function returnTrackingMarkup(row) {
  const detailed = statusLabels[row.detailedStatus] || row.detailedStatus;
  const status = statusLabels[row.status] || row.status;
  return `${badge(detailed || status || 'Status não informado', 'blue')}${row.detailedStatus && row.status && row.detailedStatus !== row.status ? `<small>${escape(status)}</small>` : ''}<small class="return-tracking-number">Código: ${escape(row.trackingNumber || 'Não informado')}</small><small>${number(row.returnedPackageCount)} de ${number(row.packageCount)} pacotes com devolução detectada</small>${row.partialReturn ? badge('Devolução parcial de pacotes', 'amber') : ''}`;
}
function returnMonitorMarkup(monitor) {
  const running = monitor?.state === 'running';
  const title = running ? (monitor.intervalMinutes === 60 ? 'Monitoramento horário em execução' : 'Monitoramento em execução') : monitor?.state === 'stopped' ? 'Monitoramento parado' : 'Monitoramento não confirmado';
  const schedule = running ? `<div class="return-monitor-times"><span>Última coleta concluída: <strong>${monitor.lastCompletedAt ? escape(date(monitor.lastCompletedAt, true)) : 'Primeira consulta em andamento'}</strong></span><span>Próxima consulta prevista: <strong>${monitor.nextRunAt ? escape(date(monitor.nextRunAt, true)) : 'Após concluir esta rodada'}</strong></span></div>` : '';
  return `<section class="return-monitor" aria-label="Monitoramento das devoluções"><div class="return-monitor-heading">${icon('clock')}<strong>${title}</strong>${badge(running ? 'Em execução' : monitor?.state === 'stopped' ? 'Parado' : 'Não confirmado', running ? 'good' : 'neutral')}</div>${schedule}<p>${running ? 'As consultas dependem de o computador e o sistema permanecerem ligados. O horário previsto pode mudar após falhas ou interrupções.' : 'Esta página mostra as observações já importadas. Não há confirmação de novas consultas automáticas em execução.'}</p>${monitor?.trackingLookbackDays ? `<p>Rastreio de pedidos DBA importados, criados nos últimos ${number(monitor.trackingLookbackDays)} dias. Pedidos alterados nos últimos ${number(monitor.orderLookbackDays)} dias, inclusive antigos. Financeiro: lançamentos dos últimos ${number(monitor.financialLookbackDays)} dias.</p>` : ''}${monitor?.lastErrorCode ? '<p class="inline-warning">A última tentativa encontrou uma falha. Confira a data da última coleta concluída.</p>' : ''}</section>`;
}
function returnPolicyMarkup(policy) {
  const counting = policy?.kind === 'calendar' ? 'Referência provisória de 5 dias corridos' : policy?.kind === 'business' ? 'Referência de 5 dias úteis' : 'Contagem de dias ainda a confirmar';
  return `${counting} para acompanhar SAFE-T. As datas de observação do rastreio e de lançamento do reembolso não são, necessariamente, as datas do evento e da notificação. Confira a elegibilidade e o prazo oficial na <a class="return-policy-link" href="https://sellercentral.amazon.com.br/help/hub/reference/GNGYMYPKATHYPHJN" target="_blank" rel="noopener noreferrer">política da Amazon</a>.`;
}
function returnsMarkup(data) {
  return returnedManagementModule.renderReturnedManagement(data, state, {
    number, money, date, badge, metric, icon, empty,
    pagination: (total, count) => pagination(total, count, returnedPageSize),
    orderNumber: orderNumberMarkup, tracking: returnTrackingMarkup, detection: returnDetectionMarkup,
    refund: returnRefundMarkup, alert: returnAlertMarkup, reviewBadge,
    reviewFilter: localReviewFilterMarkup, monitor: returnMonitorMarkup, policy: returnPolicyMarkup,
  });
}
function returnDetailMarkup(row, policy, order) {
  const refund = row.refund || {};
  const detection = returnDetectionMarkup(row);
  return `<section class="detail-section return-detail"><h3>Devolvido ao vendedor</h3><div class="return-detail-grid"><div><h4>Rastreamento</h4>${order.packages?.length ? `${orderTrackingMarkup(order)}<small>${number(row.returnedPackageCount)} de ${number(row.packageCount)} pacotes com devolução detectada</small>${row.partialReturn ? badge('Devolução parcial de pacotes', 'amber') : ''}` : `${returnTrackingMarkup(row)}<small>Última consulta: ${escape(date(order.trackingObservedAt || order.observedAt, true))}</small>`}</div>${detection ? `<div><h4>Detecção</h4>${detection}${row.previousObservedAt ? `<small>Consulta anterior: ${escape(date(row.previousObservedAt, true))}</small>` : ''}</div>` : ''}<div><h4>Reembolso ao cliente</h4>${returnRefundMarkup(refund, row)}${!financialExcluded(row) && refund.status === 'recorded' && refund.firstPostedAt ? `<small>Primeiro reembolso com data original conhecida: ${escape(date(refund.firstPostedAt, true))}</small>` : ''}</div><div><h4>Ressarcimento ao vendedor</h4>${reimbursementMarkup(row)}<small>Crédito registrado na Amazon; não confirma depósito bancário.</small></div><div><h4>Alerta interno (5 dias)</h4>${returnAlertMarkup(row)}${!financialExcluded(row) && row.detectionKind === 'transition' && row.alert?.referenceAt ? `<small>Referência observada em ${escape(date(row.alert.referenceAt, true))}</small>` : ''}</div></div><details class="return-date-explanation"><summary>Sobre as datas e o alerta interno</summary><p class="footnote">${returnPolicyMarkup(policy)} Reembolsos encontrados são do pedido e não comprovam cobertura de todos os pacotes.</p></details></section>`;
}
