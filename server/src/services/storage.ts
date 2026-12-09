import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { config } from '../config';
import { getSetting, q } from '../db';

/** Зберігає файл у каталозі користувача та повертає шлях відносно сховища. */
export async function saveFile(userId: number, ext: 'pdf' | 'zip', data: Buffer): Promise<string> {
  const dir = path.join(config.storageDir, String(userId));
  await fs.promises.mkdir(dir, { recursive: true });
  const rel = path.join(String(userId), `${randomUUID()}.${ext}`);
  await fs.promises.writeFile(path.join(config.storageDir, rel), data);
  return rel;
}

export function absolutePath(rel: string): string {
  return path.join(config.storageDir, rel);
}

export async function removeFile(rel: string | null): Promise<void> {
  if (rel) await fs.promises.unlink(absolutePath(rel)).catch(() => undefined);
}

/** Видаляє файли, термін зберігання яких минув; записи архіву залишаються. */
export async function cleanupExpiredFiles(): Promise<void> {
  const days = Number(await getSetting('retention_days', String(config.defaultRetentionDays))) || config.defaultRetentionDays;
  const rows = await q<{ id: number; file_path: string }>(
    `SELECT id, file_path FROM generations WHERE file_path IS NOT NULL AND created_at < now() - ($1 || ' days')::interval`,
    [String(days)],
  );
  for (const r of rows) {
    await removeFile(r.file_path);
    await q('UPDATE generations SET file_path = NULL WHERE id = $1', [r.id]);
  }
  if (rows.length) console.log(`Очищення сховища: видалено файлів – ${rows.length}`);
}
