'use strict';
// Trechos de interface compartilhados: mensagens, selos, filtros, cobertura e saldos.
// Scripts clássicos carregados em ordem por index.html; compartilham o escopo global.
function showMessage(text, kind = '') { $('#message').innerHTML = text ? `<div class="notice ${escape(kind)}">${icon('info')}<span>${escape(text)}</span></div>` : ''; }
function empty(title, text) { return `<div class="empty-state">${icon('search')}<h2>${escape(title)}</h2><p>${escape(text)}</p></div>`; }
function badge(value, type = 'neutral') { return `<span class="badge ${type}">${escape(value)}</span>`; }
function orderStatusBadge(status) {
  const value = typeof status === 'string' ? status.trim() : '';
  if (!value) return badge('Não informado');
  const key = value.toUpperCase();
  const labels = { PENDING: 'Pagamento pendente', PENDING_AVAILABILITY: 'Pagamento pendente (pré-venda)', UNSHIPPED: 'Não enviado', PARTIALLY_SHIPPED: 'Enviado parcialmente', SHIPPED: 'Enviado', CANCELED: 'Cancelado', CANCELLED: 'Cancelado', UNFULFILLABLE: 'Não atendível' };
  const type = key === 'CANCELED' || key === 'CANCELLED' ? 'red' : key === 'PENDING' || key === 'PENDING_AVAILABILITY' ? 'amber' : key === 'SHIPPED' || key === 'PARTIALLY_SHIPPED' ? 'blue' : 'neutral';
  return badge(labels[key] || value, type);
}
function orderDisplayStatusMarkup(order) {
  const status = order.displayStatus;
  if (!status || typeof status.label !== 'string' || !status.label.trim()) return orderStatusBadge(order.status);
  const tone = ['neutral', 'good', 'amber', 'blue', 'red'].includes(status.tone) ? status.tone : 'neutral';
  const symbol = tone === 'good' ? 'check' : ['RETURNED_TO_SELLER', 'RETURNING_TO_SELLER', 'REJECTED_BY_BUYER'].includes(status.code) ? 'refund' : tone === 'red' ? 'close' : tone === 'amber' ? 'clock' : 'orders';
  return `<span class="order-display-status"><span class="status-card ${tone}" data-order-status="${escape(status.code)}"><span class="status-symbol">${icon(symbol)}</span><span class="status-label">${escape(status.label)}</span></span>${status.partial || status.code === 'MULTIPLE_PACKAGE_STATUSES' ? `<small>${escape(status.description || 'Parte dos pacotes do pedido')}</small>` : status.description ? `<span class="sr-only">${escape(status.description)}</span>` : ''}</span>`;
}
function filterCodes(value) {
  const codes = String(value || '').split(',').map(code => code.trim()).filter(Boolean);
  if (codes.some(code => code.toLowerCase() === 'all')) return [];
  return codes.filter((code, index) => codes.findIndex(other => other.toLowerCase() === code.toLowerCase()) === index);
}
function multiFilterMarkup(id, label, options, selected, knownLabels = {}, unit = 'casos') {
  const codes = filterCodes(selected), selectedKeys = new Set(codes.map(code => code.toLowerCase()));
  const rows = [], seen = new Set();
  for (const option of options || []) {
    if (typeof option.code !== 'string' || !option.code || option.code.toLowerCase() === 'all' || seen.has(option.code.toLowerCase())) continue;
    seen.add(option.code.toLowerCase()); rows.push(option);
  }
  for (const code of codes) if (!seen.has(code.toLowerCase())) rows.push({ code, label: knownLabels[code.toLowerCase()] || knownLabels[code] || code, count: 0 });
  return `<label><span class="sr-only">${escape(label)}</span><select id="${id}" aria-label="${escape(label)}" data-filter-multiple="true" data-count-unit="${escape(unit)}" multiple><option value="all" ${codes.length ? '' : 'selected'}>Todos</option>${rows.map(option => `<option value="${escape(option.code)}" data-label="${escape(option.label || option.code)}" ${selectedKeys.has(option.code.toLowerCase()) ? 'selected' : ''}>${escape(option.label || option.code)} (${number(option.count ?? 0)})</option>`).join('')}</select></label>`;
}
function selectedFilterCsv(select) { return [...select.selectedOptions].map(option => option.value).filter(code => code !== 'all').join(',') || 'all'; }
function orderStatusFilterMarkup(data) {
  return multiFilterMarkup('order-status-filter', 'Status do pedido', data.statusOptions, state.orderStatus, state.orderStatusLabels, 'pedidos');
}
function modeBadge(mode) { return badge(({ DBA: 'DBA', FBA: 'FBA', MFN: 'Envio próprio', unknown: 'Não identificado' })[mode] || 'Não identificado', mode === 'DBA' ? 'blue' : mode === 'FBA' ? 'good' : 'neutral'); }
function metric(label, value, caption, symbol, featured = false, small = false) { return `<article class="metric-card ${featured ? 'featured' : ''}"><div class="metric-top"><span class="metric-label">${label}</span><span class="metric-icon">${icon(symbol)}</span></div><div class="metric-value ${small ? 'small' : ''}">${value}</div><div class="metric-caption">${caption}</div></article>`; }
function currencyValues(rows, key) { if (!rows?.length) return '—'; return rows.map(row => `<span class="amount">${escape(money(row[key], row.currency))}</span>`).join('<br>'); }
function financialExcluded(row) {
  return [row?.financialEligibility, row?.order?.financialEligibility, row?.financial?.financialEligibility].some(eligibility => eligibility?.included === false && eligibility.reason === 'payment-pending');
}
function pendingPaymentMarkup() { return '<span class="muted">Pagamento pendente</span><small>Fora dos indicadores até a confirmação do pagamento.</small>'; }
function pendingPaymentNotice() { return `<div class="notice">${icon('clock')}<span><strong>Pagamento pendente.</strong> Fora dos indicadores até a confirmação do pagamento. Produtos, quantidades, rastreio e acompanhamento permanecem disponíveis.</span></div>`; }
function financialExclusionSummary(counts) {
  const orders = counts?.excludedPendingOrders || 0, transactions = counts?.excludedPendingTransactions || 0;
  if (!orders && !transactions) return '';
  const parts = [];
  if (orders) parts.push(`${counted(orders, 'pedido com pagamento pendente excluído', 'pedidos com pagamento pendente excluídos')} do valor dos pedidos`);
  if (transactions) parts.push(`${counted(transactions, 'lançamento vinculado excluído', 'lançamentos vinculados excluídos')} dos indicadores financeiros`);
  return `<div class="notice">${icon('clock')}<span>${parts.join('; ')}. Os valores serão considerados após a confirmação do pagamento.</span></div>`;
}
function chosenCoverage(data) { return (data?.coverage || state.bootstrap?.coverage || []).filter(c => matchesStoreSelection(state.storeId, c.storeId)); }
function coverageMarkup(data) {
  const labels = { orders: 'Pedidos', transactions: 'Financeiro', 'fba-inventory': 'Estoque FBA' };
  const seen = new Set();
  const rows = chosenCoverage(data).filter(c => { const key = `${c.storeId}|${c.source}|${c.dateBasis}|${c.from}|${c.to}|${c.status}`; if (seen.has(key)) return false; seen.add(key); return true; }).sort((a, b) => String(b.observedAt).localeCompare(String(a.observedAt)));
  const period = c => c.dateBasis === 'current-snapshot' ? `posição observada em ${escape(date(c.observedAt, true))}` : `${c.source === 'orders' && c.dateBasis === 'created' ? 'pedidos criados de ' : c.source === 'orders' && c.dateBasis === 'updated' ? 'pedidos alterados de ' : ''}${escape(date(c.from))} a ${escape(date(c.to))}`;
  return `<details class="coverage-details"><summary>Ver períodos consultados e cobertura dos dados</summary><div class="coverage-list">${rows.length ? rows.map(c => `<div><strong>${escape(labels[c.source] || c.source)}</strong> · ${period(c)} · ${c.status === 'api-pages-complete' ? `${number(c.recordsObserved)} registros consultados` : c.status === 'partial' ? 'Consulta parcial' : 'Consulta não concluída'}${isMultipleStores(state.storeId) ? ` · ${escape(storeName(c.storeId))}` : ''}</div>`).join('') : 'Nenhuma consulta registrada.'}</div></details>`;
}
function coverageNotice() { return `<div class="notice">${icon('info')}<span><strong>Base inicial em conferência.</strong> Os resultados consideram apenas as consultas já importadas. O histórico desde janeiro e a conciliação com o Seller Central ainda estão pendentes.</span></div>`; }
function storeName(id) { return state.bootstrap?.stores?.find(s => s.storeId === id)?.name || id; }
function updateSync(data) {
  if (!state.storeId || !selectedCollectionTimes) return;
  const times = selectedCollectionTimes([...(state.bootstrap?.coverage || []), ...(data?.coverage || [])], state.storeId, state.bootstrap?.stores || []);
  const label = times.count === 1 ? 'Última coleta da loja' : 'Coletas das lojas selecionadas';
  const range = times.from ? `${date(times.from, true)}${times.from !== times.to ? ` a ${date(times.to, true)}` : ''}` : 'Nenhuma coleta concluída';
  $('#last-sync').textContent = `${label}: ${range}${times.missing && times.from ? ` · ${times.missing} loja(s) sem coleta` : ''}`;
  $('#last-sync').title = 'Coletas importadas das lojas selecionadas. O saldo financeiro tem a própria data de consulta no card.';
}
function chartMarkup(daily) {
  const rows = (daily || []).filter(x => x.currency === 'BRL' && /^-?\d+$/.test(String(x.netCents))).sort((a, b) => a.date.localeCompare(b.date));
  if (!rows.length) return empty('Sem lançamentos neste período', 'Amplie as datas ou confira os períodos já consultados abaixo.');
  // Number is used only for drawing proportions. All displayed and stored money uses integer cents.
  const values = rows.map(row => Number(BigInt(row.netCents)) / 100);
  if (values.some(value => !Number.isFinite(value))) return '<p class="footnote">Consulte os valores detalhados ao lado.</p>';
  const max = Math.max(1, ...values), min = Math.min(0, ...values), width = 620, height = 240, left = 66, top = 14, bottom = 202, right = 606;
  const y = value => top + (max - value) / (max - min) * (bottom - top);
  const step = (right - left) / rows.length, barWidth = Math.min(36, step * .53);
  const ticks = [max, (max + min) / 2, min];
  const tickText = v => new Intl.NumberFormat('pt-BR', { notation: Math.abs(v) > 999 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(v);
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Líquido de lançamentos por dia em reais">${ticks.map(t => `<line class="grid-line" x1="${left}" x2="${right}" y1="${y(t)}" y2="${y(t)}"/><text x="${left - 12}" y="${y(t) + 4}" text-anchor="end">${escape(tickText(t))}</text>`).join('')}<line class="zero-line" x1="${left}" x2="${right}" y1="${y(0)}" y2="${y(0)}"/>${rows.map((row, i) => { const value = values[i], bx = left + step * i + (step - barWidth) / 2; return `<rect class="${value < 0 ? 'bar-negative' : 'bar-positive'}" x="${bx}" y="${Math.min(y(0), y(value))}" width="${barWidth}" height="${Math.max(1, Math.abs(y(value) - y(0)))}" rx="3"><title>${escape(`${row.date.split('-').reverse().join('/')}: ${money(row.netCents, row.currency)}`)}</title></rect>${rows.length < 13 || i % Math.ceil(rows.length / 8) === 0 ? `<text x="${bx + barWidth / 2}" y="227" text-anchor="middle">${escape(row.date.slice(5).split('-').reverse().join('/'))}</text>` : ''}`; }).join('')}</svg><div class="chart-caption"><span>Valores em R$ · por data de lançamento</span><span>Repasses separados</span></div>`;
}
function platformExpenseCards(data) {
  const expenses = data.platformExpenses;
  if (!expenses) return '';
  const values = expenses.byCurrency || [], counts = expenses.counts || {};
  const caption = (count, unknownKey) => `${counted(count, 'lançamento', 'lançamentos')} · por data do lançamento${values.some(row => row[unknownKey] > 0) ? ' · há valores não informados' : ''}`;
  return `<section class="metric-grid platform-expenses" aria-label="Despesas da operação">${metric('Armazenamento FBA', currencyValues(values, 'fbaStorageCents'), caption(counts.fbaStorage, 'unknownStorageCount'), 'inventory', false, values.length > 1)}${metric('Publicidade (ADS)', currencyValues(values, 'adsCents'), caption(counts.ads, 'unknownAdsCount'), 'money', false, values.length > 1)}</section><p class="footnote">ADS e armazenamento ficam separados do faturamento líquido. Os custos dos produtos e o resultado por venda estão disponíveis em Pedidos, conforme os vínculos do estoque.</p>`;
}
function sectionHeading(index, title, hint = '') {
  return `<div class="section-heading"><span class="section-number" aria-hidden="true">${index}</span><h2>${escape(title)}</h2>${hint ? `<span class="section-hint">${escape(hint)}</span>` : ''}</div>`;
}
function currentBalancesMarkup(data, inventory) {
  const balance = data.accountBalance || {}, values = balance.byCurrency || [];
  const observed = (balance.stores || []).map(store => store.observedAt).filter(Boolean).sort();
  const available = ['complete', 'stale'].includes(balance.state);
  const balanceValue = available ? values.length ? currencyValues(values, 'totalCents') : 'Nenhum saldo registrado' : 'Saldo não disponível';
  const balanceCaption = available ? `Consultado em ${date(observed[0], true)}${balance.state === 'stale' ? ' · atualização pendente' : ''}` : 'Aguardando consulta completa dos ciclos e valores adiados';
  const summary = inventorySummary(inventory);
  const composition = available && values.length ? `<dl class="balance-composition"><div><dt>Ciclos em aberto</dt><dd>${currencyValues(values, 'openCents')}</dd></div><div><dt>Transações adiadas</dt><dd>${currencyValues(values, 'deferredCents')}</dd></div></dl>` : '';
  const balanceCard = metric('Saldo total na Amazon', balanceValue, balanceCaption, 'money', true, !available || values.length > 1).replace('</article>', `${composition}</article>`);
  const stockCard = `<article class="metric-card fba-balance-card"><div class="metric-top"><span class="metric-label">Estoque FBA · Total Amazon apto</span><span class="metric-icon">${icon('inventory')}</span></div><button type="button" class="fba-stock-total" data-open-fba-stock aria-label="Ver produtos e quantidades do estoque FBA"><strong>${number(summary.usableQuantity)}</strong><span>unidades</span>${icon('arrow')}</button><div class="fba-stock-counts"><span>Disponíveis <strong>${number(summary.fulfillableQuantity)}</strong></span><span>Reservadas <strong>${number(summary.reservedQuantity)}</strong></span><span>Em entrada <strong>${number(summary.inboundQuantity)}</strong></span><span>Indisponíveis <strong>${number(summary.unfulfillableQuantity)}</strong></span></div><div class="fba-cost-line"><span>Valor a preço de custo</span><strong>${stockCostSummary(inventory?.costSummary)}</strong></div><div class="metric-caption">Clique nas unidades para ver os produtos e seus custos</div></article>`;
  return `<section class="current-balances" aria-label="Saldos atuais">${sectionHeading('01', 'Posição atual', 'Saldo e estoque · independentes do período')}<div class="metric-grid balance-cards">${balanceCard}${stockCard}</div><details class="balance-explainer"><summary>Como interpretar o saldo e o estoque</summary><p class="footnote">Saldo total = ciclos em aberto + transações adiadas consultadas desde ${escape(date((balance.stores || []).map(store => store.deferredFrom).filter(Boolean).sort()[0]))}. Valores adiados ainda não estão disponíveis para repasse. O total FBA é o informado pela Amazon; suas categorias podem se sobrepor.</p></details></section>`;
}
