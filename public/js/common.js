// Utilidades compartidas por todas las páginas
async function api(path, options = {}) {
  const opts = { credentials: 'same-origin', ...options };
  if (opts.body && !(opts.body instanceof FormData)) {
    opts.headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    opts.body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, opts);
  let data = null;
  try { data = await res.json(); } catch { /* sin cuerpo */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || 'Error de servidor');
    err.status = res.status;
    throw err;
  }
  return data;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function money(v) {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  return (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('es-MX', { maximumFractionDigits: 0 });
}

function showMsg(el, text, ok = false) {
  el.className = 'msg ' + (ok ? 'okm' : 'err');
  el.textContent = text;
  el.hidden = !text;
}

async function requireSession(roleNeeded) {
  try {
    const me = await api('/api/me');
    if (roleNeeded && me.role !== roleNeeded) {
      location.href = me.role === 'admin' ? '/admin.html' : '/app.html';
      return null;
    }
    return me;
  } catch {
    location.href = '/login.html';
    return null;
  }
}

async function logout() {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  location.href = '/login.html';
}

// Renderizado mínimo de Markdown (seguro: escapa primero el HTML)
function renderMarkdown(md) {
  const lines = esc(md).split('\n');
  let html = '', list = null;
  const inline = (t) => t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
  const close = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const raw of lines) {
    const l = raw.trim();
    let m;
    if ((m = l.match(/^#{1,4}\s+(.*)/))) { close(); html += `<h2>${inline(m[1])}</h2>`; }
    else if ((m = l.match(/^[-*]\s+(.*)/))) { if (list !== 'ul') { close(); html += '<ul>'; list = 'ul'; } html += `<li>${inline(m[1])}</li>`; }
    else if ((m = l.match(/^\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); html += '<ol>'; list = 'ol'; } html += `<li>${inline(m[1])}</li>`; }
    else if (!l) close();
    else { close(); html += `<p>${inline(l)}</p>`; }
  }
  close();
  return html;
}

// ---------- Helpers compartidos por el panel y el informe ----------
const pct = (v) => (v === null || v === undefined ? '—' : v + '%');
const dec = (v) => (v === null || v === undefined ? '—' : v);

function kpi(label, value) {
  return `<div class="kpi"><div class="v">${value}</div><div class="l">${esc(label)}</div></div>`;
}

function kpisHtml(q) {
  return `<div class="kpis">
    ${kpi('Ventas promedio mensuales', money(q.ventasPromedioMensual))}
    ${kpi('Flujo mensual estimado', money(q.flujoMensual))}
    ${kpi('Margen bruto', pct(q.margenBruto))}
    ${kpi('Margen neto', pct(q.margenNeto))}
    ${kpi('Razón circulante', dec(q.razonCirculante))}
    ${kpi('Prueba ácida', dec(q.pruebaAcida))}
    ${kpi('Cobertura de deuda (x)', dec(q.coberturaDeuda))}
    ${kpi('Endeudamiento', pct(q.endeudamiento))}
    ${kpi('Punto de equilibrio mensual', money(q.puntoEquilibrioMensual))}
    ${kpi('Ciclo de efectivo (días)', dec(q.cicloEfectivoDias))}
    ${kpi('ROE', pct(q.roe))}
    ${kpi('Meses de efectivo', q.mesesDeEfectivo === null || q.mesesDeEfectivo === undefined ? 'Sin quema' : q.mesesDeEfectivo)}
  </div>`;
}

function unitFmt(v, unit) {
  if (v === null || v === undefined) return '—';
  return unit === '%' ? v + '%' : unit === 'x' ? v + 'x' : v + ' días';
}

// Tabla de comparación con el sector (sector = result.sector)
function sectorTableHtml(sector) {
  if (!sector || !sector.comparacion || !sector.comparacion.length) return '';
  const label = { dentro: ['En rango', 'on'], mejor: ['Mejor que el rango', 'on'], peor: ['Por mejorar', 'off'], sin_dato: ['Sin dato', ''] };
  const rows = sector.comparacion.map((c) => {
    const [t, cls] = label[c.estado] || label.sin_dato;
    return `<tr><td>${esc(c.label)}</td><td><strong>${unitFmt(c.value, c.unit)}</strong></td><td>${unitFmt(c.low, c.unit)} a ${unitFmt(c.high, c.unit)}</td><td><span class="badge ${cls}">${t}</span></td></tr>`;
  }).join('');
  return `<div style="overflow-x:auto"><table><thead><tr><th>Indicador</th><th>Tu empresa</th><th>Rango de referencia</th><th>Estado</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="small">Rangos orientativos para el sector «${esc(sector.nombre)}». Son reglas generales de referencia, no estadísticas oficiales; úsalos como guía.</p>`;
}

// Seguimiento frente al análisis anterior (followup viene del servidor)
function followupHtml(f) {
  if (!f) return '';
  const d = f.score_delta;
  const arrow = d > 0 ? '▲' : d < 0 ? '▼' : '=';
  const cls = d > 0 ? 'up' : d < 0 ? 'down' : '';
  const prev = new Date(f.previous_date).toLocaleDateString('es-MX');
  const fl = f.flujo_delta;
  const acts = f.completadas.length
    ? `<p style="margin:.6rem 0 .2rem"><strong>Acciones que completaste desde entonces (${f.completadas.length}):</strong></p><ul class="done-list">${f.completadas.map((a) => `<li>${esc(a.title)}</li>`).join('')}</ul>`
    : '<p class="small" style="margin:.6rem 0 0">No marcaste acciones como hechas desde el análisis anterior.</p>';
  return `<div class="followup">
    <div class="delta ${cls}"><span class="arrow">${arrow}</span> Puntaje ${f.previous_score} → <strong>${f.score}</strong> ${d === 0 ? '(sin cambio)' : `(${d > 0 ? '+' : ''}${d})`}</div>
    <div class="small">Frente a tu análisis del ${esc(prev)}. Flujo mensual estimado: ${fl >= 0 ? '+' : '−'}${money(Math.abs(fl))}.</div>
    ${acts}
    ${f.pendientes ? `<p class="small" style="margin:.5rem 0 0">Tienes ${f.pendientes} acción(es) pendiente(s) en tu plan.</p>` : ''}
  </div>`;
}
