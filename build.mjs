// Builds the static site into dist/.
//   SITE_ORIGIN / SITE_BASE / API_URL override the deployment target.
import { build, transform } from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANGS, ICONS, THEME_SCRIPT, LANG_SCRIPT, REPO_URL, langPath, renderPage, render404 } from './src/page.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');
const ORIGIN = (process.env.SITE_ORIGIN || 'https://github30.github.io').replace(/\/+$/, '');
const BASE = ('/' + (process.env.SITE_BASE ?? 'fable52-diff') + '/').replace(/\/{2,}/g, '/');
const API = (process.env.API_URL || 'https://difflens-api.6j.workers.dev').replace(/\/+$/, '');
const WATCH = process.argv.includes('--watch');

const sha = (data, enc = 'hex') => createHash('sha256').update(data).digest(enc);
const read = (p) => fs.readFile(path.join(ROOT, p), 'utf8');
async function write(rel, data) {
  const file = path.join(DIST, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
}
async function walk(dir, prefix = '') {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const rel = prefix + e.name;
    if (e.isDirectory()) out.push(...(await walk(path.join(dir, e.name), rel + '/')));
    else out.push(rel);
  }
  return out.sort();
}

// ------------------------------------------------------------- i18n ----

async function loadLanguages() {
  const all = {};
  for (const c of LANGS) all[c] = (await import(`./src/i18n/${c}.mjs?${Date.now()}`)).default;
  const en = all.en;
  const errors = [];
  const shape = (v) => (Array.isArray(v) ? v.map(shape) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).map((k) => [k, shape(v[k])])) : typeof v);
  const holes = (str) => [...String(str).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
  for (const c of LANGS) {
    const L = all[c];
    const strip = ({ s, ...rest }) => rest;
    if (JSON.stringify(shape(strip(L))) !== JSON.stringify(shape(strip(en)))) errors.push(`${c}: structure differs from en`);
    for (const k of Object.keys(en.s)) {
      if (typeof L.s[k] !== 'string' || !L.s[k]) errors.push(`${c}: missing string ${k}`);
      else if (holes(L.s[k]) !== holes(en.s[k])) errors.push(`${c}: placeholders differ in ${k}`);
    }
    for (const k of Object.keys(L.s)) if (!(k in en.s)) errors.push(`${c}: unknown string ${k}`);
    for (const f of L.features) if (!ICONS[f.icon]) errors.push(`${c}: unknown icon ${f.icon}`);
  }

  // strings the scripts need at runtime: everything outside "p." plus the page strings they mention
  const used = new Set();
  const icons = new Set();
  for (const f of await fs.readdir(path.join(SRC, 'js'))) {
    const code = await fs.readFile(path.join(SRC, 'js', f), 'utf8');
    for (const m of code.matchAll(/\bt\(\s*'([^']+)'\s*([+,)])/g)) {
      if (m[2] === '+') {
        if (!Object.keys(en.s).some((k) => k.startsWith(m[1]))) errors.push(`${f}: no strings start with ${m[1]}`);
      } else {
        used.add(m[1]);
        if (!(m[1] in en.s)) errors.push(`${f}: unknown string ${m[1]}`);
      }
    }
    for (const m of code.matchAll(/\bicon\(([^)]*)\)/g)) for (const n of m[1].matchAll(/'([a-z-]+)'/g)) icons.add(n[1]);
  }
  for (const n of icons) if (!ICONS[n]) errors.push(`scripts use unknown icon ${n}`);
  if (errors.length) throw new Error('i18n check failed:\n  ' + errors.join('\n  '));
  const runtimeKeys = Object.keys(en.s).filter((k) => !k.startsWith('p.') || used.has(k));
  const runtime = (c) => Object.fromEntries(runtimeKeys.map((k) => [k, all[c].s[k]]));
  return { all, runtime };
}

// -------------------------------------------------------------- build ----

const cssText = {
  name: 'css-text',
  setup(b) {
    b.onLoad({ filter: /\.css$/ }, async (args) => {
      const out = await transform(await fs.readFile(args.path, 'utf8'), { loader: 'css', minify: true });
      return { contents: out.code.trim(), loader: 'text' };
    });
  },
};

async function buildScripts() {
  const result = await build({
    absWorkingDir: ROOT,
    entryPoints: { app: 'src/js/app.js', 'diff-worker': 'src/js/diff-worker.js' },
    outdir: 'dist/assets',
    entryNames: '[name]',
    chunkNames: 'c-[hash]',
    bundle: true,
    splitting: true,
    format: 'esm',
    target: ['es2022'],
    minify: true,
    legalComments: 'none',
    metafile: true,
    plugins: [cssText],
    logLevel: 'warning',
  });
  const outputs = result.metafile.outputs;
  const rel = (p) => p.replace(/^dist\//, '');
  const preload = new Set();
  const visit = (file) => {
    for (const imp of outputs[file].imports) {
      if (imp.kind !== 'import-statement' || preload.has(rel(imp.path))) continue;
      preload.add(rel(imp.path));
      visit(imp.path);
    }
  };
  visit('dist/assets/app.js');
  return { files: Object.keys(outputs).map(rel), preload: [...preload] };
}

/** Replace every light-dark(a, b) in a CSS value with a (which=0) or b (which=1). */
function pickScheme(value, which) {
  let out = '';
  let i = 0;
  for (;;) {
    const j = value.indexOf('light-dark(', i);
    if (j < 0) return out + value.slice(i);
    out += value.slice(i, j);
    let k = j + 11;
    let depth = 1;
    let comma = -1;
    for (; k < value.length && depth; k++) {
      const c = value[k];
      if (c === '(') depth++;
      else if (c === ')') depth--;
      else if (c === ',' && depth === 1 && comma < 0) comma = k;
    }
    if (comma < 0 || depth) throw new Error('malformed light-dark(): ' + value);
    out += (which ? value.slice(comma + 1, k - 1) : value.slice(j + 11, comma)).trim();
    i = k;
  }
}

/** Colour tokens for browsers without light-dark() (Safari < 17.5, Firefox < 120). */
function schemeFallback(tokens) {
  const decls = [...tokens.matchAll(/(--[\w-]+)\s*:\s*([^;]*light-dark\([^;]*);/g)];
  const vars = (which) => decls.map((d) => `${d[1]}:${pickScheme(d[2], which)}`).join(';');
  return (
    `@supports not (color:light-dark(#000,#fff)){:root{${vars(0)}}` +
    `@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){${vars(1)}}}` +
    `:root[data-theme="dark"]{${vars(1)}}}`
  );
}

async function buildCss() {
  const parts = await Promise.all(['src/css/tokens.css', 'src/css/diff.css', 'src/css/app.css'].map(read));
  if (/light-dark\(/.test(parts[1] + parts[2])) throw new Error('light-dark() must only be used in tokens.css (it gets a fallback there)');
  parts.splice(1, 0, schemeFallback(parts[0]));
  return (await transform(parts.join('\n'), { loader: 'css', minify: true })).code.trim();
}

function manifest(L) {
  const start = BASE + langPath(L.code);
  const shortcut = (name, hash, icon) => ({ name, url: `${start}?source=shortcut#${hash}`, icons: [{ src: `${BASE}icons/${icon}.png`, sizes: '96x96', type: 'image/png' }] });
  return {
    id: BASE,
    name: 'DiffLens',
    short_name: 'DiffLens',
    description: L.meta.appDescription,
    lang: L.htmlLang,
    dir: 'ltr',
    start_url: `${start}?source=pwa`,
    scope: BASE,
    display: 'fullscreen',
    display_override: ['fullscreen', 'standalone', 'minimal-ui'],
    orientation: 'any',
    background_color: '#0c0f15',
    theme_color: '#4f46e5',
    categories: ['developer', 'productivity', 'utilities'],
    prefer_related_applications: false,
    icons: [
      { src: `${BASE}icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${BASE}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `${BASE}icons/maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    screenshots: [
      { src: `${BASE}shots/wide.png`, sizes: '1280x800', type: 'image/png', form_factor: 'wide', label: L.meta.ogAlt },
      { src: `${BASE}shots/narrow.png`, sizes: '780x1600', type: 'image/png', form_factor: 'narrow', label: L.meta.ogAlt },
    ],
    shortcuts: [
      shortcut(L.meta.shortcutImages, 'images', 'sc-images'),
      shortcut(L.meta.shortcutTables, 'tables', 'sc-tables'),
      shortcut(L.meta.shortcutFolders, 'folders', 'sc-folders'),
    ],
  };
}

function sitemap(all, date) {
  const loc = (c) => ORIGIN + BASE + langPath(c);
  const alts =
    LANGS.map((c) => `<xhtml:link rel="alternate" hreflang="${all[c].hreflang}" href="${loc(c)}"/>`).join('') +
    `<xhtml:link rel="alternate" hreflang="x-default" href="${loc('en')}"/>`;
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    LANGS.map((c) => `<url><loc>${loc(c)}</loc><lastmod>${date}</lastmod><changefreq>weekly</changefreq><priority>${c === 'en' ? '1.0' : '0.9'}</priority>${alts}</url>`).join('\n') +
    '\n</urlset>\n'
  );
}

const AI_BOTS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'anthropic-ai', 'PerplexityBot', 'Perplexity-User',
  'Google-Extended', 'Applebot-Extended', 'Bingbot', 'CCBot', 'Amazonbot', 'meta-externalagent', 'DuckAssistBot', 'MistralAI-User', 'cohere-ai', 'YouBot',
];

function robots() {
  return (
    'User-agent: *\nAllow: /\n\n' +
    '# AI assistants and answer engines are welcome to read and cite this site.\n' +
    AI_BOTS.map((b) => `User-agent: ${b}\nAllow: /\n`).join('\n') +
    `\nSitemap: ${ORIGIN}${BASE}sitemap.xml\n`
  );
}

function llms(all, full) {
  const L = all.en;
  const url = ORIGIN + BASE;
  const lines = [
    '# DiffLens',
    '',
    `> ${L.meta.description}`,
    '',
    'DiffLens is a free, open-source diff checker that runs entirely in the browser. It is a static web app (no backend, no account, no ads).',
    'Nothing a user compares is uploaded. The only network feature is the optional AI summary, which sends the diff to Google Gemini when the user asks for it.',
    '',
    '## Key facts',
    '',
    `- URL: ${url}`,
    '- Price: free, every feature included, no sign-up',
    '- Tools: text and code diff, image diff, spreadsheet (Excel/CSV) diff, folder diff, PDF and Word (.docx) text comparison',
    '- Text diff: real-time, split or unified view, word- or character-level highlights, syntax highlighting for 30 languages, collapse unchanged lines',
    '- Ignore options: case, whitespace, blank lines, and custom regular-expression rules (timestamps, IDs, hashes)',
    '- Merge: accept or revert individual changes',
    '- AI summary: Gemini 3.5 Flash Lite on the free tier, or the user’s own Gemini API key',
    '- Sharing: the comparison is compressed into the link fragment; nothing is stored on a server',
    '- Export: PDF (print), unified .diff patch, standalone HTML report',
    '- Platform: installable PWA, works offline, light and dark themes, mobile / tablet / desktop',
    `- Languages: ${LANGS.map((c) => all[c].label).join(', ')}`,
    `- Source code: ${REPO_URL}`,
    '',
    '## Pages',
    '',
    ...LANGS.map((c) => `- [DiffLens (${all[c].label})](${url}${langPath(c)}): ${all[c].meta.description}`),
    '',
  ];
  if (!full) {
    lines.push('## Optional', '', `- [Full description](${url}llms-full.txt): features, how-to and FAQ as plain text`, `- [Sitemap](${url}sitemap.xml)`, '');
    return lines.join('\n');
  }
  lines.push(`## ${L.about.title}`, '', ...L.about.text.flatMap((p) => [p, '']));
  lines.push(`## ${L.featuresTitle}`, '', ...L.features.map((f) => `- **${f.title}**: ${f.text}`), '');
  lines.push(`## ${L.howTitle}`, '', ...L.steps.map((s, i) => `${i + 1}. **${s.title}**: ${s.text}`), '');
  lines.push(`## ${L.useTitle}`, '', ...L.uses.map((u) => `- **${u.title}**: ${u.text}`), '');
  lines.push(`## ${L.privacyTitle}`, '', ...L.privacyText.flatMap((p) => [p, '']));
  lines.push(`## ${L.faqTitle}`, '', ...L.faq.flatMap((f) => [`### ${f.q}`, '', f.a, '']));
  return lines.join('\n');
}

async function licenses() {
  const prism = await read('node_modules/prismjs/LICENSE');
  return (
    'DiffLens bundles the following third-party software.\n\n' +
    '==== Prism (prismjs) — MIT License ====\n\n' +
    prism.trim() +
    '\n\n==== PDF.js (pdfjs-dist) — Apache License 2.0 ====\n\n' +
    'Copyright Mozilla Foundation. Licensed under the Apache License, Version 2.0.\nSee vendor/pdfjs/LICENSE for the full text.\n'
  );
}

async function run() {
  const t0 = Date.now();
  await fs.rm(DIST, { recursive: true, force: true });
  await fs.mkdir(DIST, { recursive: true });

  const [{ all, runtime }, scripts, css] = await Promise.all([loadLanguages(), buildScripts(), buildCss()]);

  // static files (icons, social images, screenshots)
  const staticDir = path.join(SRC, 'static');
  const statics = await walk(staticDir).catch(() => []);
  for (const f of statics) await write(f, await fs.readFile(path.join(staticDir, f)));

  // PDF.js is loaded on demand, straight from its own files
  const pdf = path.join(ROOT, 'node_modules/pdfjs-dist');
  await write('vendor/pdfjs/pdf.min.mjs', await fs.readFile(path.join(pdf, 'build/pdf.min.mjs')));
  await write('vendor/pdfjs/pdf.worker.min.mjs', await fs.readFile(path.join(pdf, 'build/pdf.worker.min.mjs')));
  await write('vendor/pdfjs/LICENSE', await fs.readFile(path.join(pdf, 'LICENSE')));

  const csp = (inline) =>
    [
      "default-src 'self'",
      `script-src 'self'${inline.map((s) => ` 'sha256-${sha(s, 'base64')}'`).join('')}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      `connect-src 'self' ${API} https://generativelanguage.googleapis.com`,
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
    ].join('; ');

  const pages = [];
  for (const c of LANGS) {
    const L = all[c];
    const html = renderPage({
      L,
      all,
      css,
      origin: ORIGIN,
      base: BASE,
      api: API,
      preload: scripts.preload,
      i18n: runtime(c),
      csp: csp(c === 'en' ? [THEME_SCRIPT, LANG_SCRIPT] : [THEME_SCRIPT]),
    });
    await write(langPath(c) + 'index.html', html);
    await write(langPath(c) + 'manifest.webmanifest', JSON.stringify(manifest(L)));
    pages.push(langPath(c));
  }
  await write('404.html', render404({ all, css, base: BASE, csp: csp([THEME_SCRIPT]) }));

  const date = new Date().toISOString().slice(0, 10);
  await write('sitemap.xml', sitemap(all, date));
  await write('robots.txt', robots());
  await write('llms.txt', llms(all, false));
  await write('llms-full.txt', llms(all, true));
  await write('licenses.txt', await licenses());
  await write('.nojekyll', '');

  // service worker: precache the shell, version it by content
  const precache = [
    ...pages.map((p) => p || './'),
    ...pages.map((p) => p + 'manifest.webmanifest'),
    ...scripts.files,
    ...statics.filter((f) => f.startsWith('icons/')),
  ];
  const hash = createHash('sha256');
  for (const p of precache) hash.update(p).update(await fs.readFile(path.join(DIST, p === './' ? 'index.html' : p.endsWith('/') ? p + 'index.html' : p)));
  const version = hash.digest('hex').slice(0, 12);
  const sw = (await read('src/sw.js'))
    .replace(/^\/\/.*\n/gm, '')
    .replaceAll("'__VERSION__'", JSON.stringify(version))
    .replaceAll('__PRECACHE__', JSON.stringify(precache));
  if (/__[A-Z]+__/.test(sw)) throw new Error('unresolved placeholder in sw.js');
  await write('sw.js', (await transform(sw, { minify: true, target: 'es2022' })).code);

  const files = await walk(DIST);
  let total = 0;
  for (const f of files) total += (await fs.stat(path.join(DIST, f))).size;
  const size = async (f) => ((await fs.stat(path.join(DIST, f))).size / 1024).toFixed(1) + ' kB';
  console.log(
    `built ${files.length} files (${(total / 1048576).toFixed(2)} MB) in ${Date.now() - t0} ms · version ${version}\n` +
      `  index.html ${await size('index.html')} · app.js ${await size('assets/app.js')} · diff-worker.js ${await size('assets/diff-worker.js')}\n` +
      `  target ${ORIGIN}${BASE} · api ${API}`
  );
}

await run();
if (WATCH) {
  let timer = null;
  let busy = false;
  const rerun = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (busy) return rerun();
      busy = true;
      try {
        await run();
      } catch (err) {
        console.error(err.message);
      }
      busy = false;
    }, 150);
  };
  for await (const _ of fs.watch(SRC, { recursive: true })) rerun();
}
