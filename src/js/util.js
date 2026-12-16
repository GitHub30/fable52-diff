// Shared helpers for the main thread.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let I18N = {};
try {
  I18N = JSON.parse(document.getElementById('i18n').textContent);
} catch {
  I18N = {};
}
export const LANG = document.documentElement.lang || 'en';
export const CFG = (() => {
  try {
    return JSON.parse(document.getElementById('cfg').textContent);
  } catch {
    return {};
  }
})();

const RE_PLURAL = /\{(\w+)\|([^|}]*)\|([^}]*)\}/g;
/**
 * Translate a UI string; {name} placeholders are replaced from vars.
 * {name|one|other} picks a word by the value of name (used by English plurals).
 */
export function t(key, vars) {
  let s = I18N[key];
  if (s === undefined) s = key;
  if (!vars) return s;
  if (s.indexOf('|') >= 0) s = s.replace(RE_PLURAL, (all, k, one, other) => (k in vars ? (String(vars[k]) === '1' ? one : other) : all));
  for (const k in vars) s = s.split('{' + k + '}').join(String(vars[k]));
  return s;
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ESC[c]);
}

export function icon(name, cls = '') {
  return `<svg class="i${cls ? ' ' + cls : ''}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;
}

/** Tiny DOM builder: h('div', {class:'x', onclick: fn}, child, 'text') */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'class') el.className = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export function fmt(n) {
  // Numbers below 1000 look the same in every supported locale, and the
  // first Intl call is slow enough to delay start-up.
  if (Number.isInteger(n) && n > -1000 && n < 1000) return String(n);
  try {
    return Number(n).toLocaleString(LANG);
  } catch {
    return String(n);
  }
}

export function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;
}

export function debounce(fn, ms) {
  let id = 0;
  const d = (...args) => {
    clearTimeout(id);
    id = setTimeout(() => fn(...args), ms);
  };
  d.cancel = () => clearTimeout(id);
  return d;
}

// ------------------------------------------------------------ storage ----

export const store = {
  get(key, def) {
    try {
      const v = localStorage.getItem('dl:' + key);
      return v == null ? def : JSON.parse(v);
    } catch {
      return def;
    }
  },
  set(key, val) {
    try {
      localStorage.setItem('dl:' + key, JSON.stringify(val));
    } catch {
      /* private mode / quota */
    }
  },
  del(key) {
    try {
      localStorage.removeItem('dl:' + key);
    } catch {
      /* ignore */
    }
  },
};

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('difflens', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('blocked'));
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}
function tx(mode, fn) {
  return db().then(
    (d) =>
      new Promise((resolve, reject) => {
        const tr = d.transaction('kv', mode);
        const req = fn(tr.objectStore('kv'));
        tr.oncomplete = () => resolve(req && req.result);
        tr.onerror = tr.onabort = () => reject(tr.error);
      })
  );
}
/** IndexedDB key/value store; every call fails soft (resolves undefined). */
export const idb = {
  get: (k) => tx('readonly', (s) => s.get(k)).catch(() => undefined),
  set: (k, v) => tx('readwrite', (s) => s.put(v, k)).catch(() => undefined),
  del: (k) => tx('readwrite', (s) => s.delete(k)).catch(() => undefined),
  keys: () => tx('readonly', (s) => s.getAllKeys()).catch(() => []),
};

// ------------------------------------------------------------ feedback ----

let toastTimer = 0;
let toastAction = null;
function clearToast() {
  clearTimeout(toastTimer);
  toastAction = null;
  const box = $('#toasts');
  if (box) box.replaceChildren();
}
/** Show a transient message; optional action button (also bound to Ctrl/Cmd+Z when opts.undo is set). */
export function toast(msg, opts = {}) {
  const box = $('#toasts');
  if (!box) return;
  clearToast();
  const el = h('div', { class: 'toast' + (opts.error ? ' err' : '') }, h('span', null, msg));
  if (opts.action) {
    const act = () => {
      clearToast();
      opts.onAction && opts.onAction();
    };
    if (opts.undo) toastAction = act;
    el.append(h('button', { type: 'button', class: 'toast-a', 'aria-keyshortcuts': opts.undo ? 'Control+Z Meta+Z' : null, onclick: act }, opts.action));
  }
  box.append(el);
  toastTimer = setTimeout(clearToast, opts.ms || (opts.action ? 12000 : 3200));
}
const EDITABLE = 'input, textarea, select, [contenteditable]';
/** True when the event comes from a control that has its own use for the key. */
export function inEditable(e) {
  return !!(e.target && e.target.closest && e.target.closest(EDITABLE));
}
document.addEventListener('keydown', (e) => {
  if (!toastAction || !e.key || e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
  if (inEditable(e)) return; // text fields keep their own undo
  e.preventDefault();
  toastAction();
});

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = h('textarea', { class: 'vh', 'aria-hidden': 'true', tabindex: '-1' });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function download(name, data, type = 'text/plain;charset=utf-8') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ------------------------------------------------------------- dialog ----

/**
 * Open the shared modal dialog.
 * @param {{title:string, body:Node|Node[], wide?:boolean, onClose?:Function}} o
 * @returns {HTMLDialogElement}
 */
export function openDialog(o) {
  const dlg = $('#dlg');
  const close = () => dlg.close();
  dlg.className = 'dlg' + (o.wide ? ' wide' : '');
  dlg.replaceChildren(
    h(
      'div',
      { class: 'dlg-h' },
      h('h2', { id: 'dlg-t' }, o.title),
      h('button', { type: 'button', class: 'ib', 'aria-label': t('close'), onclick: close, html: icon('x') })
    ),
    h('div', { class: 'dlg-b' }, o.body)
  );
  dlg.onclose = () => {
    dlg.replaceChildren();
    o.onClose && o.onClose();
  };
  dlg.onclick = (e) => {
    if (e.target === dlg) close(); // backdrop click
  };
  if (!dlg.open) dlg.showModal();
  return dlg;
}

// ----------------------------------------------------------- dropdowns ----

let openDd = null;
function closeDd(focusBtn) {
  if (!openDd) return;
  const { btn, panel } = openDd;
  panel.hidden = true;
  btn.setAttribute('aria-expanded', 'false');
  openDd = null;
  if (focusBtn) btn.focus();
}
/** Keep an opened panel inside the viewport. */
function placeDd(panel) {
  panel.style.translate = '';
  if (getComputedStyle(panel).position !== 'absolute') return; // bottom sheet on small screens
  const r = panel.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  let dx = 0;
  if (r.right > vw - 8) dx = Math.max(vw - 8 - r.right, 8 - r.left);
  else if (r.left < 8) dx = 8 - r.left;
  if (dx) panel.style.translate = Math.round(dx) + 'px 0';
}
/** Wire all [data-dd] disclosure buttons inside root. */
export function initDropdowns(root = document) {
  for (const btn of $$('button[aria-controls][data-dd]', root)) {
    if (btn.dataset.ddOn) continue;
    btn.dataset.ddOn = '1';
    const panel = document.getElementById(btn.getAttribute('aria-controls'));
    if (!panel) continue;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = openDd && openDd.btn === btn;
      closeDd(false);
      if (!wasOpen) {
        panel.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        openDd = { btn, panel };
        placeDd(panel);
      }
    });
    panel.addEventListener('click', (e) => {
      // keyboard users get focus back on the menu button
      if (e.target.closest('[data-close]')) closeDd(true);
    });
    // close when keyboard focus leaves the menu and its button
    const wrap = btn.parentNode;
    wrap.addEventListener('focusout', (e) => {
      if (!openDd || openDd.btn !== btn) return;
      const to = e.relatedTarget;
      if (to && !wrap.contains(to)) closeDd(false);
    });
  }
}
window.addEventListener('resize', () => {
  if (openDd) placeDd(openDd.panel);
});
document.addEventListener('click', (e) => {
  if (openDd && !openDd.panel.contains(e.target)) closeDd(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openDd) {
    e.preventDefault();
    closeDd(true);
  }
});
export { closeDd };

// --------------------------------------------------------------- files ----

const LEGACY = {
  ja: ['shift_jis', 'euc-jp'],
  zh: ['gb18030', 'big5'],
  ko: ['euc-kr'],
  vi: ['windows-1258'],
};

export function looksBinary(u8) {
  const n = Math.min(u8.length, 8192);
  let zeros = 0;
  for (let i = 0; i < n; i++) if (u8[i] === 0) zeros++;
  return zeros > 0;
}

/** Decode bytes as text: BOM, UTF-8, then legacy encodings for the UI language. */
export function decodeText(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.length >= 2) {
    if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8);
    if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(u8);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8);
  } catch {
    /* not UTF-8 */
  }
  const base = LANG.split('-')[0];
  for (const enc of LEGACY[base] || []) {
    try {
      return new TextDecoder(enc, { fatal: true }).decode(u8);
    } catch {
      /* try next */
    }
  }
  return new TextDecoder('windows-1252').decode(u8);
}

export function normalizeNewlines(s) {
  return s.indexOf('\r') < 0 ? s : s.replace(/\r\n?/g, '\n');
}

const EXT_LANG = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx', ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'tsx',
  json: 'json', jsonc: 'json', webmanifest: 'json', map: 'json', html: 'markup', htm: 'markup', xml: 'markup', svg: 'markup', vue: 'markup',
  xhtml: 'markup', css: 'css', scss: 'scss', yml: 'yaml', yaml: 'yaml', md: 'markdown', markdown: 'markdown', py: 'python',
  java: 'java', c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hpp: 'cpp', cs: 'csharp', go: 'go', rs: 'rust', php: 'php',
  rb: 'ruby', swift: 'swift', kt: 'kotlin', kts: 'kotlin', sql: 'sql', sh: 'bash', bash: 'bash', zsh: 'bash', ps1: 'powershell',
  toml: 'toml', ini: 'ini', cfg: 'ini', conf: 'ini', dockerfile: 'docker', diff: 'diff', patch: 'diff', lua: 'lua', dart: 'dart',
};

export function langFromName(name) {
  if (!name) return null;
  const lower = name.toLowerCase();
  if (lower === 'dockerfile' || lower.endsWith('/dockerfile')) return 'docker';
  const m = /\.([a-z0-9]+)$/.exec(lower);
  return (m && EXT_LANG[m[1]]) || null;
}

/** Cheap content sniffing used by the "Auto" syntax mode. */
export function guessLang(text) {
  const s = text.slice(0, 4000);
  if (!s.trim()) return null;
  if (/^\s*[{[]/.test(s) && /"\s*:/.test(s)) return 'json';
  if (/^\s*<(?:!doctype|\?xml|html|svg|[a-z][\w-]*[\s>])/i.test(s)) return 'markup';
  if (/^(?:diff --git|--- |\+\+\+ |@@ )/m.test(s)) return 'diff';
  if (/^#!.*\b(?:ba|z)?sh\b/.test(s)) return 'bash';
  if (/^\s*(?:def|class)\s+\w+[^;{]*:\s*$/m.test(s) || /^\s*(?:from\s+[\w.]+\s+)?import\s+[\w., *]+$/m.test(s)) return 'python';
  if (/^\s*(?:package\s+\w+\s*$|func\s+\w+\()/m.test(s)) return 'go';
  if (/^\s*(?:select|insert\s+into|update|create\s+table|alter\s+table|delete\s+from)\b/im.test(s)) return 'sql';
  if (/^\s*(?:import|export|const|let|var|function|class|async)\b/m.test(s) || /=>\s*[{(]/.test(s)) return 'javascript';
  if (/^\s*(?:[.#@]?[\w-]+[^{}\n]*)\{[^}]*:[^}]*;?\s*\}/m.test(s) || /^\s*[\w-]+\s*:\s*[^;{}]+;\s*$/m.test(s)) return 'css';
  if (/^#{1,6}\s+\S/m.test(s) || /^\s*[-*]\s+\S/m.test(s)) return 'markdown';
  if (/^[\w.-]+:\s*(?:\S.*)?$/m.test(s) && !/[;{}]/.test(s)) return 'yaml';
  return null;
}
