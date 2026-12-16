// Serves dist/ the way GitHub Pages does: under the project base path, with
// compression, short cache lifetimes and 404.html for unknown paths.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const BASE = ('/' + (process.env.SITE_BASE ?? 'fable52-diff') + '/').replace(/\/{2,}/g, '/');
const PORT = Number(process.env.PORT || 4173);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

async function send(req, res, status, file) {
  const type = TYPES[path.extname(file)] || 'application/octet-stream';
  let body = await fs.readFile(file);
  const headers = { 'content-type': type, 'cache-control': 'max-age=600', 'x-content-type-options': 'nosniff' };
  const accept = String(req.headers['accept-encoding'] || '');
  if (/^(text|application\/(json|xml|manifest)|image\/svg)/.test(type) && body.length > 512) {
    if (/\bbr\b/.test(accept)) {
      body = zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } });
      headers['content-encoding'] = 'br';
    } else if (/\bgzip\b/.test(accept)) {
      body = zlib.gzipSync(body);
      headers['content-encoding'] = 'gzip';
    }
    headers.vary = 'Accept-Encoding';
  }
  headers['content-length'] = body.length;
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let p = decodeURIComponent(url.pathname);
    if (p === BASE.slice(0, -1)) {
      res.writeHead(301, { location: BASE });
      return res.end();
    }
    if (p === '/') {
      res.writeHead(302, { location: BASE });
      return res.end();
    }
    if (!p.startsWith(BASE)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('Not found');
    }
    const rel = path.normalize(p.slice(BASE.length)).replace(/^(\.\.[/\\])+/, '');
    let file = path.join(DIST, rel);
    if (!file.startsWith(DIST)) throw new Error('bad path');
    let stat = await fs.stat(file).catch(() => null);
    if (stat && stat.isDirectory()) {
      if (!p.endsWith('/')) {
        res.writeHead(301, { location: p + '/' + url.search });
        return res.end();
      }
      file = path.join(file, 'index.html');
      stat = await fs.stat(file).catch(() => null);
    }
    if (!stat) return await send(req, res, 404, path.join(DIST, '404.html'));
    await send(req, res, 200, file);
  } catch (err) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end(String(err && err.message));
  }
});

server.listen(PORT, () => console.log(`http://localhost:${PORT}${BASE}`));
