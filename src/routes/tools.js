// Herramientas del usuario: simulador, asistente (chat), sector, historial y plan de acción
const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { requireAuth } = require('../auth');
const { wrap } = require('../util');
const { simulate } = require('../analysis');
const { aiChat, ERROR_MESSAGES } = require('../ai');
const { loadContext, benchmarkRows, buildFollowup } = require('../services');

const router = express.Router();
router.use(requireAuth);

const simLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 600, message: { error: 'Demasiadas simulaciones. Intenta más tarde.' } });
const chatLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 40, message: { error: 'Demasiados mensajes. Intenta más tarde.' } });

const slim = (r) => ({
  score: r.score,
  nivel: r.nivel,
  ratios: r.ratios,
  forecast: { base: r.forecast.base, cajaBase: r.forecast.cajaBase, cajaConservador: r.forecast.cajaConservador, ventas6mBase: r.forecast.ventas6mBase },
  alertas: r.alertas.map((a) => ({ tipo: a.tipo, titulo: a.titulo })),
});

// ---------- Simulador ----------
router.post(
  '/simulate',
  simLimiter,
  wrap(async (req, res) => {
    const { answers, docs } = await loadContext(req.user.id);
    if (!answers) return res.status(400).json({ error: 'Primero completa y guarda el cuestionario' });
    const out = simulate(answers, docs, req.body?.escenario || {});
    res.json({ escenario: out.escenario, base: slim(out.base), simulated: slim(out.simulated) });
  })
);

// ---------- Sector ----------
router.get(
  '/benchmarks',
  wrap(async (req, res) => {
    const { answers } = await loadContext(req.user.id);
    const sector = answers?.sector || 'Otro';
    res.json({ sector, rows: await benchmarkRows(sector) });
  })
);

// ---------- Historial ----------
router.get(
  '/analysis/:id(\\d+)',
  wrap(async (req, res) => {
    const { rows } = await db.query('SELECT id, result, ai_text, created_at FROM analyses WHERE id=$1 AND user_id=$2', [
      Number(req.params.id),
      req.user.id,
    ]);
    if (!rows[0]) return res.status(404).json({ error: 'Análisis no encontrado' });
    res.json({ ...rows[0], followup: await buildFollowup(req.user.id, rows[0].id) });
  })
);

// ---------- Asistente ----------
router.post(
  '/chat',
  chatLimiter,
  wrap(async (req, res) => {
    const question = String(req.body?.message || '').trim();
    if (!question) return res.status(400).json({ error: 'Escribe tu pregunta' });
    if (question.length > 1500) return res.status(400).json({ error: 'La pregunta es demasiado larga (máx. 1500 caracteres)' });
    const latest = await db.query('SELECT result FROM analyses WHERE user_id=$1 ORDER BY id DESC LIMIT 1', [req.user.id]);
    if (!latest.rows[0]) return res.status(400).json({ error: 'Primero genera un análisis para poder conversar sobre él' });
    const { answers } = await loadContext(req.user.id);
    const plan = await db.query(
      `SELECT title FROM action_items WHERE user_id=$1 AND status='pendiente' ORDER BY id DESC LIMIT 15`,
      [req.user.id]
    );
    const { text, error } = await aiChat({
      userId: req.user.id,
      company: req.user.company_name,
      answers,
      result: latest.rows[0].result,
      plan: plan.rows.map((r) => r.title),
      history: Array.isArray(req.body?.history) ? req.body.history : [],
      question,
    });
    if (error) {
      const status = error === 'no_key' ? 503 : error === 'api' ? 502 : 403;
      return res.status(status).json({ error: ERROR_MESSAGES[error] || ERROR_MESSAGES.api });
    }
    res.json({ reply: text });
  })
);

// ---------- Plan de acción ----------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PRIORITIES = ['alta', 'media', 'baja'];
const MAX_ITEMS = 200;
const COLS = `id, analysis_id, title, detail, priority, status, to_char(due_date,'YYYY-MM-DD') AS due_date, created_at, done_at`;

router.get(
  '/plan',
  wrap(async (req, res) => {
    const { rows } = await db.query(
      `SELECT ${COLS} FROM action_items WHERE user_id=$1
       ORDER BY (status='hecha'), CASE priority WHEN 'alta' THEN 0 WHEN 'media' THEN 1 ELSE 2 END, due_date NULLS LAST, id DESC`,
      [req.user.id]
    );
    res.json(rows);
  })
);

async function countItems(userId) {
  return (await db.query('SELECT COUNT(*)::int AS n FROM action_items WHERE user_id=$1', [userId])).rows[0].n;
}

router.post(
  '/plan',
  wrap(async (req, res) => {
    const title = String(req.body?.title || '').trim().slice(0, 200);
    if (!title) return res.status(400).json({ error: 'Escribe la acción a realizar' });
    const detail = req.body?.detail ? String(req.body.detail).trim().slice(0, 500) : null;
    const priority = PRIORITIES.includes(req.body?.priority) ? req.body.priority : 'media';
    const due = req.body?.due_date && DATE_RE.test(req.body.due_date) ? req.body.due_date : null;
    if ((await countItems(req.user.id)) >= MAX_ITEMS) return res.status(400).json({ error: `Máximo ${MAX_ITEMS} acciones. Elimina algunas para agregar más.` });
    const { rows } = await db.query(
      `INSERT INTO action_items (user_id, title, detail, priority, due_date) VALUES ($1,$2,$3,$4,$5) RETURNING ${COLS}`,
      [req.user.id, title, detail, priority, due]
    );
    res.status(201).json(rows[0]);
  })
);

// Crea acciones a partir de las alertas del último análisis (sin duplicar las pendientes)
router.post(
  '/plan/from-analysis',
  wrap(async (req, res) => {
    const latest = await db.query('SELECT id, result FROM analyses WHERE user_id=$1 ORDER BY id DESC LIMIT 1', [req.user.id]);
    if (!latest.rows[0]) return res.status(400).json({ error: 'Primero genera un análisis' });
    let room = MAX_ITEMS - (await countItems(req.user.id));
    let creadas = 0;
    for (const a of latest.rows[0].result.alertas || []) {
      if (!a.accion || a.tipo === 'ok' || room <= 0) continue;
      const r = await db.query(
        `INSERT INTO action_items (user_id, analysis_id, title, detail, priority)
         SELECT $1::int, $2::int, $3::text, $4::text, $5::text
         WHERE NOT EXISTS (SELECT 1 FROM action_items WHERE user_id=$1::int AND title=$3::text AND status='pendiente')`,
        [req.user.id, latest.rows[0].id, a.accion.slice(0, 200), a.titulo, a.tipo === 'riesgo' ? 'alta' : 'media']
      );
      creadas += r.rowCount;
      room -= r.rowCount;
    }
    res.json({ creadas });
  })
);

router.patch(
  '/plan/:id(\\d+)',
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    const { status, due_date, title, priority } = req.body || {};
    const own = await db.query('SELECT 1 FROM action_items WHERE id=$1 AND user_id=$2', [id, req.user.id]);
    if (!own.rows.length) return res.status(404).json({ error: 'Acción no encontrada' });
    if (status === 'hecha' || status === 'pendiente')
      await db.query(`UPDATE action_items SET status=$1, done_at = CASE WHEN $1::text='hecha' THEN NOW() ELSE NULL END WHERE id=$2`, [status, id]);
    if (due_date !== undefined) {
      if (due_date && !DATE_RE.test(due_date)) return res.status(400).json({ error: 'Fecha inválida' });
      await db.query('UPDATE action_items SET due_date=$1 WHERE id=$2', [due_date || null, id]);
    }
    if (title !== undefined) {
      const t = String(title).trim().slice(0, 200);
      if (!t) return res.status(400).json({ error: 'El título no puede quedar vacío' });
      await db.query('UPDATE action_items SET title=$1 WHERE id=$2', [t, id]);
    }
    if (PRIORITIES.includes(priority)) await db.query('UPDATE action_items SET priority=$1 WHERE id=$2', [priority, id]);
    res.json({ ok: true });
  })
);

router.delete(
  '/plan/:id(\\d+)',
  wrap(async (req, res) => {
    await db.query('DELETE FROM action_items WHERE id=$1 AND user_id=$2', [Number(req.params.id), req.user.id]);
    res.json({ ok: true });
  })
);

module.exports = router;
