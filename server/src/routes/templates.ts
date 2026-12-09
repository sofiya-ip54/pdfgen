import { Router } from 'express';
import { AuthedRequest, CurrentUser } from '../auth';
import { q } from '../db';
import { ah, HttpError } from '../errors';
import { checkFields, checkTemplate, Field, FIELD_TYPES, sanitizeHtml } from '../services/fields';
import { canEdit, loadFields, loadTemplate, saveFields, TemplateRow } from '../services/templates';

const router = Router();
const MAX_CONTENT = 5 * 1024 * 1024;

interface TemplateInput {
  name: string;
  description: string;
  page_format: string;
  orientation: string;
  margins: number[];
  page_numbers: boolean;
  content: string;
  fields: Field[];
  is_system: boolean;
}

/** Розбирає та перевіряє тіло запиту на створення або зміну шаблону. */
function parseInput(body: any, user: CurrentUser): TemplateInput {
  const name = String(body.name || '').trim();
  if (!name) throw new HttpError(400, 'Введіть назву шаблону');
  if (name.length > 150) throw new HttpError(400, 'Назва шаблону задовга');
  const page_format = ['A4', 'A5', 'Letter'].includes(body.page_format) ? body.page_format : 'A4';
  const orientation = body.orientation === 'landscape' ? 'landscape' : 'portrait';
  const margins = ['margin_top', 'margin_right', 'margin_bottom', 'margin_left'].map((k) => {
    const v = Math.round(Number(body[k]));
    if (!Number.isFinite(v) || v < 0 || v > 60) throw new HttpError(400, 'Поля сторінки мають бути в межах від 0 до 60 мм');
    return v;
  });
  const content = sanitizeHtml(String(body.content || ''));
  if (content.length > MAX_CONTENT) throw new HttpError(400, 'Вміст шаблону завеликий (до 5 МБ разом із зображеннями)');
  const fields: Field[] = (Array.isArray(body.fields) ? body.fields : []).map((f: any) => ({
    name: String(f.name || '').trim(),
    label: String(f.label || '').trim().slice(0, 100),
    type: FIELD_TYPES.includes(f.type) ? f.type : 'text',
    required: f.required !== false,
    columns: f.type === 'list' && Array.isArray(f.columns) ? f.columns.map((c: unknown) => String(c).trim()).filter(Boolean) : [],
  }));
  const errors = [...checkFields(fields), ...checkTemplate(content, fields)];
  if (errors.length) throw new HttpError(422, 'Шаблон містить помилки', { errors });
  return {
    name, description: String(body.description || '').trim().slice(0, 500), page_format, orientation, margins,
    page_numbers: !!body.page_numbers, content, fields, is_system: !!body.is_system && user.role === 'admin',
  };
}

async function ensureUniqueName(name: string, isSystem: boolean, ownerId: number, exceptId = 0): Promise<void> {
  const rows = isSystem
    ? await q('SELECT 1 FROM templates WHERE is_system AND lower(name) = lower($1) AND id <> $2', [name, exceptId])
    : await q('SELECT 1 FROM templates WHERE NOT is_system AND owner_id = $1 AND lower(name) = lower($2) AND id <> $3', [ownerId, name, exceptId]);
  if (rows.length) throw new HttpError(409, 'Шаблон із такою назвою вже існує, змініть назву');
}

/** Список шаблонів: власні та системні, з пошуком за назвою і фільтром за типом. */
router.get('/', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const search = String(req.query.search || '').trim();
  const type = String(req.query.type || 'all');
  const cond: string[] = [];
  const params: unknown[] = [user.id];
  if (type === 'own') cond.push('(NOT t.is_system AND t.owner_id = $1)');
  else if (type === 'system') cond.push('t.is_system');
  else cond.push('(t.is_system OR t.owner_id = $1)');
  if (search) {
    params.push(`%${search.replace(/[%_\\]/g, '\\$&')}%`);
    cond.push(`t.name ILIKE $${params.length}`);
  }
  const rows = await q(
    `SELECT t.id, t.name, t.description, t.is_system, t.page_format, t.orientation, t.updated_at,
            (SELECT count(*)::int FROM template_fields f WHERE f.template_id = t.id) AS field_count
       FROM templates t
      WHERE ${cond.join(' AND ')} AND $1::int IS NOT NULL
      ORDER BY t.is_system, t.updated_at DESC`,
    params,
  );
  res.json(rows.map((r) => ({ ...r, can_edit: r.is_system ? user.role === 'admin' : true })));
}));

router.get('/:id', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const t = await loadTemplate(Number(req.params.id), user);
  res.json({ ...t, can_edit: canEdit(t, user) });
}));

router.post('/', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const body = { ...req.body };
  // Створення на основі наявного шаблону: вміст і поля копіюються з нього.
  if (body.based_on) {
    const base = await loadTemplate(Number(body.based_on), user);
    body.content = base.content;
    body.fields = base.fields;
    for (const k of ['page_format', 'orientation', 'margin_top', 'margin_right', 'margin_bottom', 'margin_left', 'page_numbers'] as const) {
      if (body[k] === undefined) body[k] = base[k];
    }
  }
  for (const [k, v] of [['margin_top', 20], ['margin_right', 15], ['margin_bottom', 20], ['margin_left', 30]] as const) {
    if (body[k] === undefined) body[k] = v;
  }
  const input = parseInput(body, user);
  await ensureUniqueName(input.name, input.is_system, user.id);
  const rows = await q<TemplateRow>(
    `INSERT INTO templates (owner_id, is_system, name, description, page_format, orientation,
                            margin_top, margin_right, margin_bottom, margin_left, page_numbers, content)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
    [input.is_system ? null : user.id, input.is_system, input.name, input.description, input.page_format, input.orientation,
     ...input.margins, input.page_numbers, input.content],
  );
  await saveFields(rows[0].id, input.fields);
  res.status(201).json({ ...rows[0], fields: input.fields, can_edit: true });
}));

router.put('/:id', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const current = await loadTemplate(Number(req.params.id), user);
  if (!canEdit(current, user)) throw new HttpError(403, 'Системний шаблон може змінювати лише адміністратор');
  const input = parseInput({ ...req.body, is_system: current.is_system }, user);
  await ensureUniqueName(input.name, current.is_system, user.id, current.id);
  const rows = await q<TemplateRow>(
    `UPDATE templates SET name = $1, description = $2, page_format = $3, orientation = $4,
            margin_top = $5, margin_right = $6, margin_bottom = $7, margin_left = $8,
            page_numbers = $9, content = $10, updated_at = now()
      WHERE id = $11 RETURNING *`,
    [input.name, input.description, input.page_format, input.orientation, ...input.margins, input.page_numbers, input.content, current.id],
  );
  await saveFields(current.id, input.fields);
  res.json({ ...rows[0], fields: input.fields, can_edit: true });
}));

/** Копіює шаблон (власний або системний) у власні шаблони користувача. */
router.post('/:id/copy', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const src = await loadTemplate(Number(req.params.id), user);
  let name = `${src.name} (копія)`.slice(0, 150);
  for (let i = 2; ; i++) {
    const exists = await q('SELECT 1 FROM templates WHERE NOT is_system AND owner_id = $1 AND lower(name) = lower($2)', [user.id, name]);
    if (!exists.length) break;
    name = `${src.name} (копія ${i})`.slice(0, 150);
  }
  const rows = await q<TemplateRow>(
    `INSERT INTO templates (owner_id, is_system, name, description, page_format, orientation,
                            margin_top, margin_right, margin_bottom, margin_left, page_numbers, content)
     VALUES ($1, FALSE, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
    [user.id, name, src.description, src.page_format, src.orientation, src.margin_top, src.margin_right,
     src.margin_bottom, src.margin_left, src.page_numbers, src.content],
  );
  await saveFields(rows[0].id, await loadFields(src.id));
  res.status(201).json({ id: rows[0].id, name });
}));

router.delete('/:id', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const t = await loadTemplate(Number(req.params.id), user);
  if (!canEdit(t, user)) throw new HttpError(403, 'Системний шаблон може видаляти лише адміністратор');
  await q('DELETE FROM templates WHERE id = $1', [t.id]);
  res.json({ message: 'Шаблон видалено' });
}));

export default router;
