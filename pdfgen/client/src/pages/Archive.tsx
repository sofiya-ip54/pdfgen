import { useEffect, useState } from 'react';
import { api, downloadFile, JobState, waitForJob } from '../api';
import { formatDateTime, TemplateSummary } from '../types';

interface Item {
  id: number;
  template_id: number | null;
  template_name: string;
  mode: 'single' | 'batch';
  doc_count: number;
  error_count: number;
  file_name: string;
  created_at: string;
  has_file: boolean;
}

/** Сторінка «Архів»: історія формування з пошуком, фільтрами та діями над записами. */
export default function Archive() {
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ search: '', template_id: '', from: '', to: '' });
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [job, setJob] = useState<JobState | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    api<TemplateSummary[]>('/templates').then(setTemplates).catch(() => undefined);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      const query = new URLSearchParams({ ...filters, page: String(page) }).toString();
      api(`/archive?${query}`)
        .then((res) => { setItems(res.items); setTotal(res.total); setPageSize(res.page_size); })
        .catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(timer);
  }, [filters, page, reload]);

  const setFilter = (patch: Partial<typeof filters>) => {
    setFilters({ ...filters, ...patch });
    setPage(1);
  };

  const run = async (action: () => Promise<void>) => {
    setError('');
    setMessage('');
    try {
      await action();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const repeat = (item: Item) => run(async () => {
    const res = await api(`/archive/${item.id}/repeat`, { method: 'POST' });
    if (res.job_id) {
      const final = await waitForJob(res.job_id, setJob);
      setJob(null);
      if (final.status !== 'done' || !final.generation_id) throw new Error(final.message || 'Не вдалося сформувати документи');
      await downloadFile(final.generation_id, final.file_name || 'documents.zip');
    } else {
      await downloadFile(res.id, res.file_name);
    }
    setMessage('Документ сформовано повторно');
    setReload((n) => n + 1);
  });

  const remove = (item: Item) => run(async () => {
    if (!window.confirm(`Видалити запис «${item.file_name}» разом із файлом?`)) return;
    await api(`/archive/${item.id}`, { method: 'DELETE' });
    setReload((n) => n + 1);
  });

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <>
      <div className="page-head"><h1>Архів сформованих документів</h1></div>
      <div className="filters">
        <label>Пошук<input value={filters.search} onChange={(e) => setFilter({ search: e.target.value })} placeholder="назва файлу або шаблону…" /></label>
        <label>Шаблон
          <select value={filters.template_id} onChange={(e) => setFilter({ template_id: e.target.value })}>
            <option value="">Усі</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label>Від<input type="date" value={filters.from} onChange={(e) => setFilter({ from: e.target.value })} /></label>
        <label>До<input type="date" value={filters.to} onChange={(e) => setFilter({ to: e.target.value })} /></label>
      </div>
      {message && <p className="success">{message}</p>}
      {error && <p className="error">{error}</p>}
      {job && job.status === 'running' && (
        <div><progress value={job.done} max={job.total} /><p className="muted small">Сформовано {job.done} із {job.total}</p></div>
      )}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Дата</th><th>Шаблон</th><th>Файл</th><th>Документів</th><th>Статус</th><th>Дії</th></tr></thead>
          <tbody>
            {items.map((g) => (
              <tr key={g.id}>
                <td>{formatDateTime(g.created_at)}</td>
                <td>{g.template_name}</td>
                <td>{g.file_name}</td>
                <td>{g.doc_count}{g.mode === 'batch' ? ' (ZIP)' : ''}</td>
                <td>{!g.has_file ? 'Файл видалено' : g.error_count ? `Помилки: ${g.error_count}` : 'Готово'}</td>
                <td>
                  <div className="row">
                    <button className="btn small primary" disabled={!g.has_file} onClick={() => run(() => downloadFile(g.id, g.file_name))}>Завантажити</button>
                    <button className="btn small" disabled={!g.template_id} title={g.template_id ? '' : 'Шаблон видалено'} onClick={() => repeat(g)}>Повторити</button>
                    <button className="btn small danger" onClick={() => remove(g)}>Видалити</button>
                  </div>
                </td>
              </tr>
            ))}
            {!items.length && <tr><td colSpan={6} className="muted center">Записів не знайдено</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <span className="muted small">Усього записів: {total}</span>
        <button className="btn small" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
        <span>{page} / {pages}</span>
        <button className="btn small" disabled={page >= pages} onClick={() => setPage(page + 1)}>›</button>
      </div>
    </>
  );
}
