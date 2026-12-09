import cors from 'cors';
import express from 'express';
import fs from 'fs';
import { adminRequired, authRequired } from './auth';
import { config } from './config';
import { initDb } from './db';
import { errorHandler, HttpError } from './errors';
import adminRoutes from './routes/admin';
import archiveRoutes from './routes/archive';
import authRoutes from './routes/auth';
import generateRoutes from './routes/generate';
import profileRoutes from './routes/profile';
import templateRoutes from './routes/templates';
import { seed } from './seed';
import { closeBrowser } from './services/pdf';
import { cleanupExpiredFiles } from './services/storage';

async function main() {
  await initDb();
  await seed();
  fs.mkdirSync(config.storageDir, { recursive: true });

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/profile', authRequired, profileRoutes);
  app.use('/api/templates', authRequired, templateRoutes);
  app.use('/api/generate', authRequired, generateRoutes);
  app.use('/api/archive', authRequired, archiveRoutes);
  app.use('/api/admin', authRequired, adminRequired, adminRoutes);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Ресурс не знайдено')));
  app.use(errorHandler);

  app.listen(config.port, () => console.log(`Сервер PDFGen запущено на порту ${config.port}`));

  // Періодичне видалення файлів, термін зберігання яких минув.
  const cleanup = () => cleanupExpiredFiles().catch((e) => console.error('Помилка очищення сховища:', e));
  cleanup();
  setInterval(cleanup, 60 * 60 * 1000).unref();
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void closeBrowser().finally(() => process.exit(0));
  });
}

main().catch((e) => {
  console.error('Не вдалося запустити сервер:', e);
  process.exit(1);
});
