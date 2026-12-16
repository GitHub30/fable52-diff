// Regenerates the raster assets in src/static/ (icons, social cards, store screenshots).
// Needs Playwright with Chromium (not a project dependency) and, for the screenshots,
// a running preview:  npm run build && npm run serve
//   node scripts/gen-assets.mjs [icons] [og] [shots]
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ICONS, FLAGS, LANGS, LOGO_INNER, logoSvg, esc } from '../src/page.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src/static');
const PREVIEW = process.env.PREVIEW_URL || 'http://localhost:4173/fable52-diff/';
const want = (k) => process.argv.length <= 2 || process.argv.includes(k);

const GLYPH =
  '<g fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"><circle cx="14" cy="14" r="7.2"/><path d="m19.5 19.5 5.5 5.5M11 11.8h6M11 16.2h3.5"/></g>';
// vertical gradient: every pixel row is one colour, which keeps the PNGs small
const GRAD = '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f46e5"/><stop offset="1" stop-color="#9333ea"/></linearGradient></defs>';
const rasterLogo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${GRAD}<rect width="32" height="32" rx="8" fill="url(#g)"/><g transform="translate(-.5 -.5)">${GLYPH}</g></svg>`;
/** Full-bleed square icon; `scale` shrinks the glyph into the maskable safe zone. */
const squareIcon = (scale) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${GRAD}<rect width="32" height="32" fill="url(#g)"/>` +
  `<g transform="translate(16 16) scale(${scale}) translate(-16.5 -16.5)">${GLYPH}</g></svg>`;
const shortcutIcon = (name) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${GRAD}<rect width="32" height="32" rx="8" fill="url(#g)"/>` +
  `<g transform="translate(5 5) scale(.9167)" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</g></svg>`;

const browser = await chromium.launch();

async function png(svg, size, file, transparent = true) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await fs.mkdir(path.dirname(path.join(OUT, file)), { recursive: true });
  await page.screenshot({ path: path.join(OUT, file), omitBackground: transparent, clip: { x: 0, y: 0, width: size, height: size } });
  await page.close();
}

if (want('icons')) {
  const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${LOGO_INNER}</svg>`;
  await fs.mkdir(path.join(OUT, 'icons'), { recursive: true });
  await fs.writeFile(path.join(OUT, 'icons/favicon.svg'), logo + '\n');
  await png(rasterLogo, 48, 'icons/favicon-48.png');
  await png(rasterLogo, 192, 'icons/icon-192.png');
  await png(rasterLogo, 512, 'icons/icon-512.png');
  await png(squareIcon(0.72), 512, 'icons/maskable-512.png', false);
  await png(squareIcon(0.86), 180, 'icons/apple-touch-icon.png', false);
  for (const n of ['image', 'table', 'folder']) await png(shortcutIcon(n), 96, `icons/sc-${n === 'image' ? 'images' : n === 'table' ? 'tables' : 'folders'}.png`);
  console.log('icons done');
}

if (want('og')) {
  const FONT = {
    en: 'Inter, sans-serif',
    vi: 'Inter, sans-serif',
    ja: '"IPAPGothic", "IPAGothic", sans-serif',
    zh: '"WenQuanYi Zen Hei", sans-serif',
    ko: '"WenQuanYi Zen Hei", sans-serif',
  };
  const row = (n, cls, html) => `<div class="r ${cls}"><span class="n">${n}</span><span class="t">${html}</span></div>`;
  const mock =
    '<div class="card"><div class="col">' +
    row(1, '', 'function total(items) {') +
    row(2, 'd', '  let sum = <del>0</del>;') +
    row(3, 'd', '  return <del>sum</del>;') +
    row(4, '', '}') +
    row(5, 'd', 'const <del>TAX</del> = 0.<del>08</del>;') +
    row(6, '', 'export function checkout(cart) {') +
    '</div><div class="col">' +
    row(1, '', 'function total(items) {') +
    row(2, 'a', '  let sum = <ins>items.length</ins>;') +
    row(3, 'a', '  return <ins>sum * qty</ins>;') +
    row(4, '', '}') +
    row(5, 'a', 'const <ins>TAX_RATE</ins> = 0.<ins>1</ins>;') +
    row(6, '', 'export function checkout(cart) {') +
    '</div></div>';
  for (const c of LANGS) {
    const L = (await import(`../src/i18n/${c}.mjs`)).default;
    const chips = [L.features[0], L.features[2], L.features[6], L.features[11]].map((f) => `<span class="chip">${esc(f.title)}</span>`).join('');
    const flags = LANGS.map((k) => `<svg viewBox="0 0 30 20" class="fl">${FLAGS[k]}</svg>`).join('');
    const html = `<!doctype html><meta charset="utf-8"><style>
      *{box-sizing:border-box}html,body{margin:0}
      body{width:1200px;height:630px;overflow:hidden;font-family:${FONT[c]};color:#fff;
        background:radial-gradient(1000px 600px at 85% 10%,#7c3aed 0%,transparent 60%),linear-gradient(135deg,#1e1b4b,#312e81 45%,#4c1d95)}
      .in{padding:56px 64px;display:flex;flex-direction:column;height:100%}
      .brand{display:flex;align-items:center;gap:16px;font:800 40px Inter,sans-serif;letter-spacing:-.02em}
      .brand b{color:#c4b5fd}
      h1{margin:30px 0 0;font-size:${c === 'vi' ? 54 : 60}px;line-height:1.15;font-weight:800;letter-spacing:-.02em;max-width:1080px}
      h1 em{font-style:normal;color:#c4b5fd}
      .chips{display:flex;flex-wrap:wrap;gap:12px;margin-top:22px}
      .chip{padding:8px 18px;border-radius:999px;background:rgb(255 255 255/14%);font-size:24px;font-weight:600;white-space:nowrap}
      .card{margin-top:auto;display:grid;grid-template-columns:1fr 1fr;border-radius:16px;overflow:hidden;background:#fff;
        font:20px/1.7 "JetBrains Mono",monospace;color:#141824;box-shadow:0 20px 60px rgb(0 0 0/35%)}
      .col+.col{border-left:1px solid #d9deea}
      .r{display:flex}.n{width:46px;padding-right:10px;text-align:right;color:#525c70;background:#f3f4f9}.t{flex:1;padding-left:12px;white-space:pre}
      .d .t{background:#fdeaea}.d .n{background:#f9d2d2;color:#b01e1e}.a .t{background:#e3f7ea}.a .n{background:#c9efd5;color:#0b6b2f}
      del{text-decoration:none;background:#f7b4b4;border-radius:3px}ins{text-decoration:none;background:#a4e6b8;border-radius:3px}
      .fl{width:42px;height:28px;border-radius:4px;margin-left:10px}.flags{margin-left:auto;display:flex}
    </style><div class="in"><div class="brand">${logoSvg(56)}<span>Diff<b>Lens</b></span><span class="flags">${flags}</span></div>
    <h1>${esc(L.s['p.h1a'])}${c === 'ja' || c === 'zh' ? '' : ' '}<em>${esc(L.s['p.h1b'])}</em></h1><div class="chips">${chips}</div>${mock}</div>`;
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready);
    await fs.mkdir(path.join(OUT, 'og'), { recursive: true });
    await page.screenshot({ path: path.join(OUT, `og/${c}.jpg`), type: 'jpeg', quality: 86 });
    await page.close();
  }
  console.log('og done');
}

if (want('shots')) {
  const shoot = async (w, h, scale, file) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, locale: 'en-US', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.goto(PREVIEW, { waitUntil: 'networkidle' });
    await page.click('#btn-sample');
    await page.waitForSelector('#diff .r');
    await page.addStyleTag({ content: '.hero p{display:none}' + (w < 600 ? '.ed textarea{height:96px}' : '.ed textarea{height:120px}') });
    await page.waitForTimeout(400);
    await fs.mkdir(path.join(OUT, 'shots'), { recursive: true });
    await page.screenshot({ path: path.join(OUT, file) });
    await ctx.close();
  };
  await shoot(1280, 800, 1, 'shots/wide.png');
  await shoot(390, 800, 2, 'shots/narrow.png');
  console.log('shots done');
}

await browser.close();
