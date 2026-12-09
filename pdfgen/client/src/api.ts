/** Обгортка над fetch для звернення до REST API серверної частини. */

const TOKEN_KEY = 'pdfgen_token';

export class ApiError extends Error {
  constructor(public status: number, message: string, public data?: any) {
    super(message);
  }
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* сховище браузера недоступне – сеанс триватиме до перезавантаження сторінки */
  }
}

/** Викликається, коли сервер повідомляє, що сеанс завершено. */
let onUnauthorized: () => void = () => undefined;
export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn;
}

function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = authHeaders();
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: opts.method || (body ? 'POST' : 'GET'), headers, body });
  } catch {
    throw new ApiError(0, 'Немає зв’язку із сервером');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && getToken()) onUnauthorized();
    throw new ApiError(res.status, json.message || 'Помилка запиту', json.data);
  }
  return json as T;
}

/** Завантажує файл з архіву та зберігає його через браузер. */
export async function downloadFile(generationId: number, fileName: string): Promise<void> {
  const res = await fetch(`/api/archive/${generationId}/download`, { headers: authHeaders() });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new ApiError(res.status, json.message || 'Не вдалося завантажити файл');
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export interface JobState {
  status: 'running' | 'done' | 'failed';
  total: number;
  done: number;
  error_count: number;
  generation_id?: number;
  file_name?: string;
  doc_count?: number;
  message?: string;
}

/** Опитує стан пакетного формування раз на секунду, доки завдання не завершиться. */
export async function waitForJob(jobId: string, onProgress: (s: JobState) => void): Promise<JobState> {
  for (;;) {
    const state = await api<JobState>(`/generate/jobs/${jobId}`);
    onProgress(state);
    if (state.status !== 'running') return state;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/** Читає файл як data URL (для зображень). */
export function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Не вдалося прочитати файл'));
    reader.readAsDataURL(file);
  });
}
