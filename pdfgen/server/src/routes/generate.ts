import archiver from 'archiver';
import { randomUUID } from 'crypto';
import { Router } from 'express';
import multer from 'multer';
import { AuthedRequest, CurrentUser } from '../auth';
import { config } from '../config';
import { q } from '../db';
import { ah, HttpError } from '../errors';
import { buildFileName, uniqueName, validateData, Values } from '../services/fields';
import { parseDataFile } from '../services/importer';
import { htmlToPdf } from '../services/pdf';
import { renderBody, wrapDocument } from '../services/render';
import { saveFile } from '../services/storage';
import { loadTemplate, TemplateWithFields } from '../services/templates';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxImportBytes } });

/** Формує PDF-файл одного документа за шаблоном і перевіреними значеннями полів. */
export async function generatePdf(template: TemplateWithFields, values: Values): Promise<Buffer> {
  const body = renderBody(template.content, template.fields, values);
  return htmlToPdf(wrapDocument(body, template), template);
}

/** Формує один документ, зберігає файл і запис в архіві. */
export async function generateSingle(user: CurrentUser, template: TemplateWithFields, data: Values, pattern: string) {
  const { errors, values } = validateData(template.fields, data);
  if (errors.length) throw new HttpError(422, 'Дані містять помилки', { errors });
  const pdf = await generatePdf(template, values);
  const fileName = buildFileName(pattern, values, template.name);
  const filePath = await saveFile(user.id, 'pdf', pdf);
  const rows = await q(
    `INSERT INTO generations (user_id, template_id, template_name, mode, doc_count, file_name, file_path, name_pattern, data)
     VALUES ($1, $2, $3, 'single', 1, $4, $5, $6, $7) RETURNING id`,
    [user.id, template.id, template.name, fileName, filePath, pattern, JSON.stringify(values)],
  );
  return { id: rows[0].id as number, file_name: fileName };
}

/** Попередній перегляд: повертає HTML документа з підставленими даними. */
router.post('/preview', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const template = await loadTemplate(Number(req.body.template_id), user);
  const { errors, values } = validateData(template.fields, req.body.data || {}, false);
  const html = wrapDocument(renderBody(template.content, template.fields, values), template, true);
  res.json({ html, errors });
}));

router.post('/single', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const template = await loadTemplate(Number(req.body.template_id), user);
  res.status(201).json(await generateSingle(user, template, req.body.data || {}, String(req.body.name_pattern || '')));
}));

/** Розбирає завантажений файл даних і повертає колонки та записи для зіставлення з полями. */
router.post('/import', upload.single('file'), ah(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Файл не завантажено');
  res.json(parseDataFile(req.file.buffer, req.file.originalname));
}));

// ---------- пакетне формування ----------

interface Job {
  userId: number;
  total: number;
  done: number;
  errorCount: number;
  status: 'running' | 'done' | 'failed';
  generationId?: number;
  fileName?: string;
  docCount?: number;
  message?: string;
}

const jobs = new Map<string, Job>();

function zipFiles(files: { name: string; data: Buffer }[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const archive = archiver('zip', { zlib: { level: 6 } });
    const chunks: Buffer[] = [];
    archive.on('data', (c: Buffer) => chunks.push(c));
    archive.on('end', () => resolve(Buffer.concat(chunks)));
    archive.on('error', reject);
    for (const f of files) archive.append(f.data, { name: f.name });
    void archive.finalize();
  });
}

/**
 * Запускає пакетне формування у фоні та повертає ідентифікатор завдання.
 * Помилка в окремому записі не перериває формування решти документів.
 */
export function startBatch(user: CurrentUser, template: TemplateWithFields, rows: Values[], pattern: string, skipped: number): string {
  const jobId = randomUUID();
  const job: Job = { userId: user.id, total: rows.length, done: 0, errorCount: skipped, status: 'running' };
  jobs.set(jobId, job);
  setTimeout(() => jobs.delete(jobId), 30 * 60 * 1000).unref();

  void (async () => {
    try {
      const files: { name: string; data: Buffer }[] = [];
      const used = new Set<string>();
      for (let i = 0; i < rows.length; i++) {
        try {
          const data = await generatePdf(template, rows[i]);
          const name = uniqueName(buildFileName(pattern, rows[i], `${template.name}_${i + 1}`), used);
          files.push({ name, data });
        } catch (e) {
          console.error(`Пакетне формування: запис ${i + 1}:`, e);
          job.errorCount++;
        }
        job.done = i + 1;
      }
      if (!files.length) throw new Error('Не вдалося сформувати жодного документа');
      const zip = await zipFiles(files);
      const fileName = buildFileName('', {}, template.name).replace(/\.pdf$/, '.zip');
      const filePath = await saveFile(user.id, 'zip', zip);
      const inserted = await q(
        `INSERT INTO generations (user_id, template_id, template_name, mode, doc_count, error_count, file_name, file_path, name_pattern, data)
         VALUES ($1, $2, $3, 'batch', $4, $5, $6, $7, $8, $9) RETURNING id`,
        [user.id, template.id, template.name, files.length, job.errorCount, fileName, filePath, pattern, JSON.stringify(rows)],
      );
      job.generationId = inserted[0].id;
      job.fileName = fileName;
      job.docCount = files.length;
      job.status = 'done';
    } catch (e: any) {
      job.status = 'failed';
      job.message = e?.message || 'Помилка формування';
    }
  })();
  return jobId;
}

router.post('/batch', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const template = await loadTemplate(Number(req.body.template_id), user);
  const input: Values[] = Array.isArray(req.body.rows) ? req.body.rows : [];
  if (!input.length) throw new HttpError(400, 'Немає записів для формування');
  if (input.length > config.maxBatchRows) throw new HttpError(400, `За один запит обробляється не більше ${config.maxBatchRows} записів`);

  const valid: Values[] = [];
  const rowErrors: { row: number; errors: string[] }[] = [];
  input.forEach((row, i) => {
    const { errors, values } = validateData(template.fields, row || {});
    if (errors.length) rowErrors.push({ row: i + 1, errors });
    else valid.push(values);
  });
  if (rowErrors.length && !req.body.skip_invalid) {
    throw new HttpError(422, 'Частина записів містить помилки', { rowErrors, validCount: valid.length });
  }
  if (!valid.length) throw new HttpError(400, 'Усі записи містять помилки, формувати нічого');
  const jobId = startBatch(user, template, valid, String(req.body.name_pattern || ''), rowErrors.length);
  res.status(202).json({ job_id: jobId, total: valid.length });
}));

/** Стан пакетного формування: використовується клієнтом для показу перебігу. */
router.get('/jobs/:id', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const job = jobs.get(String(req.params.id));
  if (!job || job.userId !== user.id) throw new HttpError(404, 'Завдання не знайдено');
  res.json({
    status: job.status, total: job.total, done: job.done, error_count: job.errorCount,
    generation_id: job.generationId, file_name: job.fileName, doc_count: job.docCount, message: job.message,
  });
}));

export default router;
