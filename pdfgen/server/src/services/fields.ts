/**
 * Чисті функції роботи з полями шаблону: аналіз вмісту шаблону,
 * перевірка та нормалізація даних, побудова імен файлів.
 * Модуль не залежить від сторонніх бібліотек, тому покритий модульними тестами.
 */

export type FieldType = 'text' | 'number' | 'date' | 'image' | 'list';

export interface Field {
  name: string;
  label: string;
  type: FieldType;
  required: boolean;
  /** Назви колонок для поля типу «список». */
  columns: string[];
}

export type Values = Record<string, unknown>;

export const FIELD_TYPES: FieldType[] = ['text', 'number', 'date', 'image', 'list'];
export const NAME_RE = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** Перевіряє опис полів шаблону; повертає перелік повідомлень про помилки. */
export function checkFields(fields: Field[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const f of fields) {
    if (!NAME_RE.test(f.name)) {
      errors.push(`Назва поля «${f.name}» недопустима: дозволені літери, цифри та знак підкреслення`);
      continue;
    }
    if (seen.has(f.name)) errors.push(`Поле «${f.name}» оголошено двічі`);
    seen.add(f.name);
    if (!FIELD_TYPES.includes(f.type)) errors.push(`Поле «${f.name}»: невідомий тип`);
    if (f.type === 'list') {
      if (!f.columns.length) errors.push(`Поле-список «${f.name}» повинно мати хоча б одну колонку`);
      for (const c of f.columns) {
        if (!NAME_RE.test(c)) errors.push(`Колонка «${c}» поля «${f.name}» має недопустиму назву`);
      }
    }
  }
  return errors;
}

/**
 * Замінює рядки таблиці, позначені атрибутом data-each="поле",
 * на блок {{#each поле}}…{{/each}} шаблонізатора.
 */
export function preprocessEach(html: string): string {
  return html.replace(
    /<tr\b([^>]*?)\sdata-each="([^"]+)"([^>]*)>([\s\S]*?)<\/tr>/gi,
    (_m, before: string, name: string, after: string, inner: string) =>
      `{{#each ${name}}}<tr${before}${after}>${inner}</tr>{{/each}}`,
  );
}

export interface TemplateAnalysis {
  /** Назви змінних, використаних у шаблоні. */
  used: string[];
  /** Назви полів-списків, використаних у повторюваних блоках. */
  lists: string[];
  /** Повідомлення про недопустимі конструкції. */
  errors: string[];
}

/** Знаходить у вмісті шаблону всі змінні та повторювані блоки. */
export function analyzeTemplate(html: string): TemplateAnalysis {
  const used = new Set<string>();
  const lists = new Set<string>();
  const errors: string[] = [];
  const source = preprocessEach(html);
  const re = /\{\{\{?([^{}]*)\}\}\}?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    const inner = m[1].trim();
    if (inner === '' || inner === 'else' || inner === 'this' || inner.startsWith('@')) continue;
    if (inner === '/each' || inner === '/if') continue;
    const block = /^#(each|if)\s+(\S+)$/.exec(inner);
    if (block) {
      if (block[1] === 'each') lists.add(block[2]);
      else used.add(block[2]);
      continue;
    }
    if (!NAME_RE.test(inner)) {
      errors.push(`Недопустима конструкція в шаблоні: {{${inner}}}`);
      continue;
    }
    used.add(inner);
  }
  return { used: [...used], lists: [...lists], errors };
}

/** Перевіряє, що всі змінні шаблону оголошено в переліку полів. */
export function checkTemplate(html: string, fields: Field[]): string[] {
  const { used, lists, errors } = analyzeTemplate(html);
  const known = new Set<string>();
  const listNames = new Set<string>();
  for (const f of fields) {
    known.add(f.name);
    if (f.type === 'list') {
      listNames.add(f.name);
      f.columns.forEach((c) => known.add(c));
    }
  }
  const result = [...errors];
  for (const name of lists) {
    if (!listNames.has(name)) result.push(`Повторюваний блок посилається на поле «${name}», якого немає серед полів-списків`);
  }
  for (const name of used) {
    if (!known.has(name)) result.push(`У шаблоні використано поле «${name}», якого немає в переліку полів`);
  }
  return result;
}

function isEmpty(v: unknown): boolean {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
}

/** Перетворює дату з форматів РРРР-ММ-ДД або ДД.ММ.РРРР на ДД.ММ.РРРР; null, якщо дата некоректна. */
export function normalizeDate(raw: string): string | null {
  const s = raw.trim();
  let d: number, mth: number, y: number;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) {
    y = +m[1]; mth = +m[2]; d = +m[3];
  } else if ((m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(s))) {
    d = +m[1]; mth = +m[2]; y = +m[3];
  } else {
    return null;
  }
  const date = new Date(Date.UTC(y, mth - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mth - 1 || date.getUTCDate() !== d) return null;
  return `${String(d).padStart(2, '0')}.${String(mth).padStart(2, '0')}.${y}`;
}

/** Розбирає список із тексту виду «а;б|в;г»: рядки розділено «|», значення колонок – «;». */
export function parseListText(text: string, columns: string[]): Record<string, string>[] {
  return text
    .split('|')
    .map((r) => r.trim())
    .filter((r) => r !== '')
    .map((r) => {
      const parts = r.split(';').map((p) => p.trim());
      const row: Record<string, string> = {};
      columns.forEach((c, i) => (row[c] = parts[i] ?? ''));
      return row;
    });
}

export interface ValidationResult {
  errors: string[];
  values: Values;
}

/**
 * Перевіряє набір даних на відповідність полям шаблону та нормалізує значення.
 * Якщо strict = false, порожні обов'язкові поля не вважаються помилкою (попередній перегляд).
 */
export function validateData(fields: Field[], data: Values, strict = true): ValidationResult {
  const errors: string[] = [];
  const values: Values = {};
  for (const f of fields) {
    const raw = data ? data[f.name] : undefined;
    const title = f.label || f.name;
    if (isEmpty(raw)) {
      if (f.required && strict) errors.push(`Поле «${title}» обов’язкове`);
      values[f.name] = f.type === 'list' ? [] : '';
      continue;
    }
    switch (f.type) {
      case 'text':
        values[f.name] = String(raw);
        break;
      case 'number': {
        const s = String(raw).trim().replace(/\s/g, '').replace(',', '.');
        if (!/^-?\d+(\.\d+)?$/.test(s)) {
          errors.push(`Поле «${title}» має бути числом`);
          values[f.name] = '';
        } else {
          values[f.name] = String(raw).trim();
        }
        break;
      }
      case 'date': {
        const d = normalizeDate(String(raw));
        if (!d) errors.push(`Поле «${title}» має бути датою у форматі ДД.ММ.РРРР`);
        values[f.name] = d ?? '';
        break;
      }
      case 'image': {
        const s = String(raw);
        if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(s)) {
          errors.push(`Поле «${title}» має бути зображенням PNG або JPEG`);
          values[f.name] = '';
        } else if ((s.length * 3) / 4 > MAX_IMAGE_BYTES * 1.02) {
          errors.push(`Зображення в полі «${title}» перевищує 2 МБ`);
          values[f.name] = '';
        } else {
          values[f.name] = s;
        }
        break;
      }
      case 'list': {
        let rows: unknown = raw;
        if (typeof raw === 'string') {
          const t = raw.trim();
          if (t.startsWith('[')) {
            try {
              rows = JSON.parse(t);
            } catch {
              rows = null;
            }
          } else {
            rows = parseListText(t, f.columns);
          }
        }
        if (!Array.isArray(rows)) {
          errors.push(`Поле «${title}» має бути списком`);
          values[f.name] = [];
          break;
        }
        values[f.name] = rows.map((r) => {
          const row: Record<string, string> = {};
          f.columns.forEach((c) => {
            const v = r && typeof r === 'object' ? (r as Record<string, unknown>)[c] : undefined;
            row[c] = v === undefined || v === null ? '' : String(v);
          });
          return row;
        });
        break;
      }
    }
  }
  return { errors, values };
}

/** Прибирає з імені файлу символи, недопустимі у файлових системах. */
export function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  return cleaned.slice(0, 120);
}

/** Будує ім'я PDF-файлу за шаблоном імені, наприклад «Довідка_{{прізвище}}.pdf». */
export function buildFileName(pattern: string, values: Values, fallback: string): string {
  let base = (pattern || '').replace(/\{\{\s*([^{}\s]+)\s*\}\}/g, (_m, key: string) => {
    const v = values[key];
    return typeof v === 'string' && !v.startsWith('data:') ? v : '';
  });
  base = sanitizeFileName(base.replace(/\.pdf$/i, ''));
  if (!base) base = sanitizeFileName(fallback) || 'document';
  return `${base}.pdf`;
}

/** Робить ім'я унікальним у межах набору, додаючи суфікс _2, _3 тощо. */
export function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name.toLowerCase())) {
    used.add(name.toLowerCase());
    return name;
  }
  const base = name.replace(/\.pdf$/i, '');
  for (let i = 2; ; i++) {
    const candidate = `${base}_${i}.pdf`;
    if (!used.has(candidate.toLowerCase())) {
      used.add(candidate.toLowerCase());
      return candidate;
    }
  }
}

/** Прибирає з HTML шаблону сценарії та обробники подій. */
export function sanitizeHtml(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<(iframe|object|embed|link|meta|base|form)\b[\s\S]*?>/gi, '')
    .replace(/<\/(iframe|object|embed|form)\s*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')\s*javascript:[^"']*\2/gi, '$1=$2#$2');
}
