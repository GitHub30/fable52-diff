// Text compare tool: editors, options, worker round-trips, navigation, merge.
import {
  $,
  $$,
  t,
  h,
  icon,
  fmt,
  store,
  idb,
  toast,
  copyText,
  debounce,
  inEditable,
  initDropdowns,
  decodeText,
  looksBinary,
  normalizeNewlines,
  langFromName,
  guessLang,
} from './util.js';
import { splitLines } from './diff-core.js';
import { DiffView } from './render.js';

const DEFAULTS = { view: '', prec: 'word', wrap: true, fold: true, syn: 'auto', ic: false, ws: 'none', blank: false, rules: [] };
const WS_MODES = ['none', 'trim', 'amount', 'all'];
const MAX_RULES = 20;

export const S = {
  a: '',
  b: '',
  nameA: '',
  nameB: '',
  opts: { ...DEFAULTS },
  model: null,
  cur: -1,
  expanded: new Set(),
  autoLang: null,
};

const el = {};
let view;
let worker = null;
let busy = false;
let queued = null;
let inflight = null;
let seq = 0;
let lastSent = 0;
let watchdog = 0;
let schedTimer = 0;
let busyTimer = 0;
const undoStack = [];
const listeners = new Set();

/** Subscribe to "diff rendered" events (used by lazy modules). */
export function onDiff(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ------------------------------------------------------------ options ----

export function sanitizeOpts(o) {
  const out = { ...DEFAULTS };
  if (!o || typeof o !== 'object') return out;
  if (o.view === 'split' || o.view === 'unified') out.view = o.view;
  if (o.prec === 'char' || o.prec === 'word') out.prec = o.prec;
  if (typeof o.wrap === 'boolean') out.wrap = o.wrap;
  if (typeof o.fold === 'boolean') out.fold = o.fold;
  if (typeof o.syn === 'string' && /^[a-z]{1,20}$/.test(o.syn)) out.syn = o.syn;
  if (typeof o.ic === 'boolean') out.ic = o.ic;
  if (WS_MODES.includes(o.ws)) out.ws = o.ws;
  if (typeof o.blank === 'boolean') out.blank = o.blank;
  if (Array.isArray(o.rules)) {
    out.rules = o.rules
      .filter((r) => r && typeof r.src === 'string' && r.src.length > 0 && r.src.length <= 500)
      .slice(0, MAX_RULES)
      .map((r) => ({ src: r.src, i: !!r.i }));
  }
  return out;
}

function effectiveView() {
  return S.opts.view || (window.matchMedia('(min-width: 900px)').matches ? 'split' : 'unified');
}

function saveOpts() {
  store.set('opts', S.opts);
}

function activeIgnores() {
  const o = S.opts;
  return (o.ic ? 1 : 0) + (o.ws !== 'none' ? 1 : 0) + (o.blank ? 1 : 0) + o.rules.length;
}

function syncOptionUi() {
  const v = effectiveView();
  for (const b of $$('[data-view]', el.tool)) b.setAttribute('aria-pressed', String(b.dataset.view === v));
  for (const b of $$('[data-prec]', el.tool)) b.setAttribute('aria-pressed', String(b.dataset.prec === S.opts.prec));
  el.wrap.checked = S.opts.wrap;
  el.fold.checked = S.opts.fold;
  el.syn.value = S.opts.syn;
  if (el.syn.value !== S.opts.syn) {
    S.opts.syn = 'auto';
    el.syn.value = 'auto';
  }
  el.ic.checked = S.opts.ic;
  el.ws.value = S.opts.ws;
  el.blank.checked = S.opts.blank;
  const n = activeIgnores();
  el.ignBadge.textContent = n ? String(n) : '';
  el.ignBadge.hidden = !n;
  // the spoken name includes the number shown on the badge
  el.ignBadge.parentNode.setAttribute('aria-label', n ? `${t('p.ignore')} (${n})` : t('p.ignore'));
  el.ta.a.wrap = el.ta.b.wrap = S.opts.wrap ? 'soft' : 'off';
  renderRules();
}

function renderRules() {
  const list = el.rules;
  list.replaceChildren();
  S.opts.rules.forEach((r, idx) => {
    let valid = true;
    try {
      new RegExp(r.src);
    } catch {
      valid = false;
    }
    list.append(
      h(
        'li',
        { class: 'rule' + (valid ? '' : ' bad') },
        h('code', { title: r.src }, r.src),
        h('button', {
          type: 'button',
          class: 'ib sm',
          'aria-label': t('ign.remove', { p: r.src }),
          html: icon('x'),
          onclick: (e) => {
            e.stopPropagation();
            S.opts.rules.splice(idx, 1);
            optionsChanged(true);
          },
        })
      )
    );
  });
}

function optionsChanged(rediff) {
  saveOpts();
  syncOptionUi();
  if (rediff) schedule(0);
  else rerender();
}

// ------------------------------------------------------------- worker ----

function spawn() {
  worker = new Worker(new URL('./diff-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = onMessage;
  worker.onerror = () => {
    busy = false;
    setBusy(false);
    toast(t('err.worker'), { error: true });
  };
}

function respawn() {
  if (worker) worker.terminate();
  worker = null;
  busy = false;
  inflight = null;
  spawn();
}

function currentSyntax() {
  const s = S.opts.syn;
  if (s === 'none') return null;
  if (s !== 'auto') return s;
  S.autoLang = langFromName(S.nameB) || langFromName(S.nameA) || guessLang(S.b || S.a);
  return S.autoLang;
}

function makeJob() {
  const o = S.opts;
  return {
    t: 'diff',
    id: ++seq,
    a: S.a,
    b: S.b,
    opts: { prec: o.prec, ic: o.ic, ws: o.ws, blank: o.blank, rules: o.rules },
    syn: currentSyntax(),
  };
}

function send(job) {
  if (!worker) spawn();
  busy = true;
  lastSent = performance.now();
  inflight = job;
  worker.postMessage(job);
  clearTimeout(busyTimer);
  busyTimer = setTimeout(() => setBusy(true), 350);
  clearTimeout(watchdog);
  watchdog = setTimeout(onStall, 8000);
}

function onStall() {
  if (!busy) return;
  const elapsed = performance.now() - lastSent;
  if (queued || elapsed > 45000) {
    // a regex rule or a pathological input is taking too long: start over
    const next = queued;
    queued = null;
    respawn();
    if (next) send(next);
    else {
      setBusy(false);
      toast(t('err.timeout'), { error: true });
    }
    return;
  }
  watchdog = setTimeout(onStall, 4000);
}

function setBusy(on) {
  el.busy.hidden = !on;
}

/** Request a re-diff. delay < 0 = automatic, based on input size. */
export function schedule(delay = -1) {
  clearTimeout(schedTimer);
  if (delay < 0) {
    const n = S.a.length + S.b.length;
    delay = n < 20000 ? 0 : n < 200000 ? 90 : n < 2000000 ? 280 : 650;
  }
  schedTimer = setTimeout(runDiff, delay);
}

function runDiff() {
  if (!S.a && !S.b) {
    queued = null;
    seq++;
    S.model = null;
    S.cur = -1;
    showEmpty();
    return;
  }
  const job = makeJob();
  if (busy) queued = job;
  else send(job);
}

function onMessage(e) {
  const d = e.data;
  busy = false;
  clearTimeout(watchdog);
  clearTimeout(busyTimer);
  if (queued) {
    const next = queued;
    queued = null;
    send(next);
    return;
  }
  setBusy(false);
  const job = inflight;
  inflight = null;
  if (!job || d.id !== seq || d.id !== job.id) return;
  if (!d.ok) {
    toast(t('err.diff') + ' ' + d.error, { error: true });
    return;
  }
  // always pair the result with the texts it was computed from
  const A = splitLines(job.a);
  const B = splitLines(job.b);
  const nRows = d.rows.length / 3;
  const inlPos = new Int32Array(nRows).fill(-1);
  for (let p = 0; p < d.inl.length; ) {
    inlPos[d.inl[p]] = p;
    p += 3 + 2 * (d.inl[p + 1] + d.inl[p + 2]);
  }
  S.model = {
    ta: job.a,
    tb: job.b,
    A,
    B,
    rows: d.rows,
    inl: d.inl,
    inlPos,
    hunks: d.hunks,
    synA: d.synA,
    synB: d.synB,
    stats: d.stats,
    synSkipped: d.synSkipped,
  };
  S.expanded = new Set();
  S.cur = -1;
  rerender();
  restoreFocus();
  announceSoon();
}

/** Tell screen readers the outcome once typing has paused. */
const announceSoon = debounce(() => {
  const m = S.model;
  if (!m) return;
  const st = m.stats;
  el.live.textContent = st.hunks
    ? t('live.diff', { n: fmt(st.hunks), del: fmt(st.del), add: fmt(st.add) })
    : t('p.same');
}, 1200);

/** After a merge the diff is rebuilt: put keyboard focus back near where it was. */
let focusAfter = null;
function restoreFocus() {
  const f = focusAfter;
  focusAfter = null;
  if (!f || !S.model) return;
  const nH = S.model.hunks.length / 6;
  let target = null;
  if (nH) {
    const k = Math.min(f.hunk, nH - 1);
    view.ensure(view.hunkItem[k]);
    const row = el.diff.querySelector(`[data-h="${k}"]`);
    target = row && (row.querySelector(`.mg[data-m="${f.dir}"]`) || row.querySelector('.mg'));
  }
  if (!target) {
    target = el.same.hidden ? el.diff : el.same;
    target.setAttribute('tabindex', '-1');
  }
  target.focus({ preventScroll: true });
}

// ------------------------------------------------------------ render ----

function showEmpty() {
  view.clear();
  el.diff.hidden = true;
  el.empty.hidden = false;
  el.same.hidden = true;
  el.stats.hidden = true;
  updateCounts();
  for (const fn of listeners) fn();
}

function rerender() {
  const m = S.model;
  if (!m) {
    showEmpty();
    return;
  }
  const nH = m.hunks.length / 6;
  el.empty.hidden = true;
  el.diff.hidden = false;
  el.same.hidden = nH > 0;
  view.render(m, {
    view: effectiveView(),
    fold: S.opts.fold && nH > 0,
    wrap: S.opts.wrap,
    expanded: S.expanded,
  });
  updateStats();
  updateCounts();
  const auto = el.syn.querySelector('option[value="auto"]');
  if (auto) {
    const name = S.opts.syn === 'auto' && S.autoLang ? el.syn.querySelector(`option[value="${S.autoLang}"]`) : null;
    auto.textContent = name ? `${t('syn.auto')} · ${name.textContent}` : t('syn.auto');
  }
  for (const fn of listeners) fn();
}

function updateStats() {
  const m = S.model;
  const st = m.stats;
  const nH = st.hunks;
  el.stats.hidden = false;
  el.del.textContent = '−' + fmt(st.del);
  el.add.textContent = '+' + fmt(st.add);
  setLabel(el.del, t('stat.del', { n: fmt(st.del) }));
  setLabel(el.add, t('stat.add', { n: fmt(st.add) }));
  el.pos.textContent = nH ? `${S.cur >= 0 ? S.cur + 1 : '–'} / ${fmt(nH)}` : '0';
  setLabel(el.pos, S.cur >= 0 ? t('nav.at', { i: S.cur + 1, n: fmt(nH) }) : t('stat.changes', { n: fmt(nH) }));
  el.prev.disabled = el.next.disabled = nH === 0;
}

/** Tooltip plus a spoken name for a compact figure such as "−3". */
function setLabel(node, text) {
  node.title = text;
  node.setAttribute('aria-label', text);
}

function updateCounts() {
  for (const side of ['a', 'b']) {
    const text = S[side];
    const lines = S.model ? (side === 'a' ? S.model.A.length : S.model.B.length) : text ? text.split('\n').length : 0;
    el.cnt[side].textContent = t('count', { l: fmt(lines), c: fmt(text.length) });
  }
}

function nav(delta) {
  const m = S.model;
  if (!m) return;
  const nH = m.hunks.length / 6;
  if (!nH) return;
  S.cur = S.cur < 0 ? (delta > 0 ? 0 : nH - 1) : (S.cur + delta + nH) % nH;
  view.goHunk(S.cur);
  updateStats();
  el.live.textContent = t('nav.at', { i: S.cur + 1, n: nH });
}

function onFold(row) {
  const btn = el.diff.querySelector(`.fold[data-f="${row}"]`);
  const top = btn ? btn.getBoundingClientRect().top : 0;
  S.expanded.add(row);
  view.render(S.model, { view: effectiveView(), fold: S.opts.fold, wrap: S.opts.wrap, expanded: S.expanded });
  const target = view.rowEl(row);
  if (target) {
    const dy = target.getBoundingClientRect().top - top;
    if (dy) window.scrollBy(0, dy);
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  }
}

// -------------------------------------------------------------- texts ----

function pushUndo() {
  undoStack.push({ a: S.a, b: S.b, nameA: S.nameA, nameB: S.nameB });
  if (undoStack.length > 15) undoStack.shift();
}

function undo() {
  const u = undoStack.pop();
  if (!u) return;
  setBoth(u.a, u.b, u.nameA, u.nameB, false);
}

function offerUndo(msg) {
  toast(msg, { action: t('undo'), onAction: undo, undo: true });
}

function setName(side, name) {
  name = String(name || '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ');
  S[side === 'a' ? 'nameA' : 'nameB'] = name;
  const e = el.fn[side];
  e.textContent = name || '';
  e.hidden = !name;
}

/** Replace one side programmatically. */
export function setSide(side, text, name, keepUndo = true) {
  if (keepUndo) pushUndo();
  text = normalizeNewlines(text);
  S[side] = text;
  el.ta[side].value = text;
  if (name !== undefined) setName(side, name);
  schedule();
  saveDraftSoon();
}

/**
 * Replace both sides. persist=false leaves the stored draft alone until the
 * user edits (used when a shared link is opened).
 */
export function setBoth(a, b, nameA = '', nameB = '', keepUndo = true, persist = true) {
  if (keepUndo) pushUndo();
  S.a = normalizeNewlines(a);
  S.b = normalizeNewlines(b);
  el.ta.a.value = S.a;
  el.ta.b.value = S.b;
  setName('a', nameA);
  setName('b', nameB);
  schedule(0);
  if (persist) saveDraftSoon();
}

/** Replace both sides with other content and offer to bring the old text back. */
export function replaceBoth(a, b, nameA = '', nameB = '') {
  const had = !!(S.a || S.b);
  setBoth(a, b, nameA, nameB);
  if (had) offerUndo(t('replaced'));
}

function onMerge(hk, dir) {
  const m = S.model;
  if (!m || m.ta !== S.a || m.tb !== S.b) return; // text changed since this diff
  const o = hk * 6;
  const [a0, a1, b0, b1] = [m.hunks[o + 2], m.hunks[o + 3], m.hunks[o + 4], m.hunks[o + 5]];
  pushUndo();
  focusAfter = { hunk: hk, dir };
  if (dir === 'r') {
    const B = m.B.slice(0, b0).concat(m.A.slice(a0, a1), m.B.slice(b1));
    setSide('b', B.join('\n'), undefined, false);
  } else {
    const A = m.A.slice(0, a0).concat(m.B.slice(b0, b1), m.A.slice(a1));
    setSide('a', A.join('\n'), undefined, false);
  }
  offerUndo(t('merge.done'));
}

// -------------------------------------------------------------- draft ----

let draftTimer = 0;
let draftDirty = false;
function saveDraftSoon() {
  draftDirty = true;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraft, 900);
}
export function saveDraft() {
  if (!draftDirty) return Promise.resolve();
  draftDirty = false;
  clearTimeout(draftTimer);
  if (S.a.length + S.b.length > 20000000) return idb.del('draft');
  return idb.set('draft', { a: S.a, b: S.b, nameA: S.nameA, nameB: S.nameB, ts: Date.now() });
}

// -------------------------------------------------------------- files ----

export async function fileToText(file) {
  const name = file.name || '';
  const ext = (/\.([a-z0-9]+)$/i.exec(name) || [, ''])[1].toLowerCase();
  if (file.size > 300 * 1024 * 1024) throw new Error(t('err.tooBig'));
  const buf = await file.arrayBuffer();
  if (ext === 'pdf' || ext === 'docx' || ext === 'xlsx' || ext === 'xlsm') {
    const docs = await import('./docs.js');
    if (ext === 'pdf') return docs.extractPdf(buf);
    if (ext === 'docx') return docs.extractDocx(buf);
    return docs.xlsxToTsv(buf);
  }
  const u8 = new Uint8Array(buf);
  const utf16 = u8.length >= 2 && ((u8[0] === 0xff && u8[1] === 0xfe) || (u8[0] === 0xfe && u8[1] === 0xff));
  if (!utf16 && looksBinary(u8)) throw new Error(t('err.binary'));
  let text = decodeText(u8);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return text;
}

export async function loadFile(file, side) {
  setBusy(true);
  try {
    const text = await fileToText(file);
    setSide(side, text, file.name);
  } catch (err) {
    toast(t('err.file', { name: file.name }) + ' ' + ((err && err.message) || ''), { error: true });
  } finally {
    if (!busy) setBusy(false);
  }
}

function wireEditor(side) {
  const pane = $(`.ed[data-side="${side}"]`, el.tool);
  const ta = el.ta[side];
  const input = $('input[type=file]', pane);
  ta.addEventListener('input', () => {
    S[side] = ta.value;
    schedule();
    saveDraftSoon();
    el.cnt[side].textContent = t('count', { l: fmt(ta.value ? ta.value.split('\n').length : 0), c: fmt(ta.value.length) });
  });
  if (side === 'a') {
    // Tab goes straight to the other text; the changed pane's buttons stay reachable with Shift+Tab from there.
    ta.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
      e.preventDefault();
      el.ta.b.focus();
    });
  }
  pane.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'open') input.click();
    else if (act === 'clear') {
      if (!S[side]) return;
      setSide(side, '', '');
      offerUndo(t('cleared'));
    } else if (act === 'copy') {
      toast((await copyText(S[side])) ? t('copied') : t('err.copy'));
    } else if (act === 'paste') {
      try {
        const text = await navigator.clipboard.readText();
        const had = !!S[side];
        setSide(side, text, '');
        if (had) offerUndo(t('replaced'));
      } catch {
        ta.focus();
        toast(t('err.paste'));
      }
    }
  });
  input.addEventListener('change', () => {
    if (input.files[0]) loadFile(input.files[0], side);
    input.value = '';
  });
  let depth = 0;
  pane.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    depth++;
    pane.classList.add('drag');
  });
  pane.addEventListener('dragleave', () => {
    if (--depth <= 0) {
      depth = 0;
      pane.classList.remove('drag');
    }
  });
  pane.addEventListener('dragover', (e) => {
    if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault();
  });
  pane.addEventListener('drop', (e) => {
    depth = 0;
    pane.classList.remove('drag');
    const files = e.dataTransfer && e.dataTransfer.files;
    if (!files || !files.length) return;
    e.preventDefault();
    loadFile(files[0], side);
    if (files.length > 1) loadFile(files[1], side === 'a' ? 'b' : 'a');
  });
}

// -------------------------------------------------------------- tools ----

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = sortKeys(v[k]);
    return out;
  }
  return v;
}

const TRANSFORMS = {
  lower: (s) => s.toLowerCase(),
  upper: (s) => s.toUpperCase(),
  sort: (s) => s.split('\n').sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)).join('\n'),
  trim: (s) => s.split('\n').map((l) => l.trim()).join('\n'),
  noblank: (s) => s.split('\n').filter((l) => l.trim() !== '').join('\n'),
  dedupe: (s) => [...new Set(s.split('\n'))].join('\n'),
  join: (s) => s.replace(/\s*\n\s*/g, ' '),
  nfc: (s) => s.normalize('NFC'),
  json: (s) => (s.trim() ? JSON.stringify(sortKeys(JSON.parse(s)), null, 2) : s),
};

function applyTool(name) {
  const fn = TRANSFORMS[name];
  if (!fn) return;
  let a;
  let b;
  try {
    a = fn(S.a);
    b = fn(S.b);
  } catch {
    toast(t('err.json'), { error: true });
    return;
  }
  if (a === S.a && b === S.b) {
    toast(t('tool.nochange'));
    return;
  }
  setBoth(a, b, S.nameA, S.nameB);
  offerUndo(t('tool.done'));
}

const PRESETS = {
  ts: '\\d{4}-\\d{2}-\\d{2}(?:[T ]\\d{2}:\\d{2}(?::\\d{2}(?:\\.\\d+)?)?(?:Z|[+-]\\d{2}:?\\d{2})?)?',
  uuid: '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}',
  num: '\\d+(?:\\.\\d+)?',
  hex: '\\b[0-9a-fA-F]{7,64}\\b',
  slc: '//.*$',
  hash: '#.*$',
};

function addRule(src) {
  src = src.trim();
  if (!src) return false;
  try {
    new RegExp(src);
  } catch {
    el.ruleErr.hidden = false;
    el.ruleIn.setAttribute('aria-invalid', 'true');
    return false;
  }
  el.ruleErr.hidden = true;
  el.ruleIn.removeAttribute('aria-invalid');
  if (S.opts.rules.length >= MAX_RULES || S.opts.rules.some((r) => r.src === src)) return true;
  S.opts.rules.push({ src, i: false });
  optionsChanged(true);
  return true;
}

// ---------------------------------------------------------- lazy parts ----

const SAMPLE_A = `function total(items) {
  let sum = 0;
  for (const item of items) {
    sum += item.price;
  }
  return sum;
}

const TAX = 0.08;

export function checkout(cart) {
  const subtotal = total(cart.items);
  console.log("subtotal", subtotal);
  return subtotal * (1 + TAX);
}
`;
const SAMPLE_B = `function total(items) {
  return items.reduce((sum, item) => sum + item.price * item.qty, 0);
}

const TAX_RATE = 0.1;

export function checkout(cart, coupon) {
  const subtotal = total(cart.items);
  const discount = coupon ? subtotal * coupon.rate : 0;
  return (subtotal - discount) * (1 + TAX_RATE);
}
`;

function context() {
  return { S, view, el, setBoth, replaceBoth, setSide, sanitizeOpts, applyOpts, saveDraft, effectiveView };
}

/** One line for the top of a printout: what was compared, and when. */
function printHeader() {
  const names = S.nameA || S.nameB ? `${S.nameA || t('p.original')} → ${S.nameB || t('p.changed')} · ` : '';
  const st = S.model ? S.model.stats : null;
  const sum = st ? `${t('stat.del', { n: fmt(st.del) })} · ${t('stat.add', { n: fmt(st.add) })} · ` : '';
  return names + sum + new Date().toLocaleString(document.documentElement.lang);
}

function applyOpts(o) {
  S.opts = sanitizeOpts(o);
  saveOpts();
  syncOptionUi();
}

function lazy(loader, fn) {
  return async (...args) => {
    try {
      const mod = await loader();
      return await mod[fn](context(), ...args);
    } catch (err) {
      toast(t('err.load'), { error: true });
      console.error(err);
    }
  };
}

const openShare = lazy(() => import('./share.js'), 'openShare');
const openSaved = lazy(() => import('./saved.js'), 'openSaved');
const doExport = lazy(() => import('./export.js'), 'doExport');
const toggleAi = lazy(() => import('./ai.js'), 'toggleAi');

async function loadShared(payload) {
  try {
    const { decodeState } = await import('./share.js');
    const st = await decodeState(payload);
    if (st.o) applyOpts({ ...S.opts, ...st.o, rules: st.o.rules || [] });
    // the previous draft stays stored until the shared text is edited
    setBoth(st.a, st.b, st.na, st.nb, false, false);
    toast(t('share.loaded'));
  } catch {
    toast(t('share.bad'), { error: true });
  }
}

// ---------------------------------------------------------------- init ----

export function initText() {
  el.tool = $('#tool-text');
  el.ta = { a: $('#ta-a'), b: $('#ta-b') };
  el.fn = { a: $('#fn-a'), b: $('#fn-b') };
  el.cnt = { a: $('#cnt-a'), b: $('#cnt-b') };
  el.diff = $('#diff');
  el.empty = $('#empty');
  el.same = $('#same');
  el.stats = $('#stats');
  el.del = $('#st-del');
  el.add = $('#st-add');
  el.pos = $('#st-pos');
  el.prev = $('#btn-prev');
  el.next = $('#btn-next');
  el.busy = $('#busy');
  el.live = $('#live');
  el.wrap = $('#opt-wrap');
  el.fold = $('#opt-fold');
  el.syn = $('#opt-syn');
  el.ic = $('#opt-ic');
  el.ws = $('#opt-ws');
  el.blank = $('#opt-blank');
  el.rules = $('#rules');
  el.ruleIn = $('#rule-in');
  el.ruleErr = $('#rule-err');
  el.ignBadge = $('#ign-badge');
  el.printMeta = $('#print-meta');

  S.opts = sanitizeOpts(store.get('opts', null));
  view = new DiffView(el.diff, { onFold, onMerge });
  initDropdowns(el.tool);
  syncOptionUi();
  wireEditor('a');
  wireEditor('b');

  el.tool.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.view) {
      S.opts.view = b.dataset.view;
      optionsChanged(false);
    } else if (b.dataset.prec) {
      S.opts.prec = b.dataset.prec;
      optionsChanged(true);
    } else if (b.dataset.tool) applyTool(b.dataset.tool);
    else if (b.dataset.preset) addRule(PRESETS[b.dataset.preset] || '');
    else if (b.dataset.export) doExport(b.dataset.export);
    else if (b.id === 'btn-swap') {
      if (!S.a && !S.b) return;
      setBoth(S.b, S.a, S.nameB, S.nameA);
    } else if (b.id === 'btn-prev') nav(-1);
    else if (b.id === 'btn-next') nav(1);
    else if (b.id === 'btn-sample') setBoth(SAMPLE_A, SAMPLE_B, 'checkout.js', 'checkout.js');
    else if (b.id === 'btn-share') openShare();
    else if (b.id === 'btn-saved') openSaved();
    else if (b.id === 'btn-ai') toggleAi();
    else if (b.id === 'btn-clear') {
      if (!S.a && !S.b) return;
      setBoth('', '');
      offerUndo(t('cleared'));
    } else if (b.id === 'rule-add') {
      if (addRule(el.ruleIn.value)) el.ruleIn.value = '';
    }
  });
  el.ruleIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (addRule(el.ruleIn.value)) el.ruleIn.value = '';
    }
  });
  el.wrap.addEventListener('change', () => {
    S.opts.wrap = el.wrap.checked;
    optionsChanged(false);
  });
  el.fold.addEventListener('change', () => {
    S.opts.fold = el.fold.checked;
    S.expanded = new Set();
    optionsChanged(false);
  });
  el.syn.addEventListener('change', () => {
    S.opts.syn = el.syn.value;
    optionsChanged(true);
  });
  el.ic.addEventListener('change', () => {
    S.opts.ic = el.ic.checked;
    optionsChanged(true);
  });
  el.ws.addEventListener('change', () => {
    S.opts.ws = el.ws.value;
    optionsChanged(true);
  });
  el.blank.addEventListener('change', () => {
    S.opts.blank = el.blank.checked;
    optionsChanged(true);
  });

  document.addEventListener('keydown', (e) => {
    if (el.tool.hidden) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      if (inEditable(e)) return; // Alt+Arrow moves by paragraph / opens lists there
      e.preventDefault();
      nav(e.key === 'ArrowDown' ? 1 : -1);
    }
  });
  // Printing narrows the page: a re-render at that moment would drop the rows
  // that were just rendered for the printout.
  let printing = false;
  window.matchMedia('(min-width: 900px)').addEventListener('change', () => {
    if (printing || S.opts.view) return;
    syncOptionUi();
    rerender();
  });
  window.addEventListener('beforeprint', () => {
    printing = true;
    view.ensureAll(60000);
    el.printMeta.textContent = printHeader();
  });
  window.addEventListener('afterprint', () => {
    printing = false;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveDraft();
  });
  window.addEventListener('pagehide', () => saveDraft());

  // initial content: shared link > text typed before JS loaded > saved draft
  const hash = location.hash;
  const m = /^#s=([A-Za-z0-9_-]+)$/.exec(hash);
  if (m) {
    loadShared(m[1]);
    history.replaceState(null, '', location.pathname + location.search);
  } else if (el.ta.a.value || el.ta.b.value) {
    S.a = el.ta.a.value;
    S.b = el.ta.b.value;
    schedule(0);
  } else {
    idb.get('draft').then((d) => {
      if (!d || S.a || S.b || el.ta.a.value || el.ta.b.value) return;
      if (typeof d.a !== 'string' || typeof d.b !== 'string' || (!d.a && !d.b)) return;
      setBoth(d.a, d.b, d.nameA || '', d.nameB || '', false);
    });
  }
  updateCounts();
  return context();
}
