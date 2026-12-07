// Mi cuenta: nombre de la empresa
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { wrap } = require('../util');

const router = express.Router();

router.get(
  '/account',
  requireAuth,
  wrap(async (req, res) => {
    const { rows } = await db.query('SELECT username, role, company_name FROM users WHERE id=$1', [req.user.id]);
    res.json(rows[0]);
  })
);

router.patch(
  '/account',
  requireAuth,
  wrap(async (req, res) => {
    const c = String(req.body?.company_name ?? '').trim().slice(0, 120);
    if (!c) return res.status(400).json({ error: 'El nombre de la empresa no puede quedar vacío' });
    await db.query('UPDATE users SET company_name=$1 WHERE id=$2', [c, req.user.id]);
    res.json({ ok: true });
  })
);

module.exports = router;
