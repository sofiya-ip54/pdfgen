import { Router } from 'express';
import fs from 'fs';
import { AuthedRequest } from '../auth';
import { q } from '../db';
import { ah, HttpError } from '../errors';
import { absolutePath, removeFile } from '../services/storage';
import { loadTemplate } from '../services/templates';
import { generateSingle, startBatch } from './generate';

const router = Router();
const PAGE_SIZE = 20;

async function loadGeneration(id: number, userId: number) {
  const rows = Number.isInteger(id) ? await q('SELECT * FROM generations WHERE id = $1 AND user_id = $2', [id, userId]) : [];
  if (!rows.length) throw new HttpError(404, 'Запис архіву не знайдено');
  return rows[0];
}

/** Історія формування з пошуком, фільтрами за шаблоном і періодом та посторінковим виведенням. */
router.get('/', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const cond = ['g.user_id = $1'];
  const params: unknown[] = [user.id];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    cond.push(sql.replace('?', `$${params.length}`));
  };
  const search = String(req.query.search || '').trim();
  if (search) {
    params.push(`%${search.replace(/[%_\\]/g, '\\$&')}%`);
    cond.push(`(g.template_name ILIKE $${params.length} OR g.file_name ILIKE $${params.length})`);
  }
  if (req.query.template_id) add('g.template_id = ?', Number(req.query.template_id));
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || ''))) add('g.created_at >= ?::date', req.query.from);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to || ''))) add(`g.created_at < ?::date + interval '1 day'`, req.query.to);
  const page = Math.max(1, Number(req.query.page) || 1);
  const where = cond.join(' AND ');
  const total = await q(`SELECT count(*)::int AS n FROM generations g WHERE ${where}`, params);
  const items = await q(
    `SELECT g.id, g.template_id, g.template_name, g.mode, g.doc_count, g.error_count, g.file_name, g.created_at,
            (g.file_path IS NOT NULL) AS has_file
       FROM generations g WHERE ${where}
      ORDER BY g.created_at DESC LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`,
    params,
  );
  res.json({ items, total: total[0].n, page, page_size: PAGE_SIZE });
}));

router.get('/:id/download', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const g = await loadGeneration(Number(req.params.id), user.id);
  if (!g.file_path || !fs.existsSync(absolutePath(g.file_path))) {
    throw new HttpError(410, 'Термін зберігання файлу минув. Сформуйте документ повторно');
  }
  res.download(absolutePath(g.file_path), g.file_name);
}));

/** Повторне формування з раніше введеними даними за поточною версією шаблону. */
router.post('/:id/repeat', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const g = await loadGeneration(Number(req.params.id), user.id);
  if (!g.template_id) throw new HttpError(409, 'Шаблон цього документа видалено, повторне формування неможливе');
  const template = await loadTemplate(g.template_id, user);
  if (g.mode === 'single') {
    res.status(201).json(await generateSingle(user, template, g.data, g.name_pattern));
  } else {
    const jobId = startBatch(user, template, g.data, g.name_pattern, 0);
    res.status(202).json({ job_id: jobId, total: g.data.length });
  }
}));

router.delete('/:id', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const g = await loadGeneration(Number(req.params.id), user.id);
  await removeFile(g.file_path);
  await q('DELETE FROM generations WHERE id = $1', [g.id]);
  res.json({ message: 'Запис видалено' });
}));

export default router;
