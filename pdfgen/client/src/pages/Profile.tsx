import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';

/** Сторінка «Профіль»: зміна імені та пароля, видалення облікового запису. */
export default function Profile() {
  const { user, setUser, logout } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState(user?.name || '');
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [deletePassword, setDeletePassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const run = async (action: () => Promise<void>) => {
    setError('');
    setMessage('');
    try {
      await action();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const saveName = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      setUser(await api('/profile', { method: 'PUT', body: { name } }));
      setMessage('Дані профілю збережено');
    });
  };

  const savePassword = (e: FormEvent) => {
    e.preventDefault();
    if (pw.next.length < 8) return setError('Новий пароль має містити щонайменше 8 символів');
    if (pw.next !== pw.confirm) return setError('Паролі не збігаються');
    void run(async () => {
      await api('/profile/password', { method: 'PUT', body: { currentPassword: pw.current, newPassword: pw.next } });
      setPw({ current: '', next: '', confirm: '' });
      setMessage('Пароль змінено');
    });
  };

  const removeAccount = (e: FormEvent) => {
    e.preventDefault();
    if (!window.confirm('Видалити обліковий запис разом з усіма шаблонами та документами? Цю дію неможливо скасувати.')) return;
    void run(async () => {
      await api('/profile', { method: 'DELETE', body: { password: deletePassword } });
      logout();
      navigate('/');
    });
  };

  return (
    <>
      <div className="page-head"><h1>Профіль</h1></div>
      {message && <p className="success">{message}</p>}
      {error && <p className="error">{error}</p>}
      <div className="grid">
        <form className="card" onSubmit={saveName}>
          <h3>Особисті дані</h3>
          <label>Електронна пошта<input value={user?.email || ''} disabled /></label>
          <label>Ім’я<input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} /></label>
          <button className="btn primary">Зберегти</button>
        </form>
        <form className="card" onSubmit={savePassword}>
          <h3>Зміна пароля</h3>
          <label>Чинний пароль<input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required /></label>
          <label>Новий пароль<input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required /></label>
          <label>Підтвердження<input type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required /></label>
          <button className="btn primary">Змінити пароль</button>
        </form>
        <form className="card" onSubmit={removeAccount}>
          <h3>Видалення облікового запису</h3>
          <p className="muted small">Разом з обліковим записом буде видалено всі ваші шаблони та сформовані документи.</p>
          <label>Пароль для підтвердження<input type="password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} required /></label>
          <button className="btn danger">Видалити обліковий запис</button>
        </form>
      </div>
    </>
  );
}
