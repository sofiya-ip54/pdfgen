import path from 'path';

/** Налаштування серверної частини; значення беруться зі змінних середовища. */
export const config = {
  port: Number(process.env.PORT || 3000),
  databaseUrl: process.env.DATABASE_URL || 'postgres://pdfgen:pdfgen@localhost:5432/pdfgen',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  storageDir: process.env.STORAGE_DIR || path.resolve('storage'),
  adminEmail: process.env.ADMIN_EMAIL || 'admin@pdfgen.local',
  adminPassword: process.env.ADMIN_PASSWORD || 'admin12345',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  chromePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
  maxBatchRows: 500,
  maxImportBytes: 10 * 1024 * 1024,
  maxImageBytes: 2 * 1024 * 1024,
  defaultRetentionDays: 30,
};
