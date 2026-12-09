import { NextFunction, Request, RequestHandler, Response } from 'express';

/** Помилка з HTTP-кодом, яку обробник помилок перетворює на JSON-відповідь. */
export class HttpError extends Error {
  constructor(public status: number, message: string, public data?: unknown) {
    super(message);
  }
}

/** Обгортка для асинхронних обробників: передає відхилений проміс у next(). */
export const ah =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ message: err.message, ...(err.data ? { data: err.data } : {}) });
    return;
  }
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ message: 'Файл завеликий: допустимий розмір до 10 МБ' });
    return;
  }
  if (err && err.type === 'entity.too.large') {
    res.status(413).json({ message: 'Запит завеликий' });
    return;
  }
  console.error(err);
  res.status(500).json({ message: 'Внутрішня помилка сервера' });
}
