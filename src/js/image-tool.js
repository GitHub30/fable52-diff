// Image compare tool (lazy chunk): slider, side by side, fade, pixel difference.
import { t, h, icon, fmt, fmtBytes, toast } from './util.js';

const MAX_PIXELS = 24e6;
const MODES = ['slider', 'sbs', 'fade', 'diff'];
const st = { a: null, b: null, mode: 'slider', pos: 50, fade: 50, thr: 10 };
let root;
let stage;
let stats;
let range;
let rangeLabel;
let drops;
let raf = 0;

async function readImage(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('decode');
  }
  const w = img.naturalWidth || 300;
  const hh = img.naturalHeight || 150;
  return { img, url, w, h: hh, name: file.name || 'image', size: file.size };
}

async function setSide(side, file) {
  if (!file) return;
  try {
    const im = await readImage(file);
    if (st[side]) URL.revokeObjectURL(st[side].url);
    st[side] = im;
    drawDrop(side);
    draw();
  } catch {
    toast(t('img.bad', { name: file.name || '' }), { error: true });
  }
}

export function setImages(fa, fb) {
  for (const side of ['a', 'b']) {
    if (st[side]) URL.revokeObjectURL(st[side].url);
    st[side] = null;
    drawDrop(side);
  }
  draw();
  return Promise.all([setSide('a', fa), setSide('b', fb)]);
}

function drawDrop(side) {
  const d = drops[side];
  const info = d.querySelector('.info');
  const im = st[side];
  if (!im) {
    info.replaceChildren(
      h('span', { html: icon('image') }),
      h('strong', null, t(side === 'a' ? 'img.dropA' : 'img.dropB')),
      h('span', null, t('img.hint'))
    );
    return;
  }
  const thumb = h('img', { src: im.url, alt: '', width: im.w, height: im.h });
  info.replaceChildren(thumb, h('strong', null, im.name), h('span', { class: 'meta' }, `${im.w}×${im.h} · ${fmtBytes(im.size)}`));
}

function canvasOf(im, W, H, sc) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(im.img, 0, 0, Math.round(im.w * sc), Math.round(im.h * sc));
  return c;
}

function pixelDiff(ca, cb, W, H, thr) {
  const da = ca.getContext('2d').getImageData(0, 0, W, H).data;
  const db = cb.getContext('2d').getImageData(0, 0, W, H).data;
  const outC = document.createElement('canvas');
  outC.width = W;
  outC.height = H;
  const g = outC.getContext('2d');
  const img = g.createImageData(W, H);
  const o = img.data;
  const maxDelta = 35215 * (thr / 100) * (thr / 100);
  let count = 0;
  for (let i = 0; i < da.length; i += 4) {
    const aa = da[i + 3] / 255;
    const ab = db[i + 3] / 255;
    // blend with white so that transparency compares sensibly
    const r1 = 255 + (da[i] - 255) * aa;
    const g1 = 255 + (da[i + 1] - 255) * aa;
    const b1 = 255 + (da[i + 2] - 255) * aa;
    const r2 = 255 + (db[i] - 255) * ab;
    const g2 = 255 + (db[i + 1] - 255) * ab;
    const b2 = 255 + (db[i + 2] - 255) * ab;
    const dr = r1 - r2;
    const dg = g1 - g2;
    const dbl = b1 - b2;
    const y = dr * 0.29889531 + dg * 0.58662247 + dbl * 0.11448223;
    const ii = dr * 0.59597799 - dg * 0.2741761 - dbl * 0.32180189;
    const q = dr * 0.21147017 - dg * 0.52261711 + dbl * 0.31114694;
    const delta = 0.5053 * y * y + 0.299 * ii * ii + 0.1957 * q * q;
    if (delta > maxDelta || (delta > 0 && thr === 0)) {
      count++;
      o[i] = 230;
      o[i + 1] = 0;
      o[i + 2] = 90;
      o[i + 3] = 255;
    } else {
      const lum = 255 + (r2 * 0.299 + g2 * 0.587 + b2 * 0.114 - 255) * 0.25;
      o[i] = o[i + 1] = o[i + 2] = lum;
      o[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return { canvas: outC, count };
}

function syncControls() {
  for (const b of root.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === st.mode));
  const key = st.mode === 'slider' ? 'pos' : st.mode === 'fade' ? 'fade' : st.mode === 'diff' ? 'thr' : '';
  range.parentElement.hidden = !key;
  if (key) {
    range.value = String(st[key]);
    rangeLabel.textContent = t('img.range.' + key);
  }
}

function draw() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(drawNow);
}

function drawNow() {
  syncControls();
  const { a, b } = st;
  if (!a || !b) {
    stage.hidden = true;
    stats.textContent = '';
    return;
  }
  stage.hidden = false;
  const W0 = Math.max(a.w, b.w);
  const H0 = Math.max(a.h, b.h);
  const sc = Math.min(1, Math.sqrt(MAX_PIXELS / (W0 * H0)));
  const W = Math.max(1, Math.round(W0 * sc));
  const H = Math.max(1, Math.round(H0 * sc));
  const ca = canvasOf(a, W, H, sc);
  const cb = canvasOf(b, W, H, sc);
  ca.setAttribute('role', 'img');
  cb.setAttribute('role', 'img');
  ca.setAttribute('aria-label', t('p.original') + ': ' + a.name);
  cb.setAttribute('aria-label', t('p.changed') + ': ' + b.name);
  const sizeNote = a.w !== b.w || a.h !== b.h ? t('img.sizeDiff', { a: `${a.w}×${a.h}`, b: `${b.w}×${b.h}` }) : t('img.sameSize', { s: `${a.w}×${a.h}` });
  if (st.mode === 'sbs') {
    stage.replaceChildren(
      h('div', { class: 'sbs' }, h('figure', null, h('figcaption', null, t('p.original')), ca), h('figure', null, h('figcaption', null, t('p.changed')), cb))
    );
    stats.textContent = sizeNote;
  } else if (st.mode === 'diff') {
    const d = pixelDiff(ca, cb, W, H, st.thr);
    d.canvas.setAttribute('role', 'img');
    const pct = (d.count / (W * H)) * 100;
    const label = t('img.diffStat', { p: pct < 0.01 && d.count ? '<0.01' : pct.toFixed(2), n: fmt(d.count) });
    d.canvas.setAttribute('aria-label', label);
    stage.replaceChildren(h('div', { class: 'stack' }, d.canvas));
    stats.textContent = `${label} · ${sizeNote}`;
  } else {
    const stack = h('div', { class: 'stack' }, ca, cb);
    if (st.mode === 'slider') {
      stack.style.setProperty('--p', st.pos + '%');
      cb.style.clipPath = `inset(0 0 0 ${st.pos}%)`;
      stack.append(h('div', { class: 'line' }));
    } else {
      cb.style.opacity = String(st.fade / 100);
    }
    stage.replaceChildren(stack);
    stats.textContent = sizeNote;
  }
}

function makeDrop(side) {
  const input = h('input', { type: 'file', accept: 'image/*', 'aria-label': t(side === 'a' ? 'img.dropA' : 'img.dropB') });
  const d = h('div', { class: 'drop' }, h('div', { class: 'info' }), input);
  input.addEventListener('change', () => {
    if (input.files[0]) setSide(side, input.files[0]);
    input.value = '';
  });
  d.addEventListener('dragover', (e) => {
    e.preventDefault();
    d.classList.add('drag');
  });
  d.addEventListener('dragleave', () => d.classList.remove('drag'));
  d.addEventListener('drop', (e) => {
    e.preventDefault();
    d.classList.remove('drag');
    const files = [...(e.dataTransfer ? e.dataTransfer.files : [])].filter((f) => f.type.startsWith('image/'));
    if (files[0]) setSide(side, files[0]);
    if (files[1]) setSide(side === 'a' ? 'b' : 'a', files[1]);
  });
  return d;
}

export function mount(el) {
  root = el;
  drops = { a: makeDrop('a'), b: makeDrop('b') };
  range = h('input', { type: 'range', min: '0', max: '100', step: '1', id: 'img-range' });
  rangeLabel = h('span');
  stats = h('span', { class: 'hint', role: 'status' });
  stage = h('div', { class: 'stage', hidden: true });
  const seg = h(
    'div',
    { class: 'seg', role: 'group', 'aria-label': t('img.mode') },
    MODES.map((m) => h('button', { type: 'button', 'data-mode': m, 'aria-pressed': 'false' }, t('img.mode.' + m)))
  );
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    st.mode = b.dataset.mode;
    draw();
  });
  range.addEventListener('input', () => {
    const v = Number(range.value);
    if (st.mode === 'slider') st.pos = v;
    else if (st.mode === 'fade') st.fade = v;
    else st.thr = v;
    draw();
  });
  const swap = h(
    'button',
    {
      type: 'button',
      class: 'btn',
      onclick: () => {
        [st.a, st.b] = [st.b, st.a];
        drawDrop('a');
        drawDrop('b');
        draw();
      },
    },
    h('span', { html: icon('swap') }),
    t('p.swap')
  );
  root.append(
    h('div', { class: 'bar' }, seg, h('label', { class: 'rng', hidden: true }, rangeLabel, range), h('span', { class: 'grow' }), stats, swap),
    h('div', { class: 'panes' }, drops.a, drops.b),
    stage
  );
  drawDrop('a');
  drawDrop('b');
  syncControls();
  document.addEventListener('paste', (e) => {
    if (root.hidden || !e.clipboardData) return;
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    setSide(!st.a ? 'a' : 'b', files[0]);
  });
}
