// Diff view: turns a computed diff into DOM, progressively and in chunks.
import { DEL, INS, CHG, EQI, SKA, SKB } from './diff-core.js';
import { esc, t, icon, fmt } from './util.js';

const K_ROW = 0;
const K_CTX = 1;
const K_DEL = 2;
const K_INS = 3;
const K_FOLD = 4;
const K_SKA = 5;
const K_SKB = 6;

const CTX = 3;
const MIN_FOLD = 4;
const CHUNK = 120;
const INITIAL_CHUNKS = 3;
const EAGER_ITEMS = 24000;

const HTML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const RE_ESC = /[&<>]/g;
const RE_ESC_TEST = /[&<>]/;
const escText = (s) => (RE_ESC_TEST.test(s) ? s.replace(RE_ESC, (c) => HTML_ESC[c]) : s);

/**
 * Build the display list.
 * @returns {{items:number[], folds:number[], hunkItem:Int32Array}}
 */
export function buildItems(m, view, fold, expanded) {
  const rows = m.rows;
  const nRows = rows.length / 3;
  const hunks = m.hunks;
  const nH = hunks.length / 6;
  const items = [];
  const folds = [];
  const hunkItem = new Int32Array(nH);
  const split = view === 'split';
  let vis = null;
  if (fold && nH > 0) {
    vis = new Uint8Array(nRows);
    for (let h = 0; h < nH; h++) {
      vis.fill(1, Math.max(0, hunks[h * 6] - CTX), Math.min(nRows, hunks[h * 6 + 1] + CTX));
    }
  }
  const plain = (r) => {
    if (split) items.push(K_ROW, r);
    else {
      const ty = rows[r * 3];
      items.push(ty === SKA ? K_SKA : ty === SKB ? K_SKB : K_CTX, r);
    }
  };
  let r = 0;
  let h = 0;
  while (r < nRows) {
    if (h < nH && hunks[h * 6] === r) {
      const e = hunks[h * 6 + 1];
      hunkItem[h] = items.length / 2;
      if (split) {
        for (; r < e; r++) items.push(K_ROW, r);
      } else {
        for (let x = r; x < e; x++) if (rows[x * 3 + 1] >= 0) items.push(K_DEL, x);
        for (let x = r; x < e; x++) if (rows[x * 3 + 2] >= 0) items.push(K_INS, x);
        r = e;
      }
      h++;
      continue;
    }
    if (vis && !vis[r]) {
      let e = r;
      while (e < nRows && !vis[e]) e++;
      if (e - r >= MIN_FOLD && !expanded.has(r)) {
        items.push(K_FOLD, folds.length / 2);
        folds.push(r, e);
      } else {
        for (let x = r; x < e; x++) plain(x);
      }
      r = e;
      continue;
    }
    plain(r);
    r++;
  }
  return { items, folds, hunkItem };
}

/** Line HTML with inline-diff ranges and syntax spans merged. */
export function lineHtml(text, rg, rs, rn, syn, li, tag) {
  let ts = 0;
  let te = 0;
  let tok = null;
  if (syn && li + 1 < syn.off.length) {
    ts = syn.off[li];
    te = syn.off[li + 1];
    tok = syn.tok;
  }
  if (!rn && ts === te) return escText(text);
  const len = text.length;
  let out = '';
  let pos = 0;
  let ri = 0;
  let ti = ts;
  let inR = false;
  while (pos < len) {
    let next = len;
    let nowIn = false;
    if (ri < rn) {
      const s = rg[rs + 2 * ri];
      const e = rg[rs + 2 * ri + 1];
      if (pos >= s) {
        nowIn = true;
        next = Math.min(next, e);
      } else next = Math.min(next, s);
    }
    let cls = 0;
    while (ti < te && tok[ti * 3 + 1] <= pos) ti++;
    if (ti < te) {
      const s = tok[ti * 3];
      if (pos >= s) {
        cls = tok[ti * 3 + 2];
        next = Math.min(next, tok[ti * 3 + 1]);
      } else next = Math.min(next, s);
    }
    if (next <= pos) next = pos + 1;
    if (nowIn !== inR) {
      out += nowIn ? '<' + tag + '>' : '</' + tag + '>';
      inR = nowIn;
    }
    const seg = escText(text.slice(pos, next));
    out += cls ? '<span class=k' + cls + '>' + seg + '</span>' : seg;
    pos = next;
    if (nowIn && pos >= rg[rs + 2 * ri + 1]) ri++;
  }
  if (inR) out += '</' + tag + '>';
  return out;
}

function mergeButtons(split) {
  const rv = esc(t('merge.revert'));
  const ac = esc(t('merge.accept'));
  return {
    revert: `<button type="button" class="mg" data-m="r" title="${rv}" aria-label="${rv}">${icon(split ? 'right' : 'undo')}</button>`,
    accept: `<button type="button" class="mg" data-m="l" title="${ac}" aria-label="${ac}">${icon(split ? 'left' : 'check')}</button>`,
  };
}

/** HTML for display items [from, to). */
export function itemsHtml(v, from, to) {
  const { m, items, folds, itemHunk, split } = v;
  const { A, B, rows, inl, inlPos, synA, synB } = m;
  const mg = v.noMerge ? { revert: '', accept: '' } : mergeButtons(split);
  let out = '';
  for (let k = from; k < to; k++) {
    const kind = items[k * 2];
    const ref = items[k * 2 + 1];
    if (kind === K_FOLD) {
      const n = folds[ref * 2 + 1] - folds[ref * 2];
      const label = esc(t('fold.show', { n: fmt(n) }));
      out += `<button type="button" class="fold" data-f="${folds[ref * 2]}" title="${label}" aria-label="${label}">${icon('fold')}<span>${esc(t('fold.n', { n: fmt(n) }))}</span></button>`;
      continue;
    }
    const r = ref;
    const ty = rows[r * 3];
    const ai = rows[r * 3 + 1];
    const bi = rows[r * 3 + 2];
    const hk = itemHunk.get(k);
    const hAttr = hk === undefined ? '' : ` data-h="${hk}"`;
    // every merge button gets its own spoken name: "… (change 3)"
    const mgR = hk === undefined ? '' : mg.revert.replace('">', ` (${hk + 1})">`);
    const mgA = hk === undefined ? '' : mg.accept.replace('">', ` (${hk + 1})">`);
    let la = '';
    let lb = '';
    let p = -1;
    if (ty === CHG) p = inlPos[r];
    if (split) {
      if (ai >= 0) {
        la = p >= 0 ? lineHtml(A[ai], inl, p + 3, inl[p + 1], synA, ai, 'del') : lineHtml(A[ai], null, 0, 0, synA, ai, 'del');
      }
      if (bi >= 0) {
        if (p >= 0) lb = lineHtml(B[bi], inl, p + 3 + 2 * inl[p + 1], inl[p + 2], synB, bi, 'ins');
        else if (ai >= 0 && A[ai] === B[bi] && synA === synB) lb = la;
        else lb = lineHtml(B[bi], null, 0, 0, synB, bi, 'ins');
      }
      let cl = '';
      let cr = '';
      if (ty === DEL) {
        cl = ' d';
        cr = ' x';
      } else if (ty === INS) {
        cl = ' x';
        cr = ' a';
      } else if (ty === CHG) {
        cl = ' d';
        cr = ' a';
      } else if (ty === EQI) {
        cl = cr = ' q';
      } else if (ty === SKA) {
        cl = ' q';
        cr = ' x';
      } else if (ty === SKB) {
        cl = ' x';
        cr = ' q';
      }
      out +=
        `<div class="r"${hAttr} data-r="${r}">` +
        `<span class="n${cl}"${ai >= 0 ? ` data-n="${ai + 1}"` : ''}></span><span class="t${cl}">${la}${mgR}</span>` +
        `<span class="n${cr}"${bi >= 0 ? ` data-n="${bi + 1}"` : ''}></span><span class="t${cr}">${lb}${mgA}</span></div>`;
    } else {
      let c = '';
      let na = '';
      let nb = '';
      let body = '';
      if (kind === K_DEL) {
        c = ' d';
        na = ai + 1;
        body = p >= 0 ? lineHtml(A[ai], inl, p + 3, inl[p + 1], synA, ai, 'del') : lineHtml(A[ai], null, 0, 0, synA, ai, 'del');
      } else if (kind === K_INS) {
        c = ' a';
        nb = bi + 1;
        body = p >= 0 ? lineHtml(B[bi], inl, p + 3 + 2 * inl[p + 1], inl[p + 2], synB, bi, 'ins') : lineHtml(B[bi], null, 0, 0, synB, bi, 'ins');
      } else if (kind === K_SKA) {
        c = ' q';
        na = ai + 1;
        body = lineHtml(A[ai], null, 0, 0, synA, ai, 'del');
      } else if (kind === K_SKB) {
        c = ' q';
        nb = bi + 1;
        body = lineHtml(B[bi], null, 0, 0, synB, bi, 'ins');
      } else {
        if (ty === EQI) c = ' q';
        na = ai + 1;
        nb = bi + 1;
        body = lineHtml(B[bi], null, 0, 0, synB, bi, 'ins');
      }
      out +=
        `<div class="r"${hAttr} data-r="${r}">` +
        `<span class="n${c}"${na ? ` data-n="${na}"` : ''}></span><span class="n${c}"${nb ? ` data-n="${nb}"` : ''}></span>` +
        `<span class="t${c}">${body}${hk === undefined ? '' : '<span class="mgs">' + mgR + mgA + '</span>'}</span></div>`;
    }
  }
  return out;
}

function approxWidth(s) {
  let w = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    w += c === 9 ? 4 : c > 0x2e7f ? 2 : 1;
  }
  return w;
}

const idle = window.requestIdleCallback
  ? (fn) => window.requestIdleCallback(fn, { timeout: 400 })
  : (fn) => setTimeout(fn, 60);
const cancelIdle = window.cancelIdleCallback ? (id) => window.cancelIdleCallback(id) : (id) => clearTimeout(id);

export class DiffView {
  /**
   * @param {HTMLElement} root .diff container
   * @param {{onFold:(row:number)=>void, onMerge:(hunk:number, dir:string)=>void}} cb
   */
  constructor(root, cb) {
    this.root = root;
    this.cb = cb;
    this.body = root.querySelector('.d-body');
    this.hs = root.querySelector('.hs');
    this.m = null;
    this.items = [];
    this.nItems = 0;
    this.done = 0;
    this.idleId = 0;
    this.sx = 0;
    root.addEventListener('click', (e) => {
      const f = e.target.closest('.fold');
      if (f) {
        this.cb.onFold(Number(f.dataset.f));
        return;
      }
      const b = e.target.closest('.mg');
      if (b) {
        const row = b.closest('[data-h]');
        if (row) this.cb.onMerge(Number(row.dataset.h), b.dataset.m);
      }
    });
    // keep text selection on one side in split view
    root.addEventListener('pointerdown', (e) => {
      const cell = e.target.closest('.t');
      if (!cell || !this.split) return;
      const idx = [...cell.parentNode.children].indexOf(cell);
      root.dataset.sel = idx <= 1 ? 'l' : 'r';
    });
    this.hs.addEventListener('scroll', () => {
      this.sx = this.hs.scrollLeft;
      root.style.setProperty('--sx', this.sx + 'px');
    });
    root.addEventListener(
      'wheel',
      (e) => {
        if (this.wrap || this.hs.hidden) return;
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        if (Math.abs(dx) > Math.abs(e.shiftKey ? 0 : e.deltaY) && dx) {
          this.hs.scrollLeft += dx;
          e.preventDefault();
        }
      },
      { passive: false }
    );
    let touch = null;
    root.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && !this.wrap && !this.hs.hidden) touch = { x: e.clientX, left: this.hs.scrollLeft, id: e.pointerId };
    });
    root.addEventListener('pointermove', (e) => {
      if (touch && e.pointerId === touch.id) this.hs.scrollLeft = touch.left + (touch.x - e.clientX);
    });
    const end = (e) => {
      if (touch && e.pointerId === touch.id) touch = null;
    };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
    if (window.ResizeObserver) new ResizeObserver(() => this.layoutScroll()).observe(root);
    if (window.IntersectionObserver) {
      this.io = new IntersectionObserver(
        (ents) => {
          if (ents.some((x) => x.isIntersecting)) this.more();
        },
        { rootMargin: '1500px 0px' }
      );
    }
  }

  cancel() {
    if (this.idleId) cancelIdle(this.idleId);
    this.idleId = 0;
    if (this.io) this.io.disconnect();
  }

  /**
   * @param {object} m model {A,B,rows,inl,inlPos,hunks,synA,synB}
   * @param {{view:string, fold:boolean, wrap:boolean, expanded:Set<number>}} o
   */
  render(m, o) {
    this.cancel();
    this.m = m;
    this.split = o.view === 'split';
    this.wrap = o.wrap;
    const b = buildItems(m, o.view, o.fold, o.expanded);
    this.items = b.items;
    this.folds = b.folds;
    this.hunkItem = b.hunkItem;
    this.itemHunk = new Map();
    for (let h = 0; h < b.hunkItem.length; h++) this.itemHunk.set(b.hunkItem[h], h);
    this.nItems = b.items.length / 2;
    this.done = 0;
    const root = this.root;
    root.classList.toggle('s', this.split);
    root.classList.toggle('u', !this.split);
    root.classList.toggle('nowrap', !o.wrap);
    delete root.dataset.sel;
    root.style.setProperty('--dg', String(Math.max(2, String(Math.max(m.A.length, m.B.length)).length)));
    const frag = document.createDocumentFragment();
    this.appendChunks(INITIAL_CHUNKS, frag);
    this.body.replaceChildren(frag);
    this.layoutScroll(true);
    this.schedule();
  }

  clear() {
    this.cancel();
    this.m = null;
    this.items = [];
    this.nItems = 0;
    this.done = 0;
    this.body.replaceChildren();
    this.hs.hidden = true;
  }

  appendChunks(n, target = this.body) {
    for (let i = 0; i < n && this.done < this.nItems; i++) {
      const end = Math.min(this.done + CHUNK, this.nItems);
      const d = document.createElement('div');
      d.className = 'ch';
      d.innerHTML = itemsHtml(this, this.done, end);
      target.append(d);
      this.done = end;
    }
  }

  schedule() {
    if (this.done >= this.nItems) return;
    if (this.done < EAGER_ITEMS) {
      this.idleId = idle(() => {
        this.idleId = 0;
        this.appendChunks(4);
        this.schedule();
      });
    } else if (this.io) {
      if (!this.sentinel) this.sentinel = document.createElement('div');
      this.sentinel.className = 'more';
      this.body.append(this.sentinel);
      this.io.observe(this.sentinel);
    } else {
      this.appendChunks(Infinity);
    }
  }

  more() {
    if (this.io) this.io.disconnect();
    if (this.sentinel) this.sentinel.remove();
    this.appendChunks(10);
    this.schedule();
  }

  /** Make sure the item is in the DOM. */
  ensure(itemIdx) {
    if (itemIdx < this.done) return;
    if (this.sentinel) this.sentinel.remove();
    while (this.done <= itemIdx && this.done < this.nItems) this.appendChunks(8);
    this.cancel();
    this.schedule();
  }

  ensureAll(cap = 200000) {
    this.ensure(Math.min(this.nItems, cap) - 1);
    return this.done >= this.nItems;
  }

  goHunk(k) {
    if (!this.m || k < 0 || k >= this.hunkItem.length) return;
    this.ensure(this.hunkItem[k]);
    const el = this.body.querySelector(`[data-h="${k}"]`);
    if (!el) return;
    for (const c of this.body.querySelectorAll('.cur')) c.classList.remove('cur');
    el.classList.add('cur');
    el.scrollIntoView({ block: 'center' });
    // chunk sizes settle after the first layout; correct the position once
    requestAnimationFrame(() => el.scrollIntoView({ block: 'center' }));
  }

  /** Row element for a diff row index (rendering it if necessary). */
  rowEl(r) {
    let el = this.body.querySelector(`[data-r="${r}"]`);
    if (!el) {
      for (let k = this.done; k < this.nItems; k++) {
        if (this.items[k * 2] !== K_FOLD && this.items[k * 2 + 1] === r) {
          this.ensure(k);
          break;
        }
      }
      el = this.body.querySelector(`[data-r="${r}"]`);
    }
    return el;
  }

  /** Horizontal scrolling for "no wrap" mode (virtual, shared by both sides). */
  layoutScroll(reset) {
    const hs = this.hs;
    if (!this.m || this.wrap || !this.nItems) {
      hs.hidden = true;
      this.root.style.setProperty('--sx', '0px');
      return;
    }
    const m = this.m;
    if (m.maxPx === undefined) {
      const cands = [];
      for (const L of [m.A, m.B]) {
        let best = -1;
        let bw = -1;
        const step = Math.max(1, Math.floor(L.length / 200000));
        for (let i = 0; i < L.length; i += step) {
          if (L[i].length * 2 < bw) continue;
          const w = approxWidth(L[i]);
          if (w > bw) {
            bw = w;
            best = i;
          }
        }
        if (best >= 0) cands.push(L[best]);
      }
      const cv = document.createElement('canvas').getContext('2d');
      const cs = getComputedStyle(this.body);
      cv.font = `${cs.fontSize} ${cs.fontFamily}`;
      let px = 0;
      for (const s of cands) px = Math.max(px, cv.measureText(s.replace(/\t/g, '    ')).width);
      m.maxPx = Math.ceil(px) + 24;
    }
    const cell = this.body.querySelector('.t');
    const avail = cell ? cell.clientWidth : this.root.clientWidth;
    const range = Math.max(0, m.maxPx - avail);
    if (!range) {
      hs.hidden = true;
      this.root.style.setProperty('--sx', '0px');
      return;
    }
    hs.hidden = false;
    hs.firstElementChild.style.width = hs.clientWidth + range + 'px';
    if (reset) hs.scrollLeft = Math.min(this.sx, range);
    this.root.style.setProperty('--sx', hs.scrollLeft + 'px');
  }
}
