// CSV/TSV parsing and table diff (runs in the worker; pure functions).
import { seqDiff, pairBlock, EQ, DEL, INS, CHG } from './diff-core.js';

/** Guess the delimiter from the first lines (outside quotes). */
export function detectDelimiter(text) {
  const cands = ['\t', ',', ';', '|'];
  const counts = cands.map(() => []);
  let inQ = false;
  let line = 0;
  const cur = cands.map(() => 0);
  const n = Math.min(text.length, 20000);
  for (let i = 0; i < n && line < 20; i++) {
    const ch = text[i];
    if (ch === '"') inQ = !inQ;
    else if (!inQ) {
      if (ch === '\n') {
        cands.forEach((_, k) => {
          counts[k].push(cur[k]);
          cur[k] = 0;
        });
        line++;
      } else {
        const k = cands.indexOf(ch);
        if (k >= 0) cur[k]++;
      }
    }
  }
  cands.forEach((_, k) => counts[k].push(cur[k]));
  let best = ',';
  let bestScore = 0;
  cands.forEach((c, k) => {
    const arr = counts[k].filter((x, idx) => idx < counts[k].length - 1 || x > 0);
    if (!arr.length) return;
    const nonZero = arr.filter((x) => x > 0).length;
    const total = arr.reduce((p, x) => p + x, 0);
    if (!total) return;
    const consistent = arr.every((x) => x === arr[0]) ? 2 : 1;
    // prefer delimiters present on most lines; tabs win ties (pasted from spreadsheets)
    const score = (nonZero / arr.length) * consistent * 1000 + Math.min(total, 500) + (c === '\t' ? 1 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  });
  return best;
}

/** RFC 4180-style parser with configurable delimiter. */
export function parseDelimited(text, delim = ',') {
  const rows = [];
  if (!text) return rows;
  let row = [];
  let i = 0;
  const n = text.length;
  if (text.charCodeAt(0) === 0xfeff) i = 1;
  let field = '';
  let sawAny = false;
  while (i < n) {
    const ch = text[i];
    if (ch === '"' && field === '') {
      // quoted field
      let j = i + 1;
      let buf = '';
      for (;;) {
        const q = text.indexOf('"', j);
        if (q < 0) {
          buf += text.slice(j);
          j = n;
          break;
        }
        buf += text.slice(j, q);
        if (text[q + 1] === '"') {
          buf += '"';
          j = q + 2;
        } else {
          j = q + 1;
          break;
        }
      }
      field = buf;
      i = j;
      // consume anything up to the next delimiter/newline (lenient)
      while (i < n && text[i] !== delim && text[i] !== '\n' && text[i] !== '\r') field += text[i++];
      sawAny = true;
      continue;
    }
    if (ch === delim) {
      row.push(field);
      field = '';
      sawAny = true;
      i++;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      sawAny = false;
      continue;
    }
    // plain run
    let j = i + 1;
    while (j < n) {
      const c = text[j];
      if (c === delim || c === '\n' || c === '\r') break;
      j++;
    }
    field += text.slice(i, j);
    sawAny = true;
    i = j;
  }
  if (sawAny || field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Serialize rows as TSV (quotes only where needed). */
export function toTsv(rows) {
  const out = [];
  for (const r of rows) {
    out.push(
      r
        .map((v) => {
          const s = v == null ? '' : String(v);
          return /["\t\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        })
        .join('\t')
    );
  }
  return out.join('\n');
}

/**
 * Diff two tables.
 * @returns {{rows:Int32Array, cmap:number[], header:boolean, stats:object}}
 *   rows: [type, aRow, bRow] triples (row indexes into the full tables)
 *   cmap: flat [aCol, bCol] pairs (-1 = column missing on that side)
 */
export function diffTables(ta, tb, o = {}) {
  const colsA = ta.reduce((m, r) => Math.max(m, r.length), 0);
  const colsB = tb.reduce((m, r) => Math.max(m, r.length), 0);
  const nv = (v) => {
    let s = v == null ? '' : String(v);
    if (o.trim !== false) s = s.trim();
    if (o.ic) s = s.toLowerCase();
    return s;
  };
  const header = !!o.header && ta.length > 0 && tb.length > 0;
  const cmap = [];
  if (header) {
    const ids = new Map();
    const idOf = (v, i) => {
      // unnamed columns are matched by position
      const k = nv(v) || '\u0000' + i;
      let id = ids.get(k);
      if (id === undefined) {
        id = ids.size;
        ids.set(k, id);
      }
      return id;
    };
    const ha = Int32Array.from({ length: colsA }, (_, i) => idOf(ta[0][i], i));
    const hb = Int32Array.from({ length: colsB }, (_, i) => idOf(tb[0][i], i));
    const [fa, fb] = seqDiff(ha, hb);
    let i = 0;
    let j = 0;
    while (i < colsA || j < colsB) {
      if (i < colsA && j < colsB && !fa[i] && !fb[j]) {
        cmap.push(i++, j++);
        continue;
      }
      const i0 = i;
      const j0 = j;
      while (i < colsA && fa[i]) i++;
      while (j < colsB && fb[j]) j++;
      if (i === i0 && j === j0) break;
      if (i - i0 === j - j0) {
        for (let k = 0; k < i - i0; k++) cmap.push(i0 + k, j0 + k); // renamed columns
      } else {
        for (let k = i0; k < i; k++) cmap.push(k, -1);
        for (let k = j0; k < j; k++) cmap.push(-1, k);
      }
    }
  } else {
    const c = Math.min(colsA, colsB);
    for (let k = 0; k < c; k++) cmap.push(k, k);
    for (let k = c; k < colsA; k++) cmap.push(k, -1);
    for (let k = c; k < colsB; k++) cmap.push(-1, k);
  }
  const commonA = [];
  const commonB = [];
  for (let k = 0; k < cmap.length; k += 2) {
    if (cmap[k] >= 0 && cmap[k + 1] >= 0) {
      commonA.push(cmap[k]);
      commonB.push(cmap[k + 1]);
    }
  }
  const start = header ? 1 : 0;
  const ids = new Map();
  const keyRows = (tbl, cols) => {
    const out = new Int32Array(Math.max(0, tbl.length - start));
    const norm = new Array(out.length);
    for (let r = start; r < tbl.length; r++) {
      const row = tbl[r];
      const vals = cols.map((c) => nv(row[c]));
      norm[r - start] = vals;
      const k = vals.join('\u001f');
      let id = ids.get(k);
      if (id === undefined) {
        id = ids.size;
        ids.set(k, id);
      }
      out[r - start] = id;
    }
    return [out, norm];
  };
  const [a, normA] = keyRows(ta, commonA);
  const [b, normB] = keyRows(tb, commonB);
  const [ca, cb] = seqDiff(a, b);
  const nCommon = commonA.length;
  const sim = (x, y) => {
    if (!nCommon) return 0;
    const va = normA[x];
    const vb = normB[y];
    let eq = 0;
    let nonEmpty = 0;
    for (let k = 0; k < nCommon; k++) {
      if (va[k] === vb[k]) {
        eq++;
        if (va[k] !== '') nonEmpty++;
      }
    }
    return nonEmpty ? eq / nCommon : 0;
  };
  const rows = [];
  let add = 0;
  let del = 0;
  let chg = 0;
  let cells = 0;
  let i = 0;
  let j = 0;
  const n = a.length;
  const m = b.length;
  while (i < n || j < m) {
    if (i < n && j < m && !ca[i] && !cb[j]) {
      rows.push(EQ, start + i++, start + j++);
      continue;
    }
    const i0 = i;
    const j0 = j;
    while (i < n && ca[i]) i++;
    while (j < m && cb[j]) j++;
    if (i === i0 && j === j0) break;
    const dels = [];
    const ins = [];
    for (let k = i0; k < i; k++) dels.push(k);
    for (let k = j0; k < j; k++) ins.push(k);
    let triples;
    if (!dels.length || !ins.length) {
      triples = [];
      for (const k of dels) triples.push(k, -1, 0);
      for (const k of ins) triples.push(-1, k, 0);
    } else {
      triples = pairBlock(dels, ins, (x, y) => sim(dels[x], ins[y]));
    }
    // unrelated rows are listed separately (removed first, then added)
    const pendingIns = [];
    for (let k = 0; k < triples.length; k += 3) {
      const x = triples[k];
      const y = triples[k + 1];
      if (x >= 0 && y >= 0 && triples[k + 2]) {
        for (const q of pendingIns) rows.push(INS, -1, start + q);
        add += pendingIns.length;
        pendingIns.length = 0;
        rows.push(CHG, start + x, start + y);
        chg++;
        for (let c = 0; c < nCommon; c++) if (normA[x][c] !== normB[y][c]) cells++;
      } else {
        if (x >= 0) {
          rows.push(DEL, start + x, -1);
          del++;
        }
        if (y >= 0) pendingIns.push(y);
      }
    }
    for (const q of pendingIns) rows.push(INS, -1, start + q);
    add += pendingIns.length;
  }
  let colsAdded = 0;
  let colsRemoved = 0;
  for (let k = 0; k < cmap.length; k += 2) {
    if (cmap[k] < 0) colsAdded++;
    else if (cmap[k + 1] < 0) colsRemoved++;
  }
  return {
    rows: Int32Array.from(rows),
    cmap,
    header,
    stats: { add, del, chg, cells, colsAdded, colsRemoved, a: n, b: m },
  };
}
