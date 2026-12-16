import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDiff,
  seqDiff,
  inlineDiff,
  splitLines,
  unifiedPatch,
  EQ,
  DEL,
  INS,
  CHG,
  EQI,
  SKA,
  SKB,
} from '../src/js/diff-core.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lcsLen(a, b) {
  const n = a.length;
  const m = b.length;
  let prev = new Int32Array(m + 1);
  let cur = new Int32Array(m + 1);
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[m];
}

function checkFlags(a, b, ca, cb) {
  // unchanged elements must form the same sequence on both sides
  const ua = [];
  const ub = [];
  for (let i = 0; i < a.length; i++) if (!ca[i]) ua.push(a[i]);
  for (let j = 0; j < b.length; j++) if (!cb[j]) ub.push(b[j]);
  assert.deepEqual(ua, ub);
  return ua.length;
}

test('seqDiff: random sequences are valid and minimal', () => {
  const r = rng(42);
  for (let iter = 0; iter < 600; iter++) {
    const n = Math.floor(r() * 40);
    const m = Math.floor(r() * 40);
    const alpha = 2 + Math.floor(r() * 6);
    const a = Int32Array.from({ length: n }, () => Math.floor(r() * alpha));
    const b = Int32Array.from({ length: m }, () => Math.floor(r() * alpha));
    const [ca, cb] = seqDiff(a, b);
    const common = checkFlags(a, b, ca, cb);
    assert.equal(common, lcsLen(a, b), `not minimal for ${a} | ${b}`);
  }
});

test('seqDiff: mutated long sequences stay valid', () => {
  const r = rng(7);
  for (let iter = 0; iter < 30; iter++) {
    const n = 2000 + Math.floor(r() * 3000);
    const a = Int32Array.from({ length: n }, () => Math.floor(r() * 300));
    const bArr = [];
    for (let i = 0; i < n; i++) {
      const x = r();
      if (x < 0.05) continue;
      if (x < 0.1) bArr.push(Math.floor(r() * 300));
      bArr.push(a[i]);
    }
    const b = Int32Array.from(bArr);
    const [ca, cb] = seqDiff(a, b);
    checkFlags(a, b, ca, cb);
  }
});

test('seqDiff: heuristic path (huge edit distance) stays valid and fast', () => {
  const r = rng(99);
  const n = 60000;
  const a = Int32Array.from({ length: n }, () => Math.floor(r() * 8));
  const b = Int32Array.from({ length: n }, () => Math.floor(r() * 8));
  const t0 = performance.now();
  const [ca, cb] = seqDiff(a, b);
  const ms = performance.now() - t0;
  checkFlags(a, b, ca, cb);
  assert.ok(ms < 8000, `too slow: ${ms}ms`);
});

test('seqDiff: completely different inputs', () => {
  const a = Int32Array.from({ length: 50000 }, (_, i) => i);
  const b = Int32Array.from({ length: 50000 }, (_, i) => i + 50000);
  const [ca, cb] = seqDiff(a, b);
  assert.ok(ca.every((x) => x === 1));
  assert.ok(cb.every((x) => x === 1));
});

function rebuild(aText, bText, res) {
  // Rebuild both sides from rows and verify row invariants
  const A = splitLines(aText);
  const B = splitLines(bText);
  const outA = [];
  const outB = [];
  const { rows } = res;
  let lastA = -1;
  let lastB = -1;
  for (let r = 0; r < rows.length; r += 3) {
    const t = rows[r];
    const ai = rows[r + 1];
    const bi = rows[r + 2];
    if (ai >= 0) {
      assert.equal(ai, lastA + 1, 'A indexes must be contiguous');
      lastA = ai;
      outA.push(A[ai]);
    }
    if (bi >= 0) {
      assert.equal(bi, lastB + 1, 'B indexes must be contiguous');
      lastB = bi;
      outB.push(B[bi]);
    }
    if (t === EQ) assert.equal(A[ai], B[bi]);
    if (t === DEL || t === SKA) assert.ok(ai >= 0 && bi < 0);
    if (t === INS || t === SKB) assert.ok(bi >= 0 && ai < 0);
    if (t === CHG || t === EQI) assert.ok(ai >= 0 && bi >= 0);
  }
  assert.deepEqual(outA, A);
  assert.deepEqual(outB, B);
}

function checkInline(aText, bText, res) {
  const A = splitLines(aText);
  const B = splitLines(bText);
  const { inl, rows } = res;
  let p = 0;
  while (p < inl.length) {
    const row = inl[p];
    const na = inl[p + 1];
    const nb = inl[p + 2];
    p += 3;
    assert.equal(rows[row * 3], CHG);
    const la = A[rows[row * 3 + 1]];
    const lb = B[rows[row * 3 + 2]];
    let last = 0;
    for (let k = 0; k < na; k++) {
      const s = inl[p++];
      const e = inl[p++];
      assert.ok(s >= last && e > s && e <= la.length, `bad A range ${s}-${e} in "${la}"`);
      last = e;
    }
    last = 0;
    for (let k = 0; k < nb; k++) {
      const s = inl[p++];
      const e = inl[p++];
      assert.ok(s >= last && e > s && e <= lb.length, `bad B range ${s}-${e} in "${lb}"`);
      last = e;
    }
  }
}

function checkHunks(res, aText, bText) {
  const A = splitLines(aText);
  const B = splitLines(bText);
  const { hunks } = res;
  // applying every hunk A->B on B's side must give A; B->A must give B
  let merged = B.slice();
  for (let h = hunks.length - 6; h >= 0; h -= 6) {
    merged.splice(hunks[h + 4], hunks[h + 5] - hunks[h + 4], ...A.slice(hunks[h + 2], hunks[h + 3]));
  }
  return merged;
}

const WORDS = ['alpha', 'beta', 'gamma', 'delta', 'x', 'y', '{', '}', '', '  indent', 'foo(bar)', 'return 1;', '日本語', '테스트'];

function randomText(r, n) {
  const lines = [];
  for (let i = 0; i < n; i++) {
    const k = 1 + Math.floor(r() * 3);
    const parts = [];
    for (let j = 0; j < k; j++) parts.push(WORDS[Math.floor(r() * WORDS.length)]);
    lines.push(parts.join(' '));
  }
  return lines.join('\n');
}

function mutate(r, text) {
  const lines = text.split('\n');
  const out = [];
  for (const l of lines) {
    const x = r();
    if (x < 0.08) continue;
    if (x < 0.16) out.push(WORDS[Math.floor(r() * WORDS.length)]);
    if (x > 0.9) out.push(l + ' ' + WORDS[Math.floor(r() * WORDS.length)]);
    else if (x > 0.85) out.push(l.toUpperCase());
    else if (x > 0.8) out.push('  ' + l + ' ');
    else out.push(l);
  }
  return out.join('\n');
}

test('computeDiff: random texts reconstruct with every option combination', () => {
  const r = rng(2024);
  const optSets = [
    {},
    { prec: 'char' },
    { ic: true },
    { ws: 'trim' },
    { ws: 'amount' },
    { ws: 'all' },
    { blank: true },
    { blank: true, ws: 'all', ic: true, prec: 'char' },
    { rules: [{ src: '\\d+' }, { src: '[', off: false }, { src: 'alpha', i: true }] },
    { blank: true, rules: [{ src: 'x|y' }] },
  ];
  for (let iter = 0; iter < 300; iter++) {
    const a = randomText(r, Math.floor(r() * 60));
    const b = r() < 0.2 ? randomText(r, Math.floor(r() * 60)) : mutate(r, a);
    const o = optSets[iter % optSets.length];
    const res = computeDiff(a, b, o);
    rebuild(a, b, res);
    checkInline(a, b, res);
    if (!o.ic && !o.ws && !o.blank && !o.rules) {
      assert.deepEqual(checkHunks(res, a, b), splitLines(a), 'merging all hunks must reproduce A');
    }
  }
});

test('computeDiff: identical and empty inputs', () => {
  let res = computeDiff('', '', {});
  assert.equal(res.rows.length, 0);
  assert.equal(res.stats.hunks, 0);
  res = computeDiff('a\nb', 'a\nb', {});
  assert.equal(res.stats.hunks, 0);
  assert.deepEqual([...res.rows], [EQ, 0, 0, EQ, 1, 1]);
  res = computeDiff('', 'x\ny', {});
  assert.deepEqual([...res.rows], [INS, -1, 0, INS, -1, 1]);
  assert.deepEqual([...res.hunks], [0, 2, 0, 0, 0, 2]);
  res = computeDiff('x\ny', '', {});
  assert.deepEqual([...res.rows], [DEL, 0, -1, DEL, 1, -1]);
});

test('computeDiff: modified line is paired and highlighted at word level', () => {
  const res = computeDiff('const total = price * 2;\nkeep', 'const total = price * 3;\nkeep', {});
  assert.deepEqual([...res.rows], [CHG, 0, 0, EQ, 1, 1]);
  assert.deepEqual([...res.inl], [0, 1, 1, 22, 23, 22, 23]);
  assert.deepEqual(res.stats, { del: 1, add: 1, hunks: 1, a: 2, b: 2 });
});

test('computeDiff: similar lines are aligned inside a block', () => {
  const a = ['function a() {', '  return 1;', '}'].join('\n');
  const b = ['// new comment', 'function a(x) {', '  log(x);', '  return 1 + x;', '}'].join('\n');
  const res = computeDiff(a, b, {});
  const pairs = [];
  for (let r = 0; r < res.rows.length; r += 3) pairs.push([res.rows[r], res.rows[r + 1], res.rows[r + 2]]);
  assert.deepEqual(pairs, [
    [INS, -1, 0],
    [CHG, 0, 1],
    [INS, -1, 2],
    [CHG, 1, 3],
    [EQ, 2, 4],
  ]);
});

test('computeDiff: ignore options', () => {
  let res = computeDiff('Hello World', 'hello world', { ic: true });
  assert.deepEqual([...res.rows], [EQI, 0, 0]);
  assert.equal(res.stats.hunks, 0);
  res = computeDiff('a  b', ' a b ', { ws: 'amount' });
  assert.equal(res.stats.hunks, 0);
  res = computeDiff('ab', 'a b', { ws: 'all' });
  assert.equal(res.stats.hunks, 0);
  res = computeDiff('a\n\n\nb', 'a\nb', { blank: true });
  assert.equal(res.stats.hunks, 0);
  assert.deepEqual([...res.rows], [EQ, 0, 0, SKA, 1, -1, SKA, 2, -1, EQ, 3, 1]);
  res = computeDiff('a\nb', 'a\n\nb\n', { blank: true });
  assert.equal(res.stats.hunks, 0);
  res = computeDiff('at 2024-01-02 ok', 'at 2025-11-30 ok', { rules: [{ src: '\\d{4}-\\d{2}-\\d{2}' }] });
  assert.equal(res.stats.hunks, 0);
  // ignored regions are not highlighted when the line also has a real change
  res = computeDiff('at 2024-01-02 ok', 'at 2025-11-30 fail', { rules: [{ src: '\\d{4}-\\d{2}-\\d{2}' }] });
  assert.deepEqual([...res.inl], [0, 1, 1, 14, 16, 14, 18]);
});

test('computeDiff: slider prefers whole blocks', () => {
  const a = ['{', '  a', '}', '{', '  c', '}'].join('\n');
  const b = ['{', '  a', '}', '{', '  b', '}', '{', '  c', '}'].join('\n');
  const res = computeDiff(a, b, {});
  const ins = [];
  for (let r = 0; r < res.rows.length; r += 3) if (res.rows[r] === INS) ins.push(res.rows[r + 2]);
  assert.deepEqual(ins, [3, 4, 5]);
});

test('inlineDiff: char precision and CJK', () => {
  let r = inlineDiff('color', 'colour', { prec: 'char' }, []);
  assert.deepEqual(r, [[], [4, 5]]);
  r = inlineDiff('今日は晴れです', '今日は雨です', { prec: 'word' }, []);
  assert.deepEqual(r, [[3, 5], [3, 4]]);
  r = inlineDiff('abc', 'xyz', { prec: 'word' }, []);
  assert.equal(r, null);
  // emoji graphemes are never split
  r = inlineDiff('a👨‍👩‍👧b', 'a👨‍👩‍👦b', { prec: 'char' }, []);
  assert.deepEqual(r, [[1, 9], [1, 9]]);
});

test('unifiedPatch: produces a valid unified diff', () => {
  const a = 'one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\n';
  const b = 'one\ntwo\n3\nfour\nfive\nsix\nseven\neight\nnine\nten\neleven\n';
  const res = computeDiff(a, b, {});
  const p = unifiedPatch(splitLines(a), splitLines(b), res.rows, res.hunks, 'a.txt', 'b.txt');
  assert.equal(
    p,
    [
      '--- a.txt',
      '+++ b.txt',
      '@@ -1,6 +1,6 @@',
      ' one',
      ' two',
      '-three',
      '+3',
      ' four',
      ' five',
      ' six',
      '@@ -8,3 +8,4 @@',
      ' eight',
      ' nine',
      ' ten',
      '+eleven',
      '',
    ].join('\n')
  );
});

test('unifiedPatch: end-of-file newline differences', () => {
  const a = 'a\n';
  const b = 'a';
  const res = computeDiff(a, b, {});
  const p = unifiedPatch(splitLines(a), splitLines(b), res.rows, res.hunks, 'a', 'b');
  assert.equal(p, ['--- a', '+++ b', '@@ -1 +1 @@', '-a', '+a', '\\ No newline at end of file', ''].join('\n'));
});

test('computeDiff: large realistic input is fast', () => {
  const r = rng(5);
  const a = randomText(r, 40000);
  const b = mutate(r, a);
  const t0 = performance.now();
  const res = computeDiff(a, b, {});
  const ms = performance.now() - t0;
  rebuild(a, b, res);
  assert.ok(ms < 6000, `too slow: ${ms}ms`);
});

test('identical lines are never reported as changed (large, repetitive input)', () => {
  const gen = (seed, n, k) => {
    let s = seed;
    const out = [];
    for (let i = 0; i < n; i++) {
      s = (Math.imul(s, 1103515245) + 12345) >>> 0;
      out.push('v' + ((s >>> 16) % k));
    }
    return out.join('\n');
  };
  const a = gen(4, 1500, 100);
  const b = gen(1004, 1500, 100);
  const A = splitLines(a);
  const B = splitLines(b);
  const res = computeDiff(a, b, {});
  for (let r = 0; r < res.rows.length; r += 3) {
    if (res.rows[r] === CHG) assert.notEqual(A[res.rows[r + 1]], B[res.rows[r + 2]]);
  }
});

test('patch headers cannot be broken by line breaks in a file name', () => {
  const a = 'a\nb\n';
  const b = 'a\nc\n';
  const res = computeDiff(a, b, {});
  const patch = unifiedPatch(splitLines(a), splitLines(b), res.rows, res.hunks, 'a/x\n+++ b/evil', 'b/x');
  const lines = patch.split('\n');
  assert.equal(lines[0], '--- a/x +++ b/evil');
  assert.equal(lines[1], '+++ b/x');
  assert.ok(lines[2].startsWith('@@ '));
});

test('a change of only the final newline still produces an applicable patch', () => {
  const a = 'x\ny\n';
  const b = 'x\ny';
  const res = computeDiff(a, b, {});
  const patch = unifiedPatch(splitLines(a), splitLines(b), res.rows, res.hunks, 'a/f', 'b/f', 0);
  assert.equal(patch, '--- a/f\n+++ b/f\n@@ -2 +2 @@\n-y\n+y\n\\ No newline at end of file\n');
});

test('a patch reflects the real text even when differences are ignored on screen', () => {
  const a = 'Hello\nworld\n';
  const b = 'hello\nworld\n';
  const res = computeDiff(a, b, { ic: true });
  const patch = unifiedPatch(splitLines(a), splitLines(b), res.rows, res.hunks, 'a/f', 'b/f', 0);
  assert.ok(patch.includes('-Hello\n+hello\n'), patch);
});
