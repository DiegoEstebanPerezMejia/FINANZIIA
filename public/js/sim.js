// Simulador "¿qué pasaría si...?"
(function () {
  const CONTROLS = [
    { id: 'precio', label: 'Precios de venta', unit: '%', min: -30, max: 50, step: 1, hint: 'Subir o bajar el precio sin cambiar cuántas unidades vendes.' },
    { id: 'volumen', label: 'Unidades vendidas', unit: '%', min: -50, max: 100, step: 1, hint: 'Más o menos ventas en cantidad.' },
    { id: 'costosVar', label: 'Costo variable por unidad', unit: '%', min: -30, max: 50, step: 1, hint: 'Materia prima, comisiones, etc. Negativo = ahorro.' },
    { id: 'fijosExtra', label: 'Gastos fijos mensuales', unit: '$', min: -50000, max: 100000, step: 1000, hint: 'Positivo = contratar o rentar más; negativo = ahorro.' },
    { id: 'diasCobro', label: 'Días de cobro a clientes', unit: 'días', min: -30, max: 30, step: 1, hint: 'Negativo = cobrar antes (libera efectivo una sola vez).' },
  ];
  const PRESETS = [
    ['Subir precios 5%', { precio: 5 }],
    ['Ventas −15% (mes difícil)', { volumen: -15 }],
    ['Negociar costos −5%', { costosVar: -5 }],
    ['Contratar a alguien (+$15,000/mes)', { fijosExtra: 15000 }],
    ['Cobrar 10 días antes', { diasCobro: -10 }],
  ];
  const METRICS = [
    ['Puntaje de salud', (b, s) => [b.score, s.score], (v) => v, 'high'],
    ['Flujo mensual', (b, s) => [b.ratios.flujoMensual, s.ratios.flujoMensual], money, 'high'],
    ['Margen neto', (b, s) => [b.ratios.margenNeto, s.ratios.margenNeto], pct, 'high'],
    ['Razón circulante', (b, s) => [b.ratios.razonCirculante, s.ratios.razonCirculante], dec, 'high'],
    ['Cobertura de deuda (x)', (b, s) => [b.ratios.coberturaDeuda, s.ratios.coberturaDeuda], dec, 'high'],
    ['Punto de equilibrio mensual', (b, s) => [b.ratios.puntoEquilibrioMensual, s.ratios.puntoEquilibrioMensual], money, 'low'],
    ['Ventas próximos 6 meses', (b, s) => [b.forecast.ventas6mBase, s.forecast.ventas6mBase], money, 'high'],
    ['Caja al mes 6 (escenario base)', (b, s) => [b.forecast.cajaBase[5], s.forecast.cajaBase[5]], money, 'high'],
  ];

  const state = {};
  let chart = null, timer = null, seq = 0, loaded = false;

  const el = (id) => document.getElementById(id);
  const fmtVal = (c, v) => (c.unit === '$' ? (v > 0 ? '+' : '') + money(v) : (v > 0 ? '+' : '') + v + (c.unit === '%' ? '%' : ' días'));

  function buildControls() {
    el('simControls').innerHTML = '<div class="sliders">' + CONTROLS.map((c) => `
      <div class="slider">
        <label for="sim_${c.id}">${esc(c.label)} <output id="out_${c.id}">${fmtVal(c, 0)}</output></label>
        <input type="range" id="sim_${c.id}" min="${c.min}" max="${c.max}" step="${c.step}" value="0">
        <div class="help">${esc(c.hint)}</div>
      </div>`).join('') + '</div>';
    for (const c of CONTROLS) {
      state[c.id] = 0;
      el('sim_' + c.id).addEventListener('input', (e) => {
        state[c.id] = Number(e.target.value);
        el('out_' + c.id).textContent = fmtVal(c, state[c.id]);
        schedule();
      });
    }
    el('presets').innerHTML = PRESETS.map(([t], i) => `<button class="chip" type="button" data-i="${i}">${esc(t)}</button>`).join('');
    el('presets').querySelectorAll('.chip').forEach((b) => {
      b.onclick = () => setScenario(PRESETS[Number(b.dataset.i)][1]);
    });
    el('simReset').onclick = () => setScenario({});
  }

  function setScenario(s) {
    for (const c of CONTROLS) {
      state[c.id] = s[c.id] || 0;
      el('sim_' + c.id).value = state[c.id];
      el('out_' + c.id).textContent = fmtVal(c, state[c.id]);
    }
    run();
  }

  function schedule() { clearTimeout(timer); timer = setTimeout(run, 250); }

  async function run() {
    const my = ++seq;
    const msg = el('simMsg');
    try {
      const r = await api('/api/simulate', { method: 'POST', body: { escenario: { ...state } } });
      if (my !== seq) return; // llegó una respuesta más nueva
      showMsg(msg, '');
      render(r);
    } catch (err) {
      if (my !== seq) return;
      showMsg(msg, err.message);
      el('simResult').innerHTML = '';
    }
  }

  function delta(c, b, s, better) {
    if (b === null || s === null || b === undefined || s === undefined) return '<span class="small">—</span>';
    const d = Math.round((s - b) * 100) / 100;
    if (d === 0) return '<span class="small">sin cambio</span>';
    const good = better === 'high' ? d > 0 : d < 0;
    const txt = c === money ? (d > 0 ? '+' : '−') + money(Math.abs(d)) : (d > 0 ? '+' : '') + d;
    return `<span class="chg ${good ? 'good' : 'bad'}">${d > 0 ? '▲' : '▼'} ${txt}</span>`;
  }

  function render(r) {
    const rows = METRICS.map(([label, get, fmt, better]) => {
      const [b, s] = get(r.base, r.simulated);
      return `<tr><td>${esc(label)}</td><td>${b === null || b === undefined ? '—' : fmt(b)}</td><td><strong>${s === null || s === undefined ? '—' : fmt(s)}</strong></td><td>${delta(fmt, b, s, better)}</td></tr>`;
    }).join('');
    const baseAl = new Set(r.base.alertas.filter((a) => a.tipo !== 'ok').map((a) => a.titulo));
    const simAl = new Set(r.simulated.alertas.filter((a) => a.tipo !== 'ok').map((a) => a.titulo));
    const gone = [...baseAl].filter((t) => !simAl.has(t));
    const fresh = [...simAl].filter((t) => !baseAl.has(t));
    const sat = r.base.score === 0 && r.simulated.score === 0 ? '<p class="small">El puntaje está en su mínimo en ambos casos; fíjate en el flujo y la caja para ver el efecto real.</p>' : '';
    el('simResult').innerHTML = `
      <div class="card">
        <h2>Resultado de la simulación</h2>
        <div style="overflow-x:auto"><table><thead><tr><th>Indicador</th><th>Hoy</th><th>Simulado</th><th>Cambio</th></tr></thead><tbody>${rows}</tbody></table></div>
        ${sat}
        ${gone.length ? `<p class="small"><strong>Alertas que desaparecen:</strong> ${gone.map(esc).join('; ')}.</p>` : ''}
        ${fresh.length ? `<p class="small"><strong>Alertas nuevas:</strong> ${fresh.map(esc).join('; ')}.</p>` : ''}
      </div>
      <div class="card"><h2>Caja proyectada (6 meses)</h2><canvas id="simChart" height="110"></canvas>
        <p class="small">Estimación aproximada: no incluye impuestos ni estacionalidad.</p></div>`;
    if (chart) chart.destroy();
    const labels = r.base.forecast.cajaBase.map((_, i) => `Mes +${i + 1}`);
    chart = new Chart(el('simChart'), {
      type: 'line',
      data: {
        labels,
        datasets: [
          { label: 'Hoy (base)', data: r.base.forecast.cajaBase, borderColor: '#64707f', borderDash: [5, 4], tension: .25 },
          { label: 'Simulado (base)', data: r.simulated.forecast.cajaBase, borderColor: '#0f6b5c', tension: .25 },
          { label: 'Simulado (conservador)', data: r.simulated.forecast.cajaConservador, borderColor: '#c0392b', borderDash: [2, 3], tension: .25 },
        ],
      },
      options: { responsive: true, plugins: { legend: { position: 'bottom' } }, scales: { y: { ticks: { callback: (v) => '$' + v.toLocaleString('es-MX') } } } },
    });
  }

  window.tabHooks.s = (refresh) => {
    if (refresh === true && !loaded) return; // aún no se abre la pestaña: se cargará al abrirla
    if (!loaded) { buildControls(); loaded = true; run(); }
    else if (refresh === true || refresh === undefined) run();
  };
})();
