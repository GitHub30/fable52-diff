// Folder compare tool (lazy chunk): compares two directory trees by path and content.
import { t, h, icon, fmt, fmtBytes, esc, store, toast } from './util.js';

const PAGE = 1500;
const CHUNK = 4 * 1024 * 1024;
const st = { a: null, b: null, items: [], filter: 'changed', run: 0, shown: PAGE };
let root;
let api;
let listEl;
let statsEl;
let progEl;
let segEl;
let ignoreIn;
let drops = {};

function ignoreMatchers() {
  return ignoreIn.value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 50)
    .map((p) => new RegExp('^' + p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]') + '$', 'i'));
}

function isIgnored(path, res) {
  if (!res.length) return false;
  const parts = path.split('/');
  return parts.some((seg) => res.some((re) => re.test(seg)));
}

function readEntries(reader) {
  return new Promise((resolve, reject) => reader.readEntries(resolve, reject));
}

async function walkEntry(entry, prefix, out) {
  if (out.length > 200000) return;
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
    out.push({ path: prefix + entry.name, file });
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    for (;;) {
      const batch = await readEntries(reader);
      if (!batch.length) break;
      for (const e of batch) await walkEntry(e, prefix + entry.name + '/', out);
    }
  }
}

async function fromDrop(dt) {
  const entries = [...dt.items].map((it) => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null)).filter(Boolean);
  const out = [];
  let name = '';
  if (entries.length === 1 && entries[0].isDirectory) {
    name = entries[0].name;
    const reader = entries[0].createReader();
    for (;;) {
      const batch = await readEntries(reader);
      if (!batch.length) break;
      for (const e of batch) await walkEntry(e, '', out);
    }
  } else {
    for (const e of entries) await walkEntry(e, '', out);
    name = t('fld.files', { n: fmt(out.length) });
  }
  return { name, files: out };
}

function fromInput(fileList) {
  const files = [];
  let name = '';
  for (const f of fileList) {
    const rel = f.webkitRelativePath || f.name;
    const i = rel.indexOf('/');
    if (i > 0 && !name) name = rel.slice(0, i);
    files.push({ path: i > 0 ? rel.slice(i + 1) : rel, file: f });
  }
  return { name: name || t('fld.files', { n: fmt(files.length) }), files };
}

async function sameContent(fa, fb, isCurrent) {
  if (fa.size !== fb.size) return false;
  for (let off = 0; off < fa.size; off += CHUNK) {
    if (!isCurrent()) return true;
    const [x, y] = await Promise.all([fa.slice(off, off + CHUNK).arrayBuffer(), fb.slice(off, off + CHUNK).arrayBuffer()]);
    const ux = new Uint8Array(x);
    const uy = new Uint8Array(y);
    if (ux.length !== uy.length) return false;
    for (let i = 0; i < ux.length; i++) if (ux[i] !== uy[i]) return false;
  }
  return true;
}

async function compare() {
  const run = ++st.run;
  const isCurrent = () => run === st.run;
  st.items = [];
  st.shown = PAGE;
  if (!st.a || !st.b) {
    render();
    return;
  }
  const res = ignoreMatchers();
  const ma = new Map();
  const mb = new Map();
  for (const f of st.a.files) if (!isIgnored(f.path, res)) ma.set(f.path, f.file);
  for (const f of st.b.files) if (!isIgnored(f.path, res)) mb.set(f.path, f.file);
  const paths = [...new Set([...ma.keys(), ...mb.keys()])].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  const items = [];
  progEl.hidden = false;
  let done = 0;
  let lastPaint = 0;
  for (const p of paths) {
    const fa = ma.get(p);
    const fb = mb.get(p);
    let s;
    if (!fa) s = 'a';
    else if (!fb) s = 'd';
    else {
      try {
        s = (await sameContent(fa, fb, isCurrent)) ? 'e' : 'm';
      } catch {
        s = 'm';
      }
    }
    if (!isCurrent()) return;
    items.push({ path: p, s, fa, fb });
    done++;
    const now = performance.now();
    if (now - lastPaint > 120) {
      lastPaint = now;
      progEl.firstElementChild.style.width = (done / paths.length) * 100 + '%';
      await new Promise((r) => setTimeout(r));
    }
  }
  progEl.hidden = true;
  st.items = items;
  render();
}

const LABEL = { m: 'M', a: '+', d: '−', e: '=' };

function render() {
  const counts = { m: 0, a: 0, d: 0, e: 0 };
  for (const it of st.items) counts[it.s]++;
  const total = st.items.length;
  for (const b of segEl.querySelectorAll('button')) {
    const f = b.dataset.filter;
    const n = f === 'all' ? total : f === 'changed' ? counts.m + counts.a + counts.d : counts[f];
    b.setAttribute('aria-pressed', String(f === st.filter));
    b.querySelector('span').textContent = total ? ` ${fmt(n)}` : '';
  }
  if (!st.a || !st.b) {
    listEl.replaceChildren(h('li', { class: 'hint' }, t('fld.pick')));
    statsEl.textContent = '';
    return;
  }
  statsEl.textContent = t('fld.stats', { m: fmt(counts.m), a: fmt(counts.a), d: fmt(counts.d), e: fmt(counts.e) });
  const want = (s) => st.filter === 'all' || (st.filter === 'changed' ? s !== 'e' : s === st.filter);
  const vis = st.items.filter((it) => want(it.s));
  if (!vis.length) {
    listEl.replaceChildren(h('li', { class: 'hint' }, total ? t('fld.noneFilter') : t('fld.none')));
    return;
  }
  let html = '';
  const lim = Math.min(vis.length, st.shown);
  for (let i = 0; i < lim; i++) {
    const it = vis[i];
    const idx = st.items.indexOf(it);
    const size =
      it.s === 'a' ? fmtBytes(it.fb.size) : it.s === 'd' ? fmtBytes(it.fa.size) : it.fa.size === it.fb.size ? fmtBytes(it.fa.size) : `${fmtBytes(it.fa.size)} → ${fmtBytes(it.fb.size)}`;
    html +=
      `<li><span class="st ${it.s}" title="${esc(t('fld.s.' + it.s))}"><span aria-hidden="true">${LABEL[it.s]}</span><span class="vh">${esc(t('fld.s.' + it.s))}</span></span>` +
      `<span class="path">${esc(it.path)}</span><span class="sz">${size}</span>` +
      (it.s === 'e' ? '' : `<button type="button" class="btn" data-i="${idx}">${icon('right')}<span class="lbl">${esc(t('fld.open'))}</span><span class="vh">: ${esc(it.path)}</span></button>`) +
      '</li>';
  }
  if (vis.length > lim) html += `<li><button type="button" class="btn" data-more="1">${esc(t('fld.more', { n: fmt(vis.length - lim) }))}</button></li>`;
  listEl.innerHTML = html;
}

function makeDrop(side) {
  const label = t(side === 'a' ? 'fld.dropA' : 'fld.dropB');
  const input = h('input', { type: 'file', multiple: true, 'aria-label': label });
  input.setAttribute('webkitdirectory', '');
  const info = h('div', { class: 'info' });
  const d = h('div', { class: 'drop' }, info, input);
  const draw = () => {
    const v = st[side];
    info.replaceChildren(
      h('span', { html: icon('folder') }),
      h('strong', null, v ? v.name : label),
      h('span', null, v ? t('fld.files', { n: fmt(v.files.length) }) : t('fld.hint'))
    );
  };
  drops[side] = draw;
  input.addEventListener('change', () => {
    if (input.files.length) {
      st[side] = fromInput(input.files);
      draw();
      compare();
    }
    input.value = '';
  });
  d.addEventListener('dragover', (e) => {
    e.preventDefault();
    d.classList.add('drag');
  });
  d.addEventListener('dragleave', () => d.classList.remove('drag'));
  d.addEventListener('drop', async (e) => {
    e.preventDefault();
    d.classList.remove('drag');
    if (!e.dataTransfer) return;
    try {
      st[side] = await fromDrop(e.dataTransfer);
      draw();
      compare();
    } catch {
      toast(t('fld.err'), { error: true });
    }
  });
  draw();
  return d;
}

export function mount(el, appApi) {
  root = el;
  api = appApi;
  statsEl = h('span', { class: 'hint', role: 'status' });
  progEl = h('div', { class: 'prog', hidden: true }, h('div'));
  listEl = h('ul', { class: 'flist' });
  const filters = ['changed', 'm', 'a', 'd', 'e', 'all'];
  segEl = h(
    'div',
    { class: 'seg', role: 'group', 'aria-label': t('fld.filter') },
    filters.map((f) => h('button', { type: 'button', 'data-filter': f, 'aria-pressed': String(f === st.filter) }, t('fld.f.' + f), h('span')))
  );
  segEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    st.filter = b.dataset.filter;
    st.shown = PAGE;
    render();
  });
  ignoreIn = h('input', { type: 'text', class: 'in', value: store.get('fldIgnore', '.git, node_modules, .DS_Store'), 'aria-label': t('fld.ignore'), spellcheck: 'false' });
  ignoreIn.addEventListener('change', () => {
    store.set('fldIgnore', ignoreIn.value);
    compare();
  });
  listEl.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.more) {
      st.shown += PAGE;
      render();
      return;
    }
    const it = st.items[Number(b.dataset.i)];
    if (it) api.openFiles(it.fa || null, it.fb || null, it.path);
  });
  root.append(
    h('div', { class: 'panes' }, makeDrop('a'), makeDrop('b')),
    h('div', { class: 'bar out' }, segEl, h('label', { class: 'rng grow' }, h('span', null, t('fld.ignore')), ignoreIn), statsEl),
    progEl,
    listEl
  );
  render();
}
