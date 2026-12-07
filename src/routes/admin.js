// Métricas del sistema y administración de rangos de referencia (se monta con requireAuth + requireAdmin)
const express = require('express');
const db = require('../db');
const { wrap } = require('../util');
const { BENCH_META } = require('../analysis');
const { aiEnabled, aiVision } = require('../ai');
const providers = require('../ai-providers');

const router = express.Router();

router.get(
  '/stats',
  wrap(async (req, res) => {
    const [users, analyses, docs, ia, iaKinds, top, series] = await Promise.all([
      db.query(`SELECT COUNT(*)::int AS total,
                       COUNT(*) FILTER (WHERE active)::int AS activos,
                       COUNT(*) FILTER (WHERE role='admin')::int AS admins,
                       COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days')::int AS nuevos7d,
                       COUNT(*) FILTER (WHERE last_login > NOW() - INTERVAL '7 days')::int AS activos7d
                FROM users`),
      db.query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days')::int AS ultimos7d FROM analyses`),
      db.query(`SELECT COUNT(*)::int AS total FROM documents`),
      db.query(`SELECT COUNT(*)::int AS llamadas,
                       COALESCE(SUM(input_tokens),0)::int AS entrada,
                       COALESCE(SUM(output_tokens),0)::int AS salida,
                       COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours')::int AS llamadas24h
                FROM ai_usage WHERE created_at > NOW() - INTERVAL '30 days'`),
      db.query(`SELECT kind, COUNT(*)::int AS llamadas FROM ai_usage WHERE created_at > NOW() - INTERVAL '30 days' GROUP BY kind ORDER BY llamadas DESC`),
      db.query(`SELECT u.id, u.username, u.company_name, u.ai_blocked,
                       COUNT(x.id)::int AS llamadas,
                       COUNT(x.id) FILTER (WHERE x.created_at > NOW() - INTERVAL '24 hours')::int AS llamadas_24h,
                       COALESCE(SUM(x.input_tokens + x.output_tokens),0)::int AS tokens
                FROM ai_usage x JOIN users u ON u.id = x.user_id
                WHERE x.created_at > NOW() - INTERVAL '30 days'
                GROUP BY u.id ORDER BY llamadas DESC LIMIT 8`),
      db.query(`SELECT to_char(d::date,'YYYY-MM-DD') AS dia, COALESCE(u.n,0)::int AS registros, COALESCE(a.n,0)::int AS analisis
                FROM generate_series(CURRENT_DATE - 13, CURRENT_DATE, INTERVAL '1 day') d
                LEFT JOIN (SELECT created_at::date AS dia, COUNT(*) AS n FROM users GROUP BY 1) u ON u.dia = d::date
                LEFT JOIN (SELECT created_at::date AS dia, COUNT(*) AS n FROM analyses GROUP BY 1) a ON a.dia = d::date
                ORDER BY d`),
    ]);
    res.json({
      usuarios: users.rows[0],
      analisis: analyses.rows[0],
      documentos: docs.rows[0].total,
      ia: { ...ia.rows[0], porTipo: iaKinds.rows, configurada: aiEnabled(), proveedor: providers.current()?.name || null, modelo: providers.current()?.model || null, vision: aiVision(), limiteDiario: Number(process.env.AI_DAILY_LIMIT || 40) },
      topIA: top.rows,
      serie: series.rows,
    });
  })
);

// ---------- Rangos de referencia por sector ----------
router.get(
  '/benchmarks',
  wrap(async (req, res) => {
    const { rows } = await db.query('SELECT sector, metric, low::float AS low, high::float AS high FROM benchmarks ORDER BY sector, metric');
    res.json({ rows, metrics: BENCH_META });
  })
);

router.put(
  '/benchmarks',
  wrap(async (req, res) => {
    const { sector, metric } = req.body || {};
    const low = Number(req.body?.low), high = Number(req.body?.high);
    if (!BENCH_META[metric]) return res.status(400).json({ error: 'Indicador inválido' });
    if (!Number.isFinite(low) || !Number.isFinite(high) || low > high || Math.abs(low) > 1e6 || Math.abs(high) > 1e6)
      return res.status(400).json({ error: 'Rango inválido: el mínimo debe ser menor o igual al máximo' });
    const r = await db.query('UPDATE benchmarks SET low=$3, high=$4 WHERE sector=$1 AND metric=$2', [String(sector || ''), metric, low, high]);
    if (!r.rowCount) return res.status(404).json({ error: 'Sector o indicador no encontrado' });
    res.json({ ok: true });
  })
);

module.exports = router;
