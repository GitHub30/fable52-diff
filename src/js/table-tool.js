// Spreadsheet / CSV compare tool (lazy chunk).
import { t, h, icon, fmt, esc, store, toast, decodeText, normalizeNewlines, debounce } from './util.js';
import { EQ, DEL, INS, CHG } from './diff-core.js';

const BATCH = 400;
const st = { opts: { header: true, only: true, ic: false, trim: true }, res: null, shown: 0 };
let root;
let worker = null;
let seq = 0;
let ta = {};
let sheetSel = {};
let books = {};
let outEl;
let statsEl;
let emptyEl;
let io = null;

function colName(i) {
  let s = '';
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

function request() {
  const a = ta.a.value;
  const b = ta.b.value;
  if (!a && !b) {
    st.res = null;
    seq++;
    render();
    return;
  }
  if (!worker) {
    worker = new Worker(new URL('./diff-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const d = e.data;
      if (d.id !== seq) return;
      if (!d.ok) {
        toast(t('err.diff') + ' ' + d.error, { error: true });
        return;
      }
      st.res = d;
      render();
    };
  }
  worker.postMessage({ t: 'table', id: ++seq, a, b, opts: { header: st.opts.header, ic: st.opts.ic, trim: st.opts.trim } });
}
const requestSoon = debounce(request, 150);

function nv(v) {
  let s = v == null ? '' : String(v);
  if (st.opts.trim) s = s.trim();
  if (st.opts.ic) s = s.toLowerCase();
  return s;
}

function headHtml(d) {
  const { cmap, ta: A, tb: B, header } = d;
  let out = '<tr><th class="rn" scope="col"><span class="vh">' + esc(t('tbl.rowNo')) + '</span>#</th>';
  for (let k = 0; k < cmap.length; k += 2) {
    const ca = cmap[k];
    const cb = cmap[k + 1];
    const cls = ca < 0 ? ' class="ca"' : cb < 0 ? ' class="cd"' : '';
    let label;
    if (header) {
      const va = ca >= 0 ? A[0][ca] ?? '' : '';
      const vb = cb >= 0 ? B[0][cb] ?? '' : '';
      if (ca >= 0 && cb >= 0 && nv(va) !== nv(vb)) label = `<del>${esc(va)}</del><ins>${esc(vb)}</ins>`;
      else label = esc(cb >= 0 ? vb : va) || colName(cb >= 0 ? cb : ca);
    } else label = colName(cb >= 0 ? cb : ca);
    out += `<th scope="col"${cls}>${label}</th>`;
  }
  return out + '</tr>';
}

function rowsHtml(d, list, from, to) {
  const { cmap, ta: A, tb: B } = d;
  const nc = cmap.length / 2;
  let out = '';
  for (let x = from; x < to; x++) {
    const item = list[x];
    if (item < 0) {
      out += `<tr class="gap"><td class="rn"></td><td colspan="${nc}">${esc(t('tbl.gap', { n: fmt(-item) }))}</td></tr>`;
      continue;
    }
    const ty = d.rows[item * 3];
    const ai = d.rows[item * 3 + 1];
    const bi = d.rows[item * 3 + 2];
    const ra = ai >= 0 ? A[ai] : null;
    const rb = bi >= 0 ? B[bi] : null;
    const cls = ty === INS ? ' class="a"' : ty === DEL ? ' class="d"' : '';
    const num = ty === INS ? `+${bi + 1}` : ty === DEL ? `−${ai + 1}` : ai === bi ? `${ai + 1}` : `${ai + 1}·${bi + 1}`;
    out += `<tr${cls}><td class="rn">${num}</td>`;
    for (let k = 0; k < cmap.length; k += 2) {
      const ca = cmap[k];
      const cb = cmap[k + 1];
      const va = ra && ca >= 0 ? ra[ca] ?? '' : '';
      const vb = rb && cb >= 0 ? rb[cb] ?? '' : '';
      if (ty === DEL) out += `<td>${esc(va)}</td>`;
      else if (ty === INS) out += `<td>${esc(vb)}</td>`;
      else if (ca < 0) out += `<td class="ca">${esc(vb)}</td>`;
      else if (cb < 0) out += `<td class="cd">${esc(va)}</td>`;
      else if (ty === CHG && nv(va) !== nv(vb)) out += `<td class="c"><del>${esc(va)}</del><ins>${esc(vb)}</ins></td>`;
      else out += `<td>${esc(vb)}</td>`;
    }
    out += '</tr>';
  }
  return out;
}

function render() {
  if (io) io.disconnect();
  const d = st.res;
  if (!d) {
    outEl.hidden = true;
    emptyEl.hidden = false;
    statsEl.textContent = '';
    return;
  }
  emptyEl.hidden = true;
  outEl.hidden = false;
  const s = d.stats;
  statsEl.textContent =
    s.add + s.del + s.chg + s.colsAdded + s.colsRemoved === 0
      ? t('tbl.same')
      : t('tbl.stats', { add: fmt(s.add), del: fmt(s.del), chg: fmt(s.chg), cells: fmt(s.cells) }) +
        (s.colsAdded || s.colsRemoved ? ' · ' + t('tbl.cols', { add: s.colsAdded, del: s.colsRemoved }) : '');
  // display list: row indexes, negative numbers = collapsed run of unchanged rows
  const n = d.rows.length / 3;
  const list = [];
  if (st.opts.only) {
    let run = 0;
    for (let r = 0; r < n; r++) {
      if (d.rows[r * 3] === EQ) run++;
      else {
        if (run) list.push(-run);
        run = 0;
        list.push(r);
      }
    }
    if (run) list.push(-run);
  } else for (let r = 0; r < n; r++) list.push(r);
  const table = h('table', { class: 'tbl' });
  const thead = h('thead', { html: headHtml(d) });
  const tbody = h('tbody');
  table.append(h('caption', { class: 'vh' }, t('tbl.caption')), thead, tbody);
  st.shown = 0;
  const sentinel = h('div', { class: 'more' });
  const more = () => {
    if (st.shown >= list.length) return;
    const to = Math.min(list.length, st.shown + BATCH);
    tbody.insertAdjacentHTML('beforeend', rowsHtml(d, list, st.shown, to));
    st.shown = to;
    if (st.shown >= list.length && io) io.disconnect();
  };
  more();
  outEl.replaceChildren(table, sentinel);
  if (window.IntersectionObserver) {
    io = new IntersectionObserver(
      (ents) => {
        if (ents.some((e) => e.isIntersecting)) more();
      },
      { root: outEl, rootMargin: '800px' }
    );
    io.observe(sentinel);
  } else while (st.shown < list.length) more();
}

async function loadFile(side, file) {
  const ext = (/\.([a-z0-9]+)$/i.exec(file.name) || [, ''])[1].toLowerCase();
  try {
    const buf = await file.arrayBuffer();
    books[side] = null;
    sheetSel[side].hidden = true;
    if (ext === 'xlsx' || ext === 'xlsm') {
      const docs = await import('./docs.js');
      const { toTsv } = await import('./table-core.js');
      const wb = await docs.openXlsx(buf);
      books[side] = { wb, toTsv };
      sheetSel[side].replaceChildren(...wb.names.map((n, i) => h('option', { value: String(i) }, n)));
      sheetSel[side].hidden = wb.names.length < 2;
      ta[side].value = wb.names.length ? toTsv(await wb.load(0)) : '';
    } else {
      ta[side].value = normalizeNewlines(decodeText(buf)).replace(/^﻿/, '');
    }
    request();
  } catch (err) {
    toast(t('err.file', { name: file.name }) + ' ' + ((err && err.message) || ''), { error: true });
  }
}

function makePane(side) {
  const title = t(side === 'a' ? 'p.original' : 'p.changed');
  const input = h('input', { type: 'file', accept: '.csv,.tsv,.txt,.xlsx,.xlsm,text/csv,text/tab-separated-values', hidden: true });
  const area = h('textarea', {
    spellcheck: 'false',
    autocapitalize: 'off',
    autocomplete: 'off',
    wrap: 'off',
    'aria-label': `${title} — ${t('tbl.data')}`,
    placeholder: t('tbl.ph'),
  });
  const sel = h('select', { 'aria-label': `${title} — ${t('tbl.sheet')}`, hidden: true });
  ta[side] = area;
  sheetSel[side] = sel;
  area.addEventListener('input', requestSoon);
  input.addEventListener('change', () => {
    if (input.files[0]) loadFile(side, input.files[0]);
    input.value = '';
  });
  sel.addEventListener('change', async () => {
    const bk = books[side];
    if (!bk) return;
    area.value = bk.toTsv(await bk.wb.load(Number(sel.value)));
    request();
  });
  const pane = h(
    'div',
    { class: 'ed', 'data-side': side },
    h(
      'div',
      { class: 'ed-h' },
      h('span', { class: 'ed-t' }, h('span', { class: 'dot' }), title),
      sel,
      h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'ib', title: t('p.open'), 'aria-label': `${t('p.open')}: ${title}`, html: icon('file'), onclick: () => input.click() }),
      h('button', {
        type: 'button',
        class: 'ib',
        title: t('p.clear'),
        'aria-label': `${t('p.clear')}: ${title}`,
        html: icon('trash'),
        onclick: () => {
          area.value = '';
          books[side] = null;
          sel.hidden = true;
          request();
        },
      }),
      input
    ),
    area
  );
  pane.addEventListener('dragover', (e) => {
    e.preventDefault();
    pane.classList.add('drag');
  });
  pane.addEventListener('dragleave', () => pane.classList.remove('drag'));
  pane.addEventListener('drop', (e) => {
    pane.classList.remove('drag');
    const f = e.dataTransfer && e.dataTransfer.files;
    if (!f || !f.length) return;
    e.preventDefault();
    loadFile(side, f[0]);
    if (f[1]) loadFile(side === 'a' ? 'b' : 'a', f[1]);
  });
  return pane;
}

function toggle(key, label) {
  const input = h('input', { type: 'checkbox' });
  input.checked = st.opts[key];
  input.addEventListener('change', () => {
    st.opts[key] = input.checked;
    store.set('tbl', st.opts);
    if (key === 'only') render();
    else request();
  });
  return h('label', { class: 'tog' }, input, label);
}

export function mount(el) {
  root = el;
  const saved = store.get('tbl', null);
  if (saved && typeof saved === 'object') for (const k of Object.keys(st.opts)) if (typeof saved[k] === 'boolean') st.opts[k] = saved[k];
  statsEl = h('span', { class: 'hint', role: 'status' });
  outEl = h('div', { class: 'tbl-wrap', hidden: true, tabindex: '0', role: 'region', 'aria-label': t('tbl.caption') });
  emptyEl = h('div', { class: 'empty out' }, h('div', null, h('strong', null, t('tbl.emptyT')), h('span', null, t('tbl.empty'))));
  root.append(
    h(
      'div',
      { class: 'bar' },
      toggle('header', t('tbl.header')),
      toggle('only', t('tbl.only')),
      toggle('ic', t('p.ic')),
      toggle('trim', t('tbl.trim')),
      h('span', { class: 'grow' }),
      statsEl
    ),
    h('div', { class: 'eds' }, makePane('a'), makePane('b')),
    emptyEl,
    outEl
  );
}
