import { FormEvent, ReactNode, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';

function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <Link to="/" className="brand big">PDFGen</Link>
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  );
}

/** Головна сторінка для гостя з описом можливостей застосунку. */
export function Home() {
  return (
    <div className="auth-wrap">
      <div className="card home-card">
        <span className="brand big">PDFGen</span>
        <h1>Автоматизоване формування PDF-документів</h1>
        <p className="muted">
          Створіть шаблон документа зі змінними полями один раз, а далі отримуйте готові PDF-файли за кілька секунд:
          заповніть форму або завантажте таблицю з даними й сформуйте одразу серію документів.
        </p>
        <ul className="features">
          <li>візуальний редактор шаблонів у браузері</li>
          <li>форма введення даних будується за полями шаблону</li>
          <li>пакетне формування з файлів CSV, XLSX та JSON</li>
          <li>архів сформованих документів</li>
        </ul>
        <div className="row">
          <Link className="btn primary" to="/register">Зареєструватися</Link>
          <Link className="btn" to="/login">Увійти</Link>
        </div>
      </div>
    </div>
  );
}

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api('/auth/login', { body: { email, password } });
      login(res.token, res.user);
      navigate('/templates');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title="Вхід до системи">
      <form onSubmit={submit}>
        <label>Електронна пошта<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
        <label>Пароль<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary wide" disabled={busy}>Увійти</button>
      </form>
      <p className="muted small"><Link to="/forgot">Забули пароль?</Link> · <Link to="/register">Реєстрація</Link></p>
    </AuthCard>
  );
}

export function Register() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.password.length < 8) return setError('Пароль має містити щонайменше 8 символів');
    if (form.password !== form.confirm) return setError('Паролі не збігаються');
    setBusy(true);
    setError('');
    try {
      await api('/auth/register', { body: { name: form.name, email: form.email, password: form.password } });
      navigate('/login');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title="Реєстрація">
      <form onSubmit={submit}>
        <label>Ім’я<input value={form.name} onChange={set('name')} maxLength={100} /></label>
        <label>Електронна пошта<input type="email" value={form.email} onChange={set('email')} required /></label>
        <label>Пароль (не менше 8 символів)<input type="password" value={form.password} onChange={set('password')} required /></label>
        <label>Підтвердження пароля<input type="password" value={form.confirm} onChange={set('confirm')} required /></label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary wide" disabled={busy}>Зареєструватися</button>
      </form>
      <p className="muted small">Уже маєте обліковий запис? <Link to="/login">Увійти</Link></p>
    </AuthCard>
  );
}

export function Forgot() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api('/auth/forgot', { body: { email } });
      setMessage(res.message);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <AuthCard title="Відновлення пароля">
      {message ? <p className="success">{message}</p> : (
        <form onSubmit={submit}>
          <label>Електронна пошта<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
          {error && <p className="error">{error}</p>}
          <button className="btn primary wide">Надіслати посилання</button>
        </form>
      )}
      <p className="muted small"><Link to="/login">Повернутися до входу</Link></p>
    </AuthCard>
  );
}

export function Reset() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setError('Паролі не збігаються');
    setError('');
    try {
      await api('/auth/reset', { body: { token: params.get('token') || '', password } });
      navigate('/login');
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <AuthCard title="Новий пароль">
      <form onSubmit={submit}>
        <label>Новий пароль<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus /></label>
        <label>Підтвердження пароля<input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary wide">Зберегти пароль</button>
      </form>
    </AuthCard>
  );
}
