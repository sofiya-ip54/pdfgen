import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { formatDateTime } from '../types';

interface AdminUser {
  id: number;
  email: string;
  name: string;
  role: 'user' | 'admin';
  is_blocked: boolean;
  created_at: string;
  template_count: number;
  doc_count: number;
}

interface Stats {
  period: { new_users: number; new_templates: number; generations: number; documents: number };
  total: { users: number; templates: number; docs: number };
}

/** Сторінка «Адміністрування»: користувачі, статистика, налаштування зберігання. */
export default function Admin() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'users' | 'stats' | 'settings'>('users');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  const [stats, setStats] = useState<Stats | null>(null);
  const [retention, setRetention] = useState(30);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (tab !== 'users') return;
    const timer = setTimeout(() => {
      api<AdminUser[]>(`/admin/users?search=${encodeURIComponent(search)}`).then(setUsers).catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(timer);
  }, [tab, search, reload]);

  useEffect(() => {
    if (tab === 'stats') {
      api<Stats>(`/admin/stats?${new URLSearchParams(range).toString()}`).then(setStats).catch((e) => setError(e.message));
    }
    if (tab === 'settings') {
      api('/admin/settings').then((s) => setRetention(s.retention_days)).catch((e) => setError(e.message));
    }
  }, [tab, range]);

  const patchUser = async (u: AdminUser, body: Partial<AdminUser>) => {
    setError('');
    try {
      await api(`/admin/users/${u.id}`, { method: 'PATCH', body });
      setReload((n) => n + 1);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const saveSettings = async () => {
    setError('');
    setMessage('');
    try {
      await api('/admin/settings', { method: 'PUT', body: { retention_days: retention } });
      setMessage('Налаштування збережено');
    } catch (e: any) {
      setError(e.message);
    }
  };

  const switchTab = (t: typeof tab) => { setTab(t); setError(''); setMessage(''); };

  return (
    <>
      <div className="page-head"><h1>Адміністрування</h1></div>
      <div className="tabs">
        <button className={tab === 'users' ? 'active' : ''} onClick={() => switchTab('users')}>Користувачі</button>
        <button className={tab === 'stats' ? 'active' : ''} onClick={() => switchTab('stats')}>Статистика</button>
        <button className={tab === 'settings' ? 'active' : ''} onClick={() => switchTab('settings')}>Налаштування</button>
      </div>
      {message && <p className="success">{message}</p>}
      {error && <p className="error">{error}</p>}

      {tab === 'users' && (
        <>
          <div className="filters">
            <label>Пошук за електронною поштою<input value={search} onChange={(e) => setSearch(e.target.value)} /></label>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Електронна пошта</th><th>Ім’я</th><th>Зареєстровано</th><th>Шаблонів</th><th>Документів</th><th>Роль</th><th>Стан</th><th>Дії</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.email}</td>
                    <td>{u.name}</td>
                    <td>{formatDateTime(u.created_at)}</td>
                    <td>{u.template_count}</td>
                    <td>{u.doc_count}</td>
                    <td>
                      <select value={u.role} disabled={u.id === user?.id} onChange={(e) => patchUser(u, { role: e.target.value as AdminUser['role'] })}>
                        <option value="user">Користувач</option>
                        <option value="admin">Адміністратор</option>
                      </select>
                    </td>
                    <td>{u.is_blocked ? 'Заблокований' : 'Активний'}</td>
                    <td>
                      <button className={`btn small ${u.is_blocked ? '' : 'danger'}`} disabled={u.id === user?.id} onClick={() => patchUser(u, { is_blocked: !u.is_blocked })}>
                        {u.is_blocked ? 'Розблокувати' : 'Заблокувати'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">Системні шаблони створюються та змінюються в розділі «Шаблони».</p>
        </>
      )}

      {tab === 'stats' && (
        <>
          <div className="filters">
            <label>Від<input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
            <label>До<input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
          </div>
          {stats && (
            <div className="grid stats">
              <div className="card"><span className="num">{stats.period.new_users}</span>нових користувачів за період<span className="muted small">усього: {stats.total.users}</span></div>
              <div className="card"><span className="num">{stats.period.new_templates}</span>створених шаблонів за період<span className="muted small">усього: {stats.total.templates}</span></div>
              <div className="card"><span className="num">{stats.period.documents}</span>сформованих документів за період<span className="muted small">усього: {stats.total.docs}</span></div>
              <div className="card"><span className="num">{stats.period.generations}</span>операцій формування за період</div>
            </div>
          )}
        </>
      )}

      {tab === 'settings' && (
        <div className="card narrow-card">
          <label>Термін зберігання сформованих файлів, днів
            <input type="number" min={1} max={3650} value={retention} onChange={(e) => setRetention(Number(e.target.value))} />
          </label>
          <p className="muted small">Після завершення терміну файл видаляється, а запис в архіві залишається – документ можна сформувати повторно.</p>
          <button className="btn primary" onClick={saveSettings}>Зберегти</button>
        </div>
      )}
    </>
  );
}
