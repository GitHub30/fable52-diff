// Static page template. Every language gets its own pre-rendered document.

export const LANGS = ['en', 'ja', 'zh', 'ko', 'vi'];
export const THEME_LIGHT = '#f5f6fa';
export const THEME_DARK = '#0c0f15';
export const REPO_URL = 'https://github.com/GitHub30/fable52-diff';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
/** JSON that is safe inside a <script> element. */
export const jsonForScript = (v) =>
  JSON.stringify(v)
    .replace(/</g, '\\u003c')
    .replace(/[\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));

// ------------------------------------------------------------- icons ----

const P = (d) => `<path d="${d}"/>`;
export const ICONS = {
  bolt: P('M13 2 4 14h7l-1 8 9-12h-7z'),
  split: '<rect x="3" y="4" width="18" height="16" rx="2"/>' + P('M12 4v16'),
  unified: '<rect x="3" y="4" width="18" height="16" rx="2"/>' + P('M7 9h10M7 12h10M7 15h6'),
  text: P('M4 6h16M4 12h16M4 18h10'),
  code: P('m8 7-5 5 5 5M16 7l5 5-5 5'),
  filter: P('M3 5h18l-7 8v6l-4-2v-4z'),
  merge: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="12" r="2"/>' + P('M6 7v10M6 8c0 3 4 4 10 4'),
  sparkles: P('M10 3l1.8 4.7 4.7 1.8-4.7 1.8L10 16l-1.8-4.7-4.7-1.8 4.7-1.8zM18 14l.9 2.1 2.1.9-2.1.9L18 20l-.9-2.1-2.1-.9 2.1-.9z'),
  link: P('M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'),
  download: P('M12 3v12m-5-5 5 5 5-5M4 20h16'),
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/>' + P('m4 18 5-5 4 4 3-3 4 4'),
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/>' + P('M3 10h18M3 15h18M9 4v16M15 4v16'),
  folder: P('M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'),
  file: P('M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5'),
  shield: P('M12 3 4 6v6c0 4.5 3.2 8 8 9 4.8-1 8-4.5 8-9V6zM9 12l2 2 4-4'),
  sun: '<circle cx="12" cy="12" r="4"/>' + P('M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'),
  moon: P('M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z'),
  chev: P('m6 9 6 6 6-6'),
  wand: P('m4 20 11-11M14 3l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1zM19 13l.7 1.5 1.5.7-1.5.7-.7 1.5-.7-1.5-1.5-.7 1.5-.7z'),
  swap: P('M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7'),
  share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/>' + P('m8.2 10.9 7.6-3.8M8.2 13.1l7.6 3.8'),
  bookmark: P('M6 4h12v17l-6-4-6 4z'),
  fs: P('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'),
  'fs-exit': P('M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5'),
  paste: '<rect x="5" y="5" width="14" height="16" rx="2"/>' + P('M9 5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1M9 12h6M9 16h4'),
  copy: '<rect x="9" y="9" width="11" height="12" rx="2"/>' + P('M5 15V5a2 2 0 0 1 2-2h8'),
  trash: P('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'),
  up: P('m6 15 6-6 6 6'),
  down: P('m6 9 6 6 6-6'),
  left: P('M19 12H5m6-6-6 6 6 6'),
  right: P('M5 12h14m-6-6 6 6-6 6'),
  x: P('M6 6l12 12M18 6 6 18'),
  check: P('m5 12 5 5 9-10'),
  key: '<circle cx="8" cy="15" r="4"/>' + P('m11 12 9-9M17 6l3 3M14 9l2 2'),
  undo: P('M4 9h10a5 5 0 0 1 0 10H8M4 9l4-4M4 9l4 4'),
  install: P('M12 3v10m-4-4 4 4 4-4M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3'),
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  fold: P('M12 3v6m-3-3 3 3 3-3M12 21v-6m-3 3 3-3 3 3M4 12h16'),
};

function star(cx, cy, r, rot = -90) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = ((rot + i * 36) * Math.PI) / 180;
    const rr = i % 2 ? r * 0.382 : r;
    pts.push(`${+(cx + rr * Math.cos(a)).toFixed(2)},${+(cy + rr * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}
const bar = (y, broken) => (broken ? `M-2.2 ${y}h1.9M.3 ${y}h1.9` : `M-2.2 ${y}h4.4`);
const trigram = (x, y, rot, pattern) =>
  `<path transform="translate(${x} ${y}) rotate(${rot})" d="${[-1.4, 0, 1.4].map((yy, i) => bar(yy, pattern[i])).join('')}"/>`;

/** Flag artwork on a 30x20 canvas. */
export const FLAGS = {
  en:
    '<path fill="#b22234" d="M0 0h30v20H0z"/><path stroke="#fff" stroke-width="1.54" d="M0 2.31h30M0 5.38h30M0 8.46h30M0 11.54h30M0 14.62h30M0 17.69h30"/>' +
    '<path fill="#3c3b6e" d="M0 0h13v10.77H0z"/><path fill="#fff" d="M2 2h1v1H2zM6 2h1v1H6zM10 2h1v1h-1zM4 4.9h1v1H4zM8 4.9h1v1H8zM2 7.8h1v1H2zM6 7.8h1v1H6zM10 7.8h1v1h-1z"/>',
  ja: '<path fill="#fff" d="M0 0h30v20H0z"/><circle cx="15" cy="10" r="6" fill="#bc002d"/>',
  zh:
    '<path fill="#de2910" d="M0 0h30v20H0z"/><g fill="#ffde00">' +
    `<polygon points="${star(5.5, 5.5, 3.2)}"/><polygon points="${star(10.5, 2.2, 1)}"/><polygon points="${star(12.6, 4.3, 1)}"/>` +
    `<polygon points="${star(12.6, 7.3, 1)}"/><polygon points="${star(10.5, 9.4, 1)}"/></g>`,
  ko:
    '<path fill="#fff" d="M0 0h30v20H0z"/><g transform="rotate(33.69 15 10)"><path fill="#cd2e3a" d="M10 10a5 5 0 0 1 10 0z"/>' +
    '<path fill="#0047a0" d="M10 10a5 5 0 0 0 10 0z"/><circle cx="12.5" cy="10" r="2.5" fill="#cd2e3a"/><circle cx="17.5" cy="10" r="2.5" fill="#0047a0"/></g>' +
    '<g stroke="#000" stroke-width=".9" fill="none">' +
    trigram(6.7, 4.5, -56.31, [0, 0, 0]) +
    trigram(23.3, 15.5, -56.31, [1, 1, 1]) +
    trigram(23.3, 4.5, 56.31, [1, 0, 1]) +
    trigram(6.7, 15.5, 56.31, [0, 1, 0]) +
    '</g>',
  vi: `<path fill="#da251d" d="M0 0h30v20H0z"/><polygon fill="#ff0" points="${star(15, 10, 6)}"/>`,
};

export const LOGO_INNER =
  '<defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f46e5"/><stop offset="1" stop-color="#9333ea"/></linearGradient></defs>' +
  '<rect width="32" height="32" rx="8" fill="url(#lg)"/>' +
  '<g fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"><circle cx="14" cy="14" r="7.2"/><path d="m19.5 19.5 5.5 5.5M11 11.8h6M11 16.2h3.5"/></g>';
export const logoSvg = (size = 32, cls = '') =>
  `<svg${cls ? ` class="${cls}"` : ''} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true">${LOGO_INNER}</svg>`;

const ic = (name, cls = '') => {
  if (!ICONS[name]) throw new Error('unknown icon ' + name);
  return `<svg class="i${cls ? ' ' + cls : ''}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;
};
const flag = (code) => `<svg class="flag" aria-hidden="true" focusable="false"><use href="#f-${code}"/></svg>`;

function sprite() {
  const syms = Object.entries(ICONS)
    .map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24">${v}</symbol>`)
    .join('');
  const flags = Object.entries(FLAGS)
    .map(([k, v]) => `<symbol id="f-${k}" viewBox="0 0 30 20">${v}</symbol>`)
    .join('');
  return `<svg class="sprite" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">${syms}${flags}</svg>`;
}

// --------------------------------------------------------- head scripts ----

// Applies the saved theme before first paint, then renders the below-the-fold
// sections one per frame so the first layout only has to handle the tool itself.
export const THEME_SCRIPT =
  "(function(){var d=document,e=d.documentElement;" +
  "try{var t=JSON.parse(localStorage.getItem('dl:theme'));if(t==='dark'||t==='light')e.dataset.theme=t}catch(x){}" +
  "e.classList.add('js');" +
  "d.addEventListener('DOMContentLoaded',function(){var s=d.querySelectorAll('.content>section,.cards>li,.faq>details,.ft'),i=0," +
  "r=window.requestAnimationFrame||function(f){setTimeout(f,16)};" +
  "(function n(){if(i<s.length){s[i++].classList.add('on');r(n)}else{var h=location.hash.slice(1),g=h&&d.getElementById(h);" +
  "if(g&&g.closest('.content'))g.scrollIntoView()}})()})})();";

// Root page only: send first-time visitors to their browser language.
export const LANG_SCRIPT =
  '(function(){try{if(/[?&]hl=/.test(location.search))return;' +
  `var L=${JSON.stringify(LANGS)},c=null,p=null;` +
  "try{p=JSON.parse(localStorage.getItem('dl:lang'))}catch(e){}" +
  'if(L.indexOf(p)>=0)c=p;else{var n=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||""];' +
  'for(var i=0;i<n.length&&!c;i++){var f=String(n[i]).toLowerCase(),b=f.split("-")[0];if(b==="zh"&&/^zh-(tw|hk|mo|hant)/.test(f))continue;if(L.indexOf(b)>=0)c=b}}' +
  'if(c&&c!=="en")location.replace("./"+c+"/"+location.search+location.hash)}catch(e){}})();';

const SYNTAX = [
  ['markup', 'HTML / XML'],
  ['css', 'CSS'],
  ['scss', 'SCSS'],
  ['javascript', 'JavaScript'],
  ['typescript', 'TypeScript'],
  ['jsx', 'JSX'],
  ['tsx', 'TSX'],
  ['json', 'JSON'],
  ['yaml', 'YAML'],
  ['toml', 'TOML'],
  ['ini', 'INI'],
  ['markdown', 'Markdown'],
  ['python', 'Python'],
  ['java', 'Java'],
  ['kotlin', 'Kotlin'],
  ['swift', 'Swift'],
  ['c', 'C'],
  ['cpp', 'C++'],
  ['csharp', 'C#'],
  ['go', 'Go'],
  ['rust', 'Rust'],
  ['php', 'PHP'],
  ['ruby', 'Ruby'],
  ['dart', 'Dart'],
  ['lua', 'Lua'],
  ['sql', 'SQL'],
  ['bash', 'Bash'],
  ['powershell', 'PowerShell'],
  ['docker', 'Dockerfile'],
  ['diff', 'Diff'],
];

/** Path of a language's page relative to the site root ('' or 'ja/'). */
export const langPath = (code) => (code === 'en' ? '' : code + '/');

/**
 * @param {object} o
 * @param {object} o.L       language dictionary
 * @param {object} o.all     all dictionaries by code
 * @param {string} o.css     minified stylesheet
 * @param {string} o.origin  https://host
 * @param {string} o.base    /path/ of the site root
 * @param {string} o.api     AI proxy origin
 * @param {string[]} o.preload module URLs relative to the site root
 * @param {object} o.i18n    runtime strings
 * @param {string} o.csp     Content-Security-Policy value
 */
export function renderPage(o) {
  const { L, all, css, origin, base, api, preload, i18n, csp } = o;
  const s = L.s;
  const T = (k) => {
    if (s[k] === undefined) throw new Error(`missing string ${k} (${L.code})`);
    return esc(s[k]);
  };
  const root = L.code === 'en' ? './' : '../';
  const abs = (p) => origin + base + p;
  const url = abs(langPath(L.code));
  const ogImage = abs(`og/${L.code}.jpg`);
  const noSpace = L.code === 'ja' || L.code === 'zh';

  const alternates =
    LANGS.map((c) => `<link rel="alternate" hreflang="${all[c].hreflang}" href="${abs(langPath(c))}">`).join('') +
    `<link rel="alternate" hreflang="x-default" href="${abs('')}">`;

  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': abs('') + '#website',
        url: abs(''),
        name: 'DiffLens',
        description: all.en.meta.description,
        inLanguage: LANGS.map((c) => all[c].hreflang),
      },
      {
        '@type': 'WebApplication',
        '@id': url + '#app',
        name: 'DiffLens',
        url,
        description: L.meta.description,
        inLanguage: L.hreflang,
        applicationCategory: 'DeveloperApplication',
        applicationSubCategory: 'Diff checker',
        operatingSystem: 'Any',
        browserRequirements: 'Requires JavaScript. Works in current versions of Chrome, Edge, Firefox and Safari.',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        featureList: L.features.map((f) => f.title),
        image: ogImage,
        screenshot: abs('shots/wide.png'),
        isPartOf: { '@id': abs('') + '#website' },
      },
      {
        '@type': 'FAQPage',
        '@id': url + '#faq',
        inLanguage: L.hreflang,
        mainEntity: L.faq.map((f) => ({
          '@type': 'Question',
          name: f.q,
          acceptedAnswer: { '@type': 'Answer', text: f.a },
        })),
      },
      {
        '@type': 'HowTo',
        '@id': url + '#howto',
        inLanguage: L.hreflang,
        name: L.howTitle,
        description: L.howLead,
        totalTime: 'PT1M',
        tool: { '@type': 'HowToTool', name: 'DiffLens' },
        step: L.steps.map((st, i) => ({
          '@type': 'HowToStep',
          position: i + 1,
          name: st.title,
          text: st.text,
          url: url + '#how',
        })),
      },
    ],
  };

  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">',
    `<meta http-equiv="Content-Security-Policy" content="${esc(csp)}">`,
    `<title>${esc(L.meta.title)}</title>`,
    `<meta name="description" content="${esc(L.meta.description)}">`,
    `<link rel="canonical" href="${url}">`,
    alternates,
    '<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">',
    '<meta name="color-scheme" content="light dark">',
    `<meta name="theme-color" content="${THEME_LIGHT}" media="(prefers-color-scheme: light)">`,
    `<meta name="theme-color" content="${THEME_DARK}" media="(prefers-color-scheme: dark)">`,
    '<meta name="referrer" content="strict-origin-when-cross-origin">',
    '<meta name="application-name" content="DiffLens">',
    '<meta name="mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-title" content="DiffLens">',
    '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
    '<meta name="format-detection" content="telephone=no">',
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="DiffLens">',
    `<meta property="og:title" content="${esc(L.meta.ogTitle)}">`,
    `<meta property="og:description" content="${esc(L.meta.ogDescription)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${ogImage}">`,
    '<meta property="og:image:type" content="image/jpeg">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    `<meta property="og:image:alt" content="${esc(L.meta.ogAlt)}">`,
    `<meta property="og:locale" content="${L.ogLocale}">`,
    LANGS.filter((c) => c !== L.code)
      .map((c) => `<meta property="og:locale:alternate" content="${all[c].ogLocale}">`)
      .join(''),
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${esc(L.meta.ogTitle)}">`,
    `<meta name="twitter:description" content="${esc(L.meta.ogDescription)}">`,
    `<meta name="twitter:image" content="${ogImage}">`,
    `<meta name="twitter:image:alt" content="${esc(L.meta.ogAlt)}">`,
    `<link rel="icon" href="${root}icons/favicon.svg" type="image/svg+xml">`,
    `<link rel="icon" href="${root}icons/favicon-48.png" sizes="48x48" type="image/png">`,
    `<link rel="apple-touch-icon" href="${root}icons/apple-touch-icon.png">`,
    '<link rel="manifest" href="manifest.webmanifest">',
    `<script>${THEME_SCRIPT}</script>`,
    L.code === 'en' ? `<script>${LANG_SCRIPT}</script>` : '',
    `<style>${css}</style>`,
    preload.map((p) => `<link rel="modulepreload" href="${root}${p}">`).join(''),
    `<script type="application/ld+json">${jsonForScript(ld)}</script>`,
  ].join('');

  const langMenu = LANGS.map((c) => {
    const cur = c === L.code;
    const href = cur ? './' : root + langPath(c);
    return (
      `<li><a href="${href || './'}" hreflang="${all[c].hreflang}" lang="${all[c].htmlLang}" data-lang="${c}"${cur ? ' aria-current="true"' : ''}>` +
      `${flag(c)}<span>${esc(all[c].label)}</span></a></li>`
    );
  }).join('');

  const tab = (name, icon, label, cur) =>
    `<a class="tab" href="#${name}" data-tool="${name}"${cur ? ' aria-current="page"' : ''}>${ic(icon)}<span>${label}</span></a>`;

  const header =
    `<header class="wrap hd"><a class="brand" href="./" aria-label="DiffLens">${logoSvg(30, 'logo')}<span>Diff<b>Lens</b></span></a>` +
    `<nav class="tabs" aria-label="${T('p.tools')}">` +
    tab('text', 'text', T('p.text'), true) +
    tab('images', 'image', T('p.images')) +
    tab('tables', 'table', T('p.tables')) +
    tab('folders', 'folder', T('p.folders')) +
    '</nav><div class="hd-r">' +
    `<button type="button" class="ib" id="btn-install" hidden aria-label="${T('p.install')}" title="${T('p.install')}">${ic('install')}</button>` +
    `<button type="button" class="ib" id="btn-fs" aria-pressed="false" aria-label="${T('p.fs')}" title="${T('p.fs')}">${ic('fs', 'fs-on')}${ic('fs-exit', 'fs-off')}</button>` +
    `<div class="dd dd-r"><button type="button" class="ib" data-dd aria-controls="lang-menu" aria-expanded="false" aria-label="${T('p.lang')}: ${esc(L.label)}">` +
    `${flag(L.code)}<span class="lang-n">${esc(L.label)}</span>${ic('chev')}</button>` +
    `<ul id="lang-menu" class="dd-p" hidden>${langMenu}</ul></div>` +
    `<button type="button" class="ib" id="btn-theme" aria-pressed="false" aria-label="${T('p.theme')}" title="${T('p.theme')}">${ic('sun', 'th-light')}${ic('moon', 'th-dark')}</button>` +
    '</div></header>';

  const segBtn = (attr, val, icon, label) =>
    `<button type="button" data-${attr}="${val}" aria-pressed="false">${icon ? ic(icon) : ''}<span>${label}</span></button>`;
  const btn = (id, icon, label, cls = '', lbl = 'lbl') =>
    `<button type="button" class="btn${cls}" id="${id}" aria-label="${label}" title="${label}"><span>${ic(icon)}</span><span class="${lbl}">${label}</span></button>`;
  const mi = (attr, val, label, icon) => `<li><button type="button" class="mi" data-${attr}="${val}" data-close>${icon ? ic(icon) : ''}<span>${label}</span></button></li>`;

  const synOptions =
    `<option value="auto">${T('syn.auto')}</option><option value="none">${T('p.plain')}</option>` +
    SYNTAX.map(([v, n]) => `<option value="${v}">${esc(n)}</option>`).join('');

  const ignorePanel =
    '<div id="dd-ign" class="dd-p" hidden>' +
    `<label class="fld"><input type="checkbox" id="opt-ic"><span>${T('p.ic')}</span></label>` +
    `<label class="fld"><input type="checkbox" id="opt-blank"><span>${T('p.blank')}</span></label>` +
    `<label class="fld-col"><span>${T('p.ws')}</span><select id="opt-ws">` +
    ['none', 'trim', 'amount', 'all'].map((v) => `<option value="${v}">${T('p.ws.' + v)}</option>`).join('') +
    '</select></label><div class="dd-sep"></div>' +
    `<p class="dd-t" id="rules-t">${T('p.rules')}</p><ul id="rules" class="rules" aria-labelledby="rules-t"></ul>` +
    `<div class="fld-col"><div class="row"><input class="in" id="rule-in" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" ` +
    `aria-label="${T('p.ruleIn')}" aria-describedby="rule-err" placeholder="${T('p.rulePh')}">` +
    `<button type="button" class="btn" id="rule-add">${T('p.ruleAdd')}</button></div></div>` +
    `<p id="rule-err" class="err" role="alert" hidden>${T('p.ruleErr')}</p>` +
    `<p class="dd-t">${T('p.presets')}</p><div class="chips">` +
    ['ts', 'uuid', 'num', 'hex', 'slc', 'hash'].map((v) => `<button type="button" class="chip" data-preset="${v}">${T('p.pre.' + v)}</button>`).join('') +
    '</div></div>';

  const toolsPanel =
    `<div id="dd-tools" class="dd-p" hidden><p class="dd-t">${T('p.toolsNote')}</p><ul>` +
    ['lower', 'upper', 'sort', 'trim', 'noblank', 'dedupe', 'join', 'nfc', 'json'].map((v) => mi('tool', v, T('p.t.' + v))).join('') +
    '</ul></div>';

  const exportPanel =
    '<ul id="dd-exp" class="dd-p" hidden>' +
    mi('export', 'pdf', T('p.e.pdf'), 'file') +
    mi('export', 'patch', T('p.e.patch'), 'download') +
    mi('export', 'html', T('p.e.html'), 'code') +
    mi('export', 'copy', T('p.e.copy'), 'copy') +
    '</ul>';

  const ddBtn = (panel, icon, label, extra = '', cls = '') =>
    `<button type="button" class="btn${cls}" data-dd aria-controls="${panel}" aria-expanded="false" aria-label="${label}" title="${label}">` +
    `<span>${ic(icon)}</span><span class="lbl">${label}</span>${extra}${ic('chev')}</button>`;

  const toolbar =
    `<div class="bar" role="group" aria-label="${T('p.options')}">` +
    `<div class="seg" role="group" aria-label="${T('p.view')}">${segBtn('view', 'split', 'split', T('p.split'))}${segBtn('view', 'unified', 'unified', T('p.unified'))}</div>` +
    `<div class="seg" role="group" aria-label="${T('p.prec')}">${segBtn('prec', 'word', '', T('p.word'))}${segBtn('prec', 'char', '', T('p.char'))}</div>` +
    `<label class="sel"><span class="vh">${T('p.syntax')}</span><select id="opt-syn">${synOptions}</select></label>` +
    `<label class="tog"><input type="checkbox" id="opt-wrap"><span>${T('p.wrap')}</span></label>` +
    `<label class="tog"><input type="checkbox" id="opt-fold"><span>${T('p.fold')}</span></label>` +
    `<div class="dd">${ddBtn('dd-ign', 'filter', T('p.ignore'), '<span class="badge" id="ign-badge" hidden></span>')}${ignorePanel}</div>` +
    `<div class="dd">${ddBtn('dd-tools', 'wand', T('p.ttools'))}${toolsPanel}</div>` +
    '<div class="acts">' +
    btn('btn-swap', 'swap', T('p.swap'), '', 'lbl2') +
    btn('btn-clear', 'trash', T('p.clearAll'), '', 'lbl2') +
    btn('btn-saved', 'bookmark', T('p.saved'), '', 'lbl2') +
    `<div class="dd dd-r">${ddBtn('dd-exp', 'download', T('p.export'))}${exportPanel}</div>` +
    btn('btn-share', 'share', T('p.share')) +
    btn('btn-ai', 'sparkles', T('p.ai'), ' ai') +
    '</div></div>';

  const editor = (side, title, ph) => {
    const act = (a, icon, label) => `<button type="button" class="ib" data-act="${a}" aria-label="${label} (${title})" title="${label}">${ic(icon)}</button>`;
    return (
      `<div class="ed" data-side="${side}"><div class="ed-h"><label class="ed-t" for="ta-${side}"><span class="dot"></span>${title}</label>` +
      `<span class="ed-fn" id="fn-${side}"></span><span class="grow"></span>` +
      act('open', 'file', T('p.open')) +
      act('paste', 'paste', T('p.paste')) +
      act('copy', 'copy', T('p.copy')) +
      act('clear', 'trash', T('p.clear')) +
      `<input type="file" hidden tabindex="-1" aria-label="${T('p.open')} (${title})"></div>` +
      `<textarea id="ta-${side}" wrap="off" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" placeholder="${ph}"></textarea>` +
      `<div class="ed-f" id="cnt-${side}">${esc(s.count.replace('{l}', '0').replace('{c}', '0'))}</div></div>`
    );
  };

  const textTool =
    '<section id="tool-text" class="tool" aria-labelledby="h1">' +
    toolbar +
    `<div class="eds">${editor('a', T('p.original'), T('p.phA'))}${editor('b', T('p.changed'), T('p.phB'))}</div>` +
    `<div class="dbar" id="dbar"><h2 id="res-t">${T('p.diffs')}</h2>` +
    '<span class="stats" id="stats" hidden><span class="pill d" id="st-del"></span><span class="pill a" id="st-add"></span></span>' +
    `<span class="spin" id="busy" role="img" aria-label="${T('p.busy')}" hidden></span><span class="grow"></span>` +
    `<button type="button" class="ib" id="btn-prev" disabled aria-label="${T('p.prev')}" title="${T('p.prev')} (Alt+↑)" aria-keyshortcuts="Alt+ArrowUp">${ic('up')}</button>` +
    '<span class="pos" id="st-pos">0</span>' +
    `<button type="button" class="ib" id="btn-next" disabled aria-label="${T('p.next')}" title="${T('p.next')} (Alt+↓)" aria-keyshortcuts="Alt+ArrowDown">${ic('down')}</button>` +
    '</div>' +
    '<section id="ai" class="ai" aria-labelledby="ai-t" hidden></section>' +
    '<div class="out"><p class="print-only" id="print-meta"></p>' +
    `<p class="same" id="same" hidden>${ic('check')}<span>${T('p.same')}</span></p>` +
    `<div class="empty" id="empty"><div><strong>${T('p.emptyT')}</strong><p>${T('p.empty')}</p></div>` +
    `<button type="button" class="btn pri" id="btn-sample">${T('p.sample')}</button></div>` +
    `<div class="diff" id="diff" role="region" aria-label="${T('p.result')}" hidden><div class="d-body"></div><div class="hs" hidden><div></div></div></div>` +
    '</div></section>';

  const otherTool = (name, label) => `<section id="tool-${name}" class="tool" aria-label="${label}" hidden></section>`;

  const content =
    '<div class="content">' +
    `<section id="about" aria-labelledby="about-t"><h2 id="about-t">${esc(L.about.title)}</h2>${L.about.text.map((p) => `<p class="lead">${esc(p)}</p>`).join('')}</section>` +
    `<section id="features" aria-labelledby="features-t"><h2 id="features-t">${esc(L.featuresTitle)}</h2><p>${esc(L.featuresLead)}</p><ul class="cards">` +
    L.features.map((f) => `<li class="card">${ic(f.icon)}<h3>${esc(f.title)}</h3><p>${esc(f.text)}</p></li>`).join('') +
    '</ul></section>' +
    `<section id="how" aria-labelledby="how-t"><h2 id="how-t">${esc(L.howTitle)}</h2><p>${esc(L.howLead)}</p><ol class="steps">` +
    L.steps.map((st) => `<li><h3>${esc(st.title)}</h3><p>${esc(st.text)}</p></li>`).join('') +
    '</ol></section>' +
    `<section id="uses" aria-labelledby="uses-t"><h2 id="uses-t">${esc(L.useTitle)}</h2><ul class="cards">` +
    L.uses.map((u) => `<li class="card"><h3>${esc(u.title)}</h3><p>${esc(u.text)}</p></li>`).join('') +
    '</ul></section>' +
    `<section id="privacy" aria-labelledby="privacy-t"><h2 id="privacy-t">${esc(L.privacyTitle)}</h2>${L.privacyText.map((p) => `<p class="lead">${esc(p)}</p>`).join('')}</section>` +
    `<section id="faq" aria-labelledby="faq-t"><h2 id="faq-t">${esc(L.faqTitle)}</h2><div class="faq">` +
    L.faq.map((f) => `<details><summary><h3>${esc(f.q)}</h3></summary><p>${esc(f.a)}</p></details>`).join('') +
    '</div></section></div>';

  const footer =
    `<footer class="ft"><div class="wrap ft-in"><p><strong>DiffLens</strong> — ${T('p.ftTag')}</p>` +
    `<nav aria-label="${T('p.langs')}"><ul>` +
    LANGS.map((c) => {
      const cur = c === L.code;
      return `<li><a href="${cur ? './' : root + langPath(c) || './'}" hreflang="${all[c].hreflang}" lang="${all[c].htmlLang}" data-lang="${c}"${cur ? ' aria-current="true"' : ''}>${esc(all[c].label)}</a></li>`;
    }).join('') +
    `<li><a href="${REPO_URL}" rel="noopener">${T('p.source')}</a></li>` +
    '</ul></nav></div></footer>';

  const cfg = { api, root, sw: true, themeLight: THEME_LIGHT, themeDark: THEME_DARK };

  return (
    `<!doctype html><html lang="${L.htmlLang}" dir="ltr"><head>${head}</head><body>` +
    `<a class="skip" href="#app">${T('p.skip')}</a>${sprite()}<noscript><p class="nojs">${T('p.nojs')}</p></noscript>${header}` +
    '<main id="app" class="wrap" tabindex="-1">' +
    `<div class="hero"><h1 id="h1">${T('p.h1a')}${noSpace ? '' : ' '}<em>${T('p.h1b')}</em></h1><p>${T('p.sub')}</p></div>` +
    textTool +
    otherTool('images', T('p.images')) +
    otherTool('tables', T('p.tables')) +
    otherTool('folders', T('p.folders')) +
    content +
    '</main>' +
    footer +
    '<dialog id="dlg" class="dlg" aria-labelledby="dlg-t"></dialog>' +
    '<div id="toasts" role="status" aria-live="polite"></div><div id="live" class="vh" aria-live="polite"></div>' +
    `<script type="application/json" id="i18n">${jsonForScript(i18n)}</script>` +
    `<script type="application/json" id="cfg">${jsonForScript(cfg)}</script>` +
    `<script type="module" src="${root}assets/app.js"></script>` +
    '</body></html>'
  );
}

/** Minimal 404 document (GitHub Pages serves it for unknown paths). */
export function render404({ all, css, base, csp }) {
  const L = all.en;
  const links = LANGS.map((c) => `<li><a class="btn" href="${base}${langPath(c)}" hreflang="${all[c].hreflang}" lang="${all[c].htmlLang}">${esc(all[c].label)}</a></li>`).join('');
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta http-equiv="Content-Security-Policy" content="${esc(csp)}"><title>${esc(L.meta.notFoundTitle)} – DiffLens</title><meta name="robots" content="noindex">` +
    `<link rel="icon" href="${base}icons/favicon.svg" type="image/svg+xml"><script>${THEME_SCRIPT}</script><style>${css}</style></head>` +
    `<body><main class="wrap"><div class="empty nf"><a class="brand" href="${base}">${logoSvg(30, 'logo')}<span>Diff<b>Lens</b></span></a>` +
    `<div><h1>${esc(L.meta.notFoundTitle)}</h1><p>${esc(L.meta.notFoundText)}</p></div><ul class="row">${links}</ul></div></main></body></html>`
  );
}
