// End-to-end checks against a running preview (npm run build && npm run serve).
//   node tests/e2e.mjs            (needs Playwright with Chromium; not a project dependency)
//   PREVIEW_URL=https://example/ node tests/e2e.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.PREVIEW_URL || 'http://localhost:4173/fable52-diff/';
const LANGS = ['en', 'ja', 'zh', 'ko', 'vi'];
const url = (lang = 'en', hash = '') => BASE + (lang === 'en' ? '' : lang + '/') + hash;

let passed = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) passed++;
  else {
    failures.push(name + (detail ? ' — ' + detail : ''));
    console.log('  FAIL', name, detail);
  }
}

/** Minimal RGBA PNG encoder for fixtures. */
function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 4 + 1) + 1 + x * 4);
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const browser = await chromium.launch();

async function open(opts = {}) {
  const ctx = await browser.newContext({
    viewport: { width: opts.w || 1280, height: opts.h || 900 },
    locale: opts.locale || 'en-US',
    colorScheme: opts.dark ? 'dark' : 'light',
    serviceWorkers: opts.sw ? 'allow' : 'block',
    acceptDownloads: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if ((m.type() === 'error' || m.type() === 'warning') && !/Service Worker registration blocked/.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`http ${r.status()} ${r.url()}`);
  });
  return { ctx, page, errors };
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const setTexts = async (page, a, b) => {
  await page.fill('#ta-a', a);
  await page.fill('#ta-b', b);
};
const stats = (page) => page.evaluate(() => [document.querySelector('#st-del').textContent, document.querySelector('#st-add').textContent].join(' '));
const loadSample = async (page) => {
  await setTexts(page, '', '');
  await page.click('#btn-sample');
  await diffReady(page);
};
/** Waits until the stat pills show `want`; returns false on timeout. */
const waitStats = (page, want) =>
  page
    .waitForFunction((w) => [document.querySelector('#st-del').textContent, document.querySelector('#st-add').textContent].join(' ') === w, want, { timeout: 8000 })
    .then(() => true, () => false);
const diffReady = (page) => page.waitForFunction(() => !document.querySelector('#diff').hidden && document.querySelector('#busy').hidden && document.querySelector('#diff .r'));

// ---------------------------------------------------------------- layout ----
console.log('layout');
for (const lang of LANGS) {
  for (const [w, h] of [[320, 568], [360, 740], [820, 1180], [1440, 900]]) {
    const { ctx, page, errors } = await open({ w, h, locale: lang });
    await page.goto(url(lang), { waitUntil: 'networkidle' });
    check(`${lang} ${w}px no overflow`, (await overflow(page)) <= 0, String(await overflow(page)));
    check(`${lang} html lang`, (await page.evaluate(() => document.documentElement.lang)).startsWith(lang));
    await page.click('#btn-sample');
    await diffReady(page);
    check(`${lang} ${w}px no overflow with diff`, (await overflow(page)) <= 0, String(await overflow(page)));
    check(`${lang} ${w}px no console errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
}

// ------------------------------------------------------------- text tool ----
console.log('text tool');
{
  const { ctx, page, errors } = await open();
  await page.goto(url(), { waitUntil: 'networkidle' });
  check('empty state visible', await page.isVisible('#empty'));
  await setTexts(page, 'alpha\nbeta\ngamma\n', 'alpha\nBETA\ngamma\ndelta\n');
  check('realtime stats', await waitStats(page, '−1 +2'), await stats(page));
  check('split view on desktop', await page.evaluate(() => document.querySelector('#diff').classList.contains('s')));

  await page.click('[data-view="unified"]');
  check('unified view', await page.evaluate(() => document.querySelector('#diff').classList.contains('u')));
  await page.click('[data-view="split"]');
  await setTexts(page, 'hello world\n', 'hello wurld\n');
  await diffReady(page);
  check('word precision highlights the word', (await page.locator('#diff ins').first().textContent()) === 'wurld');
  await page.click('[data-prec="char"]');
  await page.waitForFunction(() => document.querySelector('#diff ins')?.textContent === 'u');
  check('char precision highlights the character', true);
  await page.click('[data-prec="word"]');
  await setTexts(page, 'alpha\nbeta\ngamma\n', 'alpha\nBETA\ngamma\ndelta\n');
  await diffReady(page);
  await page.uncheck('#opt-wrap');
  check('no-wrap class', await page.evaluate(() => document.querySelector('#diff').classList.contains('nowrap')));
  await page.check('#opt-wrap');

  // ignore case makes beta/BETA equal
  await page.click('[aria-controls="dd-ign"]');
  await page.check('#opt-ic');
  check('ignore case', await waitStats(page, '−0 +1'), await stats(page));
  check('ignore badge', (await page.textContent('#ign-badge')) === '1');
  await page.fill('#rule-in', '([');
  await page.click('#rule-add');
  check('invalid regex rejected', await page.isVisible('#rule-err'));
  await page.fill('#rule-in', 'delta');
  await page.click('#rule-add');
  await diffReady(page);
  check('custom rule listed', (await page.locator('#rules li').count()) === 1);
  await page.click('#rules li button');
  await page.uncheck('#opt-ic');
  await page.keyboard.press('Escape');
  check('options restored', await waitStats(page, '−1 +2'), await stats(page));

  // merge: accept the first change (copy changed -> original)
  await page.locator('#diff .mg[data-m="l"]').first().click();
  await diffReady(page);
  check('merge accept', (await page.inputValue('#ta-a')).startsWith('alpha\nBETA\n'), await page.inputValue('#ta-a'));
  await page.click('#toasts .toast-a');
  await diffReady(page);
  check('merge undo', (await page.inputValue('#ta-a')) === 'alpha\nbeta\ngamma\n', await page.inputValue('#ta-a'));
  await page.locator('#diff .mg[data-m="r"]').first().click();
  await diffReady(page);
  check('merge revert', (await page.inputValue('#ta-b')).startsWith('alpha\nbeta\n'), await page.inputValue('#ta-b'));

  // text tools, swap, clear
  await setTexts(page, 'b\na\nc\n', 'c\nb\na\n');
  await page.click('[aria-controls="dd-tools"]');
  await page.click('[data-tool="sort"]');
  await page.waitForFunction(() => !document.querySelector('#same').hidden);
  check('sort makes both equal', (await page.inputValue('#ta-b')).trim() === 'a\nb\nc');
  await setTexts(page, 'one\n', 'two\n');
  await page.click('#btn-swap');
  check('swap', (await page.inputValue('#ta-a')) === 'two\n' && (await page.inputValue('#ta-b')) === 'one\n');
  await page.click('#btn-clear');
  const emptied = await page.waitForSelector('#empty', { state: 'visible', timeout: 5000 }).then(() => true, () => false);
  check('clear', emptied && (await page.inputValue('#ta-a')) === '');
  await page.click('#toasts .toast-a');
  check('clear undo', (await page.inputValue('#ta-a')) === 'two\n');

  // navigation between changes
  await loadSample(page);
  await page.click('#btn-next');
  check('next change', (await page.textContent('#st-pos')).startsWith('1 /'), await page.textContent('#st-pos'));
  await page.keyboard.press('Alt+ArrowDown');
  check('keyboard next', (await page.textContent('#st-pos')).startsWith('2 /'), await page.textContent('#st-pos'));
  check('syntax highlighting', (await page.locator('#diff [class^="k"]').count()) > 5);

  // file loading
  const input = page.locator('.ed[data-side="a"] input[type=file]');
  await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('from a file\r\nsecond line\r\n') });
  await page.waitForFunction(() => document.querySelector('#ta-a').value.startsWith('from a file'));
  check('file load normalises newlines', (await page.inputValue('#ta-a')) === 'from a file\nsecond line\n');
  check('file name shown', (await page.textContent('#fn-a')) === 'notes.txt');

  // export
  await loadSample(page);
  await page.click('[aria-controls="dd-exp"]');
  let dl = page.waitForEvent('download');
  await page.click('[data-export="patch"]');
  let file = await (await dl).path();
  const patch = await fs.readFile(file, 'utf8');
  check('patch export', patch.startsWith('--- ') && patch.includes('\n@@ '), patch.slice(0, 60));
  await page.click('[aria-controls="dd-exp"]');
  dl = page.waitForEvent('download');
  await page.click('[data-export="html"]');
  file = await (await dl).path();
  const report = await fs.readFile(file, 'utf8');
  check('html export', /^<!doctype html>/i.test(report) && report.includes('checkout') && !/<script/i.test(report));
  await page.click('[aria-controls="dd-exp"]');
  await page.click('[data-export="copy"]');
  await page.waitForSelector('#toasts .toast');
  check('copy patch', (await page.evaluate(() => navigator.clipboard.readText())).startsWith('--- '));

  // share link round trip
  await setTexts(page, '日本語 🙂 line\nsame\n', '日本語 🙃 line\nsame\n');
  await diffReady(page);
  await page.click('#btn-share');
  await page.waitForSelector('#dlg[open]');
  const link = await page.inputValue('#dlg input');
  check('share link in fragment', link.includes('#s=') && !link.includes('?'));
  await page.keyboard.press('Escape');
  const p2 = await ctx.newPage();
  await p2.goto(link, { waitUntil: 'networkidle' });
  await diffReady(p2);
  check('share link restores text', (await p2.inputValue('#ta-b')) === '日本語 🙃 line\nsame\n', await p2.inputValue('#ta-b'));
  await p2.close();

  // saved comparisons
  await page.click('#btn-saved');
  await page.waitForSelector('#dlg[open]');
  await page.fill('#dlg input', 'My comparison');
  await page.click('#dlg .btn.pri');
  await page.waitForSelector('#dlg .saved li');
  await page.keyboard.press('Escape');
  await page.reload({ waitUntil: 'networkidle' });
  check('draft restored after reload', (await page.inputValue('#ta-a')) === '日本語 🙂 line\nsame\n');
  await setTexts(page, '', '');
  await page.click('#btn-saved');
  await page.click('#dlg .saved-open');
  await diffReady(page);
  check('saved comparison opens', (await page.inputValue('#ta-b')) === '日本語 🙃 line\nsame\n');

  // language switch keeps the text; theme persists
  await page.click('[aria-controls="lang-menu"]');
  await page.click('#lang-menu a[data-lang="ko"]');
  await page.waitForURL('**/ko/');
  await diffReady(page);
  check('language switch keeps text', (await page.inputValue('#ta-a')) === '日本語 🙂 line\nsame\n');
  await page.goto(url(), { waitUntil: 'networkidle' });
  check('language choice persists on the root page', page.url().endsWith('/ko/'), page.url());
  await page.click('#btn-theme');
  check('dark theme applied', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
  await page.reload({ waitUntil: 'networkidle' });
  check('theme persists', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
  check('text tool: no console errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------------------------------------------------------- AI (mocked) ----
console.log('ai');
{
  const { ctx, page, errors } = await open();
  let body = null;
  await page.route('**/v1/summarize', async (route) => {
    body = route.request().postDataJSON();
    const ev = (text) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`;
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' },
      body: ev('## Summary\n\n- **timeout** changed to `60`\n') + ev('- <img src=x onerror="window.__xss=1"> stays text\n'),
    });
  });
  await page.goto(url(), { waitUntil: 'networkidle' });
  await setTexts(page, 'timeout: 30\n', 'timeout: 60\n');
  await diffReady(page);
  await page.click('#btn-ai');
  await page.click('#ai .btn.ai');
  await page.waitForFunction(() => document.querySelector('#ai-out code'));
  check('ai request carries the diff', body && body.diff.includes('+timeout: 60') && body.lang === 'en', JSON.stringify(body).slice(0, 120));
  check('ai markdown rendered', (await page.locator('#ai-out strong').count()) === 1);
  check('ai output is not executed as HTML', (await page.locator('#ai-out img').count()) === 0 && !(await page.evaluate(() => window.__xss)));
  await page.unroute('**/v1/summarize');
  await page.route('**/v1/summarize', (route) => route.fulfill({ status: 429, headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
  await page.click('#ai .btn.ai');
  await page.waitForSelector('#ai-out .hint.warn');
  check('ai quota message offers own key', (await page.locator('#ai-out button').count()) === 1);
  let sent = 0;
  await page.unroute('**/v1/summarize');
  await page.route('**/v1/summarize', (route) => {
    sent++;
    return route.fulfill({ status: 429, headers: { 'access-control-allow-origin': '*' }, body: '{}' });
  });
  await page.click('#btn-ai'); // close
  await page.click('#btn-ai'); // open again
  await page.reload({ waitUntil: 'networkidle' });
  await setTexts(page, 'a\n', 'b\n');
  await diffReady(page);
  await page.click('#btn-ai');
  await page.waitForTimeout(400);
  check('ai panel never sends without pressing the button', sent === 0, String(sent));
  check('ai button reports its state', (await page.getAttribute('#btn-ai', 'aria-expanded')) === 'true');
  check('ai: no unexpected console errors', errors.filter((e) => !/429/.test(e)).length === 0, errors.join(' | '));
  await ctx.close();
}

// ----------------------------------------------------------- other tools ----
console.log('other tools');
{
  const { ctx, page, errors } = await open({ w: 820, h: 1180 });
  await page.goto(url('en', '#images'), { waitUntil: 'networkidle' });
  await page.waitForSelector('#tool-images .drop');
  const a = png(40, 30, (x) => (x < 20 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const b = png(40, 30, (x) => (x < 10 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const drops = page.locator('#tool-images .drop input[type=file]');
  await drops.nth(0).setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: a });
  await drops.nth(1).setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: b });
  await page.waitForSelector('#tool-images .stage canvas');
  await page.click('#tool-images [data-mode="diff"]');
  await page.waitForFunction(() => /25\.00\s?%|25,00\s?%/.test(document.querySelector('#tool-images').textContent));
  check('image pixel diff', true);
  for (const m of ['slider', 'sbs', 'fade']) await page.click(`#tool-images [data-mode="${m}"]`);
  check('image tool no overflow', (await overflow(page)) <= 0);

  await page.click('.tab[data-tool="tables"]');
  await page.waitForSelector('#tool-tables textarea');
  const areas = page.locator('#tool-tables textarea');
  await areas.nth(0).fill('id,name,price\n1,Apple,100\n2,Banana,80\n3,Cherry,300\n');
  await areas.nth(1).fill('id,name,price\n1,Apple,120\n3,Cherry,300\n4,Durian,900\n');
  await page.waitForSelector('#tool-tables .tbl td.c');
  check('table: changed cell', (await page.locator('#tool-tables .tbl td.c').count()) === 1);
  check('table: added and removed rows', (await page.locator('#tool-tables .tbl tr.a').count()) === 1 && (await page.locator('#tool-tables .tbl tr.d').count()) === 1);
  check('table tool no overflow', (await overflow(page)) <= 0);
  await page.setViewportSize({ width: 320, height: 640 });
  await areas.nth(0).fill('id,name,price,stock,origin,notes\n1,Apple,100,5,Aomori,fresh and sweet\n');
  await areas.nth(1).fill('id,name,price,stock,origin,notes\n1,Apple,120,5,Aomori,fresh and sweet\n');
  await page.waitForSelector('#tool-tables .tbl td.c');
  await page.waitForTimeout(300);
  const tblOv = await overflow(page);
  if (tblOv > 0) console.log(await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.tbl')).slice(0, 8).map((e) => e.tagName + '#' + e.id + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().right))));
  const cellW = await page.evaluate(() => Math.min(...[...document.querySelectorAll('#tool-tables .tbl thead th:not(.rn)')].map((c) => c.getBoundingClientRect().width)));
  check('table columns stay readable on a phone', cellW >= 40 && tblOv <= 0, `${cellW} / overflow ${tblOv}`);
  await page.setViewportSize({ width: 1280, height: 900 });

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'difflens-e2e-'));
  for (const [dir, files] of [['a', { 'same.txt': 'x\n', 'mod.txt': 'old\n', 'gone.txt': 'bye\n' }], ['b', { 'same.txt': 'x\n', 'mod.txt': 'new\n', 'sub/added.txt': 'hi\n' }]]) {
    for (const [name, text] of Object.entries(files)) {
      await fs.mkdir(path.dirname(path.join(tmp, dir, name)), { recursive: true });
      await fs.writeFile(path.join(tmp, dir, name), text);
    }
  }
  await page.click('.tab[data-tool="folders"]');
  await page.waitForSelector('#tool-folders .drop');
  const fdrops = page.locator('#tool-folders .drop input[type=file]');
  await fdrops.nth(0).setInputFiles(path.join(tmp, 'a'));
  await fdrops.nth(1).setInputFiles(path.join(tmp, 'b'));
  await page.waitForSelector('#tool-folders .flist li .st');
  const kinds = await page.evaluate(() => [...document.querySelectorAll('#tool-folders .flist li .st')].map((e) => e.className.replace('st ', '')).sort().join(''));
  check('folder diff lists changed files', kinds === 'adm', kinds);
  await page.locator('#tool-folders .flist li:has(.st.m) button').click();
  await diffReady(page);
  check('folder item opens text diff', (await page.inputValue('#ta-a')) === 'old\n' && (await page.inputValue('#ta-b')) === 'new\n');
  await fs.rm(tmp, { recursive: true, force: true });
  check('other tools: no console errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ------------------------------------------------- regressions from review ----
console.log('review regressions');
{
  const { ctx, page, errors } = await open({ w: 1280 });
  await page.goto(url(), { waitUntil: 'networkidle' });
  // a long diff must be complete on paper even though printing narrows the page
  const A = Array.from({ length: 1500 }, (_, i) => 'line ' + i).join('\n') + '\n';
  const B = Array.from({ length: 1500 }, (_, i) => (i % 7 ? 'line ' + i : 'LINE ' + i)).join('\n') + '\n';
  await setTexts(page, A, B);
  await diffReady(page);
  await page.uncheck('#opt-fold');
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.waitForTimeout(300);
  const printed = await page.evaluate(() => document.querySelectorAll('#diff .r').length);
  check('print keeps every row of a long diff', printed >= 1500, String(printed));
  check('print header names the comparison', (await page.textContent('#print-meta')).length > 5);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({ media: 'screen' });
  // menus stay inside the window at awkward widths, in the longest language
  for (const w of [900, 1024]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.goto(url('vi'), { waitUntil: 'networkidle' });
    for (const id of ['dd-ign', 'dd-tools', 'dd-exp']) {
      await page.click(`button[aria-controls="${id}"]`);
      const r = await page.evaluate((i) => document.getElementById(i).getBoundingClientRect().toJSON(), id);
      check(`vi ${w}px menu ${id} inside the window`, r.left >= 0 && r.right <= w, `${Math.round(r.left)}..${Math.round(r.right)}`);
      await page.keyboard.press('Escape');
    }
    check(`vi ${w}px no overflow with menus`, (await overflow(page)) <= 0);
  }
  // keyboard: Alt+Arrow belongs to the text field while typing in it
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url(), { waitUntil: 'networkidle' });
  await setTexts(page, 'a\nb\nc\nd\ne\nf\ng\nh\ni\n', 'A\nb\nc\nd\ne\nf\ng\nh\nI\n');
  await diffReady(page);
  await page.focus('#ta-a');
  await page.keyboard.press('Alt+ArrowDown');
  check('Alt+Arrow is left alone inside the editor', (await page.textContent('#st-pos')).startsWith('–'), await page.textContent('#st-pos'));
  // Tab moves from the original text straight to the changed text
  await page.focus('#ta-a');
  await page.keyboard.press('Tab');
  check('Tab in the original text focuses the changed text', (await page.evaluate(() => document.activeElement.id)) === 'ta-b');
  await page.keyboard.press('Shift+Tab');
  check('Shift+Tab from the changed text reaches its buttons', await page.evaluate(() => !!document.activeElement.closest('.ed[data-side="b"] .ed-h')));
  // merge with the keyboard: focus stays on a merge button, Ctrl+Z undoes
  await page.locator('#diff .mg[data-m="l"]').first().focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#ta-a').value.startsWith('A\n'));
  await page.waitForFunction(() => document.activeElement && document.activeElement.classList.contains('mg'));
  check('focus returns to a merge button after merging', true);
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => document.querySelector('#ta-a').value.startsWith('a\n'));
  check('Ctrl+Z undoes the merge', true);
  // phone: segmented controls wrap instead of widening the page
  await page.setViewportSize({ width: 320, height: 640 });
  for (const tool of ['images', 'folders']) {
    await page.goto(url('vi', '#' + tool), { waitUntil: 'networkidle' });
    await page.waitForSelector(`#tool-${tool} .drop`);
    check(`vi 320px ${tool} tool no overflow`, (await overflow(page)) <= 0, String(await overflow(page)));
  }
  check('review regressions: no console errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}
{
  // Traditional Chinese readers are not pushed to the Simplified page
  const { ctx, page } = await open({ locale: 'zh-TW' });
  await page.goto(url(), { waitUntil: 'load' });
  check('zh-TW stays on the default page', !page.url().includes('/zh/'), page.url());
  await ctx.close();
}

// --------------------------------------------------------------- offline ----
console.log('offline');
{
  const { ctx, page, errors } = await open({ sw: true });
  await page.goto(url(), { waitUntil: 'networkidle' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  check('offline reload', (await page.title()).includes('DiffLens'));
  await setTexts(page, 'const a = 1;\n', 'const a = 2;\n');
  check('offline diff', await waitStats(page, '−1 +1'), await stats(page));
  await page.waitForSelector('#diff [class^="k"]');
  check('offline syntax highlighting', true);
  await page.click('.tab[data-tool="images"]');
  await page.waitForSelector('#tool-images .drop');
  check('offline lazy tool', true);
  for (const lang of LANGS.slice(1)) {
    await page.goto(url(lang), { waitUntil: 'load' });
    check(`offline ${lang} page`, (await page.evaluate(() => document.documentElement.lang)).startsWith(lang));
  }
  await page.goto(BASE + 'ja', { waitUntil: 'load' });
  check('offline: missing trailing slash is redirected', page.url() === BASE + 'ja/', page.url());
  await page.waitForFunction(() => document.querySelector('#btn-theme[aria-pressed]') && document.querySelector('#cnt-a'));
  await page.goto(BASE + 'ja/nope', { waitUntil: 'load' }).catch(() => {});
  check('offline: unknown page falls back to a working start page', (await page.title()).includes('DiffLens') && (await page.evaluate(() => getComputedStyle(document.body).display)) !== '', page.url());
  await ctx.setOffline(false);
  check('offline: no console errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(' -', f);
  process.exit(1);
}
