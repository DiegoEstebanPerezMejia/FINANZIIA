// Plan de acción con seguimiento
(function () {
  const el = (id) => document.getElementById(id);
  const PRIO = { alta: 'Alta', media: 'Media', baja: 'Baja' };
  const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD en hora local

  async function load() {
    const items = await api('/api/plan');
    const done = items.filter((i) => i.status === 'hecha').length;
    el('planProgress').hidden = !items.length;
    if (items.length) {
      el('planBar').style.width = Math.round((done / items.length) * 100) + '%';
      el('planProgressText').textContent = `${done} de ${items.length} acciones completadas`;
    }
    if (!items.length) { el('planList').innerHTML = '<p class="small">Tu plan está vacío. Crea acciones desde tu último análisis o agrégalas a mano.</p>'; return; }
    el('planList').innerHTML = items.map((i) => {
      const late = i.status === 'pendiente' && i.due_date && i.due_date < today();
      return `<div class="plan-item ${i.status === 'hecha' ? 'is-done' : ''}" data-id="${i.id}">
        <input type="checkbox" class="p-done" ${i.status === 'hecha' ? 'checked' : ''} aria-label="Marcar como hecha: ${esc(i.title)}">
        <div class="p-main">
          <div class="p-title">${esc(i.title)}</div>
          ${i.detail ? `<div class="small">Por: ${esc(i.detail)}</div>` : ''}
          <div class="p-meta"><span class="badge prio-${i.priority}">${PRIO[i.priority]}</span>
            <input type="date" class="p-due" value="${i.due_date || ''}" aria-label="Fecha límite">
            ${late ? '<span class="badge off">Vencida</span>' : ''}</div>
        </div>
        <button class="btn danger small p-del" type="button">Eliminar</button>
      </div>`;
    }).join('');
    el('planList').querySelectorAll('.plan-item').forEach((row) => {
      const id = row.dataset.id;
      row.querySelector('.p-done').onchange = async (e) => { await api('/api/plan/' + id, { method: 'PATCH', body: { status: e.target.checked ? 'hecha' : 'pendiente' } }); load(); };
      row.querySelector('.p-due').onchange = async (e) => { await api('/api/plan/' + id, { method: 'PATCH', body: { due_date: e.target.value || null } }); load(); };
      row.querySelector('.p-del').onclick = async () => { await api('/api/plan/' + id, { method: 'DELETE' }); load(); };
    });
  }

  el('planForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = el('planMsg');
    try {
      await api('/api/plan', { method: 'POST', body: { title: el('pl_title').value, due_date: el('pl_due').value || null, priority: el('pl_prio').value } });
      e.target.reset(); el('pl_prio').value = 'media';
      showMsg(msg, '');
      load();
    } catch (err) { showMsg(msg, err.message); }
  });

  el('planFromBtn').onclick = async () => {
    const msg = el('planMsg');
    try {
      const r = await api('/api/plan/from-analysis', { method: 'POST' });
      showMsg(msg, r.creadas ? `Se agregaron ${r.creadas} acciones a tu plan.` : 'Tu plan ya incluye las acciones de tu último análisis.', true);
      load();
    } catch (err) { showMsg(msg, err.message); }
  };

  window.tabHooks.p = () => load().catch((e) => showMsg(el('planMsg'), e.message));
})();
