import * as XLSX from 'xlsx';
import { config } from '../config';
import { HttpError } from '../errors';

export interface ImportedTable {
  columns: string[];
  rows: Record<string, unknown>[];
}

/** Розбирає файл даних CSV, XLSX або JSON на перелік колонок і рядків. */
export function parseDataFile(buffer: Buffer, fileName: string): ImportedTable {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  let table: ImportedTable;
  if (ext === 'json') table = parseJson(buffer);
  else if (ext === 'csv') table = parseSheet(XLSX.read(buffer.toString('utf8').replace(/^﻿/, ''), { type: 'string', raw: true }));
  else if (ext === 'xlsx') table = parseSheet(XLSX.read(buffer, { type: 'buffer' }));
  else throw new HttpError(400, 'Підтримуються лише файли CSV, XLSX та JSON');

  if (!table.columns.length) throw new HttpError(400, 'У файлі не знайдено назв колонок');
  if (!table.rows.length) throw new HttpError(400, 'У файлі немає записів');
  if (table.rows.length > config.maxBatchRows) {
    throw new HttpError(400, `У файлі ${table.rows.length} записів, допустимо не більше ${config.maxBatchRows}`);
  }
  return table;
}

function parseJson(buffer: Buffer): ImportedTable {
  let data: unknown;
  try {
    data = JSON.parse(buffer.toString('utf8').replace(/^﻿/, ''));
  } catch {
    throw new HttpError(400, 'Файл JSON містить синтаксичну помилку');
  }
  if (!Array.isArray(data) || data.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) {
    throw new HttpError(400, 'Файл JSON має містити масив об’єктів');
  }
  const columns: string[] = [];
  for (const row of data as Record<string, unknown>[]) {
    for (const key of Object.keys(row)) if (!columns.includes(key)) columns.push(key);
  }
  return { columns, rows: data as Record<string, unknown>[] };
}

function parseSheet(workbook: XLSX.WorkBook): ImportedTable {
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) return { columns: [], rows: [] };
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: '', blankrows: false });
  if (!matrix.length) return { columns: [], rows: [] };
  const columns = (matrix[0] as unknown[]).map((c) => String(c ?? '').trim());
  const rows = matrix.slice(1).map((line) => {
    const row: Record<string, unknown> = {};
    columns.forEach((c, i) => {
      if (c) row[c] = String((line as unknown[])[i] ?? '').trim();
    });
    return row;
  });
  return { columns: columns.filter((c) => c !== ''), rows };
}
