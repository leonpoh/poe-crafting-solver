import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { visitCounter, visitOf, isBot } from './creatorVisits.mjs';

// VISITS FROM CREATORS' LINKS: counted per month for listed refs only, nothing else kept, and they outlast a restart.

const ids = new Set(['some-creator']);
const now = () => new Date('2026-12-01T05:00:00Z');
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const player = (address) => ({ address, userAgent: CHROME });

describe('creator visits', () => {
  it('reads only a listed ref from a small body', () => {
    expect(visitOf('{"ref":"some-creator","craft":true}', ids)).toEqual({ ref: 'some-creator', craft: true, first: false });
    expect(visitOf('{"ref":"some-creator","first":true}', ids)).toEqual({ ref: 'some-creator', craft: false, first: true });
    expect(visitOf('{"ref":"made-up"}', ids)).toBeNull();
    expect(visitOf('not json', ids)).toBeNull();
    expect(visitOf(`{"ref":"some-creator","x":"${'a'.repeat(300)}"}`, ids)).toBeNull();
  });

  it('counts visits and crafts per month, and keeps them across a restart', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'visits-')), 'v.json');
    const c = visitCounter({ file, ids, now });
    expect(c.add('{"ref":"some-creator","craft":true,"first":true}', player('1.1.1.1'))).toBe(true);
    expect(c.add('{"ref":"some-creator"}', player('1.1.1.1'))).toBe(true);
    expect(c.add('{"ref":"made-up"}', player('1.1.1.1'))).toBe(false);
    c.flush();
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ '2026-12': { 'some-creator': { visits: 2, visitors: 1, crafts: 1 } } });
    const again = visitCounter({ file, ids, now });
    again.add('{"ref":"some-creator","first":true}', player('2.2.2.2'));
    expect(again.counts['2026-12']['some-creator']).toEqual({ visits: 3, visitors: 2, crafts: 1 });
    again.flush();
  });
});

describe('unique human visitors', () => {
  it('drops bots by User-Agent: crawlers, link previews, scripts, headless browsers, none at all', () => {
    for (const ua of ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 (compatible; Discordbot/2.0)',
      'facebookexternalhit/1.1', 'Twitterbot/1.0', 'curl/8.5.0', 'python-requests/2.32', 'node', '',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36']) expect(isBot(ua)).toBe(true);
    for (const ua of [CHROME, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0']) expect(isBot(ua)).toBe(false);
    const c = visitCounter({ ids, now });
    expect(c.add('{"ref":"some-creator","first":true}', { address: '1.1.1.1', userAgent: 'Mozilla/5.0 (compatible; bingbot/2.0)' })).toBe(false);
    expect(c.counts).toEqual({});
  });

  it('counts a browser once a month, and a second "first" from the same browser the same day only as a visit', () => {
    let at = new Date('2026-12-01T05:00:00Z');
    const c = visitCounter({ ids, now: () => at });
    c.add('{"ref":"some-creator","first":true}', player('1.1.1.1'));
    c.add('{"ref":"some-creator"}', player('1.1.1.1')); // came back: the page knows it was counted
    c.add('{"ref":"some-creator","first":true}', player('1.1.1.1')); // a private window, same day
    c.add('{"ref":"some-creator","first":true}', player('3.3.3.3')); // someone else
    expect(c.counts['2026-12']['some-creator']).toEqual({ visits: 4, visitors: 2, crafts: 0 });
    at = new Date('2026-12-02T05:00:00Z'); // a new day, a new salt: a cleared browser counts again
    c.add('{"ref":"some-creator","first":true}', player('1.1.1.1'));
    expect(c.counts['2026-12']['some-creator']).toEqual({ visits: 5, visitors: 3, crafts: 0 });
  });

  it('keeps a month counted before visitors were, and writes no address or User-Agent anywhere', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'visits-')), 'v.json');
    writeFileSync(file, JSON.stringify({ '2026-12': { 'some-creator': { visits: 7, crafts: 2 } } }));
    const c = visitCounter({ file, ids, now });
    c.add('{"ref":"some-creator","first":true}', player('203.0.113.9'));
    c.flush();
    const text = readFileSync(file, 'utf8');
    expect(JSON.parse(text)).toEqual({ '2026-12': { 'some-creator': { visits: 8, visitors: 1, crafts: 2 } } });
    expect(text).not.toContain('203.0.113');
    expect(text).not.toContain('Chrome');
  });
});

describe('the counted ids', () => {
  it('reads creators.json as the page does', async () => {
    const { creatorIds } = await import('./creatorVisits.mjs');
    const { readCreators } = await import('../src/simple/creatorRef.ts');
    const file = { creators: [{ id: 'a-b', name: 'A' }, { id: 'BAD', name: 'x' }, { id: 'c', name: ' ' }] };
    expect([...creatorIds(file)]).toEqual(readCreators(file).map((c) => c.id));
  });
});

describe('visits on the solve server', () => {
  it('keeps the last few seconds of visits when the server is stopped (a deploy or restart sends SIGTERM)', async () => {
    const { spawn } = await import('node:child_process');
    const { writeFileSync, existsSync } = await import('node:fs');
    const dir = mkdtempSync(join(tmpdir(), 'visits-server-'));
    const refFile = join(dir, 'creator-visits.json');
    const creators = join(dir, 'creators.json');
    writeFileSync(creators, JSON.stringify({ creators: [{ id: 'some-creator', name: 'Some Creator' }] }));
    const port = 26000 + Math.floor(Math.random() * 1000);
    const server = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: {
        ...process.env, PORT: String(port), REF_FILE: refFile, CREATORS_FILE: creators, MAX_JOBS: '0', RECIPES_EVERY_MS: '3600000',
        SHARE_DIR: mkdtempSync(join(tmpdir(), 'solve-shares-')), SELL_FILE: join(dir, 'sell.json'),
        SOLVE_LIBRARY: mkdtempSync(join(tmpdir(), 'solve-library-')), SOLVE_CACHE: mkdtempSync(join(tmpdir(), 'solve-cache-')),
        SOLVE_ANSWERS: mkdtempSync(join(tmpdir(), 'solve-answers-')), SOLVE_WORK: mkdtempSync(join(tmpdir(), 'solve-work-')),
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const exited = new Promise((ok) => server.once('exit', ok));
    try {
      await new Promise((ok) => { const on = (b) => { if (String(b).includes('solve server on')) { server.stdout.off('data', on); ok(); } }; server.stdout.on('data', on); });
      const res = await fetch(`http://localhost:${port}/api/ref`, { method: 'POST', body: '{"ref":"some-creator","craft":true,"first":true}', headers: { 'user-agent': CHROME } });
      expect(res.status).toBe(204);
      // A bot's beacon is answered the same and not counted.
      const bot = await fetch(`http://localhost:${port}/api/ref`, { method: 'POST', body: '{"ref":"some-creator","first":true}' });
      expect(bot.status).toBe(204);
    } finally {
      server.kill('SIGTERM');
      await exited;
    }
    // Stopped well inside the counter's 5 s write delay: the visit is on disk all the same.
    expect(existsSync(refFile)).toBe(true);
    expect(Object.values(JSON.parse(readFileSync(refFile, 'utf8')))).toEqual([{ 'some-creator': { visits: 1, visitors: 1, crafts: 1 } }]);
  }, 60_000);
});
