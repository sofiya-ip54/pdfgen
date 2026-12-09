import { CurrentUser } from '../auth';
import { q } from '../db';
import { HttpError } from '../errors';
import { Field } from './fields';
import { PageSetup } from './render';

export interface TemplateRow extends PageSetup {
  id: number;
  owner_id: number | null;
  is_system: boolean;
  name: string;
  description: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export interface TemplateWithFields extends TemplateRow {
  fields: Field[];
}

export async function loadFields(templateId: number): Promise<Field[]> {
  const rows = await q(
    'SELECT name, label, type, required, columns FROM template_fields WHERE template_id = $1 ORDER BY position, id',
    [templateId],
  );
  return rows.map((r) => ({ name: r.name, label: r.label, type: r.type, required: r.required, columns: r.columns || [] }));
}

/** Завантажує шаблон, доступний користувачеві для читання: власний або системний. */
export async function loadTemplate(id: number, user: CurrentUser): Promise<TemplateWithFields> {
  if (!Number.isInteger(id)) throw new HttpError(404, 'Шаблон не знайдено');
  const rows = await q<TemplateRow>('SELECT * FROM templates WHERE id = $1', [id]);
  const t = rows[0];
  if (!t || (!t.is_system && t.owner_id !== user.id)) throw new HttpError(404, 'Шаблон не знайдено');
  return { ...t, fields: await loadFields(id) };
}

/** Чи може користувач змінювати шаблон: власник – свій, адміністратор – системний. */
export function canEdit(t: TemplateRow, user: CurrentUser): boolean {
  return t.is_system ? user.role === 'admin' : t.owner_id === user.id;
}

export async function saveFields(templateId: number, fields: Field[]): Promise<void> {
  await q('DELETE FROM template_fields WHERE template_id = $1', [templateId]);
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    await q(
      'INSERT INTO template_fields (template_id, name, label, type, required, columns, position) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [templateId, f.name, f.label, f.type, f.required, JSON.stringify(f.columns), i],
    );
  }
}
