// Shareable links: the whole comparison is compressed into the URL fragment,
// so nothing is uploaded anywhere.
import { t, h, icon, toast, copyText, openDialog, fmtBytes } from './util.js';

const MAX_DECODED = 16 * 1024 * 1024;
// Real text rarely compresses better than this; a link that expands further
// is a decompression bomb meant to freeze the tab.
const MAX_RATIO = 60;

function b64url(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(str) {
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

async function pipe(u8, transform, limit) {
  const reader = new Blob([u8]).stream().pipeThrough(transform).getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new Error('too large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

export async function encodeState(st) {
  const json = new TextEncoder().encode(JSON.stringify(st));
  return b64url(await pipe(json, new CompressionStream('deflate-raw'), Infinity));
}

/** Decode and validate a shared payload (untrusted input). */
export async function decodeState(str) {
  const packed = fromB64url(str);
  const limit = Math.min(MAX_DECODED, Math.max(1024 * 1024, packed.length * MAX_RATIO));
  const raw = await pipe(packed, new DecompressionStream('deflate-raw'), limit);
  const st = JSON.parse(new TextDecoder().decode(raw));
  if (!st || typeof st.a !== 'string' || typeof st.b !== 'string') throw new Error('bad payload');
  const name = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').slice(0, 200) : '');
  return { a: st.a, b: st.b, na: name(st.na), nb: name(st.nb), o: st.o && typeof st.o === 'object' ? st.o : null };
}

export async function openShare(ctx) {
  const { S } = ctx;
  if (!S.a && !S.b) {
    toast(t('share.empty'));
    return;
  }
  const o = S.opts;
  const payload = await encodeState({
    v: 1,
    a: S.a,
    b: S.b,
    na: S.nameA,
    nb: S.nameB,
    o: { view: o.view, prec: o.prec, syn: o.syn, ic: o.ic, ws: o.ws, blank: o.blank, rules: o.rules },
  });
  const url = location.origin + location.pathname + '#s=' + payload;
  const input = h('input', { type: 'text', class: 'in', readonly: true, value: url, 'aria-label': t('share.link') });
  input.addEventListener('focus', () => input.select());
  const actions = h(
    'div',
    { class: 'row' },
    h(
      'button',
      {
        type: 'button',
        class: 'btn pri',
        onclick: async () => toast((await copyText(url)) ? t('share.copied') : t('err.copy')),
      },
      h('span', { html: icon('copy') }),
      t('share.copy')
    )
  );
  if (navigator.share) {
    actions.append(
      h(
        'button',
        {
          type: 'button',
          class: 'btn',
          onclick: () => navigator.share({ title: document.title, url }).catch(() => {}),
        },
        h('span', { html: icon('share') }),
        t('share.native')
      )
    );
  }
  const body = [
    h('p', { class: 'note' }, t('share.note')),
    input,
    h('p', { class: 'hint' + (url.length > 8000 ? ' warn' : '') }, t(url.length > 8000 ? 'share.long' : 'share.size', { size: fmtBytes(url.length) })),
    actions,
  ];
  openDialog({ title: t('share.title'), body });
}
