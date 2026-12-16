// Export: print/PDF, unified patch, standalone HTML report.
import { t, esc, toast, copyText, download, fmt } from './util.js';
import { unifiedPatch } from './diff-core.js';
import { buildItems, itemsHtml } from './render.js';
import tokensCss from '../css/tokens.css';
import diffCss from '../css/diff.css';

export function patchText(S) {
  const m = S.model;
  if (!m) return '';
  return unifiedPatch(m.A, m.B, m.rows, m.hunks, 'a/' + (S.nameA || 'original'), 'b/' + (S.nameB || 'changed'));
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function htmlReport(ctx) {
  const { S } = ctx;
  const m = S.model;
  const split = ctx.effectiveView() === 'split';
  const nRows = m.rows.length / 3;
  const b = buildItems(m, split ? 'split' : 'unified', nRows > 20000, new Set());
  const v = { m, items: b.items, folds: b.folds, itemHunk: new Map(), split, noMerge: true };
  const body = itemsHtml(v, 0, b.items.length / 2);
  const digits = Math.max(2, String(Math.max(m.A.length, m.B.length)).length);
  const lang = document.documentElement.lang;
  const title = `${S.nameA || t('p.original')} ↔ ${S.nameB || t('p.changed')}`;
  return `<!doctype html>
<html lang="${esc(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="DiffLens">
<title>${esc(title)} — DiffLens</title>
<style>${tokensCss}
body{margin:0;padding:16px;font:14px/1.5 var(--sans);background:var(--bg);color:var(--text)}
header{margin-bottom:12px}h1{margin:0 0 4px;font-size:18px}header p{margin:0;color:var(--muted);font-size:13px}
.i{display:none}.ch{content-visibility:visible}
${diffCss}
.fold{cursor:default}
</style>
</head>
<body>
<header>
<h1>${esc(title)}</h1>
<p>${esc(t('stat.del', { n: fmt(m.stats.del) }))} · ${esc(t('stat.add', { n: fmt(m.stats.add) }))} · ${esc(t('stat.changes', { n: fmt(m.stats.hunks) }))} · ${esc(new Date().toLocaleString(lang))}</p>
</header>
<div class="diff ${split ? 's' : 'u'}" style="--dg:${digits}"><div class="d-body"><div class="ch">${body}</div></div></div>
</body>
</html>
`;
}

export async function doExport(ctx, kind) {
  const { S, view } = ctx;
  const m = S.model;
  if (!m) {
    toast(t('share.empty'));
    return;
  }
  if (kind === 'pdf') {
    if (!view.ensureAll(60000)) toast(t('exp.partial'));
    setTimeout(() => window.print(), 50);
    return;
  }
  if (kind === 'html') {
    download(`difflens-${stamp()}.html`, htmlReport(ctx), 'text/html;charset=utf-8');
    return;
  }
  if (!m.hunks.length) {
    toast(t('exp.nodiff'));
    return;
  }
  const patch = patchText(S);
  if (kind === 'patch') download(`difflens-${stamp()}.diff`, patch, 'text/x-diff;charset=utf-8');
  else if (kind === 'copy') toast((await copyText(patch)) ? t('copied') : t('err.copy'));
}
