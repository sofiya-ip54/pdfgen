import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { formatDateTime, TemplateSummary } from '../types';

/** Сторінка «Мої шаблони»: картки власних і системних шаблонів з пошуком і фільтром. */
export default function Templates() {
  const navigate = useNavigate();
  const [items, setItems] = useState<TemplateSummary[]>([]);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    // Невелика затримка, щоб не надсилати запит на кожну натиснуту клавішу.
    const timer = setTimeout(() => {
      api<TemplateSummary[]>(`/templates?type=${type}&search=${encodeURIComponent(search)}`)
        .then((rows) => { setItems(rows); setError(''); })
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(timer);
  }, [search, type, reload]);

  const copy = async (t: TemplateSummary) => {
    try {
      const res = await api(`/templates/${t.id}/copy`, { method: 'POST' });
      navigate(`/templates/${res.id}`);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const remove = async (t: TemplateSummary) => {
    if (!window.confirm(`Видалити шаблон «${t.name}»? Сформовані документи залишаться в архіві.`)) return;
    try {
      await api(`/templates/${t.id}`, { method: 'DELETE' });
      setReload((n) => n + 1);
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <>
      <div className="page-head">
        <h1>Мої шаблони</h1>
        <Link className="btn primary" to="/templates/new">+ Створити шаблон</Link>
      </div>
      <div className="filters">
        <label>Пошук<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="назва шаблону…" /></label>
        <label>Тип
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">Усі шаблони</option>
            <option value="own">Власні</option>
            <option value="system">Системні</option>
          </select>
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      {!loading && !items.length && <p className="muted">Шаблонів не знайдено. Створіть власний або змініть умови пошуку.</p>}
      <div className="grid">
        {items.map((t) => (
          <div className="card tpl" key={t.id}>
            <div className="tpl-head">
              <h3>{t.name}</h3>
              {t.is_system && <span className="badge">системний</span>}
            </div>
            <p className="muted small">{t.description || 'Без опису'}</p>
            <p className="muted small">
              {t.page_format}{t.orientation === 'landscape' ? ' альбомна' : ''} · полів: {t.field_count} · змінено {formatDateTime(t.updated_at)}
            </p>
            <div className="row">
              <Link className="btn primary small" to={`/generate/${t.id}`}>Сформувати</Link>
              {t.can_edit && <Link className="btn small" to={`/templates/${t.id}`}>Змінити</Link>}
              <button className="btn small" onClick={() => copy(t)}>Копія</button>
              {t.can_edit && <button className="btn small danger" onClick={() => remove(t)}>Видалити</button>}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
