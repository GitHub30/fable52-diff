// Web worker: text diff (+ optional syntax tokens) and table diff.
import { computeDiff, splitLines } from './diff-core.js';

const MAX_SYNTAX_CHARS = 600000;
let syntaxMod = null;
let tableMod = null;
const cache = [
  { text: null, lang: null, res: null },
  { text: null, lang: null, res: null },
];

async function syntaxFor(side, text, lang) {
  const c = cache[side];
  if (c.text === text && c.lang === lang) return c.res;
  if (!syntaxMod) syntaxMod = import('./syntax.js');
  const mod = await syntaxMod;
  let res = null;
  try {
    res = mod.highlight(splitLines(text), lang);
  } catch {
    res = null;
  }
  c.text = text;
  c.lang = lang;
  c.res = res;
  return res;
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.t === 'diff') {
      const t0 = performance.now();
      const res = computeDiff(m.a, m.b, m.opts);
      let synA = null;
      let synB = null;
      let synSkipped = false;
      if (m.syn) {
        if (m.a.length + m.b.length <= MAX_SYNTAX_CHARS) {
          synA = await syntaxFor(0, m.a, m.syn);
          synB = await syntaxFor(1, m.b, m.syn);
        } else synSkipped = true;
      }
      self.postMessage(
        { id: m.id, ok: true, ...res, synA, synB, synSkipped, ms: performance.now() - t0 },
        [res.rows.buffer, res.inl.buffer, res.hunks.buffer]
      );
    } else if (m.t === 'table') {
      if (!tableMod) tableMod = import('./table-core.js');
      const mod = await tableMod;
      const ta = mod.parseDelimited(m.a, m.delimA || mod.detectDelimiter(m.a));
      const tb = mod.parseDelimited(m.b, m.delimB || mod.detectDelimiter(m.b));
      const res = mod.diffTables(ta, tb, m.opts);
      self.postMessage({ id: m.id, ok: true, ta, tb, ...res }, [res.rows.buffer]);
    }
  } catch (err) {
    self.postMessage({ id: m.id, ok: false, error: String((err && err.message) || err) });
  }
};
