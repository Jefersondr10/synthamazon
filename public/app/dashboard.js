'use strict';
// Visão geral: estoque FBA resumido e composição financeira.
// Scripts clássicos carregados em ordem por index.html; compartilham o escopo global.
let fbaStockRequest = 0;
async function openFbaStock() {
  const dialog = $('#fba-stock-dialog'), body = $('#fba-stock-detail'), request = ++fbaStockRequest;
  const storeId = state.storeId;
  body.innerHTML = '<div class="loading-state">Carregando estoque FBA…</div>';
  if (!dialog.open) dialog.showModal();
  try {
    let data, offset = 0; const items = [];
    do {
      data = await api(`/api/inventory?${new URLSearchParams({storeId,limit:'500',offset:String(offset)})}`);
      if (!dialog.open || request !== fbaStockRequest) return;
      if (data.hasMore && !data.items?.length) throw new Error('INCOMPLETE_INVENTORY');
      items.push(...(data.items || [])); offset += data.items?.length || 0;
    } while (data.hasMore);
    const summary = inventorySummary(data);
    body.innerHTML = `<div class="fba-stock-summary"><div><strong>${number(summary.usableQuantity)} unidades</strong><span>${number(items.length)} SKUs · ${escape(storeSelectionLabel(storeId))}</span></div><span>Consultado em ${escape(date(data.observationRange?.to,true))}</span></div>${inventoryCoverageNotice(data)}<label class="search-box fba-stock-search">${icon('search')}<span class="sr-only">Pesquisar no estoque FBA</span><input id="fba-stock-search" type="search" placeholder="Pesquisar produto, SKU ou ASIN" aria-label="Pesquisar no estoque FBA"></label><div id="fba-stock-list"></div><p class="footnote">Total apto: disponível + entrada + transferência e processamento. Reservas de pedidos, indisponíveis e unidades em investigação ficam fora desse saldo. O total original da Amazon continua detalhado por produto.</p>`;
    const render = () => {
      const query = $('#fba-stock-search').value.trim().toLocaleLowerCase('pt-BR');
      const selected = items.filter(item => !query || [item.title,item.sellerSku,item.asin].some(value => String(value || '').toLocaleLowerCase('pt-BR').includes(query)))
        .sort((a,b) => (b.totalQuantity ?? -1)-(a.totalQuantity ?? -1) || String(a.sellerSku).localeCompare(String(b.sellerSku)));
      $('#fba-stock-list').innerHTML = `<div class="table-scroll"><table><thead><tr><th>Produto / SKU</th><th class="numeric">Disponível</th><th class="numeric">Reservado</th><th class="numeric">Em entrada</th><th class="numeric">Indisponível</th><th class="numeric">Total Amazon apto</th><th>Custo do estoque</th></tr></thead><tbody>${selected.map(item => { const d = item.inventoryDetails || {}, inbound = [d.inboundWorkingQuantity,d.inboundShippedQuantity,d.inboundReceivingQuantity]; return `<tr><td class="product-cell"><strong>${escape(item.title || item.sellerSku || 'Produto sem descrição')}</strong><small>SKU: ${escape(item.sellerSku || 'Não informado')} · ASIN: ${inventoryAsinLink(item.asin, 'Não informado')}</small>${isMultipleStores(storeId) ? `<small>${escape(storeName(item.storeId))}</small>` : ''}</td><td class="numeric">${qty(d.fulfillableQuantity,true)}</td><td class="numeric">${qty(d.reservedQuantity?.totalReservedQuantity)}</td><td class="numeric">${qty(inbound.every(Number.isSafeInteger) ? inbound.reduce((a,b)=>a+b,0) : null)}</td><td class="numeric">${qty(d.unfulfillableQuantity?.totalUnfulfillableQuantity)}</td><td class="numeric"><strong>${qty(inventoryQuantities(item).usableQuantity)}</strong></td><td class="product-cost-cell">${productCostMarkup(item.cost, true)}</td></tr>`; }).join('') || '<tr><td colspan="7">Nenhum produto encontrado.</td></tr>'}</tbody></table></div>`;
      prepareTables($('#fba-stock-list')); layout.paginateNodes($('#fba-stock-list'), 'tbody tr', 5);
    };
    $('#fba-stock-search').addEventListener('input',render); render();
  } catch {
    if (dialog.open && request === fbaStockRequest) body.innerHTML = '<p class="notice error">Não foi possível carregar o estoque. Feche e tente novamente.</p>';
  }
}

function dashboardMarkup(data, inventory) {
  const counts = data.counts || {}, financial = data.financeByCurrency || [], revenue = data.salesRevenue || {};
  const gross = revenue.grossByCurrency || [], net = revenue.netByCurrency || [];
  const cardCount = (value, label) => `<span class="metric-count"><strong>${number(value || 0)}</strong> ${escape(label)}</span>`;
  const txRows = (data.byType || []).filter(row => String(row.type).toLowerCase() !== 'transfer');
  return `${currentBalancesMarkup(data, inventory)}<section class="dashboard-section" aria-label="Resultado do período">${sectionHeading('02', 'Resultado do período', `${date(state.from)} a ${date(state.to)}`)}<div class="metric-grid period-metrics" aria-label="Indicadores do período">
    ${metric('Faturamento bruto', currencyValues(gross, 'grossCents'), `${cardCount(revenue.orderCount, 'pedidos')}Valor das mercadorias vendidas${revenue.missingGrossOrderCount ? `<br>${number(revenue.missingGrossOrderCount)} pedidos com valor da mercadoria pendente` : ''}`, 'orders', false, gross.length > 1)}
    ${metric('Faturamento líquido', currencyValues(net, 'netCents'), `${cardCount(revenue.netOrderCount, 'pedidos com lançamentos')}Taxas e frete descontados${revenue.missingNetOrderCount ? `<br>${number(revenue.missingNetOrderCount)} pedidos com líquido ainda não identificado` : ''}${revenue.unclassifiedFeeCount ? `<br>${number(revenue.unclassifiedFeeCount)} cobranças a identificar não incluídas` : ''}`, 'money', true, net.length > 1)}
    ${metric('Reembolsos', currencyValues(financial, 'refundCents'), `${cardCount(counts.refunds, 'reembolsos')}${number(counts.refundedOrders || 0)} pedidos vinculados · impacto líquido dos reembolsos`, 'refund', false, financial.length > 1)}
    ${metric('Movimentos de repasse', currencyValues(financial, 'transferCents'), 'Registro Amazon · conferir crédito no banco', 'transfer', false, financial.length > 1)}
  </div>
  <p class="footnote">Faturamento dos pedidos criados no período. O líquido usa os lançamentos conhecidos dessas vendas, inclusive valores a liberar, e não desconta reembolsos, ADS ou armazenamento. Reembolsos e demais despesas seguem a data do lançamento.</p>
  ${platformExpenseCards(data)}</section>
  <section class="dashboard-section" aria-label="Detalhamento financeiro">${sectionHeading('03', 'Detalhamento financeiro', 'Explore a composição dos valores')}<div class="two-column"><section class="panel"><div class="panel-head"><div><h2>Movimentação no período</h2><p>Líquido de vendas, reembolsos, cobranças e ajustes</p></div><span class="legend"><i class="legend-dot"></i>Líquido diário</span></div><div class="panel-body">${chartMarkup(data.daily)}</div></section>
  <section class="panel"><div class="panel-head"><div><h2>Composição financeira</h2></div></div><div class="panel-body">${txRows.length ? txRows.map(row => compositionButton(txLabels[row.type] || row.type, amount(row.totalCents, row.currency), { bucket: 'type', type: row.type, currency: row.currency, count: row.count })).join('') : '<p class="footnote">Nenhum lançamento importado para o período.</p>'}
    ${compositionButton('Líquido registrado', currencyValues(financial, 'netCents'), { bucket: 'net', total: true })}
    ${financial.map(row => `${compositionButton('Lançamentos liberados', amount(row.releasedCents, row.currency), { bucket: 'released', currency: row.currency })}${compositionButton('Lançamentos diferidos', amount(row.deferredCents, row.currency), { bucket: 'deferred', currency: row.currency })}`).join('')}
    <p class="footnote">Os valores usam o último estado conhecido de cada lançamento. Não representam o saldo disponível da conta nem a confirmação de depósito bancário.</p></div></section></div></section>
  <section class="panel"><div class="panel-head"><div><h2>Pedidos e integração de custos</h2><p>Pedidos criados dentro do período selecionado</p></div><button class="text-link" data-go="orders">Ver pedidos ${icon('arrow')}</button></div><div class="panel-body"><div class="health-grid"><div class="health-cell"><span>Pedidos</span><strong>${number(counts.orders ?? 0)}</strong><small>Na base importada</small></div><div class="health-cell"><span>Sem valor de venda</span><strong>${number(counts.ordersWithoutTotal ?? 0)}</strong><small>Informação pendente</small></div><div class="health-cell"><span>Custos dos produtos</span><strong>Estoque Origem</strong><small>Consulte o custo e o resultado em cada pedido</small></div></div><p class="footnote">Cada pedido conserva o custo registrado para sua venda; os pedidos antigos usam a base inicial da integração. Produtos sem correspondência ficam com custo pendente.</p></div></section><details class="data-explainer"><summary>Sobre os dados · cobertura, custos e pagamentos pendentes</summary>${coverageNotice()}${financialExclusionSummary(counts)}${coverageMarkup(data)}</details>`;
}
function compositionButton(label, value, { bucket, type, currency, count, total = false }) {
  return `<button type="button" class="breakdown-row composition-trigger ${total ? 'breakdown-total' : ''}" data-composition-bucket="${bucket}" ${type ? `data-composition-type="${escape(type)}"` : ''} ${currency ? `data-composition-currency="${escape(currency)}"` : ''} data-composition-label="${escape(label)}" aria-label="Ver lançamentos: ${escape(label)}${currency ? ` (${escape(currency)})` : ''}"><span class="breakdown-name">${type ? `<i class="type-dot ${({ Shipment: 'shipment', Refund: 'refund', ServiceFee: 'fee', Adjustment: 'adjustment' })[type] || ''}"></i>` : ''}<span>${escape(label)}${count !== undefined ? `<small>${counted(count, 'lançamento', 'lançamentos')}</small>` : ''}</span></span><span class="composition-row-value"><strong>${value}</strong>${icon('arrow')}</span></button>`;
}

let compositionSelection = null, compositionRequest = 0;
function compositionItemsMarkup(data, selected) {
  const period = selected.from || selected.to ? `${selected.from ? date(`${selected.from}T12:00:00-03:00`) : 'Início'} até ${selected.to ? date(`${selected.to}T12:00:00-03:00`) : 'hoje'}` : 'Todo histórico';
  return `<div class="composition-scope"><span>${escape(selected.storeLabel)} · ${escape(period)}</span><small>Por data do lançamento · horário de Brasília</small></div><div class="composition-summary"><span>${counted(data.total, 'lançamento', 'lançamentos')}</span><strong>${data.totals?.length ? currencyValues(data.totals, 'totalCents') : selected.currency ? amount('0', selected.currency) : '—'}</strong></div>${data.items?.length ? `<div class="composition-columns" aria-hidden="true"><span>Data</span><span>Pedido / situação</span><span>Tipo</span><span>Valor</span><span></span></div><div class="composition-entries">${data.items.map(tx => `<details class="composition-entry"><summary><span>${escape(date(tx.postedAt, true))}</span><span>${tx.orderIds?.length ? tx.orderIds.map(id => escape(id)).join('<br>') : 'Sem pedido vinculado'}<small>${escape(statusLabels[tx.status] || tx.status || 'Situação não informada')}${selected.storeId === 'all' ? ` · ${escape(storeName(tx.storeId))}` : ''}</small></span><span>${escape(txLabels[tx.type] || tx.type || 'Lançamento')}</span>${amount(tx.totalCents, tx.currency)}<span class="composition-chevron">${icon('chevron')}</span></summary><div class="composition-entry-body">${tx.linkedOrders?.length ? `<div class="composition-orders">${tx.linkedOrders.map(order => `${order.available ? `<button type="button" class="button compact" data-composition-order="${escape(order.orderId)}" data-store="${escape(tx.storeId)}">Ver pedido ${escape(order.orderId)}</button>` : `<span>${escape(order.orderId)} · pedido ainda não importado</span>`}<button type="button" class="copy-order composition-copy" data-copy-order="${escape(order.orderId)}" data-store="${escape(tx.storeId)}" aria-label="Copiar número do pedido ${escape(order.orderId)}">${icon('copy')}<span>Copiar pedido</span></button>`).join('')}</div>` : ''}${tx.orderIds?.length > 1 ? '<p class="detail-info">Lançamento vinculado a vários pedidos; valor total sem rateio.</p>' : ''}${transactionNotice(tx)}${tx.breakdowns?.length ? `<h3>Composição do lançamento</h3>${tree(tx.breakdowns)}` : '<p class="detail-info">Sem componentes detalhados informados pela Amazon.</p>'}${tx.items?.length ? `<details class="composition-item-details"><summary>Detalhamento por item</summary>${tx.items.map(item => `<div class="detail-product"><span>${escape(item.sku || item.asin || 'Item sem identificador')}</span>${amount(item.totalCents, item.currency)}</div>${tree(item.breakdowns)}`).join('')}</details>` : ''}<p class="transaction-id">Identificador: ${escape(tx.transactionId)}</p></div></details>`).join('')}</div>` : '<p class="detail-info">Nenhum lançamento compõe esse valor no período selecionado.</p>'}<div class="composition-pagination"><span>${data.total ? `${number(data.offset + 1)}–${number(data.offset + data.items.length)} de ${number(data.total)}` : '0 lançamentos'}</span><div><button type="button" class="button compact" data-composition-page="${Math.max(0, data.offset - data.limit)}" ${data.offset === 0 ? 'disabled' : ''}>Anterior</button><button type="button" class="button compact" data-composition-page="${data.offset + data.limit}" ${data.hasMore ? '' : 'disabled'}>Próxima</button></div></div>`;
}
async function loadCompositionPage(offset = 0) {
  const selected = compositionSelection, dialog = $('#composition-dialog'), request = ++compositionRequest;
  if (!selected) return;
  selected.offset = offset;
  const body = $('#composition-detail');
  body.innerHTML = '<div class="loading-state"><span class="spinner"></span>Carregando lançamentos…</div>';
  body.setAttribute('aria-busy', 'true');
  const query = new URLSearchParams(selected.query); query.set('limit', '6'); query.set('offset', String(offset));
  try {
    const data = await api(`/api/dashboard/transactions?${query}`);
    if (!dialog.open || request !== compositionRequest) return;
    body.innerHTML = compositionItemsMarkup(data, selected);
    body.querySelectorAll('[data-composition-page]').forEach(button => button.addEventListener('click', () => loadCompositionPage(Number(button.dataset.compositionPage))));
    body.querySelectorAll('[data-copy-order]').forEach(button => button.addEventListener('click', () => copyOrderNumber(button)));
    body.querySelectorAll('[data-composition-order]').forEach(button => button.addEventListener('click', () => openOrder(button.dataset.store, button.dataset.compositionOrder)));
    body.scrollTop = 0;
  } catch {
    if (!dialog.open || request !== compositionRequest) return;
    body.innerHTML = '<p class="notice error">Não foi possível carregar os lançamentos.</p><button type="button" class="button" id="retry-composition">Tentar novamente</button>';
    $('#retry-composition').addEventListener('click', () => loadCompositionPage(offset));
  } finally { if (request === compositionRequest) body.removeAttribute('aria-busy'); }
}
function openComposition(button) {
  const { compositionBucket: bucket, compositionType: type, compositionCurrency: currency, compositionLabel: label } = button.dataset;
  compositionSelection = { query: params({ bucket, type, currency }).toString(), storeId: state.storeId,
    storeLabel: storeSelectionLabel(), from: state.from, to: state.to, currency };
  $('#composition-title').textContent = label;
  const dialog = $('#composition-dialog'); if (!dialog.open) dialog.showModal();
  loadCompositionPage();
}
