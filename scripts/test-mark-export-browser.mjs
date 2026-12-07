import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0, proxy: {} }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();
  const page = await browser.newPage();
  const failure = 'Article #9 has no permanent URL yet. Open it in ARTICLES and click Save, then retry the MARK export.';
  const filename = 'mark-artwork-article_and_playlist-article-9-playlist-63.zip';
  const zip = Buffer.from('504b0506000000000000000000000000000000000000', 'hex');
  const articles = [
    { id: 9, title: 'Botticelli article', slug: 'botticelli', type: 'colorfix', status: 'draft', sections: [] },
    { id: 10, title: 'Standalone guide', slug: 'standalone-guide', type: 'guide', status: 'draft', sections: [] },
  ];
  const sequence = [];
  const previewed = [];
  let attempts = 0;
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/session.php') {
      return route.fulfill({ json: { ok: true, user: { id: 1, is_admin: true } } });
    }
    if (url.pathname === '/api/v2/admin/articles/list.php') {
      return route.fulfill({ json: { ok: true, items: articles } });
    }
    if (url.pathname === '/api/v2/admin/articles/get.php') {
      return route.fulfill({ json: { ok: true, item: articles.find(article => article.id === Number(url.searchParams.get('id'))) } });
    }
    if (url.pathname === '/api/v2/admin/articles/source-playlist.php') {
      return route.fulfill({ json: { ok: true, playlist_id: url.searchParams.get('article_id') === '9' ? 63 : null } });
    }
    if (url.pathname === '/api/v2/admin/articles/save.php') {
      const input = request.postDataJSON();
      assert.equal(Object.hasOwn(input, 'status'), false);
      assert.equal(input.source_playlist_id, input.id === 9 ? 63 : null);
      assert.equal(input.dek, input.id === 9 ? 'Unsaved copy from the Botticelli editor' : '');
      sequence.push(`save-${input.id}`);
      return route.fulfill({ json: { ok: true, article_id: input.id } });
    }
    if (url.pathname === '/api/v2/admin/playlists/list.php') {
      return route.fulfill({ json: { ok: true, items: [{ playlist_id: 63, title: 'Botticelli playlist' }] } });
    }
    if (url.pathname === '/api/v2/admin/mark/analysis.php') {
      if (request.method() === 'POST') {
        const proposal = request.postDataJSON();
        assert.equal(proposal.export_mode, 'gaps_only');
        assert.equal(proposal.gaps_revision, 'package-revision');
        assert.deepEqual(proposal.assets, [{ existing_asset_index: 0, copy: { meta_description: 'Filled gap' } }]);
        previewed.push(proposal.action ?? 'save');
        return route.fulfill({ json: { ok: true, item: {
          source_mode: 'both', article_id: 9, playlist_id: 63,
          assets: [{ destination: 'google', dest_type: 'article_metadata', copy: { seo_title: 'Saved title', meta_description: 'Filled gap' } }],
        } } });
      }
      const id = url.searchParams.get('article_handoff');
      if (!id) return route.fulfill({ json: { ok: true, item: null } });
      sequence.push(`handoff-${id}`);
      const linked = id === '9';
      return route.fulfill({ json: { ok: true, item: {
        article_id: Number(id), article_title: linked ? 'Botticelli article' : 'Standalone guide',
        playlist_id: linked ? 63 : null, playlist_title: linked ? 'Botticelli playlist' : null,
        source_mode: linked ? 'both' : 'article', analysis_type: linked ? 'artwork' : 'teaching',
        channels: linked ? ['google', 'pinterest', 'youtube'] : ['google', 'pinterest'],
      } } });
    }
    if (url.pathname === '/api/v2/admin/mark/export.php') {
      const params = Object.fromEntries(url.searchParams);
      const combined = {
        analysis_type: 'artwork', source_mode: 'both', channels: 'google,pinterest,youtube', article_id: '9', playlist_id: '63',
      };
      assert.equal(request.isNavigationRequest(), false);
      ++attempts;
      if (attempts === 1) {
        assert.deepEqual(params, combined);
        return route.fulfill({ status: 422, json: { ok: false, error: failure } });
      }
      if (attempts === 2) assert.deepEqual(params, combined);
      if (attempts === 3) assert.deepEqual(params, { ...combined, export_mode: 'gaps_only' });
      if (attempts === 4) assert.deepEqual(params, {
        analysis_type: 'teaching', source_mode: 'article', channels: 'google,pinterest', article_id: '10',
      });
      sequence.push(`export-${params.article_id}`);
      return route.fulfill({
        body: zip,
        headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${filename}"` },
      });
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { ok: true, items: [] } });
    if (request.resourceType() === 'document') {
      const html = await readFile('admin/index.html', 'utf8');
      return route.fulfill({ contentType: 'text/html', body: await server.transformIndexHtml(url.pathname, html) });
    }
    return route.continue();
  });

  await page.goto(origin + '/admin/mark');
  await page.getByText('AI Analysis', { exact: true }).click();
  await page.getByLabel('Source type').selectOption('both');
  await page.getByPlaceholder(/Search articles/).fill('Botticelli');
  await page.getByRole('option', { name: 'Botticelli article' }).click();
  await page.getByPlaceholder(/Search playlists/).fill('Botticelli');
  await page.getByRole('option', { name: 'Botticelli playlist' }).click();
  const exportButton = page.getByRole('button', { name: 'Export AI Package' });
  await exportButton.click();
  await page.getByRole('alert').filter({ hasText: failure }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/admin/mark');
  assert.equal(await page.getByPlaceholder(/Search articles/).inputValue(), 'Botticelli article');
  assert.equal(await page.getByPlaceholder(/Search playlists/).inputValue(), 'Botticelli playlist');
  const download = page.waitForEvent('download');
  await exportButton.click();
  const file = await download;
  assert.equal(file.suggestedFilename(), filename);
  assert.deepEqual(await readFile(await file.path()), zip);
  assert.equal(new URL(page.url()).pathname, '/admin/mark');
  assert.equal(await page.getByRole('alert').filter({ hasText: failure }).count(), 0);
  sequence.length = 0;
  async function openArticle(title) {
    await page.goto(origin + '/admin/articles');
    await page.getByText(title, { exact: true }).click();
    await page.getByRole('button', { name: 'To MARK' }).waitFor();
  }
  await openArticle('Botticelli article');
  await page.getByLabel('Dek', { exact: true }).fill('Unsaved copy from the Botticelli editor');
  await page.getByLabel('MARK export mode').selectOption('gaps_only');
  const botticelli = page.waitForEvent('download');
  await page.getByRole('button', { name: 'To MARK' }).click();
  await botticelli;
  assert.deepEqual(sequence, ['save-9', 'handoff-9', 'export-9']);
  assert.equal(await page.getByLabel('Source type').inputValue(), 'both');
  assert.equal(await page.getByLabel('Analysis type').inputValue(), 'artwork');
  assert.equal(await page.getByLabel('Export mode').inputValue(), 'gaps_only');
  assert.equal(await page.getByPlaceholder(/Search articles/).inputValue(), 'Botticelli article');
  assert.equal(await page.getByPlaceholder(/Search playlists/).inputValue(), 'Botticelli playlist');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import AI ZIP' }).click();
  await (await chooser).setFiles({ name: 'mark_analysis.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
    export_mode: 'gaps_only', gaps_revision: 'package-revision', source_mode: 'both', article_id: 9, playlist_id: 63,
    assets: [{ existing_asset_index: 0, copy: { meta_description: 'Filled gap' } }],
  })) });
  await page.getByText('Filled gap', { exact: true }).waitFor();
  assert.equal(await page.getByText('Saved title', { exact: true }).count(), 1);
  assert.deepEqual(previewed, ['preview']);
  await page.getByRole('button', { name: 'SAVE', exact: true }).click();
  await page.getByText('Missing copy saved to MARK.', { exact: true }).waitFor();
  assert.deepEqual(previewed, ['preview', 'save']);

  sequence.length = 0;
  await openArticle('Standalone guide');
  const standalone = page.waitForEvent('download');
  await page.getByRole('button', { name: 'To MARK' }).click();
  await standalone;
  assert.deepEqual(sequence, ['save-10', 'handoff-10', 'export-10']);
  assert.equal(await page.getByLabel('Source type').inputValue(), 'article');
  assert.equal(await page.getByLabel('Analysis type').inputValue(), 'teaching');
  assert.equal(await page.getByLabel('Export mode').inputValue(), 'full');
  assert.equal(await page.getByPlaceholder(/Search playlists/).count(), 0);
  assert.equal(await page.getByText('YouTube', { exact: true }).count(), 0);
  await page.reload();
  await page.getByLabel('Source type').waitFor();
  assert.equal(attempts, 4);
  console.log('PASS MARK manual retry, Botticelli Gaps Only handoff and import, and standalone Full handoff.');
} finally {
  await browser?.close();
  await server.close();
}
