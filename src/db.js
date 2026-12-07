const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

if (!process.env.DATABASE_URL) {
  console.error('Falta la variable DATABASE_URL (cadena de conexión de Neon).');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'off' ? false : { rejectUnauthorized: false },
  max: 5,
});

const query = (text, params) => pool.query(text, params);

// Rangos de referencia orientativos por sector (reglas generales, NO estadísticas oficiales).
// El administrador puede editarlos desde su panel. Orden: [bajo, alto]
const SEED_BENCHMARKS = {
  'Comercio': { margenBruto: [22, 40], margenNeto: [2, 6], razonCirculante: [1.2, 2], pruebaAcida: [0.6, 1.2], coberturaDeuda: [1.25, 3], endeudamiento: [30, 60], cicloEfectivoDias: [20, 60] },
  'Servicios': { margenBruto: [50, 75], margenNeto: [8, 20], razonCirculante: [1.2, 2.5], pruebaAcida: [1, 2], coberturaDeuda: [1.5, 4], endeudamiento: [20, 55], cicloEfectivoDias: [0, 45] },
  'Manufactura': { margenBruto: [25, 40], margenNeto: [4, 10], razonCirculante: [1.3, 2.2], pruebaAcida: [0.8, 1.4], coberturaDeuda: [1.5, 3.5], endeudamiento: [30, 60], cicloEfectivoDias: [40, 100] },
  'Alimentos y restaurantes': { margenBruto: [60, 72], margenNeto: [3, 9], razonCirculante: [1, 1.8], pruebaAcida: [0.6, 1.2], coberturaDeuda: [1.25, 3], endeudamiento: [30, 60], cicloEfectivoDias: [0, 20] },
  'Tecnología': { margenBruto: [55, 80], margenNeto: [8, 20], razonCirculante: [1.5, 3], pruebaAcida: [1.2, 2.5], coberturaDeuda: [2, 5], endeudamiento: [15, 50], cicloEfectivoDias: [0, 60] },
  'Construcción': { margenBruto: [15, 30], margenNeto: [3, 8], razonCirculante: [1.2, 2], pruebaAcida: [0.9, 1.6], coberturaDeuda: [1.25, 3], endeudamiento: [35, 65], cicloEfectivoDias: [30, 90] },
  'Otro': { margenBruto: [30, 60], margenNeto: [5, 12], razonCirculante: [1.2, 2], pruebaAcida: [0.8, 1.5], coberturaDeuda: [1.5, 3], endeudamiento: [30, 60], cicloEfectivoDias: [15, 60] },
};

async function init() {
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
      company_name TEXT,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS questionnaires (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      answers JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS documents (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      doc_type TEXT NOT NULL,
      period TEXT,
      extracted JSONB NOT NULL DEFAULT '{}',
      raw_text TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS analyses (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      result JSONB NOT NULL,
      ai_text TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // ---- Ampliaciones (idempotentes: seguras sobre una base existente) ----
  await query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_blocked BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login TIMESTAMPTZ;

    CREATE INDEX IF NOT EXISTS analyses_user_idx ON analyses (user_id, id DESC);

    CREATE TABLE IF NOT EXISTS action_items (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      analysis_id INTEGER REFERENCES analyses(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      detail TEXT,
      priority TEXT NOT NULL DEFAULT 'media' CHECK (priority IN ('alta','media','baja')),
      status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','hecha')),
      due_date DATE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      done_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS action_items_user_idx ON action_items (user_id, status);

    CREATE TABLE IF NOT EXISTS ai_usage (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS ai_usage_user_time_idx ON ai_usage (user_id, created_at);

    CREATE TABLE IF NOT EXISTS benchmarks (
      sector TEXT NOT NULL,
      metric TEXT NOT NULL,
      low NUMERIC NOT NULL,
      high NUMERIC NOT NULL,
      PRIMARY KEY (sector, metric)
    );
  `);

  // Siembra de rangos de referencia (no pisa lo que el administrador haya editado)
  const params = [];
  const tuples = [];
  for (const [sector, metrics] of Object.entries(SEED_BENCHMARKS)) {
    for (const [metric, [low, high]] of Object.entries(metrics)) {
      const n = params.length;
      tuples.push(`($${n + 1}::text, $${n + 2}::text, $${n + 3}::numeric, $${n + 4}::numeric)`);
      params.push(sector, metric, low, high);
    }
  }
  await query(`INSERT INTO benchmarks (sector, metric, low, high) VALUES ${tuples.join(',')} ON CONFLICT DO NOTHING`, params);

  // Crea el administrador inicial si no existe ninguno
  const { rows } = await query(`SELECT 1 FROM users WHERE role='admin' LIMIT 1`);
  if (rows.length === 0) {
    const username = process.env.ADMIN_USER || 'admin';
    const password = process.env.ADMIN_PASSWORD;
    if (!password || password.length < 8) {
      console.error('Define ADMIN_PASSWORD (mínimo 8 caracteres) para crear el administrador inicial.');
      process.exit(1);
    }
    const hash = await bcrypt.hash(password, 12);
    await query(
      `INSERT INTO users (username, password_hash, role, company_name) VALUES ($1,$2,'admin','Administración')`,
      [username, hash]
    );
    console.log(`Administrador inicial creado: ${username}`);
  }
}

module.exports = { query, init, pool, SEED_BENCHMARKS };
