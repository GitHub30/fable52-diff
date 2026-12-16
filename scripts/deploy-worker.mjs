// Deploys worker/src/index.js as a Cloudflare Worker through the REST API.
// Secrets come from the environment only and are never written to disk:
//   CF_ACCOUNT_ID, FREE_GEMINI_API_KEY and either
//   CLOUDFLARE_API_TOKEN  or  CLOUDFLARE_EMAIL + CLOUDFLARE_GLOBAL_API_KEY
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAME = process.env.WORKER_NAME || 'difflens-api';
const TAG = 'difflens';
const ORIGINS = process.env.ALLOWED_ORIGINS || 'https://github30.github.io';
const need = (k) => {
  if (!process.env[k]) throw new Error(`missing environment variable ${k}`);
  return process.env[k];
};
const account = need('CF_ACCOUNT_ID');
const geminiKey = need('FREE_GEMINI_API_KEY');
const auth = process.env.CLOUDFLARE_API_TOKEN
  ? { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` }
  : { 'x-auth-email': need('CLOUDFLARE_EMAIL'), 'x-auth-key': need('CLOUDFLARE_GLOBAL_API_KEY') };
const API = `https://api.cloudflare.com/client/v4/accounts/${account}/workers`;

async function cf(method, url, body, headers = {}) {
  const res = await fetch(API + url, { method, headers: { ...auth, ...headers }, body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    const msg = (data.errors || []).map((e) => `${e.code}: ${e.message}`).join('; ') || res.statusText;
    throw new Error(`${method} ${url} failed (${res.status}): ${msg}`);
  }
  return data.result;
}

const bundle = await build({
  absWorkingDir: ROOT,
  entryPoints: ['worker/src/index.js'],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: false,
  write: false,
  logLevel: 'warning',
});
const code = bundle.outputFiles[0].text;

// never overwrite a Worker this project did not create
const scripts = await cf('GET', '/scripts');
const existing = scripts.find((s) => s.id === NAME);
if (existing && !(existing.tags || []).includes(TAG) && !process.argv.includes('--force')) {
  throw new Error(`a Worker named ${NAME} already exists and is not tagged "${TAG}"; refusing to overwrite (use --force)`);
}

function form(withRateLimits) {
  const bindings = [
    { type: 'secret_text', name: 'GEMINI_API_KEY', text: geminiKey },
    { type: 'plain_text', name: 'ALLOWED_ORIGINS', text: ORIGINS },
  ];
  if (withRateLimits) {
    bindings.push(
      { type: 'ratelimit', name: 'RL_IP', namespace_id: '52001', simple: { limit: 6, period: 60 } },
      { type: 'ratelimit', name: 'RL_ALL', namespace_id: '52002', simple: { limit: 14, period: 60 } }
    );
  }
  const fd = new FormData();
  fd.set('metadata', JSON.stringify({ main_module: 'index.js', compatibility_date: '2026-06-01', tags: [TAG], bindings }));
  fd.set('index.js', new Blob([code], { type: 'application/javascript+module' }), 'index.js');
  return fd;
}

let limits = true;
try {
  await cf('PUT', `/scripts/${NAME}`, form(true));
} catch (err) {
  console.warn(`upload with rate-limit bindings failed (${err.message}); retrying without them`);
  limits = false;
  await cf('PUT', `/scripts/${NAME}`, form(false));
}
await cf('POST', `/scripts/${NAME}/subdomain`, JSON.stringify({ enabled: true, previews_enabled: false }), { 'content-type': 'application/json' });
const sub = await cf('GET', '/subdomain');
console.log(`deployed https://${NAME}.${sub.subdomain}.workers.dev  (rate-limit bindings: ${limits ? 'on' : 'off'}, origins: ${ORIGINS})`);
