import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:5179';
const source = `import React from 'react'; import {createRoot} from 'react-dom/client';
import Player from '/src/components/Player/index.jsx'; import '/src/styles/ZIndex.css';
const slides=[['wide',1600,800],['tall',600,1200],['wide-again',1600,800]].map(([name])=>({type:'normal',image_url:'/'+name+'.svg',title:name,subtitle:name==='tall'?'A caption for the portrait photograph.':'',transition:'animation',palette_hash:'skip-preload'}));
slides.push({type:'text',title:'Text slide',subtitle:'After photograph'});
if (location.search === '?intro=1') slides.unshift({type:'intro',layout:'text',title:'Artwork intro'});
createRoot(document.getElementById('root')).render(React.createElement(Player,{slides,hideStars:true,showSlidePalettePrompt:false}));`;
const server = await createServer({ server: { host: '127.0.0.1', port: 5179, strictPort: true, proxy: {} }, plugins: [{ name: 'player-dissolve-fixture', resolveId(id) { if (id === '/__dissolve.jsx') return id; }, load(id) { if (id === '/__dissolve.jsx') return source; } }], logLevel: 'error' });
let browser;
try {
  await server.listen(); browser = await chromium.launch({ headless: true });
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport });
    const errors = []; let releaseTall, releaseWide;
    const tallGate = new Promise(resolve => { releaseTall = resolve; });
    const wideGate = new Promise(resolve => { releaseWide = resolve; });
    let holdWide = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || url.pathname.startsWith('/api/')) return route.abort();
      if (url.pathname.endsWith('.svg')) {
        const tall = url.pathname === '/tall.svg';
        if (tall) await tallGate;
        if (holdWide && url.pathname === '/wide.svg') await wideGate;
        return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${tall ? 600 : 1600}" height="${tall ? 1200 : 800}"><rect width="100%" height="100%" fill="${tall ? '#257' : '#b73'}"/></svg>` });
      }
      if (route.request().resourceType() === 'document') return route.fulfill({ contentType: 'text/html', body: await server.transformIndexHtml('/', '<html><body style="margin:0"><div id="root"></div><script type="module" src="/__dissolve.jsx"></script></body></html>') });
      return route.continue();
    });
    await page.goto(origin);
    await page.waitForFunction(() => {
      const image = document.querySelector('img.is-current');
      return image && Number(getComputedStyle(image).opacity) === 1;
    });
    const stage = page.locator('.player-stage');
    const caption = page.locator('.player-title.is-photo-caption');
    const checkLandscapeCaption = async () => {
      await caption.waitFor();
      const photo = await page.locator('img.is-current').boundingBox();
      const text = await caption.boundingBox();
      const frame = await stage.boundingBox();
      assert(photo.y + photo.height <= text.y + 1, 'Landscape caption starts below the displayed photo');
      assert(text.y + text.height <= frame.y + frame.height + 1, 'Caption fits within the landscape player');
    };
    if (viewport.width === 390) {
      await page.setViewportSize({ width: 844, height: 390 });
      await checkLandscapeCaption();
    }
    const startSampler = (selector = 'img.is-prev') => page.evaluate(selector => {
      window.outgoingOpacity = [];
      window.overlapCoverage = [];
      const sample = () => {
        const image = document.querySelector(selector);
        if (!image) { window.outgoingRemoved = true; return; }
        window.outgoingOpacity.push(Number(getComputedStyle(image).opacity));
        const incoming = document.querySelector('img.is-current');
        if (incoming) {
          const outgoingStyle = getComputedStyle(image);
          const incomingStyle = getComputedStyle(incoming);
          const outgoingAlpha = Number(outgoingStyle.opacity);
          const incomingAlpha = Number(incomingStyle.opacity);
          window.overlapCoverage.push({
            outgoingAlpha,
            incomingAlpha,
            additiveBlend: outgoingStyle.mixBlendMode === 'plus-lighter',
            outgoingAbove: Number(outgoingStyle.zIndex) > Number(incomingStyle.zIndex),
          });
        }
        requestAnimationFrame(sample);
      };
      window.outgoingRemoved = false; requestAnimationFrame(sample);
    }, selector);
    const finishAndCheck = async (label, selector = 'img.is-prev') => {
      await page.waitForFunction(() => window.outgoingRemoved, { timeout: 10000 });
      const samples = await page.evaluate(() => window.outgoingOpacity);
      assert(samples.some(value => value > 0.05 && value < 0.95), `${label}: real intermediate dissolve frames`);
      assert.equal(samples.at(-1), 0, `${label}: outgoing reaches zero before removal`);
      for (let i = 1; i < samples.length; i++) assert(samples[i] <= samples[i - 1] + 0.001, `${label}: no opacity jump/reappearance`);
      assert.equal(await page.locator(selector).count(), 0);
      const coverage = await page.evaluate(() => window.overlapCoverage);
      assert(coverage.length > 0, `${label}: sampled overlapping layers`);
      assert(coverage.every(frame => frame.outgoingAbove), `${label}: outgoing layer dissolves above incoming photograph`);
      assert(coverage.some(({ outgoingAlpha, incomingAlpha }) =>
        outgoingAlpha > 0.1 && outgoingAlpha < 0.9 && incomingAlpha > 0.1 && incomingAlpha < 0.9
      ), `${label}: both layers fade at the same time`);
      assert(coverage.every(({ outgoingAlpha, incomingAlpha, additiveBlend }) =>
        additiveBlend && Math.abs(outgoingAlpha + incomingAlpha - 1) < 0.03
      ), `${label}: overlapping areas stay covered through the crossfade`);
    };
    await stage.click();
    await page.locator('img.is-prev').waitFor();
    await startSampler();
    await page.waitForTimeout(250);
    assert.equal(await page.locator('img.is-prev').evaluate(img => Number(getComputedStyle(img).opacity)), 1, 'Keep outgoing visible until incoming image loads');
    assert.equal(await page.locator('img.is-current').getAttribute('src'), '/tall.svg', 'The incoming layer already points to the new slide while it loads');
    assert.equal(await page.locator('.player-loading').count(), 0, 'No bright loading indicator over the outgoing photograph');
    releaseTall();
    await finishAndCheck('landscape → portrait');
    assert.equal(await page.locator('img.is-current').getAttribute('src'), '/tall.svg');
    if (viewport.width === 390) {
      await checkLandscapeCaption();
      await page.setViewportSize(viewport);
      assert.equal(await caption.evaluate(node => getComputedStyle(node).position), 'absolute', 'Rotating back restores portrait caption placement');
    }
    await stage.click(); await page.locator('img.is-prev').waitFor(); await startSampler();
    await finishAndCheck('portrait → landscape');
    await page.getByRole('button', { name: 'Go back one slide', exact: true }).click();
    await page.locator('img.is-prev').waitFor(); await startSampler();
    await finishAndCheck('Back transition');
    // Rapid navigation must cancel the previous transition's cleanup work.
    await stage.click(); await page.waitForTimeout(100); await stage.click();
    await page.locator('.intro-text__title').waitFor();
    await page.waitForFunction(() => !document.querySelector('img.is-prev'));
    assert(await page.getByText('Text slide', { exact: true }).isVisible());

    holdWide = true;
    await page.goto(origin + '/?intro=1');
    await page.waitForFunction(() => {
      const intro = document.querySelector('.player-title.is-text-intro');
      return intro && Number(getComputedStyle(intro).opacity) === 1;
    });
    await stage.click();
    const outgoingIntro = page.locator('.player-prev-intro');
    await outgoingIntro.getByText('Artwork intro', { exact: true }).waitFor();
    assert.equal(await outgoingIntro.evaluate(node => Number(getComputedStyle(node).opacity)), 1, 'Hold the intro while loading the first photo');
    assert.equal(await page.locator('.player-loading').count(), 0, 'No bright loading indicator over the intro');
    assert.equal(await page.locator('img.is-current').evaluate(node => Number(getComputedStyle(node).opacity)), 0, 'Hide the first photo until it loads');
    await startSampler('.player-prev-intro');
    releaseWide();
    await finishAndCheck('Artwork intro → first photo', '.player-prev-intro');
    assert.equal(await page.locator('img.is-current').getAttribute('src'), '/wide.svg');
    assert.deepEqual(errors, []);
    console.log(`PASS ${viewport.width}×${viewport.height}: crossfades, slow loads, Back, rapid navigation, and caption placement after rotation.`);
    await page.close();
  }
} finally { await browser?.close(); await server.close(); }
