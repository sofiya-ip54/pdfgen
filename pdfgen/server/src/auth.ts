import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from './config';
import { q } from './db';
import { ah, HttpError } from './errors';

export interface CurrentUser {
  id: number;
  email: string;
  name: string;
  role: 'user' | 'admin';
}

/** Запит, до якого проміжний обробник додав дані авторизованого користувача. */
export type AuthedRequest = Request & { user: CurrentUser };

export function signToken(userId: number): string {
  return jwt.sign({ id: userId }, config.jwtSecret, { expiresIn: '12h' });
}

/** Перевіряє JWT із заголовка Authorization і завантажує користувача з БД. */
export const authRequired = ah(async (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw new HttpError(401, 'Потрібна авторизація');
  let payload: any;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    throw new HttpError(401, 'Сеанс завершено, увійдіть знову');
  }
  const rows = await q('SELECT id, email, name, role, is_blocked FROM users WHERE id = $1', [payload.id]);
  if (!rows.length) throw new HttpError(401, 'Обліковий запис не знайдено');
  if (rows[0].is_blocked) throw new HttpError(403, 'Обліковий запис заблоковано');
  (req as AuthedRequest).user = { id: rows[0].id, email: rows[0].email, name: rows[0].name, role: rows[0].role };
  next();
});

export function adminRequired(req: Request, _res: Response, next: NextFunction) {
  if ((req as AuthedRequest).user.role !== 'admin') {
    next(new HttpError(403, 'Доступ лише для адміністратора'));
    return;
  }
  next();
}
