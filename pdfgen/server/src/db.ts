import { Pool, QueryResultRow } from 'pg';
import { config } from './config';

export const pool = new Pool({ connectionString: config.databaseUrl });

/** Виконує параметризований SQL-запит і повертає рядки результату. */
export async function q<T extends QueryResultRow = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await pool.query<T>(text, params as any[]);
  return res.rows;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         VARCHAR(255) NOT NULL UNIQUE,
  name          VARCHAR(100) NOT NULL DEFAULT '',
  password_hash VARCHAR(100) NOT NULL,
  role          VARCHAR(10)  NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  is_blocked    BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS password_resets (
  token      VARCHAR(64) PRIMARY KEY,
  user_id    INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS templates (
  id            SERIAL PRIMARY KEY,
  owner_id      INTEGER REFERENCES users(id) ON DELETE CASCADE,
  is_system     BOOLEAN      NOT NULL DEFAULT FALSE,
  name          VARCHAR(150) NOT NULL,
  description   VARCHAR(500) NOT NULL DEFAULT '',
  page_format   VARCHAR(10)  NOT NULL DEFAULT 'A4' CHECK (page_format IN ('A4', 'A5', 'Letter')),
  orientation   VARCHAR(10)  NOT NULL DEFAULT 'portrait' CHECK (orientation IN ('portrait', 'landscape')),
  margin_top    SMALLINT     NOT NULL DEFAULT 20,
  margin_right  SMALLINT     NOT NULL DEFAULT 15,
  margin_bottom SMALLINT     NOT NULL DEFAULT 20,
  margin_left   SMALLINT     NOT NULL DEFAULT 30,
  page_numbers  BOOLEAN      NOT NULL DEFAULT FALSE,
  content       TEXT         NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_templates_owner ON templates(owner_id);

CREATE TABLE IF NOT EXISTS template_fields (
  id          SERIAL PRIMARY KEY,
  template_id INTEGER      NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  name        VARCHAR(60)  NOT NULL,
  label       VARCHAR(100) NOT NULL DEFAULT '',
  type        VARCHAR(10)  NOT NULL DEFAULT 'text' CHECK (type IN ('text', 'number', 'date', 'image', 'list')),
  required    BOOLEAN      NOT NULL DEFAULT TRUE,
  columns     JSONB        NOT NULL DEFAULT '[]',
  position    SMALLINT     NOT NULL DEFAULT 0,
  UNIQUE (template_id, name)
);

CREATE TABLE IF NOT EXISTS generations (
  id            SERIAL PRIMARY KEY,
  user_id       INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id   INTEGER      REFERENCES templates(id) ON DELETE SET NULL,
  template_name VARCHAR(150) NOT NULL,
  mode          VARCHAR(10)  NOT NULL CHECK (mode IN ('single', 'batch')),
  doc_count     INTEGER      NOT NULL DEFAULT 1,
  error_count   INTEGER      NOT NULL DEFAULT 0,
  file_name     VARCHAR(200) NOT NULL,
  file_path     VARCHAR(300),
  name_pattern  VARCHAR(200) NOT NULL DEFAULT '',
  data          JSONB        NOT NULL,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_generations_user ON generations(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key   VARCHAR(50) PRIMARY KEY,
  value VARCHAR(200) NOT NULL
);
`;

/** Чекає на готовність бази даних і створює таблиці, якщо їх ще немає. */
export async function initDb(): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await pool.query('SELECT 1');
      break;
    } catch (e) {
      if (attempt >= 15) throw e;
      console.log(`База даних ще недоступна, спроба ${attempt}...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  await pool.query(SCHEMA);
}

export async function getSetting(key: string, fallback: string): Promise<string> {
  const rows = await q<{ value: string }>('SELECT value FROM settings WHERE key = $1', [key]);
  return rows.length ? rows[0].value : fallback;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await q(
    'INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
    [key, value],
  );
}
