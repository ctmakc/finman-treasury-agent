// Finman Treasury Agent — zero-dependency Node server.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { analyze, readPolicy, DEFAULT_POLICY } = require('./lib/agent');
const { isAddress } = require('./lib/solana');
const cg = require('./lib/coingecko');
const monitor = require('./lib/monitor');

const PORT = Number(process.env.PORT || 3000);
const PUB = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain', '.ico': 'image/x-icon' };

// simple per-IP limiter for the expensive endpoint
const hits = new Map();
function limited(ip, max = 12) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  arr.push(now); hits.set(ip, arr);
  return arr.length > max;
}
let inFlight = 0;

function send(res, code, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, { 'content-type': isObj ? 'application/json' : 'text/plain', 'cache-control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => { s += c; if (s.length > 1e5) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  try {
    if (url.pathname === '/api/health') return send(res, 200, { ok: true, coingecko: cg.stats(), keyConfigured: !!process.env.COINGECKO_API_KEY });
    if (url.pathname === '/api/policy') return send(res, 200, DEFAULT_POLICY);
    if (url.pathname === '/api/analyze') {
      const address = (url.searchParams.get('address') || '').trim();
      if (!isAddress(address)) return send(res, 400, { error: 'Paste a Solana wallet or Squads vault address (base58, 32–44 characters).' });
      if (limited(ip)) return send(res, 429, { error: 'Too many checks from your network in a minute. Try again shortly.' });
      if (inFlight >= 4) return send(res, 503, { error: 'The agent is busy with other checks. Try again in a few seconds.' });
      inFlight++;
      try {
        const policy = readPolicy(Object.fromEntries(url.searchParams));
        const r = await analyze(address, policy, { withMemo: url.searchParams.get('memo') !== '0' });
        return send(res, 200, r);
      } finally { inFlight--; }
    }
    if (url.pathname === '/api/sol-history') {
      const h = await cg.solHistory(90);
      return send(res, 200, h, { 'cache-control': 'public, max-age=600' });
    }
    if (url.pathname === '/api/watch' && req.method === 'GET') return send(res, 200, monitor.list());
    if (url.pathname === '/api/watch' && req.method === 'POST') {
      if (limited(ip, 4)) return send(res, 429, { error: 'Too many requests.' });
      const b = await readBody(req);
      if (!isAddress(b.address)) return send(res, 400, { error: 'Not a Solana address.' });
      const w = monitor.add(b.address.trim(), String(b.label || ''), readPolicy(b.policy || {}));
      monitor.checkOne(w).catch(() => {});
      return send(res, 200, { ok: true, address: w.address });
    }
    // static
    let p = decodeURIComponent(url.pathname);
    if (p === '/') p = '/index.html';
    const file = path.join(PUB, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(PUB)) return send(res, 403, 'forbidden');
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, 'not found');
      const ext = path.extname(file);
      res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream',
        'cache-control': ext === '.woff2' || ext === '.svg' ? 'public, max-age=604800' : 'no-cache' });
      res.end(buf);
    });
  } catch (e) {
    send(res, e.status || 500, { error: e.status ? e.message : `The agent hit an error: ${e.message}` });
  }
});

server.listen(PORT, () => {
  console.log(`Finman Treasury Agent on :${PORT} (Coingecko key ${process.env.COINGECKO_API_KEY ? 'set' : 'MISSING'})`);
  if (process.env.MONITOR !== 'off') monitor.start();
});
