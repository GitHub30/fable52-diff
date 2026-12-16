// DiffLens AI proxy (Cloudflare Worker).
// Keeps the shared Gemini key on the server and exposes one endpoint:
//   POST /v1/summarize  { diff, lang, nameA?, nameB?, truncated? }  ->  Gemini SSE stream
import { buildRequest, FREE_MODEL, FREE_MAX_DIFF_CHARS } from '../../src/js/ai-prompt.js';

const LANGS = new Set(['en', 'ja', 'zh', 'ko', 'vi']);
const MAX_BODY_BYTES = 600_000;
const UPSTREAM = 'https://generativelanguage.googleapis.com/v1beta/models/';

// Best-effort limiter for isolates without the rate-limit bindings.
const WINDOW_MS = 60_000;
const hits = new Map();
function localLimit(key, limit) {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > WINDOW_MS) hits.delete(k);
  const rec = hits.get(key);
  if (!rec || now - rec.t > WINDOW_MS) {
    hits.set(key, { t: now, n: 1 });
    return true;
  }
  rec.n++;
  return rec.n <= limit;
}

function allowedOrigin(request, env) {
  const origin = request.headers.get('origin');
  if (!origin) return null;
  const list = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.includes(origin) ? origin : null;
}

function baseHeaders(origin) {
  const h = {
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    vary: 'Origin',
  };
  if (origin) h['access-control-allow-origin'] = origin;
  return h;
}

function json(status, body, origin, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...baseHeaders(origin), 'content-type': 'application/json; charset=utf-8', ...extra },
  });
}

async function readBody(request) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BODY_BYTES) return { tooBig: true };
  const reader = request.body && request.body.getReader();
  if (!reader) return { text: '' };
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return { tooBig: true };
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.byteLength;
  }
  return { text: new TextDecoder().decode(all) };
}

async function summarize(request, env, origin) {
  if (!env.GEMINI_API_KEY) return json(503, { error: 'not_configured' }, origin);
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return json(415, { error: 'unsupported_media_type' }, origin);

  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  let ok = localLimit('ip:' + ip, 8) && localLimit('all', 40);
  try {
    if (ok && env.RL_IP) ok = (await env.RL_IP.limit({ key: ip })).success;
    if (ok && env.RL_ALL) ok = (await env.RL_ALL.limit({ key: 'all' })).success;
  } catch {
    /* limiter unavailable: the in-memory guard above still applies */
  }
  if (!ok) return json(429, { error: 'rate_limited' }, origin, { 'retry-after': '60' });

  const body = await readBody(request);
  if (body.tooBig) return json(413, { error: 'too_large' }, origin);
  let p;
  try {
    p = JSON.parse(body.text);
  } catch {
    return json(400, { error: 'bad_json' }, origin);
  }
  if (!p || typeof p !== 'object' || typeof p.diff !== 'string' || !p.diff.trim()) return json(400, { error: 'bad_request' }, origin);
  if (p.diff.length > FREE_MAX_DIFF_CHARS) return json(413, { error: 'too_large' }, origin);
  const payload = {
    diff: p.diff,
    lang: LANGS.has(p.lang) ? p.lang : 'en',
    nameA: typeof p.nameA === 'string' ? p.nameA : '',
    nameB: typeof p.nameB === 'string' ? p.nameB : '',
    truncated: p.truncated === true,
  };

  let upstream;
  try {
    upstream = await fetch(`${UPSTREAM}${FREE_MODEL}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify(buildRequest(payload)),
      signal: request.signal,
    });
  } catch {
    return json(502, { error: 'upstream_unreachable' }, origin);
  }
  if (!upstream.ok || !upstream.body) {
    // never forward the upstream error body: it can echo request details
    await upstream.body?.cancel().catch(() => {});
    const status = upstream.status === 429 ? 429 : upstream.status === 503 ? 503 : 502;
    return json(status, { error: status === 429 ? 'quota_exhausted' : 'upstream_error', upstream: upstream.status }, origin, status === 429 ? { 'retry-after': '60' } : undefined);
  }
  return new Response(upstream.body, {
    status: 200,
    headers: { ...baseHeaders(origin), 'content-type': 'text/event-stream; charset=utf-8', 'x-accel-buffering': 'no' },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = allowedOrigin(request, env);

    if (request.method === 'OPTIONS') {
      if (!origin) return new Response(null, { status: 403, headers: baseHeaders(null) });
      return new Response(null, {
        status: 204,
        headers: {
          ...baseHeaders(origin),
          'access-control-allow-methods': 'POST, OPTIONS',
          'access-control-allow-headers': 'content-type',
          'access-control-max-age': '86400',
        },
      });
    }
    if (url.pathname === '/' || url.pathname === '/health') {
      if (request.method !== 'GET' && request.method !== 'HEAD') return json(405, { error: 'method_not_allowed' }, origin, { allow: 'GET, HEAD' });
      return json(200, { ok: true, service: 'difflens-api', model: FREE_MODEL }, origin);
    }
    if (url.pathname === '/v1/summarize') {
      if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' }, origin, { allow: 'POST, OPTIONS' });
      // browsers always send Origin on cross-site POST; anything else is not our page
      if (!origin) return json(403, { error: 'forbidden_origin' }, null);
      return summarize(request, env, origin);
    }
    return json(404, { error: 'not_found' }, origin);
  },
};
