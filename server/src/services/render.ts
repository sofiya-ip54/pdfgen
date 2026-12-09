import Handlebars from 'handlebars';
import { Field, preprocessEach, Values } from './fields';

export interface PageSetup {
  page_format: 'A4' | 'A5' | 'Letter';
  orientation: 'portrait' | 'landscape';
  margin_top: number;
  margin_right: number;
  margin_bottom: number;
  margin_left: number;
  page_numbers: boolean;
}

const hb = Handlebars.create();

/** Розміри сторінки в міліметрах з урахуванням орієнтації. */
export function pageSize(setup: PageSetup): { width: number; height: number } {
  const sizes = { A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4] } as const;
  const [w, h] = sizes[setup.page_format] || sizes.A4;
  return setup.orientation === 'landscape' ? { width: h, height: w } : { width: w, height: h };
}

/** Підставляє значення полів у вміст шаблону. Текстові значення екрануються шаблонізатором. */
export function renderBody(content: string, fields: Field[], values: Values): string {
  const template = hb.compile(preprocessEach(content), {
    knownHelpers: { each: true, if: true },
    knownHelpersOnly: true,
  });
  const context: Values = { ...values };
  for (const f of fields) {
    if (f.type === 'image') {
      const v = values[f.name];
      context[f.name] =
        typeof v === 'string' && v
          ? new Handlebars.SafeString(`<img src="${v}" style="max-width:100%;max-height:90mm">`)
          : '';
    }
  }
  return template(context);
}

/** Стилі документа: однакові для попереднього перегляду та для PDF-файлу. */
export const DOCUMENT_CSS = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: "Times New Roman", "Liberation Serif", "DejaVu Serif", serif; font-size: 14pt; line-height: 1.4; color: #000; }
  p { margin: 0 0 8pt; }
  h1 { font-size: 20pt; margin: 0 0 12pt; }
  h2 { font-size: 16pt; margin: 0 0 10pt; }
  ul, ol { margin: 0 0 8pt; padding-left: 24pt; }
  table { border-collapse: collapse; width: 100%; margin: 0 0 8pt; }
  td, th { border: 1px solid #000; padding: 3pt 5pt; vertical-align: top; }
  th { font-weight: bold; text-align: center; }
  img { max-width: 100%; }
`;

/**
 * Обгортає вміст у повний HTML-документ.
 * У режимі попереднього перегляду сторінка імітується блоком потрібного розміру з полями.
 */
export function wrapDocument(body: string, setup: PageSetup, preview = false): string {
  const { width, height } = pageSize(setup);
  const previewCss = preview
    ? `body { background: #e5e7eb; padding: 12px; }
       .page { background: #fff; width: ${width}mm; max-width: 100%; min-height: ${height}mm; margin: 0 auto; box-shadow: 0 1px 6px rgba(0,0,0,.25);
               padding: ${setup.margin_top}mm ${setup.margin_right}mm ${setup.margin_bottom}mm ${setup.margin_left}mm; }
       @media (max-width: 200mm) { .page { padding: 8mm; } }`
    : '';
  return `<!DOCTYPE html><html lang="uk"><head><meta charset="utf-8"><style>${DOCUMENT_CSS}${previewCss}</style></head><body><div class="page">${body}</div></body></html>`;
}
