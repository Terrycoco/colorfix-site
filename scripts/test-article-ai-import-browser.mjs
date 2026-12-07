import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

async function checkCaptions(scope, expectedCount) {
  const captions = scope.locator('.cf-article-canvas figure > figcaption');
  assert.equal(await captions.count(), expectedCount);
  for (const caption of await captions.all()) {
    await caption.scrollIntoViewIfNeeded();
    const layout = await caption.evaluate(async (node) => {
      const figure = node.parentElement;
      const image = figure.querySelector(':scope > img');
      await image.decode();
      const photo = image.getBoundingClientRect();
      const label = node.getBoundingClientRect();
      const scale = Math.min(photo.width / image.naturalWidth, photo.height / image.naturalHeight);
      const [x, y] = getComputedStyle(image).objectPosition.split(' ').map(parseFloat);
      const emptyWidth = photo.width - image.naturalWidth * scale;
      const emptyHeight = photo.height - image.naturalHeight * scale;
      return {
        gap: label.top - (photo.bottom - emptyHeight * (1 - y / 100)),
        leftOffset: label.left - (photo.left + emptyWidth * x / 100),
        figureBottomOffset: figure.getBoundingClientRect().bottom - label.bottom,
        textAlign: getComputedStyle(node).textAlign,
      };
    });
    assert(Math.abs(layout.gap - 8) < 0.1, `Expected 8px below the visible image, got ${layout.gap}px`);
    assert(Math.abs(layout.leftOffset) < 0.1, 'The caption starts at the visible left edge of its photo.');
    assert(Math.abs(layout.figureBottomOffset) < 0.1, 'The figure ends at the caption.');
    assert.equal(layout.textAlign, 'left');
  }
}

const paletteDisclaimer = 'The palette is an interpretation of the painting.';
const paletteCommentary = 'Beguiling Mauve and Exclusive Plum are both remarkably close to gray.';

async function checkPalette(scope, mobile) {
  const heading = scope.getByRole('heading', { name: 'The Palette', exact: true });
  assert.equal(await heading.count(), 1);
  const section = scope.locator('.cf-article-palette');
  const copy = section.locator('.cf-article-palette__copy');
  const swatches = section.locator('.cf-article-palette__swatches');
  assert.equal(await copy.getByRole('heading', { name: 'The Palette' }).count(), 1);
  assert.equal(await copy.getByText(paletteDisclaimer, { exact: true }).count(), 1);
  assert.equal(await copy.getByText(paletteCommentary, { exact: true }).count(), 1);
  assert.equal(await swatches.locator('.pals-swatch').count(), 2);
  const [textBox, swatchBox] = await Promise.all([copy.boundingBox(), swatches.boundingBox()]);
  if (mobile) {
    assert(textBox.y + textBox.height < swatchBox.y, 'The palette copy and swatches stack on phones.');
  } else {
    assert(swatchBox.x + swatchBox.width < textBox.x, 'The swatches sit left of the palette copy.');
    assert(Math.abs(textBox.y - swatchBox.y) < 1, 'The palette columns align at the top.');
  }
}

const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false, proxy: {} }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();
  const mobile = process.argv.includes('--mobile');
  const context = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 } } : {});
  let article = {
    id: 9, title: 'Botticelli editor fixture', slug: 'botticelli', type: 'colorfix', status: 'draft', tags: [],
    sections: [
      { id: 128, kind: 'image_text', asset_id: 764, heading: 'The Inspiration', body: 'Painting commentary. '.repeat(75), caption: 'Botticelli, The Annunciation', sort_order: 0 },
      { id: 129, kind: 'text', heading: 'Remove this text', body: 'Old prose', sort_order: 1 },
      { id: 130, kind: 'palette_link', palette_id: 167, heading: 'The Palette', body: [paletteDisclaimer, paletteCommentary].join('\n\n'), sort_order: 2 },
      { id: 131, kind: 'image_text', asset_id: 767, heading: 'Nursery', body: 'Room commentary', caption: 'A room inspired by the painting', sort_order: 3 },
    ],
  };
  const imported = {
    id: 9, title: article.title, dek: 'Revised dek', meta_description: '',
    sections: [
      { kind: 'text', heading: 'A new introduction', heading_level: 'h2', body: 'New opening prose', sort_order: 20 },
      { ...article.sections[0], heading: 'Looking at the painting' },
      { ...article.sections[2], sort_order: 2 },
      { kind: 'header', heading: 'A transition between the palette and the room', heading_level: 'h3', sort_order: 100 },
      { ...article.sections[3], sort_order: 1 },
      { kind: 'text', heading: 'What I took from this study', heading_level: 'h4', body: 'New concluding prose' },
    ],
  };
  let submissions = 0;
  let genericWrites = 0;
  const previews = [];
  let savedArticleReads = 0;
  const withSavedCaption = (section) => ({
    caption: article.sections.find((saved) => saved.id === section.id)?.caption,
    ...section,
  });
  const sharedView = (draft, sections = draft.sections) => {
    const photo = (id) => id ? {
      photo_library_id: id,
      rel_path: `/photo-${id}.svg`,
      alt_text: `Article photo ${id}`,
      source_type: id === 764 ? 'art' : 'art_inspired',
    } : null;
    return {
      article: draft,
      sections: sections.map((section) => ({
        ...withSavedCaption(section),
        asset: photo(section.asset_id),
        swatches: section.kind === 'palette_link' ? [
          { id: 123, name: 'Beguiling Mauve', hex: '#ab959f', brand_name: 'Sherwin-Williams' },
          { id: 124, name: 'Exclusive Plum', hex: '#786e7a', brand_name: 'Sherwin-Williams' },
        ] : undefined,
      })),
      hero: photo(draft.hero_asset_id),
      ctas: [],
    };
  };
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (/^\/photo-\d+\.svg$/.test(url.pathname)) {
      const [width, height] = url.pathname === '/photo-764.svg' ? [960, 450] : [480, 760];
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#825c49"/></svg>`,
      });
    }
    if (url.pathname === '/api/session.php') return route.fulfill({ json: { ok: true, user: { id: 1, is_admin: true } } });
    if (url.pathname === '/api/v2/admin/articles/list.php') return route.fulfill({ json: { ok: true, items: [article] } });
    if (url.pathname === '/api/v2/admin/articles/get.php') return route.fulfill({ json: { ok: true, item: article } });
    if (url.pathname === '/api/v2/admin/articles/source-playlist.php') return route.fulfill({ json: { ok: true, playlist_id: 63 } });
    if (url.pathname === '/api/v2/admin/articles/ai-export.php') {
      assert.equal(url.searchParams.get('id'), '9');
      assert.equal(url.searchParams.get('mode'), 'gaps_only');
      return route.fulfill({
        headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="article-ai-9-gaps-only.zip"' },
        body: Buffer.from('504b0506000000000000000000000000000000000000', 'hex'),
      });
    }
    if (url.pathname === '/api/v2/admin/articles/preview.php') {
      assert.equal(request.method(), 'POST');
      const draft = request.postDataJSON();
      previews.push(draft);
      assert.equal(draft.id, 9);
      assert.equal(draft.source_playlist_id, 63);
      return route.fulfill({ json: { ok: true, item: sharedView(draft) } });
    }
    if (url.pathname === '/api/v2/admin/articles/save.php' || url.pathname.endsWith('/publication.php')) {
      genericWrites++;
      return route.fulfill({ status: 500, json: { ok: false, error: 'Unexpected write' } });
    }
    if (url.pathname === '/api/v2/admin/articles/ai-import.php') {
      const { action, document, revision, article_id } = request.postDataJSON();
      assert.equal(article_id, 9);
      if (document.export_mode === 'gaps_only') {
        assert.equal(document.editorial_revision, 'saved-revision');
        assert.equal(document.source_revision, 'playlist-revision');
        const sections = document.sections.map((section, sort_order) => ({ ...section, sort_order }));
        const fields = { title: document.title, dek: document.dek, meta_description: document.meta_description, kicker: document.kicker };
        if (action === 'preview') {
          return route.fulfill({ json: { ok: true, preview: {
            fields, sections, revision: 'saved-revision', export_mode: 'gaps_only', source_revision: 'playlist-revision',
            changes: { fields: 2, added: 1, removed: 0, edited: 0, moved: 0 },
          } } });
        }
        assert.equal(revision, 'saved-revision');
        assert.deepEqual(sections.map(({ id }) => id).filter(Boolean), article.sections.map(({ id }) => id));
        assert.equal(sections.find(({ asset_id }) => Number(asset_id) === 769).id, undefined);
        assert.equal(sections.find(({ id }) => id === 128).heading_level, null);
        submissions++;
        article = { ...article, ...fields, sections: sections.map(section => ({ ...section, id: section.id ?? 601 })) };
        return route.fulfill({ json: { ok: true, article_id: 9 } });
      }
      if (action === 'preview') {
        if (document.sections.some((section) => section.asset_id === 999)) {
          return route.fulfill({ status: 400, json: { ok: false, error: 'Invalid media reference' } });
        }
        return route.fulfill({
          json: { ok: true, preview: {
            fields: { title: document.title, dek: document.dek, meta_description: document.meta_description },
            sections: document.sections.map((section, sort_order) => ({ ...section, sort_order })),
            changes: { fields: 1, added: 3, removed: 1, edited: 1, moved: 0 },
            revision: 'fixture-revision',
          } },
        });
      }
      assert.equal(action, 'save');
      assert.equal(revision, 'fixture-revision');
      assert.deepEqual(document.sections.map(({ id }) => id), [undefined, 128, 130, undefined, 131, undefined]);
      assert.equal(document.sections[0].body, 'Finishing touches from the editor');
      submissions++;
      article = {
        ...article, ...document,
        sections: document.sections.map((section, sort_order) => ({
          ...withSavedCaption(section), sort_order, id: section.id ?? 400 + sort_order,
        })),
      };
      return route.fulfill({ json: { ok: true, article_id: 9 } });
    }
    if (url.pathname === '/api/v2/articles/get.php') {
      savedArticleReads++;
      return route.fulfill({ json: { ok: true, item: sharedView(article) } });
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { ok: true, items: [] } });
    if (request.resourceType() === 'document') {
      const html = await readFile(url.pathname.startsWith('/admin/') ? 'admin/index.html' : 'index.html', 'utf8');
      return route.fulfill({ contentType: 'text/html', body: await server.transformIndexHtml(url.pathname, html) });
    }
    return route.continue();
  });

  const page = await context.newPage();
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(origin + '/admin/articles');
  if (mobile) {
    await page.getByRole('button', { name: 'Choose…', exact: true }).click();
    await page.getByRole('option', { name: /Botticelli editor fixture/ }).click();
  } else {
    await page.getByText('Botticelli editor fixture', { exact: true }).click();
  }
  await page.getByRole('heading', { name: 'Edit Article #9' }).waitFor();
  const openActions = async () => {
    const toggle = page.getByRole('button', { name: 'Expand toolbar' });
    if (await toggle.isVisible()) await toggle.click();
  };
  const upload = async (document) => {
    await openActions();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Import AI Copy' }).click();
    await (await chooser).setFiles({
      name: 'article.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(document)),
    });
  };
  const invalid = structuredClone(imported);
  invalid.sections[1].asset_id = 999;
  await upload(invalid);
  await page.getByText('Invalid media reference', { exact: true }).waitFor();
  assert.equal(await page.locator('input[value="Remove this text"]').count(), 1);
  assert.equal(submissions, 0);

  await upload(imported);
  await page.getByText(/AI edits loaded/).waitFor();
  assert.equal(await page.locator('input[value="Remove this text"]').count(), 0);
  assert.equal(submissions, 0, 'Import only loads the editor until explicit Save.');
  await openActions();
  assert(await page.getByRole('button', { name: 'Publish saved article' }).isDisabled());
  const dialog = page.getByRole('dialog', { name: 'Draft preview' });
  const view = async () => {
    await openActions();
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await dialog.waitFor();
  };
  await view();
  await dialog.getByRole('heading', { name: 'A new introduction' }).waitFor();
  await dialog.getByRole('heading', { name: 'A transition between the palette and the room', level: 3 }).waitFor();
  await checkCaptions(dialog, 2);
  await checkPalette(dialog, mobile);
  if (!mobile) {
    const prose = await dialog.locator('.cf-article-inspiration__prose').boundingBox();
    const painting = await dialog.locator('.cf-article-inspiration__figure').boundingBox();
    assert(prose.y + prose.height > painting.y + painting.height, 'The text column can extend below the painting figure.');
  }
  assert.equal(await dialog.getByRole('heading', { name: 'Remove this text' }).count(), 0);
  assert.equal(savedArticleReads, 0, 'Working preview does not fetch the saved article.');
  assert.equal(article.sections.length, 4, 'Preview leaves the saved article intact.');
  assert.equal(submissions + genericWrites, 0);
  await dialog.getByRole('button', { name: 'Back to editor' }).click();
  await dialog.waitFor({ state: 'hidden' });

  const opening = page.locator('.admin-articles__section-card').first();
  await opening.getByRole('textbox', { name: 'Body' }).fill('A second unsaved version');
  const chosenHero = page.getByRole('spinbutton', { name: /^Hero Image ID/ });
  await chosenHero.fill('766');
  await view();
  await dialog.getByText('A second unsaved version', { exact: true }).waitFor();
  await dialog.getByAltText('Article photo 766').waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await opening.getByRole('textbox', { name: 'Body' }).inputValue(), 'A second unsaved version');
  assert.equal(await chosenHero.inputValue(), '766');
  await chosenHero.fill('');
  const secondImport = structuredClone(imported);
  secondImport.sections[0].body = 'An unsaved replacement from the second import';
  await upload(secondImport);
  await page.getByText(/AI edits loaded/).waitFor();
  await view();
  await dialog.getByText(secondImport.sections[0].body, { exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'Back to editor' }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(previews.length, 3);
  assert.equal(submissions + genericWrites, 0, 'Repeated preview and import cycles do not save.');
  assert.equal(savedArticleReads, 0);

  await opening.getByRole('textbox', { name: 'Body' }).fill('Finishing touches from the editor');
  await openActions();
  await page.getByLabel('Article editor actions').getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Editorial changes saved to the draft.', { exact: true }).waitFor();
  assert.equal(submissions, 1);
  assert.equal(genericWrites, 0);
  assert.equal(article.status, 'draft');

  await page.goto(origin + '/articles/9?admin=1');
  await page.getByRole('heading', { name: 'What I took from this study', level: 4 }).waitFor();
  assert.deepEqual(await page.getByRole('heading', { level: 3 }).allTextContents(), [
    'A transition between the palette and the room',
  ]);
  const headings = await page.getByRole('heading').allTextContents();
  const wanted = ['A new introduction', 'Looking at the painting', 'The Palette', 'A transition between the palette and the room', 'Nursery', 'What I took from this study'];
  assert.deepEqual(headings.filter((heading) => wanted.includes(heading)), wanted, 'The artwork preview observes the imported section order and keeps the inserted content.');
  await page.goto(origin + '/articles/9');
  await page.getByRole('heading', { name: 'Looking at the painting' }).waitFor();
  await checkCaptions(page, 2);
  await checkPalette(page, mobile);
  console.log(`PASS Botticelli #9 palette in Preview and the public renderer (${mobile ? 'phone' : 'desktop'})`);
  console.log(`PASS Botticelli #9 captions in Preview and the public renderer (${mobile ? 'phone' : 'desktop'})`);
  console.log('PASS Botticelli #9 editor: import, preview unsaved sections and media, return, reimport, preview again, and save explicitly');

  const lastSection = article.sections.pop();
  article.sections.push(
    { id: 453, kind: 'image_text', asset_id: 765, heading: 'Teen Bedroom', body: 'Existing room', sort_order: 5 },
    { id: 454, kind: 'image_text', asset_id: 768, heading: 'Bedroom Retreat', body: 'Existing room', sort_order: 6 },
    { id: 455, kind: 'image_text', asset_id: 766, heading: 'Restaurant and Bar', body: 'Existing room', sort_order: 7 },
    { ...lastSection, sort_order: 8 },
  );
  article.dek = 'Four interiors inspired by Botticelli.';
  article.meta_description = 'Explore four rooms in the study.';
  article.sections.find(({ id }) => id === 128).heading_level = null;
  await page.goto(origin + '/admin/articles');
  if (mobile) {
    await page.getByRole('button', { name: 'Choose…', exact: true }).click();
    await page.getByRole('option', { name: /Botticelli editor fixture/ }).click();
  } else {
    await page.getByText('Botticelli editor fixture', { exact: true }).click();
  }
  await page.getByRole('heading', { name: 'Edit Article #9' }).waitFor();
  await openActions();
  await page.getByLabel('ARTICLES AI export mode').selectOption('gaps_only');
  assert.equal(await page.getByLabel('MARK export mode').inputValue(), 'full');
  const gapZip = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export for AI', exact: true }).click();
  assert.equal((await gapZip).suggestedFilename(), 'article-ai-9-gaps-only.zip');
  await upload(imported);
  await page.getByText(/The response is missing its Gaps Only mode/).waitFor();
  const gapSections = structuredClone(article.sections);
  gapSections.splice(-1, 0, {
    kind: 'image_text', asset_id: 769, heading: 'City Loft', heading_level: 'h2', body: 'Supplemental City Loft copy',
  });
  await upload({
    id: 9, title: article.title, kicker: '', export_mode: 'gaps_only',
    editorial_revision: 'saved-revision', source_revision: 'playlist-revision',
    dek: 'Five interiors inspired by Botticelli.', meta_description: 'Explore five rooms in the study.', sections: gapSections,
  });
  await page.getByText(/AI edits loaded/).waitFor();
  await view();
  await dialog.getByRole('heading', { name: 'City Loft', exact: true }).waitFor();
  await dialog.getByRole('heading', { name: 'One Palette, 5 Interpretations' }).waitFor();
  await dialog.getByText('Five interiors inspired by Botticelli.', { exact: true }).waitFor();
  assert.equal(submissions, 1);
  assert.equal(article.dek, 'Four interiors inspired by Botticelli.');
  await dialog.getByRole('button', { name: 'Back to editor' }).click();
  await openActions();
  await page.getByLabel('Article editor actions').getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Editorial changes saved to the draft.', { exact: true }).waitFor();
  assert.equal(submissions, 2);
  assert.equal(article.sections.find(({ id }) => id === 601).asset_id, 769);
  assert.equal(article.status, 'draft');
  assert.equal(genericWrites, 0);
  console.log(`PASS Botticelli City Loft Gaps Only export, unsaved preview, and explicit draft Save (${mobile ? 'phone' : 'desktop'})`);
} finally {
  await browser?.close();
  await server.close();
}
