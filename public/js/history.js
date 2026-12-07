// Historial de análisis: gráfica de evolución y comparación entre dos análisis
(function () {
  const COMPARE = [
    ['Puntaje de salud', (a) => a.result.score, (v) => v, 'high'],
    ['Flujo mensual', (a) => a.result.ratios.flujoMensual, money, 'high'],
    ['Ventas promedio mensuales', (a) => a.result.ratios.ventasPromedioMensual, money, 'high'],
    ['Margen neto', (a) => a.result.ratios.margenNeto, pct, 'high'],
    ['Razón circulante', (a) => a.result.ratios.razonCirculante, dec, 'high'],
    ['Cobertura de deuda (x)', (a) => a.result.ratios.coberturaDeuda, dec, 'high'],
    ['Endeudamiento', (a) => a.result.ratios.endeudamiento, pct, 'low'],
    ['Punto de equilibrio mensual', (a) => a.result.ratios.puntoEquilibrioMensual, money, 'low'],
    ['Ciclo de efectivo (días)', (a) => a.result.ratios.cicloEfectivoDias, dec, 'low'],
    ['Meses de efectivo', (a) => a.result.ratios.mesesDeEfectivo, dec, 'high'],
  ];
  let chart = null, rows = [];
  const el = (id) => document.getElementById(id);
  const fdate = (d) => new Date(d).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
  const badgeCls = (s) => (s >= 70 ? 'on' : s >= 45 ? '' : 'off');

  async function load() {
    rows = await api('/api/analysis'); // más recientes primero
    el('histEmpty').hidden = rows.length > 0;
    el('histCompare').innerHTML = '';
    el('cmpBtn').disabled = true;
    drawChart();
    drawList();
  }

  function drawChart() {
    if (chart) { chart.destroy(); chart = null; }
    if (!rows.length) return;
    const asc = [...rows].reverse();
    chart = new Chart(el('histChart'), {
      type: 'line',
      data: {
        labels: asc.map((r) => new Date(r.created_at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })),
        datasets: [{ label: 'Puntaje de salud', data: asc.map((r) => r.score), borderColor: '#0f6b5c', backgroundColor: '#0f6b5c', tension: .25, pointRadius: 5 }],
      },
      options: { responsive: true, plugins: { legend: { display: false }, tooltip: { callbacks: { afterLabel: (c) => asc[c.dataIndex].nivel } } }, scales: { y: { min: 0, max: 100 } } },
    });
  }

  function drawList() {
    if (!rows.length) { el('histList').innerHTML = ''; return; }
    el('histList').innerHTML = '<div style="overflow-x:auto"><table><thead><tr><th></th><th>Fecha</th><th>Puntaje</th><th>Flujo mensual</th><th>Margen neto</th><th></th></tr></thead><tbody>' +
      rows.map((r) => `<tr>
        <td><input type="checkbox" class="pick" value="${r.id}" aria-label="Seleccionar análisis del ${esc(fdate(r.created_at))}"></td>
        <td>${esc(fdate(r.created_at))}</td>
        <td><span class="badge ${badgeCls(r.score)}">${r.score}</span> <span class="small">${esc(r.nivel)}</span></td>
        <td>${money(r.ratios?.flujoMensual)}</td><td>${pct(r.ratios?.margenNeto)}</td>
        <td><a href="/report.html?id=${r.id}" target="_blank" rel="noopener">Ver informe</a></td></tr>`).join('') + '</tbody></table></div>';
    const picks = [...el('histList').querySelectorAll('.pick')];
    const sync = () => {
      const on = picks.filter((p) => p.checked);
      picks.forEach((p) => { p.disabled = !p.checked && on.length >= 2; });
      el('cmpBtn').disabled = on.length !== 2;
    };
    picks.forEach((p) => p.addEventListener('change', sync));
  }

  el('cmpBtn').onclick = async () => {
    const ids = [...el('histList').querySelectorAll('.pick:checked')].map((p) => Number(p.value)).sort((a, b) => a - b);
    if (ids.length !== 2) return;
    const [a, b] = await Promise.all(ids.map((id) => api('/api/analysis/' + id)));
    const trs = COMPARE.map(([label, get, fmt, better]) => {
      const x = get(a), y = get(b);
      let d = '<span class="small">—</span>';
      if (x !== null && x !== undefined && y !== null && y !== undefined) {
        const diff = Math.round((y - x) * 100) / 100;
        const good = better === 'high' ? diff > 0 : diff < 0;
        d = diff === 0 ? '<span class="small">sin cambio</span>' : `<span class="chg ${good ? 'good' : 'bad'}">${diff > 0 ? '▲' : '▼'} ${fmt === money ? (diff > 0 ? '+' : '−') + money(Math.abs(diff)) : (diff > 0 ? '+' : '') + diff}</span>`;
      }
      return `<tr><td>${esc(label)}</td><td>${x === null || x === undefined ? '—' : fmt(x)}</td><td>${y === null || y === undefined ? '—' : fmt(y)}</td><td>${d}</td></tr>`;
    }).join('');
    const risk = (r) => new Set(r.result.alertas.filter((t) => t.tipo !== 'ok').map((t) => t.titulo));
    const ra = risk(a), rb = risk(b);
    const resolved = [...ra].filter((t) => !rb.has(t)), appeared = [...rb].filter((t) => !ra.has(t));
    el('histCompare').innerHTML = `<div class="card"><h2>Comparación</h2>
      <div style="overflow-x:auto"><table><thead><tr><th>Indicador</th><th>${esc(fdate(a.created_at))}</th><th>${esc(fdate(b.created_at))}</th><th>Cambio</th></tr></thead><tbody>${trs}</tbody></table></div>
      ${resolved.length ? `<p class="small"><strong>Alertas resueltas:</strong> ${resolved.map(esc).join('; ')}.</p>` : ''}
      ${appeared.length ? `<p class="small"><strong>Alertas nuevas:</strong> ${appeared.map(esc).join('; ')}.</p>` : ''}
    </div>`;
    el('histCompare').scrollIntoView({ behavior: 'smooth' });
  };

  window.tabHooks.h = () => load().catch((e) => { el('histList').innerHTML = `<div class="msg err">${esc(e.message)}</div>`; });
})();
