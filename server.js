'use strict';
/**
 * Body Magic — serveur local (landing page + API + CRM).
 * Lancer :  npm run dev   (ou  node server.js)
 * Les réglages se font dans le fichier .env (voir .env.example).
 */
const http = require('http');
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

/* mini lecteur de .env (pas de dépendance) ; les vraies variables d'environnement gardent la priorité */
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch { /* pas de .env : on utilise l'environnement */ }

const { handle } = require('./lib/core');
const { getStore } = require('./lib/store');

const PORT = Number(process.env.PORT) || 3000;
const PUB = path.join(__dirname, 'public');

function readRaw(req, limit = 20 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0, tooBig = false; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { tooBig = true; chunks.length = 0; return; } // on vide le flux sans le stocker, puis on répond 413
      chunks.push(c);
    });
    req.on('end', () => (tooBig ? reject(Object.assign(new Error('too large'), { http: 413 })) : resolve(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
  });
}

const clientIP = (req) => {
  const xf = req.headers['x-forwarded-for'];
  return (xf ? String(xf).split(',')[0].trim() : req.socket.remoteAddress) || 'x';
};

function plain(res, code, text) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}

async function api(req, res, url) {
  let body = '';
  try { if (req.method !== 'GET' && req.method !== 'HEAD') body = await readRaw(req, url.pathname === '/api/admin/restore' ? 8 * 1024 * 1024 : undefined); }
  catch (e) { res.writeHead(e.http || 400, { 'Content-Type': 'application/json', Connection: 'close' }); return res.end('{"ok":false}'); }
  const out = await handle({
    method: req.method, path: url.pathname, headers: req.headers, body,
    ip: clientIP(req), https: req.headers['x-forwarded-proto'] === 'https',
  });
  res.writeHead(out.status, out.headers);
  res.end(out.body);
}

/* ───────────── fichiers statiques ───────────── */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};
const CSP = "default-src 'self'; img-src 'self' data: https://www.facebook.com; style-src 'self' 'unsafe-inline'; script-src 'self' https://connect.facebook.net; connect-src 'self' https://www.facebook.com https://connect.facebook.net; font-src 'self'; frame-src https://www.facebook.com https://web.facebook.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://www.facebook.com";

const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.svg', '.txt']);
const zcache = new Map();

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/admin' || p === '/admin/') p = '/admin/index.html';
  if (p === '/merci') p = '/merci.html';
  if (p === '/v2' || p === '/v2/') p = '/v2.html';
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB + path.sep)) return plain(res, 403, 'Forbidden');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return plain(res, 404, 'Not found');
    const ext = path.extname(file).toLowerCase();
    const lastMod = st.mtime.toUTCString();
    const isFont = ext === '.woff2';
    if (!isFont && req.headers['if-modified-since'] && new Date(req.headers['if-modified-since']) >= new Date(Math.floor(st.mtimeMs / 1000) * 1000)) {
      res.writeHead(304, { 'Last-Modified': lastMod, 'Cache-Control': 'no-cache' });
      return res.end();
    }
    // Les images/polices ont un nom unique (hash) : on peut les garder un an dans le navigateur.
    const immutable = isFont || /^\/img\/.+\.[0-9a-f]{8}\.webp$/.test(p);
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Last-Modified': lastMod,
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': CSP,
      'X-Frame-Options': 'DENY',
      Vary: 'Accept-Encoding',
    };
    if (p.startsWith('/admin') || p.startsWith('/merci') || p.startsWith('/v2')) headers['X-Robots-Tag'] = 'noindex, nofollow';
    const ae = String(req.headers['accept-encoding'] || '');
    const enc = COMPRESSIBLE.has(ext) && st.size > 700 ? (/\bbr\b/.test(ae) ? 'br' : /\bgzip\b/.test(ae) ? 'gzip' : '') : '';
    if (!enc) {
      headers['Content-Length'] = st.size;
      res.writeHead(200, headers);
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file).pipe(res);
    }
    const key = enc + '|' + file + '|' + st.mtimeMs;
    const send = (buf) => {
      headers['Content-Encoding'] = enc; headers['Content-Length'] = buf.length;
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : buf);
    };
    if (zcache.has(key)) return send(zcache.get(key));
    fs.readFile(file, (e2, data) => {
      if (e2) return plain(res, 500, 'error');
      const done = (e3, buf) => { if (e3) return plain(res, 500, 'error'); zcache.set(key, buf); send(buf); };
      if (enc === 'br') zlib.brotliCompress(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }, done);
      else zlib.gzip(data, { level: 9 }, done);
    });
  });
}

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return plain(res, 400, 'Bad request'); }
  if (url.pathname.startsWith('/api/')) return api(req, res, url).catch((e) => { console.error(e); plain(res, 500, 'error'); });
  if (req.method !== 'GET' && req.method !== 'HEAD') return plain(res, 405, 'Method not allowed');
  try { serveStatic(req, res, url); } catch { plain(res, 400, 'Bad request'); }
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `\n  Le port ${PORT} est déjà utilisé. Fermez l'autre serveur ou lancez : PORT=3001 npm run dev\n` : e);
  process.exit(1);
});

(async () => {
  try {
    const store = await getStore();
    console.log(`\n  Base de données     : ${store.kind === 'postgres' ? 'PostgreSQL (DATABASE_URL)' : 'PostgreSQL local (data/pgdata)'}`);
  } catch (e) {
    console.error('\n  Impossible d\'ouvrir la base de données :', e.message, '\n');
    process.exit(1);
  }
  server.listen(PORT, () => {
    console.log(`  Body Magic en ligne : http://localhost:${PORT}`);
    console.log(`  Dashboard CRM       : http://localhost:${PORT}/admin`);
    if (!process.env.ADMIN_PASSWORD) {
      console.log('\n  ⚠  ADMIN_PASSWORD manquant : le CRM est verrouillé. Copiez .env.example en .env et remplissez-le.\n');
    }
  });
})();

let closing = false;
const bye = async () => {
  if (closing) return; closing = true;
  server.close();
  try { const s = await Promise.race([getStore(), new Promise((r) => setTimeout(() => r(null), 1500))]); if (s && s.close) await s.close(); } catch { /* ok */ }
  process.exit(0);
};
process.on('SIGINT', bye);
process.on('SIGTERM', bye);
process.on('SIGHUP', bye);
