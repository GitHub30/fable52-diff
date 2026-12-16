// Service worker: precache the app shell, cache-first inside a versioned cache.
// __VERSION__ and __PRECACHE__ are filled in by build.mjs.
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const SHELL = 'difflens-shell-' + VERSION;
const RUNTIME = 'difflens-rt-' + VERSION;
const SCOPE = self.registration.scope;

/** Responses that followed a redirect cannot answer navigations: re-wrap them. */
async function clean(res) {
  if (!res.redirected) return res;
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      await Promise.all(
        PRECACHE.map(async (path) => {
          const url = new URL(path, SCOPE).href;
          const res = await fetch(new Request(url, { cache: 'reload', credentials: 'same-origin' }));
          if (!res.ok) throw new Error(`precache ${path}: ${res.status}`);
          await cache.put(url, await clean(res));
        })
      );
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('difflens-') && key !== SHELL && key !== RUNTIME) await caches.delete(key);
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

async function respond(request, url) {
  const key = url.origin + url.pathname; // query strings never change the response
  const shell = await caches.open(SHELL);
  const isNav = request.mode === 'navigate';
  const hit = await shell.match(key);
  if (hit) return hit;
  // "/ja" must become "/ja/": served as-is, the page's relative URLs would break
  if (isNav && !url.pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(url.pathname) && (await shell.match(key + '/'))) {
    return Response.redirect(url.pathname + '/' + url.search, 301);
  }

  const runtime = await caches.open(RUNTIME);
  const cached = await runtime.match(key);
  if (cached) return cached;
  try {
    const res = await fetch(request);
    if (res.ok && res.type === 'basic' && !isNav) runtime.put(key, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    // offline and not cached: send navigations to the start page
    if (isNav && url.href.split(/[?#]/)[0] !== SCOPE && (await shell.match(SCOPE))) return Response.redirect(SCOPE, 302);
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return;
  event.respondWith(respond(request, url));
});
