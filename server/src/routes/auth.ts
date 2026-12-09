import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { Router } from 'express';
import { signToken } from '../auth';
import { config } from '../config';
import { q } from '../db';
import { ah, HttpError } from '../errors';

const router = Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function checkPassword(password: unknown): string {
  if (typeof password !== 'string' || password.length < 8) throw new HttpError(400, 'Пароль має містити щонайменше 8 символів');
  if (password.length > 72) throw new HttpError(400, 'Пароль задовгий');
  return password;
}

router.post('/register', ah(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim().slice(0, 100);
  if (!EMAIL_RE.test(email) || email.length > 255) throw new HttpError(400, 'Вкажіть коректну адресу електронної пошти');
  const password = checkPassword(req.body.password);
  const exists = await q('SELECT 1 FROM users WHERE email = $1', [email]);
  if (exists.length) throw new HttpError(409, 'Користувач із такою адресою вже зареєстрований');
  const hash = await bcrypt.hash(password, 10);
  await q('INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)', [email, name, hash]);
  res.status(201).json({ message: 'Обліковий запис створено' });
}));

router.post('/login', ah(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const rows = await q('SELECT * FROM users WHERE email = $1', [email]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new HttpError(401, 'Неправильна адреса електронної пошти або пароль');
  }
  if (user.is_blocked) throw new HttpError(403, 'Обліковий запис заблоковано');
  res.json({ token: signToken(user.id), user: { id: user.id, email: user.email, name: user.name, role: user.role } });
}));

/** Створює одноразове посилання для встановлення нового пароля. */
router.post('/forgot', ah(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const rows = await q('SELECT id FROM users WHERE email = $1 AND NOT is_blocked', [email]);
  if (rows.length) {
    const token = randomBytes(24).toString('hex');
    await q('DELETE FROM password_resets WHERE user_id = $1 OR expires_at < now()', [rows[0].id]);
    await q(`INSERT INTO password_resets (token, user_id, expires_at) VALUES ($1, $2, now() + interval '1 hour')`, [token, rows[0].id]);
    // У навчальній версії лист не надсилається: посилання виводиться в журнал сервера.
    console.log(`Посилання для відновлення пароля (${email}): ${config.clientUrl}/reset?token=${token}`);
  }
  res.json({ message: 'Якщо така адреса зареєстрована, на неї надіслано посилання для відновлення пароля' });
}));

router.post('/reset', ah(async (req, res) => {
  const token = String(req.body.token || '');
  const password = checkPassword(req.body.password);
  const rows = await q('SELECT user_id FROM password_resets WHERE token = $1 AND expires_at > now()', [token]);
  if (!rows.length) throw new HttpError(400, 'Посилання недійсне або його термін дії минув');
  await q('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(password, 10), rows[0].user_id]);
  await q('DELETE FROM password_resets WHERE user_id = $1', [rows[0].user_id]);
  res.json({ message: 'Пароль змінено' });
}));

export default router;
