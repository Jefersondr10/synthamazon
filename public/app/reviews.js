'use strict';
// Status de análise, configurações e acompanhamento interno.
// Scripts clássicos carregados em ordem por index.html; compartilham o escopo global.
function getOrderFinancial(order) { return financialExcluded(order) ? [] : order.financial?.byCurrency || []; }
function reviewLabel(status, _kind) { return reviewDefinition(status)?.label || reviewStatusLabels[status] || status || 'Não informado'; }
function reviewBadge(review, kind) {
  const definition = reviewDefinition(review?.status), color = review?.color || definition?.color;
  return colorBadge(review?.label || definition?.label || reviewLabel(review?.status, kind), color);
}
function localReviewFilterMarkup(data, menu) {
  const options = data.reviewStatusOptions || [];
  const missing = state.reviewStatus !== 'all' && !options.some(option => option.code === state.reviewStatus);
  return `<label><span class="sr-only">Status da análise</span><select id="local-review-filter" aria-label="Status da análise" data-count-unit="registros"><option value="all">Todos os status da análise</option>${options.map(option => `<option value="${escape(option.code)}" data-label="${escape(option.label || reviewLabel(option.code, menu))}" ${state.reviewStatus === option.code ? 'selected' : ''}>${escape(option.label || reviewLabel(option.code, menu))} (${number(option.count)})</option>`).join('')}${missing ? `<option value="${escape(state.reviewStatus)}" data-label="${escape(state.reviewStatusLabel || reviewLabel(state.reviewStatus, menu))}" selected>${escape(state.reviewStatusLabel || reviewLabel(state.reviewStatus, menu))} (0)</option>` : ''}</select></label>`;
}
function localReviewButton(menu, storeId, entityId) { return menu === 'orders' ? '' : `<button class="button compact" type="button" data-local-review="${escape(entityId)}" data-review-menu="${escape(menu)}" data-store="${escape(storeId)}">Gerenciar</button>`; }
function localReviewSummary(row, menu, entityId, { compact = false } = {}) {
  if (compact) return `<section class="detail-section return-review-summary"><div class="return-review-heading"><h3>Status da análise</h3>${reviewBadge(row.review, menu)}</div>${localReviewButton(menu, row.storeId, entityId)}<p class="detail-info">${row.review?.notes ? escape(row.review.notes).replace(/\n/g, '<br>') : 'Sem anotações disponíveis.'}</p></section>${row.reviewHistory?.length ? financialReviewHistory(row, menu) : ''}`;
  return `<section class="detail-section"><h3>Status da análise</h3>${reviewBadge(row.review, menu)}<p class="detail-info">${row.review?.notes ? escape(row.review.notes).replace(/\n/g, '<br>') : 'Sem anotações disponíveis.'}</p>${localReviewButton(menu, row.storeId, entityId)}</section>${Array.isArray(row.reviewHistory) ? financialReviewHistory(row, menu) : ''}`;
}
function statusEditorMarkup(status) {
  const menus = new Set(status?.menus || []);
  const hex = validReviewHex(status?.color) ? status.color.toLowerCase() : reviewColorHex[status?.color] || reviewColorHex.neutral;
  return `<div class="panel-head"><div><h2>${status ? 'Editar status' : 'Novo status'}</h2><p>Escolha o nome, a cor e onde o status será usado.</p></div></div><div class="panel-body"><div id="status-editor-message" role="status" aria-live="polite"></div><form id="status-settings-form" class="case-review-form status-settings-form"><label for="status-name">Nome do status<input id="status-name" maxlength="60" required value="${escape(status?.label || '')}" autocomplete="off"></label><div class="status-color-field"><label for="status-color">Cor</label><div class="status-color-controls"><input type="color" id="status-color" value="${hex}" aria-label="Abrir paleta de cores"><label for="status-color-hex"><span class="sr-only">Código hexadecimal da cor</span><input type="text" id="status-color-hex" value="${hex.toUpperCase()}" maxlength="7" pattern="#[0-9a-fA-F]{6}" required spellcheck="false" autocomplete="off" aria-describedby="status-color-help"></label></div><small id="status-color-help">Escolha na paleta ou informe #RRGGBB.</small></div><div class="status-preview">Prévia: <span id="status-preview" class="badge">${escape(status?.label || 'Nome do status')}</span></div><fieldset class="status-menu-choices"><legend>Menus</legend>${reviewSettings.menus.filter(menu => menu.code !== 'refunds').map(menu => `<label><input type="checkbox" name="status-menu" value="${escape(menu.code)}" ${menus.has(menu.code) ? 'checked' : ''}>${escape(menu.label)}</label>`).join('')}</fieldset><label class="status-check"><input id="status-active" type="checkbox" ${status?.active !== false ? 'checked' : ''}>Status ativo</label><p class="detail-info">Desativar impede novas seleções e preserva o status nos registros que já o utilizam.</p><label class="status-check"><input id="status-closes-case" type="checkbox" ${status?.closesCase ? 'checked' : ''}>Conclui o acompanhamento</label><p class="detail-info">O acompanhamento é interno. A situação do pedido e da devolução na Amazon permanece separada.</p><button class="button primary" type="submit" id="save-status-settings">${status ? 'Salvar alterações' : 'Cadastrar status'}</button></form></div>`;
}
function settingsMarkup() {
  return `${productLinksSettingsModule?.productLinksSettingsMarkup() || ''}<section class="panel"><div class="panel-head"><div><h2>Status de acompanhamento</h2><p>Configuração compartilhada entre as lojas, nos menus selecionados.</p></div><button class="button compact" type="button" id="new-review-status">Novo status</button></div><div class="table-scroll"><table><thead><tr><th>Status</th><th>Menus</th><th>Disponibilidade</th><th>Acompanhamento</th><th>Ação</th></tr></thead><tbody>${reviewSettings.items.map(status => `<tr><td>${colorBadge(status.label, status.color)}</td><td>${escape((status.menus || []).map(code => code === 'refunds' ? 'Histórico antigo de reembolsos' : reviewSettings.menus.find(menu => menu.code === code)?.label || code).join(' · ') || 'Nenhum menu')}</td><td>${status.automatic ? 'Automático' : status.active ? 'Ativo' : 'Desativado'}</td><td>${status.automatic ? 'Indicador de pagamento' : status.closesCase ? 'Conclui o acompanhamento' : 'Em andamento'}</td><td>${status.readOnly ? '<span class="muted">Identificado pelos lançamentos</span>' : `<button class="button compact" type="button" data-edit-status="${escape(status.code)}">Editar</button>`}</td></tr>`).join('')}</tbody></table></div><p class="footnote">Em Gerenciar reembolsos, mudar o status mantém o caso na fila. Use Finalizar para encerrar o acompanhamento.</p></section><section class="panel status-editor-panel" id="status-editor">${statusEditorMarkup(null)}</section>`;
}
function bindStatusSettingsForm(status = null) {
  const form = $('#status-settings-form'); if (!form) return;
  let selectedColor = status?.color || 'neutral';
  const picker = $('#status-color'), hexInput = $('#status-color-hex');
  const preview = () => { $('#status-preview').textContent = $('#status-name').value.trim() || 'Nome do status'; applyReviewColor($('#status-preview'), selectedColor); };
  const chooseColor = () => { selectedColor = picker.value.toLowerCase(); hexInput.value = selectedColor.toUpperCase(); hexInput.setCustomValidity(''); preview(); };
  picker.addEventListener('input', chooseColor); picker.addEventListener('change', chooseColor);
  hexInput.addEventListener('input', () => {
    const value = hexInput.value.trim();
    hexInput.setCustomValidity(validReviewHex(value) ? '' : 'Informe uma cor no formato #RRGGBB, como #7C3AED.');
    if (validReviewHex(value)) { selectedColor = value.toLowerCase(); picker.value = selectedColor; preview(); }
  });
  hexInput.addEventListener('blur', () => { if (validReviewHex(hexInput.value.trim())) hexInput.value = hexInput.value.trim().toUpperCase(); });
  $('#status-name').addEventListener('input', preview);
  preview();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const label = $('#status-name').value.trim(), color = selectedColor, active = $('#status-active').checked;
    const menus = [...new Set([...form.querySelectorAll('[name="status-menu"]:checked')].map(input => input.value).concat((status?.menus || []).filter(code => code === 'refunds')))];
    const expectedVersion = status?.version ?? 0;
    if (!label || label.length > 60 || (!Object.hasOwn(reviewColors, color) && !validReviewHex(color)) || !validReviewHex(hexInput.value) || (active && !menus.length) || !Number.isSafeInteger(expectedVersion)) {
      $('#status-editor-message').innerHTML = '<p class="inline-warning">Informe um nome de até 60 caracteres e selecione ao menos um menu para um status ativo.</p>'; return;
    }
    const input = { ...(status ? { code: status.code } : {}), label, color, menus, active, closesCase: $('#status-closes-case').checked, expectedVersion };
    for (const control of form.elements) control.disabled = true;
    $('#save-status-settings').textContent = 'Salvando…';
    try {
      const result = await api('/api/settings/statuses', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': state.csrf }, body: JSON.stringify(input) });
      rememberReviewSettings(result.settings);
      if (state.view === 'settings') { $('#content').innerHTML = settingsMarkup(); bindContent(); showMessage('Status salvo. Os registros mantêm seu histórico.'); }
    } catch (error) {
      if (state.view !== 'settings' || !form.isConnected) return;
      for (const control of form.elements) control.disabled = false;
      $('#save-status-settings').textContent = status ? 'Salvar alterações' : 'Cadastrar status';
      const conflict = error.code === 'STATUS_CONFLICT';
      $('#save-status-settings').disabled = conflict;
      $('#status-editor-message').innerHTML = `<p class="inline-warning">${escape(error.message)}${conflict ? ' Sua edição continua no formulário. Recarregar substituirá os campos pela versão mais recente.' : ''}</p>${conflict ? '<button class="button compact" type="button" id="reload-status-editor">Recarregar status</button>' : ''}`;
      $('#reload-status-editor')?.addEventListener('click', () => openStatusEditor(status?.code));
    }
  });
}
let statusEditorRequest = 0;
async function openStatusEditor(code) {
  const request = ++statusEditorRequest;
  const editor = $('#status-editor'); if (!editor) return;
  editor.innerHTML = '<div class="loading-state"><span class="spinner"></span>Carregando status…</div>';
  try {
    await refreshReviewSettings(); if (request !== statusEditorRequest || state.view !== 'settings' || !editor.isConnected) return;
    const status = code ? reviewDefinition(code) : null;
    if (code && !status) throw new Error('O status não está disponível. Recarregue as configurações.');
    if (status?.readOnly || status?.automatic) throw new Error('Este indicador é atualizado pelos lançamentos e não pode ser editado manualmente.');
    editor.innerHTML = statusEditorMarkup(status); bindStatusSettingsForm(status); layout.revealSection(editor); $('#status-name').focus({ preventScroll: true }); editor.scrollIntoView({ block: 'nearest' });
  } catch (error) { if (request === statusEditorRequest && editor.isConnected) editor.innerHTML = `<div class="notice error">${escape(error.message)}</div>`; }
}
function bindSettings() {
  $('#new-review-status')?.addEventListener('click', () => openStatusEditor());
  $('#content').querySelectorAll('[data-edit-status]').forEach(button => button.addEventListener('click', () => openStatusEditor(button.dataset.editStatus)));
  bindStatusSettingsForm();
}
let localReviewSelection = null, localReviewRequest = 0;
function bindLocalReviewButtons(root) {
  applyReviewColors(root);
  root.querySelectorAll('[data-local-review]').forEach(button => button.addEventListener('click', () => openLocalReview(button.dataset.reviewMenu, button.dataset.store, button.dataset.localReview)));
}
async function openLocalReview(menu, storeId, entityId, message = '') {
  if (!['returns', 'customer-returns'].includes(menu)) return;
  if (menu === 'returns') {
    returnedManagementModule ||= await loadScreenModule('/returned-management.js');
    for (const id of ['order-dialog', 'customer-return-dialog']) if ($(`#${id}`).open) $(`#${id}`).close();
    try {
      const data = await api(`/api/returns?${new URLSearchParams({ storeId, query: entityId, workflow: 'all', limit: '500' })}`);
      const row = data.items.find(item => item.storeId === storeId && item.orderId === entityId);
      if (row) returnedManagementModule.openReturnedAction('edit', [row], data.reviewStatuses, { api, csrf: state.csrf, reload: loadView, afterSave: savedViewRefresh(), showMessage });
    } catch (error) { showMessage(error.message, 'warning'); }
    return;
  }
  for (const id of ['order-dialog', 'customer-return-dialog']) if ($(`#${id}`).open) $(`#${id}`).close();
  const request = ++localReviewRequest, dialog = $('#local-review-dialog');
  localReviewSelection = { menu, storeId, entityId, request, saving: false, conflict: false };
  $('#local-review-title').textContent = `Gerenciar · ${reviewSettings.menus.find(item => item.code === menu)?.label || titles[menu]}`;
  $('#local-review-detail').innerHTML = '<div class="loading-state"><span class="spinner"></span>Carregando acompanhamento…</div>';
  if (!dialog.open) dialog.showModal();
  try {
    const [data] = await Promise.all([api(`/api/local-reviews?${new URLSearchParams({ menu, storeId, entityId })}`), refreshReviewSettings()]);
    if (!dialog.open || request !== localReviewRequest) return;
    if (data.menu !== menu || data.storeId !== storeId || data.entityId !== entityId) throw new Error('Resposta de acompanhamento inválida.');
    localReviewSelection.data = data;
    const review = data.review || {}, validVersion = Number.isSafeInteger(review.version) && review.version >= 0;
    $('#local-review-detail').innerHTML = `<div class="detail-meta"><span>${escape(storeName(storeId))}</span>${reviewBadge(review, menu)}</div><p class="detail-info">${escape(data.orderId ? `Pedido ${data.orderId}` : menu === 'customer-returns' ? 'Devolução selecionada' : `Pedido ${entityId}`)}</p><p class="detail-info">Acompanhamento interno. Não altera a situação na Amazon nem envia solicitações.</p><div id="local-review-message" role="status" aria-live="polite">${message ? `<p>${escape(message)}</p>` : ''}</div><form id="local-review-form" class="case-review-form"><label for="local-review-status">Status da análise<select id="local-review-status" required>${reviewOptionsMarkup(menu, review)}</select></label><label for="local-review-notes">Anotações<textarea id="local-review-notes" rows="6" maxlength="2000">${escape(review.notes || '')}</textarea></label><p class="detail-info">Até 2.000 caracteres.</p><button class="button primary" id="save-local-review" type="submit" ${validVersion ? '' : 'disabled'}>Salvar acompanhamento</button></form>${validVersion ? '' : '<p class="inline-warning">Recarregue o acompanhamento antes de editar.</p>'}${financialReviewHistory(data, menu)}`;
    applyReviewColors($('#local-review-detail'));
    $('#local-review-form').addEventListener('submit', saveLocalReview);
  } catch (error) { if (dialog.open && request === localReviewRequest) $('#local-review-detail').innerHTML = `<div class="notice error">${escape(error.message)}</div>`; }
}
async function saveLocalReview(event) {
  event.preventDefault();
  const selected = localReviewSelection, form = event.currentTarget;
  if (!selected?.data || selected.saving || selected.conflict) return;
  const status = $('#local-review-status').value, notes = $('#local-review-notes').value, expectedVersion = selected.data.review?.version;
  if (!reviewChoiceValid(selected.menu, status, selected.data.review) || notes.length > 2000 || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) return;
  const refreshSaved = savedViewRefresh();
  selected.saving = true; for (const control of form.elements) control.disabled = true;
  try {
    await api('/api/local-reviews', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': state.csrf }, body: JSON.stringify({ menu: selected.menu, storeId: selected.storeId, entityId: selected.entityId, status, notes, expectedVersion }) });
  } catch (error) {
    if (selected.request === localReviewRequest && $('#local-review-dialog').open) {
      selected.conflict = error.code === 'REVIEW_CONFLICT';
      for (const control of form.elements) control.disabled = false;
      $('#save-local-review').disabled = selected.conflict;
      $('#local-review-message').innerHTML = `<p class="inline-warning">${selected.conflict ? 'O acompanhamento foi alterado em outra sessão. Sua edição foi mantida aqui. Copie as anotações antes de recarregar.' : 'Não foi possível salvar. Sua edição continua nesta tela; confira o status ou reabra o acompanhamento.'}</p>${selected.conflict ? '<button class="button compact" type="button" id="reload-local-review">Recarregar acompanhamento</button>' : ''}`;
      $('#reload-local-review')?.addEventListener('click', () => openLocalReview(selected.menu, selected.storeId, selected.entityId));
    }
    selected.saving = false; return;
  }
  selected.saving = false;
  const refreshed = await refreshSaved().then(() => true, () => { showMessage('Salvo. Não foi possível atualizar a lista.', 'warning'); return false; });
  if (selected.request === localReviewRequest && $('#local-review-dialog').open) await openLocalReview(selected.menu, selected.storeId, selected.entityId, 'Acompanhamento salvo.');
  else if (refreshed) showMessage('Acompanhamento salvo.');
}
