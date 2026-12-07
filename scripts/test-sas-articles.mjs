import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({
  configFile: 'vite.sas.config.js',
  server: { host: '127.0.0.1', port: 0 },
});
const smsModule = (await readFile('src/SAS/services/podShare.js', 'utf8'))
  .replace('export function openSmsComposer(', 'function originalOpenSmsComposer(')
  + '\nexport function openSmsComposer(url) { window.smsLink = url; }';
let browser;

try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 320, height: 800 }, isMobile: true });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async url => { window.copiedLink = url; } } });
    Object.defineProperty(navigator, 'share', { value: async payload => { window.sharedArticle = payload; } });
  });

  const offsets = [];
  await context.route('**/api/**', route => {
    const url = new URL(route.request().url());
    assert.equal(url.pathname, '/api/v2/articles/list.php');
    assert.equal(route.request().method(), 'GET');
    const offset = Number(url.searchParams.get('offset'));
    offsets.push(offset);
    if (offsets.length === 1) return route.fulfill({ status: 503, json: { ok: false, error: 'Article lookup unavailable.' } });
    const items = offset === 0
      ? Array.from({ length: 48 }, (_, index) => ({ id: index + 100, title: `Published article ${index}`, url: `/articles/article-${index}` }))
      : [
          { id: 9, title: 'A Palette from Botticelli', kicker: 'Color study', url: '/articles/botticelli-anunciation?ref=study' },
          { id: 10, title: 'Draft Editor Link', url: '/admin/articles/10' },
          { id: 11, title: 'Off-site Link', url: 'https://example.org/articles/unrelated' },
        ];
    return route.fulfill({ json: { ok: true, items } });
  });
  await context.route('**/src/SAS/services/podShare.js', route => route.fulfill({ contentType: 'text/javascript', body: smsModule }));
  await context.route('https://api.qrserver.com/**', route => route.fulfill({
    contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"/>',
  }));
  await context.route('https://colorfix.terrymarr.com/articles/**', route => route.fulfill({
    contentType: 'text/html', body: '<title>Published article</title>',
  }));

  const page = await context.newPage();
  await page.goto(`${origin}/sas`);
  await page.getByRole('link', { name: 'Articles', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Article lookup unavailable.' }).waitFor();
  await page.getByRole('button', { name: 'Retry' }).click();
  const article = page.getByRole('button', { name: 'A Palette from Botticelli Color study' });
  await article.waitFor();
  assert.deepEqual(offsets, [0, 0, 48]);
  assert.equal(await page.getByRole('button', { name: 'Draft Editor Link' }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Off-site Link' }).count(), 0);
  const search = page.getByRole('searchbox', { name: 'Find an article' });
  await search.fill('botticelli');
  assert.equal(await page.locator('.sas-quick-item').count(), 1);
  await article.click();

  const url = 'https://colorfix.terrymarr.com/articles/botticelli-anunciation?ref=study&src=sas';
  assert.equal(await page.getByLabel('Share URL').inputValue(), url);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await page.getByRole('button', { name: 'Copy Link' }).click();
  await page.getByText('Link copied to clipboard.').waitFor();
  assert.equal(await page.evaluate(() => window.copiedLink), url);
  await page.getByRole('button', { name: 'Text Open SMS' }).click();
  assert.equal(await page.evaluate(() => window.smsLink), url);
  await page.getByRole('button', { name: 'Share AirDrop & more' }).click();
  assert.deepEqual(await page.evaluate(() => window.sharedArticle), { title: 'A Palette from Botticelli', url });
  await page.getByRole('button', { name: 'QR Code Show to scan' }).click();
  assert.equal(new URL(await page.getByAltText('Article QR code').getAttribute('src')).searchParams.get('data'), url);
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open Article Read it now' }).click();
  const popup = await popupPromise;
  await popup.waitForLoadState();
  assert.equal(popup.url(), url);
  assert.equal(await popup.evaluate(() => window.opener), null);
  await popup.close();
  await page.getByRole('button', { name: 'Articles', exact: true }).click();
  assert.equal(await search.inputValue(), 'botticelli');
  assert.deepEqual(offsets, [0, 0, 48], 'Sharing reuses the selected URL and does not make API requests');
  console.log('PASS SAS Articles tile, search across pages, retry, and single-article Text, QR, Share, Copy, and Open.');
} finally {
  await browser?.close();
  await server.close();
}
