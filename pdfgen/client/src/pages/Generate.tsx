import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError, downloadFile, JobState, readAsDataUrl, waitForJob } from '../api';
import { Field, Template, Values } from '../types';

/** Форма введення даних, побудована за переліком полів шаблону. */
function DataForm({ fields, values, onChange }: { fields: Field[]; values: Values; onChange: (v: Values) => void }) {
  const set = (name: string, value: unknown) => onChange({ ...values, [name]: value });
  const [imageError, setImageError] = useState('');

  const pickImage = async (name: string, file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) return setImageError('Підтримуються лише зображення PNG та JPEG');
    if (file.size > 2 * 1024 * 1024) return setImageError('Розмір зображення не повинен перевищувати 2 МБ');
    setImageError('');
    set(name, await readAsDataUrl(file));
  };

  if (!fields.length) return <p className="muted">У шаблоні немає змінних полів – документ формується без введення даних.</p>;
  return (
    <div className="data-form">
      {fields.map((f) => {
        const title = `${f.label || f.name}${f.required ? ' *' : ''}`;
        if (f.type === 'list') {
          const rows: Values[] = Array.isArray(values[f.name]) ? values[f.name] : [];
          const setRows = (r: Values[]) => set(f.name, r);
          return (
            <div key={f.name} className="list-field">
              <span className="label">{title}</span>
              <table className="table compact">
                <thead><tr>{f.columns.map((c) => <th key={c}>{c}</th>)}<th /></tr></thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr key={i}>
                      {f.columns.map((c) => (
                        <td key={c}><input value={row[c] || ''} onChange={(e) => setRows(rows.map((r, k) => (k === i ? { ...r, [c]: e.target.value } : r)))} /></td>
                      ))}
                      <td><button type="button" className="btn small danger" onClick={() => setRows(rows.filter((_, k) => k !== i))}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button type="button" className="btn small" onClick={() => setRows([...rows, {}])}>+ Додати рядок</button>
            </div>
          );
        }
        if (f.type === 'image') {
          return (
            <div key={f.name} className="list-field">
              <span className="label">{title}</span>
              <div className="row">
                <input type="file" accept="image/png,image/jpeg" onChange={(e) => void pickImage(f.name, e.target.files?.[0])} />
                {values[f.name] && <img className="thumb" src={values[f.name]} alt="" />}
                {values[f.name] && <button type="button" className="btn small" onClick={() => set(f.name, '')}>Прибрати</button>}
              </div>
            </div>
          );
        }
        return (
          <label key={f.name}>{title}
            <input
              type={f.type === 'date' ? 'date' : 'text'}
              inputMode={f.type === 'number' ? 'decimal' : undefined}
              value={values[f.name] || ''}
              onChange={(e) => set(f.name, e.target.value)}
            />
          </label>
        );
      })}
      {imageError && <p className="error">{imageError}</p>}
    </div>
  );
}

interface Imported {
  columns: string[];
  rows: Values[];
}

interface RowError {
  row: number;
  errors: string[];
}

/** Сторінка формування: один документ із форми або серія документів із файлу даних. */
export default function Generate() {
  const { id } = useParams();
  const [tpl, setTpl] = useState<Template | null>(null);
  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [values, setValues] = useState<Values>({});
  const [pattern, setPattern] = useState('');
  const [preview, setPreview] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  // пакетний режим
  const [imported, setImported] = useState<Imported | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [rowErrors, setRowErrors] = useState<RowError[]>([]);
  const [validCount, setValidCount] = useState(0);
  const [job, setJob] = useState<JobState | null>(null);

  useEffect(() => {
    api<Template>(`/templates/${id}`)
      .then((t) => {
        setTpl(t);
        setPattern(`${t.name}.pdf`);
      })
      .catch((e) => setErrors([e.message]));
  }, [id]);

  const fail = (e: any) => setErrors(e instanceof ApiError && e.data?.errors?.length ? e.data.errors : [e.message]);
  const reset = () => { setErrors([]); setMessage(''); };

  const showPreview = async () => {
    reset();
    try {
      const res = await api('/generate/preview', { body: { template_id: tpl!.id, data: values } });
      setPreview(res.html);
      if (res.errors.length) setErrors(res.errors);
    } catch (e) {
      fail(e);
    }
  };

  const generate = async () => {
    reset();
    setBusy(true);
    try {
      const res = await api('/generate/single', { body: { template_id: tpl!.id, data: values, name_pattern: pattern } });
      await downloadFile(res.id, res.file_name);
      setMessage(`Документ «${res.file_name}» сформовано і додано до архіву`);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  // ---------- пакетний режим ----------

  const importFile = async (file: File | undefined) => {
    if (!file || !tpl) return;
    reset();
    setRowErrors([]);
    setJob(null);
    if (file.size > 10 * 1024 * 1024) return setErrors(['Розмір файлу не повинен перевищувати 10 МБ']);
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await api<Imported>('/generate/import', { form });
      setImported(res);
      // Автоматичне зіставлення: колонка з такою самою назвою, як назва або підпис поля.
      const auto: Record<string, string> = {};
      for (const f of tpl.fields) {
        const match = res.columns.find((c) => [f.name, f.label].some((n) => n && n.toLowerCase() === c.toLowerCase()));
        if (match) auto[f.name] = match;
      }
      setMapping(auto);
    } catch (e) {
      setImported(null);
      fail(e);
    }
  };

  const mappedRows = (): Values[] =>
    (imported?.rows || []).map((row) => {
      const out: Values = {};
      for (const f of tpl!.fields) out[f.name] = mapping[f.name] ? row[mapping[f.name]] : '';
      return out;
    });

  const startBatch = async (skipInvalid: boolean) => {
    reset();
    setBusy(true);
    try {
      const res = await api('/generate/batch', {
        body: { template_id: tpl!.id, rows: mappedRows(), name_pattern: pattern, skip_invalid: skipInvalid },
      });
      setRowErrors([]);
      const final = await waitForJob(res.job_id, setJob);
      if (final.status === 'done' && final.generation_id) {
        await downloadFile(final.generation_id, final.file_name || 'documents.zip');
        setMessage(`Сформовано документів: ${final.doc_count ?? final.total}${final.error_count ? `, пропущено записів: ${final.error_count}` : ''}. ZIP-архів додано до розділу «Архів».`);
      } else {
        setErrors([final.message || 'Не вдалося сформувати документи']);
      }
    } catch (e: any) {
      if (e instanceof ApiError && e.data?.rowErrors) {
        setRowErrors(e.data.rowErrors);
        setValidCount(e.data.validCount || 0);
      } else {
        fail(e);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!tpl) return errors.length ? <p className="error">{errors[0]}</p> : <p className="muted">Завантаження…</p>;
  const hasImageField = tpl.fields.some((f) => f.type === 'image' && f.required);

  return (
    <>
      <div className="page-head">
        <h1>Формування PDF: {tpl.name}</h1>
        <Link className="btn" to="/templates">До списку шаблонів</Link>
      </div>
      <div className="tabs">
        <button className={mode === 'single' ? 'active' : ''} onClick={() => { setMode('single'); reset(); }}>Один документ</button>
        <button className={mode === 'batch' ? 'active' : ''} onClick={() => { setMode('batch'); reset(); }}>Пакетно з файлу (CSV, XLSX, JSON)</button>
      </div>
      {message && <p className="success">{message}</p>}
      {errors.length > 0 && <ul className="error">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}

      {mode === 'single' ? (
        <div className="gen-layout">
          <div className="card">
            <DataForm fields={tpl.fields} values={values} onChange={setValues} />
            <label>Ім’я файлу<input value={pattern} onChange={(e) => setPattern(e.target.value)} /></label>
            <p className="muted small">В імені можна використати поля шаблону, наприклад: Довідка_{'{{ПІБ}}'}.pdf</p>
            <div className="row">
              <button className="btn" onClick={showPreview} disabled={busy}>Оновити перегляд</button>
              <button className="btn primary" onClick={generate} disabled={busy}>{busy ? 'Формування…' : 'Сформувати PDF'}</button>
            </div>
          </div>
          <div className="card preview-card">
            <h3>Попередній перегляд</h3>
            {preview
              ? <iframe title="Попередній перегляд" sandbox="" srcDoc={preview} />
              : <p className="muted">Натисніть «Оновити перегляд», щоб побачити документ із підставленими даними.</p>}
          </div>
        </div>
      ) : (
        <div className="card">
          {hasImageField && <p className="error">Шаблон має обов’язкове поле-зображення, яке неможливо заповнити з файлу даних.</p>}
          <label>Файл даних (перший рядок – назви колонок, до 500 записів, до 10 МБ)
            <input type="file" accept=".csv,.xlsx,.json" onChange={(e) => void importFile(e.target.files?.[0])} />
          </label>
          {imported && (
            <>
              <p className="muted">Знайдено записів: {imported.rows.length}. Зіставте колонки файлу з полями шаблону.</p>
              <table className="table compact">
                <thead><tr><th>Поле шаблону</th><th>Колонка файлу</th><th>Приклад значення</th></tr></thead>
                <tbody>
                  {tpl.fields.filter((f) => f.type !== 'image').map((f) => (
                    <tr key={f.name}>
                      <td>{f.label || f.name}{f.required ? ' *' : ''}</td>
                      <td>
                        <select value={mapping[f.name] || ''} onChange={(e) => setMapping({ ...mapping, [f.name]: e.target.value })}>
                          <option value="">– не заповнювати –</option>
                          {imported.columns.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </td>
                      <td className="muted">{mapping[f.name] ? String(imported.rows[0]?.[mapping[f.name]] ?? '') : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {tpl.fields.some((f) => f.type === 'list') && (
                <p className="muted small">Значення поля-списку в клітинці записується так: рядки розділено знаком «|», колонки – знаком «;».</p>
              )}
              <label>Шаблон імені файлів<input value={pattern} onChange={(e) => setPattern(e.target.value)} /></label>
              <p className="muted small">Наприклад: Сертифікат_{'{{ПІБ}}'}.pdf. Однакові імена отримають номер наприкінці.</p>

              {rowErrors.length > 0 && (
                <div className="error">
                  <p>Записів із помилками: {rowErrors.length}, коректних: {validCount}.</p>
                  <ul>{rowErrors.slice(0, 30).map((r) => <li key={r.row}>Запис {r.row}: {r.errors.join('; ')}</li>)}</ul>
                  {rowErrors.length > 30 && <p>…та ще {rowErrors.length - 30}</p>}
                  <div className="row">
                    <button className="btn primary" disabled={busy || !validCount} onClick={() => startBatch(true)}>Продовжити без цих записів</button>
                    <button className="btn" onClick={() => { setImported(null); setRowErrors([]); }}>Завантажити інший файл</button>
                  </div>
                </div>
              )}
              {job && job.status === 'running' && (
                <div>
                  <progress value={job.done} max={job.total} />
                  <p className="muted small">Сформовано {job.done} із {job.total}</p>
                </div>
              )}
              {!rowErrors.length && (
                <button className="btn primary" disabled={busy} onClick={() => startBatch(false)}>{busy ? 'Формування…' : 'Сформувати документи'}</button>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}
