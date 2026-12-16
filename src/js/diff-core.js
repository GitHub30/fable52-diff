// Diff engine: pure functions, no DOM. Shared by the web worker and the unit tests.
//
// Line diff: Myers O(ND) with linear space and bounded-cost heuristics,
// followed by slider compaction, similarity-based line pairing and
// word/character-level inline diff.

export const EQ = 0; // both sides, identical
export const DEL = 1; // left only
export const INS = 2; // right only
export const CHG = 3; // both sides, different
export const EQI = 4; // both sides, differ only by ignored content
export const SKA = 5; // left only, ignored (blank line)
export const SKB = 6; // right only, ignored (blank line)

const RE_NL = /\r\n|\n|\r/;

export function splitLines(text) {
  return text === '' ? [] : text.split(RE_NL);
}

// ---------------------------------------------------------------------------
// Sequence diff (integer arrays) -> change flags
// ---------------------------------------------------------------------------

const SNAKE_CNT = 20;
const K_HEUR = 4;
const HEUR_MIN_COST = 256;
const MAX_COST_MIN = 1024;
const LINE_MAX = 0x7fffffff;

function bogosqrt(n) {
  let i = 1;
  for (; n > 0; n >>= 2) i <<= 1;
  return i;
}

// Finds a split point of the edit box. Port of the classic divide step used by
// libxdiff: exact middle snake when cheap, heuristics when the cost explodes.
function split(A, B, off1, lim1, off2, lim2, kvdf, kvdb, K0, needMin, mxcost, out) {
  const dmin = off1 - lim2;
  const dmax = lim1 - off2;
  const fmid = off1 - off2;
  const bmid = lim1 - lim2;
  const odd = (fmid - bmid) & 1;
  let fmin = fmid;
  let fmax = fmid;
  let bmin = bmid;
  let bmax = bmid;
  let i1;
  let i2;
  let prev1;

  kvdf[K0 + fmid] = off1;
  kvdb[K0 + bmid] = lim1;

  for (let ec = 1; ; ec++) {
    let gotSnake = false;

    if (fmin > dmin) {
      fmin--;
      kvdf[K0 + fmin - 1] = -1;
    } else fmin++;
    if (fmax < dmax) {
      fmax++;
      kvdf[K0 + fmax + 1] = -1;
    } else fmax--;

    for (let d = fmax; d >= fmin; d -= 2) {
      if (kvdf[K0 + d - 1] >= kvdf[K0 + d + 1]) i1 = kvdf[K0 + d - 1] + 1;
      else i1 = kvdf[K0 + d + 1];
      prev1 = i1;
      i2 = i1 - d;
      while (i1 < lim1 && i2 < lim2 && A[i1] === B[i2]) {
        i1++;
        i2++;
      }
      if (i1 - prev1 > SNAKE_CNT) gotSnake = true;
      kvdf[K0 + d] = i1;
      if (odd && bmin <= d && d <= bmax && kvdb[K0 + d] <= i1) {
        out.i1 = i1;
        out.i2 = i2;
        out.lo = out.hi = 1;
        return;
      }
    }

    if (bmin > dmin) {
      bmin--;
      kvdb[K0 + bmin - 1] = LINE_MAX;
    } else bmin++;
    if (bmax < dmax) {
      bmax++;
      kvdb[K0 + bmax + 1] = LINE_MAX;
    } else bmax--;

    for (let d = bmax; d >= bmin; d -= 2) {
      if (kvdb[K0 + d - 1] < kvdb[K0 + d + 1]) i1 = kvdb[K0 + d - 1];
      else i1 = kvdb[K0 + d + 1] - 1;
      prev1 = i1;
      i2 = i1 - d;
      while (i1 > off1 && i2 > off2 && A[i1 - 1] === B[i2 - 1]) {
        i1--;
        i2--;
      }
      if (prev1 - i1 > SNAKE_CNT) gotSnake = true;
      kvdb[K0 + d] = i1;
      if (!odd && fmin <= d && d <= fmax && i1 <= kvdf[K0 + d]) {
        out.i1 = i1;
        out.i2 = i2;
        out.lo = out.hi = 1;
        return;
      }
    }

    if (needMin) continue;

    // Cost is getting high: accept an "interesting" long snake as split point.
    if (gotSnake && ec > HEUR_MIN_COST) {
      let best = 0;
      for (let d = fmax; d >= fmin; d -= 2) {
        const dd = d > fmid ? d - fmid : fmid - d;
        i1 = kvdf[K0 + d];
        i2 = i1 - d;
        const v = i1 - off1 + (i2 - off2) - dd;
        if (
          v > K_HEUR * ec &&
          v > best &&
          off1 + SNAKE_CNT <= i1 &&
          i1 < lim1 &&
          off2 + SNAKE_CNT <= i2 &&
          i2 < lim2
        ) {
          for (let k = 1; A[i1 - k] === B[i2 - k]; k++) {
            if (k === SNAKE_CNT) {
              best = v;
              out.i1 = i1;
              out.i2 = i2;
              break;
            }
          }
        }
      }
      if (best > 0) {
        out.lo = 1;
        out.hi = 0;
        return;
      }
      for (let d = bmax; d >= bmin; d -= 2) {
        const dd = d > bmid ? d - bmid : bmid - d;
        i1 = kvdb[K0 + d];
        i2 = i1 - d;
        const v = lim1 - i1 + (lim2 - i2) - dd;
        if (
          v > K_HEUR * ec &&
          v > best &&
          off1 < i1 &&
          i1 <= lim1 - SNAKE_CNT &&
          off2 < i2 &&
          i2 <= lim2 - SNAKE_CNT
        ) {
          for (let k = 0; A[i1 + k] === B[i2 + k]; k++) {
            if (k === SNAKE_CNT - 1) {
              best = v;
              out.i1 = i1;
              out.i2 = i2;
              break;
            }
          }
        }
      }
      if (best > 0) {
        out.lo = 0;
        out.hi = 1;
        return;
      }
    }

    // Enough is enough: take the furthest reaching path.
    if (ec >= mxcost) {
      let fbest = -1;
      let fbest1 = -1;
      for (let d = fmax; d >= fmin; d -= 2) {
        i1 = Math.min(kvdf[K0 + d], lim1);
        i2 = i1 - d;
        if (lim2 < i2) {
          i1 = lim2 + d;
          i2 = lim2;
        }
        if (fbest < i1 + i2) {
          fbest = i1 + i2;
          fbest1 = i1;
        }
      }
      let bbest = LINE_MAX;
      let bbest1 = LINE_MAX;
      for (let d = bmax; d >= bmin; d -= 2) {
        i1 = Math.max(off1, kvdb[K0 + d]);
        i2 = i1 - d;
        if (i2 < off2) {
          i1 = off2 + d;
          i2 = off2;
        }
        if (i1 + i2 < bbest) {
          bbest = i1 + i2;
          bbest1 = i1;
        }
      }
      if (lim1 + lim2 - bbest < fbest - (off1 + off2)) {
        out.i1 = fbest1;
        out.i2 = fbest - fbest1;
        out.lo = 1;
        out.hi = 0;
      } else {
        out.i1 = bbest1;
        out.i2 = bbest - bbest1;
        out.lo = 0;
        out.hi = 1;
      }
      return;
    }
  }
}

function core(A, na, B, nb, ca, ia, cb, ib) {
  const K0 = nb + 1;
  const size = na + nb + 3;
  const kvdf = new Int32Array(size);
  const kvdb = new Int32Array(size);
  let mxcost = bogosqrt(size);
  if (mxcost < MAX_COST_MIN) mxcost = MAX_COST_MIN;
  const st = [0, na, 0, nb, 0];
  const out = { i1: 0, i2: 0, lo: 0, hi: 0 };
  while (st.length) {
    const needMin = st.pop();
    let lim2 = st.pop();
    let off2 = st.pop();
    let lim1 = st.pop();
    let off1 = st.pop();
    while (off1 < lim1 && off2 < lim2 && A[off1] === B[off2]) {
      off1++;
      off2++;
    }
    while (off1 < lim1 && off2 < lim2 && A[lim1 - 1] === B[lim2 - 1]) {
      lim1--;
      lim2--;
    }
    if (off1 === lim1) {
      for (; off2 < lim2; off2++) cb[ib[off2]] = 1;
    } else if (off2 === lim2) {
      for (; off1 < lim1; off1++) ca[ia[off1]] = 1;
    } else {
      split(A, B, off1, lim1, off2, lim2, kvdf, kvdb, K0, needMin, mxcost, out);
      const i1 = out.i1;
      const i2 = out.i2;
      st.push(i1, lim1, i2, lim2, out.hi);
      st.push(off1, i1, off2, i2, out.lo);
    }
  }
}

/**
 * Diff two integer sequences.
 * @param {Int32Array} a
 * @param {Int32Array} b
 * @returns {[Uint8Array, Uint8Array]} change flags for a and b
 */
export function seqDiff(a, b) {
  const n = a.length;
  const m = b.length;
  const ca = new Uint8Array(n);
  const cb = new Uint8Array(m);
  let s = 0;
  const lim = Math.min(n, m);
  while (s < lim && a[s] === b[s]) s++;
  let ea = n;
  let eb = m;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) {
    ea--;
    eb--;
  }
  if (s === ea) {
    for (let j = s; j < eb; j++) cb[j] = 1;
    return [ca, cb];
  }
  if (s === eb) {
    for (let i = s; i < ea; i++) ca[i] = 1;
    return [ca, cb];
  }
  // Elements that never occur on the other side are changes for sure; dropping
  // them keeps the result exact and makes very different inputs cheap.
  let maxId = 0;
  for (let i = s; i < ea; i++) if (a[i] > maxId) maxId = a[i];
  for (let j = s; j < eb; j++) if (b[j] > maxId) maxId = b[j];
  const inA = new Uint8Array(maxId + 1);
  const inB = new Uint8Array(maxId + 1);
  for (let i = s; i < ea; i++) inA[a[i]] = 1;
  for (let j = s; j < eb; j++) inB[b[j]] = 1;
  const ra = new Int32Array(ea - s);
  const ia = new Int32Array(ea - s);
  let na = 0;
  for (let i = s; i < ea; i++) {
    if (inB[a[i]]) {
      ra[na] = a[i];
      ia[na++] = i;
    } else ca[i] = 1;
  }
  const rb = new Int32Array(eb - s);
  const ib = new Int32Array(eb - s);
  let nb = 0;
  for (let j = s; j < eb; j++) {
    if (inA[b[j]]) {
      rb[nb] = b[j];
      ib[nb++] = j;
    } else cb[j] = 1;
  }
  if (na === 0 || nb === 0) {
    for (let k = 0; k < na; k++) ca[ia[k]] = 1;
    for (let k = 0; k < nb; k++) cb[ib[k]] = 1;
    return [ca, cb];
  }
  core(ra, na, rb, nb, ca, ia, cb, ib);
  return [ca, cb];
}

// ---------------------------------------------------------------------------
// Slider compaction: move ambiguous insert/delete groups to the nicest spot
// ---------------------------------------------------------------------------

const RE_CLOSER = /^\s*(?:[}\])]|end\b|fi\b|done\b|esac\b|<\/)/;
const RE_OPENER = /[{([]\s*$/;
const RE_BLANK = /^\s*$/;

function indentOf(s) {
  let w = 0;
  for (let i = 0; i < s.length && w < 40; i++) {
    const c = s.charCodeAt(i);
    if (c === 32) w++;
    else if (c === 9) w += 4;
    else break;
  }
  return w;
}

function shiftScore(L, s, e) {
  const first = L[s];
  const last = L[e - 1];
  let sc = 0;
  if (RE_BLANK.test(first)) sc += 40;
  else sc += indentOf(first) * 10;
  if (RE_BLANK.test(last)) sc -= 5;
  if (RE_CLOSER.test(first)) sc += 20;
  if (RE_OPENER.test(last)) sc += 20;
  return sc;
}

// Slides pure (one-sided) change groups of x. L are the raw lines of x.
function compact(x, cx, cy, L) {
  const nx = x.length;
  const ny = cy.length;
  let i = 0;
  let j = 0;
  for (;;) {
    while (i < nx && j < ny && !cx[i] && !cy[j]) {
      i++;
      j++;
    }
    let ie = i;
    while (ie < nx && cx[ie]) ie++;
    let je = j;
    while (je < ny && cy[je]) je++;
    if (ie === i && je === j) break;
    if (je === j && ie > i) {
      const s = i;
      const e = ie;
      let up = 0;
      while (
        up < 100 &&
        s - up - 1 >= 0 &&
        j - up - 1 >= 0 &&
        !cx[s - up - 1] &&
        x[s - up - 1] === x[e - up - 1] &&
        (j - up - 2 < 0 || !cy[j - up - 2])
      ) {
        up++;
      }
      let down = 0;
      while (
        down < 100 &&
        e + down < nx &&
        !cx[e + down] &&
        x[s + down] === x[e + down] &&
        (j + down + 1 >= ny || !cy[j + down + 1])
      ) {
        down++;
      }
      if (up || down) {
        let bestK = 0;
        let bestS = Infinity;
        for (let k = -up; k <= down; k++) {
          const sc = shiftScore(L, s + k, e + k);
          if (sc <= bestS) {
            bestS = sc;
            bestK = k;
          }
        }
        if (bestK !== 0) {
          for (let k = s; k < e; k++) cx[k] = 0;
          for (let k = s + bestK; k < e + bestK; k++) cx[k] = 1;
          ie = e + bestK;
          je = j + bestK;
        }
      }
    }
    i = ie;
    j = je;
  }
}

// ---------------------------------------------------------------------------
// Tokenizers for inline diffs
// ---------------------------------------------------------------------------

const CJK = '\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\uff66-\\uff9f';
const RE_WORD_TOKEN = new RegExp(`[${CJK}]|(?:(?![${CJK}])[\\p{L}\\p{M}\\p{N}_])+|\\s+|[^]`, 'gu');
const RE_GRAPHEME_FALLBACK = /[^][\p{M}‍︎️]*/gu;
const RE_ASCII = /^[\x00-\x7f]*$/;
const RE_WS_ONLY = /^\s+$/;
const RE_ALNUM = /[\p{L}\p{N}]/u;

let graphemeSegmenter;
function getSegmenter() {
  if (graphemeSegmenter === undefined) {
    graphemeSegmenter =
      typeof Intl !== 'undefined' && Intl.Segmenter
        ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
        : null;
  }
  return graphemeSegmenter;
}

/** @returns {number[]} token start offsets (ascending), tokens end where the next starts */
function tokenize(s, prec) {
  const offs = [];
  if (prec === 'char') {
    if (RE_ASCII.test(s)) {
      for (let i = 0; i < s.length; i++) offs.push(i);
      return offs;
    }
    const seg = getSegmenter();
    if (seg) {
      for (const g of seg.segment(s)) offs.push(g.index);
      return offs;
    }
    RE_GRAPHEME_FALLBACK.lastIndex = 0;
    let m;
    while ((m = RE_GRAPHEME_FALLBACK.exec(s)) && m[0].length) offs.push(m.index);
    return offs;
  }
  RE_WORD_TOKEN.lastIndex = 0;
  let m;
  while ((m = RE_WORD_TOKEN.exec(s))) offs.push(m.index);
  return offs;
}

// ---------------------------------------------------------------------------
// Normalisation (ignore rules)
// ---------------------------------------------------------------------------

export function compileRules(rules) {
  const out = [];
  if (!rules) return out;
  for (const r of rules) {
    if (!r || !r.src || r.off) continue;
    try {
      const re = new RegExp(r.src, r.i ? 'gi' : 'g');
      out.push(re);
    } catch {
      // invalid patterns are reported by the UI; ignore here
    }
  }
  return out;
}

function makeNormalizer(o, rules) {
  const ws = o.ws || 'none';
  const ic = !!o.ic;
  if (!rules.length && ws === 'none' && !ic) return null;
  return (s) => {
    for (let k = 0; k < rules.length; k++) {
      rules[k].lastIndex = 0;
      s = s.replace(rules[k], '');
    }
    if (ws === 'trim') s = s.trim();
    else if (ws === 'amount') s = s.trim().replace(/\s+/g, ' ');
    else if (ws === 'all') s = s.replace(/\s+/g, '');
    if (ic) s = s.toLowerCase();
    return s;
  };
}

function ignoredMask(s, rules) {
  // returns Uint8Array mask of ignored chars, or null
  let mask = null;
  for (let k = 0; k < rules.length; k++) {
    const re = rules[k];
    re.lastIndex = 0;
    let m;
    let guard = 0;
    while ((m = re.exec(s)) && guard++ < 10000) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      if (!mask) mask = new Uint8Array(s.length);
      mask.fill(1, m.index, m.index + m[0].length);
    }
  }
  return mask;
}

// ---------------------------------------------------------------------------
// Inline (intra-line) diff
// ---------------------------------------------------------------------------

function prepSide(s, prec, o, rules, ids) {
  const offs = tokenize(s, prec);
  const nt = offs.length;
  const mask = rules.length ? ignoredMask(s, rules) : null;
  const ws = o.ws || 'none';
  let lead = 0;
  let trail = nt;
  if (ws === 'trim' || ws === 'amount') {
    while (lead < nt && RE_WS_ONLY.test(s.slice(offs[lead], lead + 1 < nt ? offs[lead + 1] : s.length))) lead++;
    while (trail > lead && RE_WS_ONLY.test(s.slice(offs[trail - 1], trail < nt ? offs[trail] : s.length))) trail--;
  }
  const seq = new Int32Array(nt);
  const map = new Int32Array(nt);
  let ns = 0;
  for (let k = lead; k < trail; k++) {
    const st = offs[k];
    const en = k + 1 < nt ? offs[k + 1] : s.length;
    if (mask && mask[st]) continue;
    let key = s.slice(st, en);
    if (ws !== 'none' && RE_WS_ONLY.test(key)) {
      if (ws === 'all') continue;
      if (ws === 'amount') key = ' ';
    }
    if (o.ic) key = key.toLowerCase();
    let id = ids.get(key);
    if (id === undefined) {
      id = ids.size;
      ids.set(key, id);
    }
    seq[ns] = id;
    map[ns++] = k;
  }
  return { offs, seq: seq.subarray(0, ns), map, len: s.length };
}

function tokLen(side, k0, k1) {
  // char length of seq elements [k0, k1)
  let n = 0;
  for (let k = k0; k < k1; k++) {
    const t = side.map[k];
    n += (t + 1 < side.offs.length ? side.offs[t + 1] : side.len) - side.offs[t];
  }
  return n;
}

function tokText(s, side, k) {
  const t = side.map[k];
  return s.slice(side.offs[t], t + 1 < side.offs.length ? side.offs[t + 1] : side.len);
}

function flagsToRanges(side, f) {
  const out = [];
  const n = side.seq.length;
  for (let k = 0; k < n; k++) {
    if (!f[k]) continue;
    const t = side.map[k];
    const st = side.offs[t];
    const en = t + 1 < side.offs.length ? side.offs[t + 1] : side.len;
    if (out.length && out[out.length - 1] === st) out[out.length - 1] = en;
    else out.push(st, en);
  }
  return out;
}

/**
 * Inline diff of two lines.
 * @returns {[number[], number[]] | null} flat [start,end,...] ranges for each side,
 *          or null when the lines have nothing in common (highlight whole line).
 */
export function inlineDiff(s, t, o, rules) {
  const prec = o.prec === 'char' ? 'char' : 'word';
  const ids = new Map();
  const A = prepSide(s, prec, o, rules || [], ids);
  const B = prepSide(t, prec, o, rules || [], ids);
  const na = A.seq.length;
  const nb = B.seq.length;
  if (na === 0 && nb === 0) return [[], []];
  const [fa, fb] = seqDiff(A.seq, B.seq);

  // segments: [isEq, a0, a1, b0, b1]
  const segs = [];
  let i = 0;
  let j = 0;
  while (i < na || j < nb) {
    const a0 = i;
    const b0 = j;
    if (i < na && j < nb && !fa[i] && !fb[j]) {
      while (i < na && j < nb && !fa[i] && !fb[j]) {
        i++;
        j++;
      }
      segs.push(1, a0, i, b0, j);
    } else {
      while (i < na && fa[i]) i++;
      while (j < nb && fb[j]) j++;
      if (i === a0 && j === b0) break;
      segs.push(0, a0, i, b0, j);
    }
  }
  let anyEq = false;
  for (let k = 0; k < segs.length; k += 5) {
    if (!segs[k]) continue;
    const hasPrev = k >= 5 && !segs[k - 5];
    const hasNext = k + 5 < segs.length && !segs[k + 5];
    let absorb = false;
    if (hasPrev && hasNext) {
      const eqLen = tokLen(A, segs[k + 1], segs[k + 2]);
      if (prec === 'char') {
        const p = Math.max(tokLen(A, segs[k - 4], segs[k - 3]), tokLen(B, segs[k - 2], segs[k - 1]));
        const q = Math.max(tokLen(A, segs[k + 6], segs[k + 7]), tokLen(B, segs[k + 8], segs[k + 9]));
        absorb = eqLen <= p && eqLen <= q;
      } else {
        let wsOnly = true;
        let alnum = false;
        for (let x = segs[k + 1]; x < segs[k + 2]; x++) {
          const tx = tokText(s, A, x);
          if (!RE_WS_ONLY.test(tx)) wsOnly = false;
          if (RE_ALNUM.test(tx)) alnum = true;
        }
        absorb = wsOnly || (eqLen <= 2 && !alnum);
      }
    }
    if (absorb) {
      for (let x = segs[k + 1]; x < segs[k + 2]; x++) fa[x] = 1;
      for (let x = segs[k + 3]; x < segs[k + 4]; x++) fb[x] = 1;
    } else anyEq = true;
  }
  if (!anyEq) return null;
  return [flagsToRanges(A, fa), flagsToRanges(B, fb)];
}

// ---------------------------------------------------------------------------
// Line similarity and pairing inside change blocks
// ---------------------------------------------------------------------------

const PAIR_THRESHOLD = 0.35;
const PAIR_LIMIT = 250000;

function bagOf(s) {
  const bag = new Map();
  let total = 0;
  RE_WORD_TOKEN.lastIndex = 0;
  let m;
  while ((m = RE_WORD_TOKEN.exec(s))) {
    const tk = m[0];
    const c = tk.charCodeAt(0);
    if (c === 32 || c === 9 || RE_WS_ONLY.test(tk)) continue;
    const w = tk.length > 1 || RE_ALNUM.test(tk) ? 1 : 0.25;
    total += w;
    bag.set(tk, (bag.get(tk) || 0) + w);
  }
  return { bag, total, s };
}

function similarity(x, y) {
  const s = x.s;
  const t = y.s;
  if (s === t) return 1;
  const ls = s.length;
  const lt = t.length;
  if (!ls || !lt) return 0;
  // common prefix + suffix ratio
  const mn = Math.min(ls, lt);
  let p = 0;
  while (p < mn && s.charCodeAt(p) === t.charCodeAt(p)) p++;
  let q = 0;
  while (q < mn - p && s.charCodeAt(ls - 1 - q) === t.charCodeAt(lt - 1 - q)) q++;
  const affix = (p + q) / Math.max(ls, lt);
  // weighted bag-of-tokens Dice coefficient
  let common = 0;
  const [small, big] = x.bag.size <= y.bag.size ? [x.bag, y.bag] : [y.bag, x.bag];
  for (const [k, w] of small) {
    const w2 = big.get(k);
    if (w2) common += Math.min(w, w2);
  }
  const dice = x.total + y.total > 0 ? (2 * common) / (x.total + y.total) : 0;
  return Math.max(affix, dice);
}

/**
 * Pair deleted and inserted lines of one change block.
 * @returns {number[]} flat triples [ai, bj, paired] (index -1 = none)
 */
export function pairBlock(dels, ins, simOf) {
  const n = dels.length;
  const m = ins.length;
  const out = [];
  if (n * m > PAIR_LIMIT) {
    const k = Math.min(n, m);
    for (let x = 0; x < k; x++) out.push(dels[x], ins[x], simOf(x, x) >= PAIR_THRESHOLD ? 1 : 0);
    for (let x = k; x < n; x++) out.push(dels[x], -1, 0);
    for (let x = k; x < m; x++) out.push(-1, ins[x], 0);
    return out;
  }
  const W = m + 1;
  const dp = new Float32Array((n + 1) * W);
  const mv = new Uint8Array((n + 1) * W);
  for (let i = 1; i <= n; i++) {
    const row = i * W;
    const prev = row - W;
    for (let j = 1; j <= m; j++) {
      let best = dp[prev + j];
      let move = 2;
      const l = dp[row + j - 1];
      if (l > best) {
        best = l;
        move = 3;
      }
      const sm = simOf(i - 1, j - 1);
      if (sm >= PAIR_THRESHOLD) {
        const d = dp[prev + j - 1] + sm;
        if (d >= best) {
          best = d;
          move = 1;
        }
      }
      dp[row + j] = best;
      mv[row + j] = move;
    }
  }
  const pairs = [];
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    const move = mv[i * W + j];
    if (move === 1) {
      pairs.push(i - 1, j - 1);
      i--;
      j--;
    } else if (move === 2) i--;
    else j--;
  }
  let pi = 0;
  let pj = 0;
  const flushGap = (ti, tj) => {
    const gap = Math.max(ti - pi, tj - pj);
    for (let k = 0; k < gap; k++) {
      out.push(pi + k < ti ? dels[pi + k] : -1, pj + k < tj ? ins[pj + k] : -1, 0);
    }
  };
  for (let k = pairs.length - 2; k >= 0; k -= 2) {
    const ti = pairs[k];
    const tj = pairs[k + 1];
    flushGap(ti, tj);
    out.push(dels[ti], ins[tj], 1);
    pi = ti + 1;
    pj = tj + 1;
  }
  flushGap(n, m);
  return out;
}

// ---------------------------------------------------------------------------
// Full text diff
// ---------------------------------------------------------------------------

/**
 * @typedef {Object} DiffOptions
 * @property {'word'|'char'} [prec]
 * @property {boolean} [ic] ignore case
 * @property {'none'|'trim'|'amount'|'all'} [ws]
 * @property {boolean} [blank] ignore blank lines
 * @property {{src:string,i?:boolean,off?:boolean}[]} [rules]
 */

/**
 * Compute a line diff with inline highlights.
 * rows: Int32Array of [type, aIndex, bIndex] triples.
 * inl:  Int32Array stream of [rowIndex, nA, nB, ...aRanges(2*nA), ...bRanges(2*nB)].
 * hunks: Int32Array of [rowStart, rowEnd, aStart, aEnd, bStart, bEnd].
 */
export function computeDiff(aText, bText, o = {}) {
  const A = splitLines(aText);
  const B = splitLines(bText);
  const n = A.length;
  const m = B.length;
  const rules = compileRules(o.rules);
  const norm = makeNormalizer(o, rules);
  const blank = !!o.blank;

  // intern lines
  const ids = new Map();
  let a = new Int32Array(n);
  let b = new Int32Array(m);
  const skA = blank ? new Uint8Array(n) : null;
  const skB = blank ? new Uint8Array(m) : null;
  const intern = (L, out, sk) => {
    for (let i = 0; i < L.length; i++) {
      const raw = L[i];
      if (sk && RE_BLANK.test(raw)) sk[i] = 1;
      const k = norm ? norm(raw) : raw;
      let id = ids.get(k);
      if (id === undefined) {
        id = ids.size;
        ids.set(k, id);
      }
      out[i] = id;
    }
  };
  intern(A, a, skA);
  intern(B, b, skB);

  let ca;
  let cb;
  if (blank) {
    // diff without blank lines, then map flags back
    const fa = [];
    const fb = [];
    for (let i = 0; i < n; i++) if (!skA[i]) fa.push(i);
    for (let j = 0; j < m; j++) if (!skB[j]) fb.push(j);
    const xa = new Int32Array(fa.length);
    const xb = new Int32Array(fb.length);
    const La = new Array(fa.length);
    const Lb = new Array(fb.length);
    for (let k = 0; k < fa.length; k++) {
      xa[k] = a[fa[k]];
      La[k] = A[fa[k]];
    }
    for (let k = 0; k < fb.length; k++) {
      xb[k] = b[fb[k]];
      Lb[k] = B[fb[k]];
    }
    const [ya, yb] = seqDiff(xa, xb);
    compact(xa, ya, yb, La);
    compact(xb, yb, ya, Lb);
    ca = new Uint8Array(n);
    cb = new Uint8Array(m);
    for (let k = 0; k < fa.length; k++) ca[fa[k]] = ya[k];
    for (let k = 0; k < fb.length; k++) cb[fb[k]] = yb[k];
  } else {
    [ca, cb] = seqDiff(a, b);
    compact(a, ca, cb, A);
    compact(b, cb, ca, B);
  }
  a = b = null;

  const rows = [];
  const inl = [];
  let nDel = 0;
  let nIns = 0;
  const bagA = new Map();
  const bagB = new Map();
  // similarity is measured on what is actually compared (ignored parts removed)
  const simKey = (raw) => {
    let s = raw;
    for (let k = 0; k < rules.length; k++) {
      rules[k].lastIndex = 0;
      s = s.replace(rules[k], '');
    }
    if (o.ic) s = s.toLowerCase();
    return s.trim();
  };
  const getBag = (cache, L, idx) => {
    let v = cache.get(idx);
    if (!v) {
      v = bagOf(simKey(L[idx]));
      cache.set(idx, v);
    }
    return v;
  };

  const pushChange = (ai, bj, paired) => {
    if (ai >= 0 && bj >= 0) {
      if (A[ai] === B[bj]) {
        // the fast path for huge inputs can miss a match that pairing then
        // finds: identical lines are never reported as changed
        rows.push(EQ, ai, bj);
        return;
      }
      if (paired) {
        const r = inlineDiff(A[ai], B[bj], o, rules);
        if (r && (r[0].length || r[1].length)) {
          inl.push(rows.length / 3, r[0].length / 2, r[1].length / 2);
          for (let k = 0; k < r[0].length; k++) inl.push(r[0][k]);
          for (let k = 0; k < r[1].length; k++) inl.push(r[1][k]);
        }
      }
      rows.push(CHG, ai, bj);
      nDel++;
      nIns++;
    } else if (ai >= 0) {
      rows.push(DEL, ai, -1);
      nDel++;
    } else {
      rows.push(INS, -1, bj);
      nIns++;
    }
  };

  const emitBlock = (i0, i1, j0, j1) => {
    let dels;
    let ins;
    if (blank) {
      dels = [];
      ins = [];
      for (let i = i0; i < i1; i++) if (!skA[i]) dels.push(i);
      for (let j = j0; j < j1; j++) if (!skB[j]) ins.push(j);
    } else {
      // fast paths for pure blocks
      if (j0 === j1) {
        for (let i = i0; i < i1; i++) {
          rows.push(DEL, i, -1);
        }
        nDel += i1 - i0;
        return;
      }
      if (i0 === i1) {
        for (let j = j0; j < j1; j++) {
          rows.push(INS, -1, j);
        }
        nIns += j1 - j0;
        return;
      }
      dels = new Array(i1 - i0);
      ins = new Array(j1 - j0);
      for (let i = i0; i < i1; i++) dels[i - i0] = i;
      for (let j = j0; j < j1; j++) ins[j - j0] = j;
    }
    let pa = i0;
    let pb = j0;
    const flushSkipped = (ta, tb) => {
      // lines in [pa, ta) and [pb, tb) are all skipped blanks
      while (pa < ta && pb < tb) {
        rows.push(A[pa] === B[pb] ? EQ : EQI, pa, pb);
        pa++;
        pb++;
      }
      for (; pa < ta; pa++) rows.push(SKA, pa, -1);
      for (; pb < tb; pb++) rows.push(SKB, -1, pb);
    };
    let triples;
    if (!dels.length || !ins.length) {
      triples = [];
      for (const i of dels) triples.push(i, -1, 0);
      for (const j of ins) triples.push(-1, j, 0);
    } else {
      triples = pairBlock(dels, ins, (x, y) =>
        similarity(getBag(bagA, A, dels[x]), getBag(bagB, B, ins[y]))
      );
    }
    for (let k = 0; k < triples.length; k += 3) {
      const ai = triples[k];
      const bj = triples[k + 1];
      if (blank) flushSkipped(ai >= 0 ? ai : pa, bj >= 0 ? bj : pb);
      pushChange(ai, bj, triples[k + 2]);
      if (ai >= 0) pa = ai + 1;
      if (bj >= 0) pb = bj + 1;
    }
    if (blank) flushSkipped(i1, j1);
    if (bagA.size > 5000) bagA.clear();
    if (bagB.size > 5000) bagB.clear();
  };

  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && !ca[i] && !cb[j] && !(blank && (skA[i] || skB[j]))) {
      rows.push(A[i] === B[j] ? EQ : EQI, i, j);
      i++;
      j++;
      continue;
    }
    const i0 = i;
    const j0 = j;
    while (i < n && (ca[i] || (blank && skA[i]))) i++;
    while (j < m && (cb[j] || (blank && skB[j]))) j++;
    if (i === i0 && j === j0) {
      // inconsistent flags (must not happen); recover without looping forever
      if (i < n) i++;
      else j++;
      if (i > i0) ca[i0] = 1;
      else cb[j0] = 1;
    }
    emitBlock(i0, i, j0, j);
  }

  // hunks
  const hunks = [];
  let aPos = 0;
  let bPos = 0;
  let open = -1;
  let hA = 0;
  let hB = 0;
  const nRows = rows.length / 3;
  for (let r = 0; r < nRows; r++) {
    const t = rows[r * 3];
    const isChange = t === DEL || t === INS || t === CHG;
    if (isChange) {
      if (open < 0) {
        open = r;
        hA = aPos;
        hB = bPos;
      }
    } else if (open >= 0) {
      hunks.push(open, r, hA, aPos, hB, bPos);
      open = -1;
    }
    const ai = rows[r * 3 + 1];
    const bi = rows[r * 3 + 2];
    if (ai >= 0) aPos = ai + 1;
    if (bi >= 0) bPos = bi + 1;
  }
  if (open >= 0) hunks.push(open, nRows, hA, aPos, hB, bPos);

  return {
    rows: Int32Array.from(rows),
    inl: Int32Array.from(inl),
    hunks: Int32Array.from(hunks),
    stats: { del: nDel, add: nIns, hunks: hunks.length / 6, a: n, b: m },
  };
}

// ---------------------------------------------------------------------------
// Unified patch text
// ---------------------------------------------------------------------------

/**
 * Build a unified diff ("patch") from a computed diff.
 * Ignored differences inside hunks are emitted as real changes so that the
 * patch stays applicable.
 */
export function unifiedPatch(A, B, rows, hunks, labelA, labelB, ctx = 3) {
  const nRows = rows.length / 3;
  // In our line model a trailing "\n" yields a final empty pseudo line.
  const aEol = A.length > 0 && A[A.length - 1] === '';
  const bEol = B.length > 0 && B[B.length - 1] === '';
  const aLast = aEol ? A.length - 1 : A.length; // number of real lines
  const bLast = bEol ? B.length - 1 : B.length;
  // The patch describes the real files, so it is rebuilt from the row
  // alignment line by line: rows that only look equal on screen (ignored
  // differences, a missing final newline) still become -/+ lines here.
  const kind = []; // 0 context, 1 removed, 2 added
  const ia = [];
  const ib = [];
  for (let r = 0; r < nRows; r++) {
    const ai = rows[r * 3 + 1];
    const bi = rows[r * 3 + 2];
    const realA = ai >= 0 && ai < aLast;
    const realB = bi >= 0 && bi < bLast;
    if (realA && realB && A[ai] === B[bi] && (ai === aLast - 1 && !aEol) === (bi === bLast - 1 && !bEol)) {
      kind.push(0);
      ia.push(ai);
      ib.push(bi);
      continue;
    }
    if (realA) {
      kind.push(1);
      ia.push(ai);
      ib.push(-1);
    }
    if (realB) {
      kind.push(2);
      ia.push(-1);
      ib.push(bi);
    }
  }
  const n = kind.length;
  const ranges = [];
  for (let i = 0; i < n; i++) {
    if (!kind[i]) continue;
    const s = Math.max(0, i - ctx);
    const e = Math.min(n, i + 1 + ctx);
    if (ranges.length && s <= ranges[ranges.length - 1]) ranges[ranges.length - 1] = e;
    else ranges.push(s, e);
  }
  if (!ranges.length) return '';
  // a label must stay on its header line whatever the file was called
  const label = (s) => String(s).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ');
  const out = [`--- ${label(labelA)}`, `+++ ${label(labelB)}`];
  const NOEOL = '\\ No newline at end of file';
  let pa = 0; // real lines of each side before the current position
  let pb = 0;
  let at = 0;
  for (let k = 0; k < ranges.length; k += 2) {
    const s = ranges[k];
    const e = ranges[k + 1];
    for (; at < s; at++) {
      if (kind[at] !== 2) pa++;
      if (kind[at] !== 1) pb++;
    }
    const body = [];
    let minus = [];
    let plus = [];
    let cntA = 0;
    let cntB = 0;
    const flush = () => {
      for (const l of minus) body.push(l);
      for (const l of plus) body.push(l);
      minus = [];
      plus = [];
    };
    for (let i = s; i < e; i++) {
      if (kind[i] === 0) {
        flush();
        body.push(' ' + A[ia[i]]);
        cntA++;
        cntB++;
        if (ia[i] === aLast - 1 && !aEol) body.push(NOEOL);
      } else if (kind[i] === 1) {
        minus.push('-' + A[ia[i]]);
        cntA++;
        if (ia[i] === aLast - 1 && !aEol) minus.push(NOEOL);
      } else {
        plus.push('+' + B[ib[i]]);
        cntB++;
        if (ib[i] === bLast - 1 && !bEol) plus.push(NOEOL);
      }
    }
    flush();
    const sa = cntA === 0 ? pa : pa + 1;
    const sb = cntB === 0 ? pb : pb + 1;
    out.push(`@@ -${sa}${cntA === 1 ? '' : ',' + cntA} +${sb}${cntB === 1 ? '' : ',' + cntB} @@`);
    for (const l of body) out.push(l);
    pa += cntA;
    pb += cntB;
    at = e;
  }
  return out.join('\n') + '\n';
}
