import bcrypt from 'bcryptjs';
import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { AuthedRequest } from '../auth';
import { config } from '../config';
import { q } from '../db';
import { ah, HttpError } from '../errors';
import { checkPassword } from './auth';

const router = Router();

router.get('/', ah(async (req, res) => {
  res.json((req as AuthedRequest).user);
}));

router.put('/', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const name = String(req.body.name || '').trim().slice(0, 100);
  await q('UPDATE users SET name = $1 WHERE id = $2', [name, user.id]);
  res.json({ ...user, name });
}));

async function verifyPassword(userId: number, password: unknown): Promise<void> {
  const rows = await q('SELECT password_hash FROM users WHERE id = $1', [userId]);
  if (!(await bcrypt.compare(String(password || ''), rows[0].password_hash))) {
    throw new HttpError(400, 'Чинний пароль уведено неправильно');
  }
}

router.put('/password', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  await verifyPassword(user.id, req.body.currentPassword);
  const password = checkPassword(req.body.newPassword);
  await q('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(password, 10), user.id]);
  res.json({ message: 'Пароль змінено' });
}));

router.delete('/', ah(async (req, res) => {
  const user = (req as AuthedRequest).user;
  await verifyPassword(user.id, req.body.password);
  if (user.role === 'admin') {
    const admins = await q(`SELECT count(*)::int AS n FROM users WHERE role = 'admin'`);
    if (admins[0].n <= 1) throw new HttpError(400, 'Неможливо видалити єдиного адміністратора');
  }
  await q('DELETE FROM users WHERE id = $1', [user.id]);
  await fs.promises.rm(path.join(config.storageDir, String(user.id)), { recursive: true, force: true });
  res.json({ message: 'Обліковий запис видалено' });
}));

export default router;
