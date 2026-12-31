// The whole site as it runs live, for the end-to-end tests that need the server (e2e/site.spec.ts): the built pages
// routed the way deploy/Caddyfile routes them, and every /api call (and a shared plan's link, `/?p=<id>`) passed to
// a real solve server (server/solveServer.mjs) started here with its own empty folders.
//
// e2e/serve-dist.mjs stays as it is for the other tests: it serves the full planner at `/`, which they expect. This
// one serves what a player gets: the simple page at `/`, `/planner` sent home (the old full planner is hidden), the guide at `/guide/`.
//
//   node e2e/serve-site.mjs                 (port 4174; its solve server on 8797)
//
// The headers are vercel.json's, as in serve-dist.mjs (src/lib/deployConfig.test.ts keeps the Caddyfile's in step).
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../dist/', import.meta.url));
const REPO = fileURLToPath(new URL('../', import.meta.url));
const PORT = Number(process.env.PORT ?? 4174);
const SOLVE_PORT = Number(process.env.SOLVE_PORT ?? 8797);

const rules = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).headers;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.woff2': 'font/woff2', '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.map': 'application/json; charset=utf-8',
};
const matches = (source, path) => new RegExp(`^${source}$`).test(path);

// The solve server, with folders of its own (SITE_WORK, emptied on start) so a run starts empty and leaves nothing in
// the repo; the tests read what it wrote there. One listed creator (CREATORS_FILE) so a creator's link can be tested
// without listing anyone in the shipped data/simple/creators.json.
const WORK = process.env.SITE_WORK ?? join(tmpdir(), 'poe2site-e2e');
const work = WORK;
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const creators = join(work, 'creators.json');
writeFileSync(creators, JSON.stringify({ creators: [{ id: 'e2e-creator', name: 'E2E Creator' }] }));
const solver = spawn(process.execPath, ['server/solveServer.mjs'], {
  cwd: REPO,
  stdio: ['ignore', 'inherit', 'inherit'],
  env: {
    ...process.env,
    PORT: String(SOLVE_PORT),
    // As it ships since 2026-12-16: no plan checker here, every plan checked by the next player's browser.
    MAX_JOBS: '0',
    SOLVE_WORK: join(work, 'work'),
    SOLVE_LIBRARY: join(work, 'library'),
    SOLVE_CACHE: join(work, 'cache'),
    SHARE_DIR: join(work, 'shares'),
    REF_FILE: join(work, 'creator-visits.json'),
    SELL_FILE: join(work, 'sell-prices.json'),
    PROFIT_LIST_FILE: join(work, 'profit-listings.json'),
    CREATORS_FILE: creators,
    PAGE_FILE: join(ROOT, 'simple.html'),
    REDIS_URL: '',
    RECIPES_EVERY_MS: '4000',
  },
});
const stop = () => { solver.kill(); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
solver.on('exit', (code) => { console.log(`solve server stopped (${code})`); process.exit(1); });

/**
 * Pass a request to the solve server, as Caddy's reverse_proxy does (the player's address last in X-Forwarded-For).
 * Every test player connects from this machine, so a test that needs two players the server tells apart names the
 * address this proxy is to see with `x-e2e-address` (site.spec.ts `player`): here only, never in deploy/Caddyfile.
 */
function proxy(req, res, path) {
  const { 'x-e2e-address': seenAs, ...headers } = req.headers;
  const fwd = [req.headers['x-forwarded-for'], typeof seenAs === 'string' && seenAs ? seenAs : req.socket.remoteAddress].filter(Boolean).join(', ');
  const up = request({ host: '127.0.0.1', port: SOLVE_PORT, method: req.method, path, headers: { ...headers, 'x-forwarded-for': fwd } }, (r) => {
    for (const rule of rules) if (matches(rule.source, '/')) for (const h of rule.headers) res.setHeader(h.key, h.value);
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(up);
}

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let path = decodeURIComponent(url.pathname);
  if (path.startsWith('/_vercel/insights/')) {
    if (path.endsWith('.js')) { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); res.end('/* stub */\n'); }
    else res.writeHead(204).end();
    return;
  }
  // deploy/Caddyfile, in its order.
  if (/^\/api\/(solve|share|library|sellprice|profit)/.test(path) || path === '/api/ref' || path === '/api/seen' || path === '/api/steps' || path === '/api/failed' || path === '/api/errors' || path === '/api/stats' || path === '/api/recipes') { proxy(req, res, req.url); return; }
  if (path === '/') path = '/simple.html';
  if (path === '/stats' || path === '/stats/') path = '/visitors.html';
  if (path === '/planner' || path === '/planner/' || path === '/index.html') { res.writeHead(302, { Location: '/' }).end(); return; }
  if (path === '/simple.html' && url.searchParams.has('p')) { proxy(req, res, `/simple.html${url.search}`); return; }

  for (const rule of rules) if (matches(rule.source, path)) for (const h of rule.headers) res.setHeader(h.key, h.value);
  let rel = normalize(path).replace(/^(\.\.[/\\])+/, '');
  // Caddy's file_server: a folder serves its index.html.
  if (existsSync(join(ROOT, rel)) && statSync(join(ROOT, rel)).isDirectory()) rel = join(rel, 'index.html');
  const file = join(ROOT, rel);
  if (!file.startsWith(ROOT)) { res.writeHead(403).end('forbidden'); return; }
  if (!existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end('not found'); return; }
  res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
  res.writeHead(200);
  createReadStream(file).pipe(res);
});

// Ready once the solve server answers, so the first test never meets a 502.
const ready = async () => {
  for (let i = 0; i < 300; i++) {
    try { const r = await fetch(`http://127.0.0.1:${SOLVE_PORT}/api/recipes`); if (r.ok) return; } catch { /* starting */ }
    await new Promise((ok) => setTimeout(ok, 200));
  }
  throw new Error('the solve server did not start');
};
ready().then(() => server.listen(PORT, () => console.log(`the site on http://localhost:${PORT}, its solve server on ${SOLVE_PORT}`)));
