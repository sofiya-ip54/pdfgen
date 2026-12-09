import { Router } from 'express';
import { AuthedRequest } from '../auth';
import { config } from '../config';
import { getSetting, q, setSetting } from '../db';
import { ah, HttpError } from '../errors';
import { cleanupExpiredFiles } from '../services/storage';

const router = Router();

router.get('/users', ah(async (req, res) => {
  const search = String(req.query.search || '').trim();
  const rows = await q(
    `SELECT u.id, u.email, u.name, u.role, u.is_blocked, u.created_at,
            (SELECT count(*)::int FROM templates t WHERE t.owner_id = u.id) AS template_count,
            (SELECT coalesce(sum(g.doc_count), 0)::int FROM generations g WHERE g.user_id = u.id) AS doc_count
       FROM users u
      WHERE u.email ILIKE $1
      ORDER BY u.created_at DESC LIMIT 200`,
    [`%${search.replace(/[%_\\]/g, '\\$&')}%`],
  );
  res.json(rows);
}));

/** Блокування, розблокування та зміна ролі користувача. */
router.patch('/users/:id', ah(async (req, res) => {
  const admin = (req as AuthedRequest).user;
  const id = Number(req.params.id);
  const rows = Number.isInteger(id) ? await q('SELECT id FROM users WHERE id = $1', [id]) : [];
  if (!rows.length) throw new HttpError(404, 'Користувача не знайдено');
  if (id === admin.id) throw new HttpError(400, 'Неможливо заблокувати власний обліковий запис або змінити власну роль');
  if (typeof req.body.is_blocked === 'boolean') {
    await q('UPDATE users SET is_blocked = $1 WHERE id = $2', [req.body.is_blocked, id]);
  }
  if (req.body.role === 'user' || req.body.role === 'admin') {
    await q('UPDATE users SET role = $1 WHERE id = $2', [req.body.role, id]);
  }
  const updated = await q('SELECT id, email, name, role, is_blocked FROM users WHERE id = $1', [id]);
  res.json(updated[0]);
}));

/** Статистика використання системи за обраний період. */
router.get('/stats', ah(async (req, res) => {
  const ok = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  const from = ok(req.query.from) ? String(req.query.from) : '1970-01-01';
  const to = ok(req.query.to) ? String(req.query.to) : '2999-12-31';
  const range = `>= $1::date AND created_at < $2::date + interval '1 day'`;
  const [users, templates, gens, totals] = await Promise.all([
    q(`SELECT count(*)::int AS n FROM users WHERE created_at ${range}`, [from, to]),
    q(`SELECT count(*)::int AS n FROM templates WHERE created_at ${range}`, [from, to]),
    q(`SELECT count(*)::int AS n, coalesce(sum(doc_count), 0)::int AS docs FROM generations WHERE created_at ${range}`, [from, to]),
    q(`SELECT (SELECT count(*)::int FROM users) AS users, (SELECT count(*)::int FROM templates) AS templates,
              (SELECT coalesce(sum(doc_count), 0)::int FROM generations) AS docs`),
  ]);
  res.json({
    period: { new_users: users[0].n, new_templates: templates[0].n, generations: gens[0].n, documents: gens[0].docs },
    total: totals[0],
  });
}));

router.get('/settings', ah(async (_req, res) => {
  res.json({ retention_days: Number(await getSetting('retention_days', String(config.defaultRetentionDays))) });
}));

router.put('/settings', ah(async (req, res) => {
  const days = Math.round(Number(req.body.retention_days));
  if (!Number.isFinite(days) || days < 1 || days > 3650) throw new HttpError(400, 'Термін зберігання має бути від 1 до 3650 днів');
  await setSetting('retention_days', String(days));
  await cleanupExpiredFiles();
  res.json({ retention_days: days });
}));

export default router;
