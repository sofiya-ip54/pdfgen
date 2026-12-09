import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, readAsDataUrl } from '../api';
import { useAuth } from '../auth';
import { Field, FIELD_TYPE_LABELS, FieldType, Template } from '../types';

const NAME_RE = /^[\p{L}_][\p{L}\p{N}_]*$/u;

const EMPTY: Template = {
  id: 0, name: '', description: '', is_system: false, page_format: 'A4', orientation: 'portrait',
  margin_top: 20, margin_right: 15, margin_bottom: 20, margin_left: 30, page_numbers: false,
  content: '<p><br></p>', fields: [], can_edit: true,
};

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Редактор шаблону: параметри сторінки, візуальний редактор вмісту та перелік змінних полів. */
export default function TemplateEditor() {
  const { id } = useParams();
  const isNew = id === 'new';
  const navigate = useNavigate();
  const { user } = useAuth();
  const [tpl, setTpl] = useState<Template>(EMPTY);
  const [loaded, setLoaded] = useState(isNew);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState('');
  const [tableSize, setTableSize] = useState({ rows: 2, cols: 3 });
  const editorRef = useRef<HTMLDivElement>(null);
  const rangeRef = useRef<Range | null>(null);
  const contentRef = useRef(EMPTY.content);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setErrors([]);
    setMessage('');
    setDirty(false);
    if (isNew) {
      contentRef.current = EMPTY.content;
      setTpl(EMPTY);
      setLoaded(true);
      return;
    }
    setLoaded(false);
    api<Template>(`/templates/${id}`)
      .then((t) => {
        contentRef.current = t.content || '<p><br></p>';
        setTpl(t);
        setLoaded(true);
      })
      .catch((e) => setErrors([e.message]));
  }, [id, isNew]);

  // Вміст записується в редактор після того, як його елемент з'явився на сторінці.
  useEffect(() => {
    if (loaded && editorRef.current) editorRef.current.innerHTML = contentRef.current;
  }, [loaded, id]);

  // Попередження про незбережені зміни під час закриття вкладки.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const change = (patch: Partial<Template>) => {
    setTpl((t) => ({ ...t, ...patch }));
    setDirty(true);
  };

  // ---------- робота з виділенням у редакторі ----------

  const saveRange = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && editorRef.current?.contains(sel.anchorNode)) rangeRef.current = sel.getRangeAt(0).cloneRange();
  };

  const exec = (command: string, value?: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    const sel = window.getSelection();
    if (rangeRef.current && sel) {
      sel.removeAllRanges();
      sel.addRange(rangeRef.current);
    }
    document.execCommand(command, false, value);
    saveRange();
    setDirty(true);
  };

  const insertTable = () => {
    const rows = Math.min(30, Math.max(1, tableSize.rows));
    const cols = Math.min(10, Math.max(1, tableSize.cols));
    const row = `<tr>${'<td><br></td>'.repeat(cols)}</tr>`;
    exec('insertHTML', `<table><tbody>${row.repeat(rows)}</tbody></table><p><br></p>`);
  };

  /** Вставляє таблицю з рядком, який повторюється для кожного елемента поля-списку. */
  const insertList = (f: Field) => {
    const head = f.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('');
    const cells = f.columns.map((c) => `<td>{{${c}}}</td>`).join('');
    exec('insertHTML', `<table><tbody><tr>${head}</tr><tr data-each="${f.name}">${cells}</tr></tbody></table><p><br></p>`);
  };

  const insertImage = async (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) return setErrors(['Підтримуються лише зображення PNG та JPEG']);
    if (file.size > 2 * 1024 * 1024) return setErrors(['Розмір зображення не повинен перевищувати 2 МБ']);
    exec('insertHTML', `<img src="${await readAsDataUrl(file)}" style="max-width:100%">`);
  };

  // ---------- поля шаблону ----------

  const setField = (i: number, patch: Partial<Field>) =>
    change({ fields: tpl.fields.map((f, k) => (k === i ? { ...f, ...patch } : f)) });

  const addField = () => {
    let n = tpl.fields.length + 1;
    while (tpl.fields.some((f) => f.name === `поле_${n}`)) n++;
    change({ fields: [...tpl.fields, { name: `поле_${n}`, label: '', type: 'text', required: true, columns: [] }] });
  };

  // ---------- збереження ----------

  const save = async (): Promise<Template | null> => {
    const bad = tpl.fields.find((f) => !NAME_RE.test(f.name));
    if (!tpl.name.trim()) {
      setErrors(['Введіть назву шаблону']);
      return null;
    }
    if (bad) {
      setErrors([`Назва поля «${bad.name}» недопустима: дозволені літери, цифри та знак підкреслення, без пробілів`]);
      return null;
    }
    setBusy(true);
    setErrors([]);
    setMessage('');
    try {
      const body = { ...tpl, content: editorRef.current?.innerHTML || '' };
      const saved = isNew
        ? await api<Template>('/templates', { body })
        : await api<Template>(`/templates/${tpl.id}`, { method: 'PUT', body });
      setTpl(saved);
      setDirty(false);
      setMessage('Шаблон збережено');
      if (isNew) navigate(`/templates/${saved.id}`, { replace: true });
      return saved;
    } catch (e: any) {
      setErrors(e.data?.errors?.length ? e.data.errors : [e.message]);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const showPreview = async () => {
    const saved = await save();
    if (!saved) return;
    try {
      const res = await api('/generate/preview', { body: { template_id: saved.id, data: {} } });
      setPreview(res.html);
    } catch (e: any) {
      setErrors([e.message]);
    }
  };

  const leave = () => {
    if (!dirty || window.confirm('Є незбережені зміни. Вийти з редактора без збереження?')) navigate('/templates');
  };

  if (!loaded && !errors.length) return <p className="muted">Завантаження…</p>;
  const readOnly = !isNew && !tpl.can_edit;
  const keep = (e: { preventDefault: () => void }) => e.preventDefault();
  const tool = (label: string, title: string, command: string, value?: string) => (
    <button type="button" title={title} onMouseDown={keep} onClick={() => exec(command, value)}>{label}</button>
  );

  return (
    <>
      <div className="page-head">
        <h1>{isNew ? 'Новий шаблон' : 'Редагування шаблону'}</h1>
        <div className="row">
          <button className="btn" onClick={leave}>До списку</button>
          <button className="btn" onClick={showPreview} disabled={busy || readOnly}>Перегляд</button>
          <button className="btn primary" onClick={save} disabled={busy || readOnly}>Зберегти</button>
        </div>
      </div>
      {readOnly && <p className="error">Системний шаблон може змінювати лише адміністратор. Створіть копію, щоб редагувати.</p>}
      {message && <p className="success">{message}</p>}
      {errors.length > 0 && <ul className="error">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}

      <div className="card meta">
        <label className="grow">Назва шаблону<input value={tpl.name} maxLength={150} onChange={(e) => change({ name: e.target.value })} /></label>
        <label className="grow">Опис<input value={tpl.description} maxLength={500} onChange={(e) => change({ description: e.target.value })} /></label>
        <label>Формат
          <select value={tpl.page_format} onChange={(e) => change({ page_format: e.target.value as Template['page_format'] })}>
            <option>A4</option><option>A5</option><option>Letter</option>
          </select>
        </label>
        <label>Орієнтація
          <select value={tpl.orientation} onChange={(e) => change({ orientation: e.target.value as Template['orientation'] })}>
            <option value="portrait">Книжкова</option><option value="landscape">Альбомна</option>
          </select>
        </label>
        {(['margin_top', 'margin_right', 'margin_bottom', 'margin_left'] as const).map((k, i) => (
          <label key={k} className="narrow">{['Верхнє', 'Праве', 'Нижнє', 'Ліве'][i]} поле, мм
            <input type="number" min={0} max={60} value={tpl[k]} onChange={(e) => change({ [k]: Number(e.target.value) } as Partial<Template>)} />
          </label>
        ))}
        <label className="check"><input type="checkbox" checked={tpl.page_numbers} onChange={(e) => change({ page_numbers: e.target.checked })} /> Номери сторінок</label>
        {isNew && user?.role === 'admin' && (
          <label className="check"><input type="checkbox" checked={tpl.is_system} onChange={(e) => change({ is_system: e.target.checked })} /> Системний шаблон (доступний усім)</label>
        )}
      </div>

      <div className="editor-layout">
        <div className="card editor-card">
          <div className="toolbar">
            {tool('Ж', 'Напівжирний', 'bold')}
            {tool('К', 'Курсив', 'italic')}
            {tool('П', 'Підкреслений', 'underline')}
            <span className="sep" />
            {tool('H1', 'Заголовок 1', 'formatBlock', 'h1')}
            {tool('H2', 'Заголовок 2', 'formatBlock', 'h2')}
            {tool('¶', 'Звичайний абзац', 'formatBlock', 'p')}
            <span className="sep" />
            {tool('⇤', 'Ліворуч', 'justifyLeft')}
            {tool('↔', 'По центру', 'justifyCenter')}
            {tool('⇥', 'Праворуч', 'justifyRight')}
            {tool('≡', 'За шириною', 'justifyFull')}
            <span className="sep" />
            {tool('• Список', 'Маркований список', 'insertUnorderedList')}
            {tool('1. Список', 'Нумерований список', 'insertOrderedList')}
            <span className="sep" />
            <input className="tiny" type="number" min={1} max={30} value={tableSize.rows} title="Рядків" onChange={(e) => setTableSize({ ...tableSize, rows: Number(e.target.value) })} />
            ×
            <input className="tiny" type="number" min={1} max={10} value={tableSize.cols} title="Колонок" onChange={(e) => setTableSize({ ...tableSize, cols: Number(e.target.value) })} />
            <button type="button" onMouseDown={keep} onClick={insertTable}>Таблиця</button>
            <button type="button" onMouseDown={keep} onClick={() => fileRef.current?.click()}>Зображення</button>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden onChange={(e) => { void insertImage(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
          <div className="page-scroll">
            <div
              ref={editorRef}
              className={`doc-editor ${tpl.orientation}`}
              contentEditable={!readOnly}
              suppressContentEditableWarning
              onInput={() => setDirty(true)}
              onKeyUp={saveRange}
              onMouseUp={saveRange}
              onBlur={saveRange}
            />
          </div>
        </div>

        <div className="card fields-card">
          <h3>Поля шаблону</h3>
          <p className="muted small">Натисніть «Вставити», щоб додати поле в місце курсора. У тексті поле має вигляд {'{{назва}}'}.</p>
          {tpl.fields.map((f, i) => (
            <div className="field-item" key={i}>
              <div className="row">
                <input className="grow" value={f.name} title="Назва поля в шаблоні" onChange={(e) => setField(i, { name: e.target.value.trim() })} />
                <button className="btn small danger" title="Видалити поле" onClick={() => change({ fields: tpl.fields.filter((_, k) => k !== i) })}>✕</button>
              </div>
              <input value={f.label} placeholder="Підпис у формі (необов’язково)" onChange={(e) => setField(i, { label: e.target.value })} />
              <div className="row">
                <select value={f.type} onChange={(e) => setField(i, { type: e.target.value as FieldType })}>
                  {(Object.keys(FIELD_TYPE_LABELS) as FieldType[]).map((t) => <option key={t} value={t}>{FIELD_TYPE_LABELS[t]}</option>)}
                </select>
                <label className="check"><input type="checkbox" checked={f.required} onChange={(e) => setField(i, { required: e.target.checked })} /> обов’язкове</label>
              </div>
              {f.type === 'list' && (
                <input
                  value={f.columns.join(', ')}
                  placeholder="Колонки через кому: назва, ціна"
                  onChange={(e) => setField(i, { columns: e.target.value.split(',').map((c) => c.trim()).filter((c, k, a) => c || k === a.length - 1) })}
                />
              )}
              <button
                className="btn small"
                onMouseDown={keep}
                disabled={readOnly || (f.type === 'list' && !f.columns.filter(Boolean).length)}
                onClick={() => (f.type === 'list' ? insertList({ ...f, columns: f.columns.filter(Boolean) }) : exec('insertText', `{{${f.name}}}`))}
              >
                {f.type === 'list' ? 'Вставити таблицю-список' : 'Вставити'}
              </button>
            </div>
          ))}
          <button className="btn wide" onClick={addField} disabled={readOnly}>+ Додати поле</button>
        </div>
      </div>

      {preview && (
        <div className="modal" onClick={() => setPreview('')}>
          <div className="modal-body" onClick={(e) => e.stopPropagation()}>
            <div className="page-head"><h3>Попередній перегляд</h3><button className="btn small" onClick={() => setPreview('')}>Закрити</button></div>
            <iframe title="Попередній перегляд" sandbox="" srcDoc={preview} />
          </div>
        </div>
      )}
    </>
  );
}
