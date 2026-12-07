// Informe imprimible (se guarda como PDF desde el cuadro de impresión del navegador)
document.getElementById('printBtn').onclick = () => window.print();
document.getElementById('closeBtn').onclick = () => { window.close(); if (!window.closed) location.href = '/app.html'; };

(async function () {
  const page = document.getElementById('page');
  const me = await requireSession();
  if (!me) return;
  const id = new URLSearchParams(location.search).get('id');
  let acc, a, plan;
  try {
    [acc, a, plan] = await Promise.all([
      api('/api/account'),
      id && /^\d+$/.test(id) ? api('/api/analysis/' + id) : api('/api/analysis/latest'),
      api('/api/plan'),
    ]);
  } catch (err) {
    page.innerHTML = `<div class="msg err">${esc(err.message)}</div>`;
    return;
  }
  if (!a) { page.innerHTML = '<div class="msg err">Todavía no tienes un análisis. Genera uno en la pestaña "Análisis".</div>'; return; }

  const x = a.result, q = x.ratios;
  const when = new Date(a.created_at).toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' });
  const company = acc.company_name || acc.username;
  document.title = `Informe Finanzia - ${company} - ${new Date(a.created_at).toLocaleDateString('en-CA')}`;
  const color = x.score >= 70 ? 'var(--ok)' : x.score >= 45 ? 'var(--warn)' : 'var(--risk)';
  const pending = plan.filter((p) => p.status === 'pendiente');

  page.innerHTML = `
    <div class="report-head">
      <img src="/img/logo.svg" alt="Finanzia" width="170" height="40">
      <div class="report-meta"><strong>${esc(company)}</strong><br>Informe de salud financiera<br><span class="small">${esc(when)}</span></div>
    </div>
    <section class="card">
      <div class="score"><div class="num" style="color:${color}">${x.score}</div>
        <div><h2 style="margin:0">${esc(x.nivel)}</h2><div class="small">Puntaje de salud financiera (0–100)</div></div></div>
      ${x.advertencias.map((w) => `<div class="msg err">${esc(w)}</div>`).join('')}
      ${kpisHtml(q)}
    </section>
    ${a.followup ? `<section class="card"><h2>Seguimiento</h2>${followupHtml(a.followup)}</section>` : ''}
    <section class="card"><h2>Proyección de ventas y caja (6 meses)</h2>
      <canvas id="rc1" height="110"></canvas><canvas id="rc2" height="110" style="margin-top:1rem"></canvas>
      <p class="small">Tendencia histórica: ${money(x.forecast.tendenciaMensual)} por mes. Ventas proyectadas (escenario base) próximos 6 meses: ${money(x.forecast.ventas6mBase)}.</p></section>
    <section class="card"><h2>Alertas y hallazgos</h2>${x.alertas.map((t) => `<div class="alert ${t.tipo}"><strong>${esc(t.titulo)}</strong>${esc(t.detalle)}${t.accion ? `<div class="accion">➜ ${esc(t.accion)}</div>` : ''}</div>`).join('') || '<p class="small">Sin hallazgos.</p>'}</section>
    ${x.sector ? `<section class="card"><h2>Comparación con tu sector</h2>${sectorTableHtml(x.sector)}</section>` : ''}
    ${a.ai_text ? `<section class="card ai"><h2>Recomendaciones de la IA</h2>${renderMarkdown(a.ai_text)}</section>` : ''}
    ${pending.length ? `<section class="card"><h2>Plan de acción pendiente</h2><ul class="done-list">${pending.map((p) => `<li>${esc(p.title)}${p.due_date ? ` <span class="small">(antes del ${esc(p.due_date)})</span>` : ''}</li>`).join('')}</ul></section>` : ''}
    <p class="small">Este informe es una estimación orientativa basada en la información capturada por la empresa. No constituye asesoría financiera, contable ni fiscal.</p>`;

  const f = x.forecast, n = f.historico.length;
  const labels = [...f.historico.map((_, i) => `M-${n - 1 - i}`), ...f.base.map((_, i) => `+${i + 1}`)];
  const join = (arr) => (n ? [...Array(n - 1).fill(null), f.historico[n - 1], ...arr] : arr);
  const yTicks = { ticks: { callback: (v) => '$' + v.toLocaleString('es-MX') } };
  new Chart(document.getElementById('rc1'), {
    type: 'line',
    data: { labels, datasets: [
      { label: 'Histórico', data: [...f.historico, ...Array(6).fill(null)], borderColor: '#1b2430', tension: .25 },
      { label: 'Conservador', data: join(f.conservador), borderColor: '#c0392b', borderDash: [5, 4], tension: .25 },
      { label: 'Base', data: join(f.base), borderColor: '#0f6b5c', tension: .25 },
      { label: 'Optimista', data: join(f.optimista), borderColor: '#2b7fd1', borderDash: [5, 4], tension: .25 },
    ] },
    options: { animation: false, plugins: { legend: { position: 'bottom' }, title: { display: true, text: 'Ventas mensuales' } }, scales: { y: yTicks } },
  });
  new Chart(document.getElementById('rc2'), {
    type: 'line',
    data: { labels: f.base.map((_, i) => `Mes +${i + 1}`), datasets: [
      { label: 'Conservador', data: f.cajaConservador, borderColor: '#c0392b', borderDash: [5, 4], tension: .25 },
      { label: 'Base', data: f.cajaBase, borderColor: '#0f6b5c', tension: .25 },
      { label: 'Optimista', data: f.cajaOptimista, borderColor: '#2b7fd1', borderDash: [5, 4], tension: .25 },
    ] },
    options: { animation: false, plugins: { legend: { position: 'bottom' }, title: { display: true, text: 'Caja proyectada' } }, scales: { y: yTicks } },
  });
})();
