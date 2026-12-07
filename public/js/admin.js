let me = null;
let actChart = null;
let benchData = null;
const fmtNum = (n) => Number(n || 0).toLocaleString('es-MX');
const fdate = (d) => (d ? new Date(d).toLocaleDateString('es-MX') : '—');

(async function init() {
  me = await requireSession('admin');
  if (!me) return;
  document.getElementById('who').textContent = me.username;
  document.getElementById('outBtn').onclick = logout;
  loadStats();
  loadUsers();
  loadBenchmarks();
})();

// ---------- Métricas ----------
async function loadStats() {
  try {
    const s = await api('/api/admin/stats');
    const tile = (l, v) => `<div class="kpi"><div class="v">${v}</div><div class="l">${esc(l)}</div></div>`;
    document.getElementById('statTiles').innerHTML = [
      tile('Usuarios', fmtNum(s.usuarios.total)),
      tile('Activos en 7 días', fmtNum(s.usuarios.activos7d)),
      tile('Nuevos en 7 días', fmtNum(s.usuarios.nuevos7d)),
      tile('Análisis generados', fmtNum(s.analisis.total)),
      tile('Análisis en 7 días', fmtNum(s.analisis.ultimos7d)),
      tile('Documentos subidos', fmtNum(s.documentos)),
      tile('Llamadas a IA (30 d)', fmtNum(s.ia.llamadas)),
      tile('Tokens de IA (30 d)', fmtNum(s.ia.entrada + s.ia.salida)),
    ].join('');
    document.getElementById('statNotes').innerHTML =
      `IA: <span class="badge ${s.ia.configurada ? 'on' : 'off'}">${s.ia.configurada ? 'configurada' : 'sin configurar'}</span>${s.ia.proveedor ? ' (' + esc(s.ia.proveedor) + ' · ' + esc(s.ia.modelo) + (s.ia.vision ? '' : ' · sin lectura de imágenes') + ')' : ''} · ` +
      `Límite diario de IA por usuario: ${s.ia.limiteDiario} llamadas`;

    if (actChart) actChart.destroy();
    actChart = new Chart(document.getElementById('actChart'), {
      type: 'bar',
      data: {
        labels: s.serie.map((d) => d.dia.slice(5)),
        datasets: [
          { label: 'Registros', data: s.serie.map((d) => d.registros), backgroundColor: '#2b7fd1' },
          { label: 'Análisis', data: s.serie.map((d) => d.analisis), backgroundColor: '#0f6b5c' },
        ],
      },
      options: { responsive: true, plugins: { legend: { position: 'bottom' } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
    });

    const kinds = s.ia.porTipo.map((k) => `${esc(k.kind)}: ${k.llamadas}`).join(' · ');
    document.getElementById('aiInfo').innerHTML = s.ia.llamadas ? `Por tipo: ${kinds || '—'}. Llamadas en las últimas 24 h: ${s.ia.llamadas24h}.` : 'Todavía no hay uso de IA registrado.';
    document.getElementById('aiTop').innerHTML = s.topIA.length
      ? '<div style="overflow-x:auto"><table><thead><tr><th>Usuario</th><th>Llamadas (30 d)</th><th>Últimas 24 h</th><th>Tokens</th><th>Estado de IA</th></tr></thead><tbody>' +
        s.topIA.map((u) => {
          const hot = u.llamadas_24h >= s.ia.limiteDiario * 0.8;
          return `<tr><td>${esc(u.username)}<div class="small">${esc(u.company_name || '')}</div></td><td>${u.llamadas}</td><td>${u.llamadas_24h} ${hot ? '<span class="badge off">cerca del límite</span>' : ''}</td><td>${fmtNum(u.tokens)}</td><td><span class="badge ${u.ai_blocked ? 'off' : 'on'}">${u.ai_blocked ? 'Bloqueada' : 'Permitida'}</span></td></tr>`;
        }).join('') + '</tbody></table></div>'
      : '';
  } catch (e) {
    document.getElementById('statNotes').textContent = e.message;
  }
}

// ---------- Usuarios ----------
async function loadUsers() {
  const users = await api('/api/admin/users');
  const box = document.getElementById('users');
  box.innerHTML = '<div style="overflow-x:auto"><table><thead><tr><th>Usuario</th><th>Rol</th><th>Estado</th><th>Último acceso</th><th>Análisis</th><th>IA (30 d)</th><th>Acciones</th></tr></thead><tbody>' +
    users.map((u) => `<tr>
      <td>${esc(u.username)}<div class="small">${esc(u.company_name || '')}</div></td>
      <td>${u.role === 'admin' ? 'Administrador' : 'Usuario'}</td>
      <td><span class="badge ${u.active ? 'on' : 'off'}">${u.active ? 'Activo' : 'Inactivo'}</span>${u.ai_blocked ? '<br><span class="badge off">IA bloqueada</span>' : ''}</td>
      <td>${fdate(u.last_login)}<div class="small">Alta: ${fdate(u.created_at)}</div></td>
      <td>${u.analyses}</td>
      <td>${u.ai_calls_30d} <div class="small">${fmtNum(u.ai_tokens_30d)} tokens</div></td>
      <td class="actions">
        <button class="btn secondary small" data-pw="${u.id}">Nueva contraseña</button>
        <button class="btn secondary small" data-ai="${u.id}" data-blocked="${u.ai_blocked}">${u.ai_blocked ? 'Permitir IA' : 'Bloquear IA'}</button>
        ${u.id !== me.id ? `<button class="btn secondary small" data-toggle="${u.id}" data-active="${u.active}">${u.active ? 'Desactivar' : 'Activar'}</button>
        <button class="btn danger small" data-del="${u.id}" data-name="${esc(u.username)}">Eliminar</button>` : ''}
      </td></tr>`).join('') + '</tbody></table></div>';

  const patch = async (id, body, then) => {
    try { await api('/api/admin/users/' + id, { method: 'PATCH', body }); if (then) then(); loadUsers(); loadStats(); }
    catch (e) { alert(e.message); }
  };
  box.querySelectorAll('[data-pw]').forEach((b) => b.onclick = () => {
    const pw = prompt('Nueva contraseña (mínimo 8 caracteres):');
    if (pw) patch(b.dataset.pw, { password: pw }, () => alert('Contraseña actualizada.'));
  });
  box.querySelectorAll('[data-ai]').forEach((b) => b.onclick = () => patch(b.dataset.ai, { ai_blocked: b.dataset.blocked !== 'true' }));
  box.querySelectorAll('[data-toggle]').forEach((b) => b.onclick = () => patch(b.dataset.toggle, { active: b.dataset.active !== 'true' }));
  box.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    if (!confirm(`¿Eliminar al usuario "${b.dataset.name}" y todos sus datos? Esta acción no se puede deshacer.`)) return;
    try { await api('/api/admin/users/' + b.dataset.del, { method: 'DELETE' }); loadUsers(); loadStats(); }
    catch (e) { alert(e.message); }
  });
}

document.getElementById('cForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('cMsg');
  try {
    await api('/api/admin/users', {
      method: 'POST',
      body: {
        username: document.getElementById('c_username').value,
        password: document.getElementById('c_password').value,
        company_name: document.getElementById('c_company').value,
        role: document.getElementById('c_role').value,
      },
    });
    e.target.reset();
    showMsg(msg, 'Usuario creado. Comparte las credenciales de forma segura.', true);
    loadUsers(); loadStats();
  } catch (err) { showMsg(msg, err.message); }
});

// ---------- Rangos de referencia ----------
async function loadBenchmarks() {
  benchData = await api('/api/admin/benchmarks');
  const sectors = [...new Set(benchData.rows.map((r) => r.sector))];
  const sel = document.getElementById('bSector');
  sel.innerHTML = sectors.map((s) => `<option>${esc(s)}</option>`).join('');
  sel.onchange = drawBench;
  drawBench();
}

function drawBench() {
  const sector = document.getElementById('bSector').value;
  const rows = benchData.rows.filter((r) => r.sector === sector);
  document.getElementById('bTable').innerHTML = '<table><thead><tr><th>Indicador</th><th>Mínimo</th><th>Máximo</th><th></th></tr></thead><tbody>' +
    rows.map((r) => {
      const m = benchData.metrics[r.metric] || { label: r.metric, unit: '' };
      return `<tr data-metric="${esc(r.metric)}"><td>${esc(m.label)} <span class="small">(${esc(m.unit)}; ${m.better === 'high' ? 'más alto es mejor' : 'más bajo es mejor'})</span></td>
        <td><input type="number" step="any" class="b-low" value="${r.low}" style="max-width:120px"></td>
        <td><input type="number" step="any" class="b-high" value="${r.high}" style="max-width:120px"></td>
        <td><button class="btn small b-save" type="button">Guardar</button></td></tr>`;
    }).join('') + '</tbody></table>';
  document.querySelectorAll('#bTable .b-save').forEach((b) => {
    b.onclick = async () => {
      const tr = b.closest('tr');
      const msg = document.getElementById('bMsg');
      try {
        await api('/api/admin/benchmarks', { method: 'PUT', body: { sector, metric: tr.dataset.metric, low: tr.querySelector('.b-low').value, high: tr.querySelector('.b-high').value } });
        const row = benchData.rows.find((r) => r.sector === sector && r.metric === tr.dataset.metric);
        row.low = Number(tr.querySelector('.b-low').value); row.high = Number(tr.querySelector('.b-high').value);
        showMsg(msg, 'Rango guardado.', true);
      } catch (err) { showMsg(msg, err.message); }
    };
  });
}
