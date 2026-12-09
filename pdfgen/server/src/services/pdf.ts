import puppeteer, { Browser } from 'puppeteer';
import { config } from '../config';
import { PageSetup } from './render';

let browserPromise: Promise<Browser> | null = null;

/** Повертає спільний екземпляр браузера Chromium, запускаючи його за першого звернення. */
function getBrowser(): Promise<Browser> {
  if (browserPromise) return browserPromise;
  const launched: Promise<Browser> = puppeteer.launch({
    headless: true,
    executablePath: config.chromePath,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  browserPromise = launched;
  launched
    .then((b) => b.on('disconnected', () => (browserPromise = null)))
    .catch(() => (browserPromise = null));
  return launched;
}

/**
 * Перетворює HTML-документ на PDF-файл.
 * Під час формування вимкнено JavaScript і заборонено будь-які мережеві запити,
 * тому шаблон не може звернутися до сторонніх або внутрішніх ресурсів.
 */
export async function htmlToPdf(html: string, setup: PageSetup): Promise<Buffer> {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      const url = request.url();
      if (url.startsWith('data:') || url === 'about:blank') void request.continue();
      else void request.abort();
    });
    await page.setContent(html, { waitUntil: 'load', timeout: 20000 });
    const pdf = await page.pdf({
      format: setup.page_format as any,
      landscape: setup.orientation === 'landscape',
      printBackground: true,
      margin: {
        top: `${setup.margin_top}mm`,
        right: `${setup.margin_right}mm`,
        bottom: `${setup.margin_bottom}mm`,
        left: `${setup.margin_left}mm`,
      },
      displayHeaderFooter: setup.page_numbers,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="font-size:9pt;width:100%;text-align:center;font-family:serif;"><span class="pageNumber"></span></div>',
    });
    return Buffer.from(pdf);
  } finally {
    await page.close().catch(() => undefined);
  }
}

export async function closeBrowser(): Promise<void> {
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    if (b) await b.close().catch(() => undefined);
    browserPromise = null;
  }
}
