import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_STAGES, isSharedPlan, shareStore } from './shares.mjs';
import { LARGEST_PAGE_PLAN, MAX_SHARED_STAGES, readPlan } from '../src/simple/sharePlan.ts';

// SHARED CRAFTS: a plan a player shared is kept for good and handed back exactly as it was sent.

const isRequest = (r) => !!r && (r.kind === 'lab' || r.kind === 'item');
const plan = (extra = {}) => ({
  v: 1, craft: 'eyJ2IjoxfQ', asOf: '2026-11-18', rates: { divine: 490, chaos: 0.2 },
  stages: [{ req: { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [] }, result: { markov: { expectedCost: 12 } } }],
  ...extra,
});

describe('the store of shared plans', () => {
  it('hands a plan back exactly, under an id that is the same for the same plan', async () => {
    const s = shareStore(mkdtempSync(join(tmpdir(), 'shares-')));
    const text = JSON.stringify(plan());
    const id = await s.put(text);
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(await s.get(id)).toBe(text);
    expect(gunzipSync(await s.getGzipped(id)).toString('utf8')).toBe(text);
    expect(await s.put(text)).toBe(id);
    expect(await s.put(JSON.stringify(plan({ asOf: '2026-11-19' })))).not.toBe(id);
  });

  it('keeps plans across a restart, and refuses new ones when full', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'shares-'));
    const id = await shareStore(dir).put(JSON.stringify(plan()));
    const again = shareStore(dir, { maxTotal: 1 });
    expect(await again.get(id)).not.toBeNull();
    expect(await again.put(JSON.stringify(plan({ asOf: 'x' })))).toBeNull();
  });

  it('refuses to unzip a plan past the length it is asked to hold', async () => {
    const store = shareStore(mkdtempSync(join(tmpdir(), 'shares-')));
    const id = await store.put('x'.repeat(4096));
    await expect(store.get(id, { maxLength: 1024 })).rejects.toThrow('too big');
    expect(await store.get(id, { maxLength: 8192 })).toBe('x'.repeat(4096));
    expect(await store.get(id)).toBe('x'.repeat(4096));
  });

  it('stores a plan as it arrives, under the id it gets sent whole, and reads it back without its arrows', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'shares-'));
    const s = shareStore(dir);
    const p = plan();
    p.stages[0].result.markov = { expectedCost: 12, nodes: [{ key: 'S' }], edges: [{ from: 'S', to: 'G' }] };
    const text = JSON.stringify(p);
    const parts = async function* () { const b = Buffer.from(text); for (let i = 0; i < b.length; i += 50) yield b.subarray(i, i + 50); };
    const isPlan = (x) => isSharedPlan(x, isRequest);
    const id = await s.putStream(parts(), { isPlan });
    expect(await s.get(id)).toBe(text);
    expect(await s.put(text)).toBe(id);
    expect(await s.putStream(parts(), { isPlan })).toBe(id);
    p.stages[0].result.markov.edges = [];
    expect(await s.getPlan(id)).toEqual(p);
    expect(await s.zippedFile(id)).toMatchObject({ size: (await s.getGzipped(id)).length });
    expect(await s.getPlan('A'.repeat(22))).toBeNull();
    expect(await s.zippedFile('../secret')).toBeNull();
    expect(readdirSync(dir)).toEqual([`${id}.json.gz`]);
  });

  it('keeps nothing of an upload that is too big, cut off, not a plan, or past what the store holds', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'shares-'));
    const s = shareStore(dir);
    const text = JSON.stringify(plan());
    const once = async function* (t) { yield Buffer.from(t); };
    const isPlan = (x) => isSharedPlan(x, isRequest);
    await expect(s.putStream(once(text), { isPlan, maxPlain: text.length - 1 })).rejects.toThrow('too big');
    await expect(s.putStream(once(text.slice(0, -5)), { isPlan })).rejects.toThrow('not a plan');
    await expect(s.putStream(once('{"v":1}'), { isPlan })).rejects.toThrow('not a plan');
    // eslint-disable-next-line require-yield -- the sender went away
    await expect(s.putStream((async function* () { throw new Error('gone'); })(), { isPlan })).rejects.toThrow('gone');
    expect(await shareStore(dir, { maxTotal: 1 }).putStream(once(text), { isPlan })).toBeNull();
    expect(readdirSync(dir)).toEqual([]);
    expect(s.total).toBe(0);
  });

  it('answers nothing for an id it never gave, or one that reaches outside its folder', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'shares-out-'));
    mkdirSync(join(outside, 'in'));
    writeFileSync(join(outside, 'secret.json.gz'), gzipSync('secret'));
    const s = shareStore(join(outside, 'in'));
    expect(await s.get('AAAAAAAAAAAAAAAAAAAAAA')).toBeNull();
    expect(await s.get('../secret')).toBeNull();
  });
});

describe('what counts as a shared plan', () => {
  it('a craft, its prices and its steps, each a request with an answer', () => {
    expect(isSharedPlan(plan(), isRequest)).toBe(true);
    for (const bad of [null, 'x', plan({ v: 2 }), plan({ craft: '' }), plan({ rates: { divine: -1 } }), plan({ rates: { gold: 1 } }),
      plan({ stages: [] }), plan({ stages: [{ req: { kind: 'nope' }, result: { markov: {} } }] }), plan({ stages: [{ req: { kind: 'lab' } }] }),
      plan({ stages: Array.from({ length: MAX_STAGES + 1 }, () => plan().stages[0]) })]) {
      expect(isSharedPlan(bad, isRequest)).toBe(false);
    }
  });

  it('takes the largest plan the page sends, and the page reads it back', () => {
    // A 3-mod white-base craft on 2026-11-21: two splits, fracture first and three superseded step 2s, ten
    // steps, refused at a cap of eight, so the copied link carried only the craft.
    expect(MAX_STAGES).toBe(MAX_SHARED_STAGES);
    const st = { req: { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [] },
      result: { markov: { applicable: true, feasible: true, expectedCost: 12, bound: 'exact', nodes: [], edges: [] } } };
    const big = plan({ stages: Array.from({ length: LARGEST_PAGE_PLAN }, () => st) });
    expect(isSharedPlan(big, isRequest)).toBe(true);
    expect(readPlan(big)?.stages).toHaveLength(LARGEST_PAGE_PLAN);
  });
});

describe('the solve server\'s shared plans', () => {
  it('stores a plan, hands it back by id, and refuses what isn\'t one', async () => {
    const port = 19000 + Math.floor(Math.random() * 1000);
    const server = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, SOLVE_LIBRARY: mkdtempSync(join(tmpdir(), 'solve-library-')), PORT: String(port), SOLVE_CACHE: mkdtempSync(join(tmpdir(), 'solve-cache-')), SHARE_DIR: mkdtempSync(join(tmpdir(), 'shares-')), MAX_JOBS: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      await new Promise((ok) => server.stdout.once('data', ok));
      const url = `http://localhost:${port}/api/share`;
      const text = JSON.stringify(plan());
      const sent = await fetch(url, { method: 'POST', body: text });
      expect(sent.status).toBe(200);
      const { id } = await sent.json();
      const got = await fetch(`${url}/${id}`);
      expect(got.status).toBe(200);
      expect(got.headers.get('content-encoding')).toBe('gzip');
      expect(await got.text()).toBe(text);
      const plain = await fetch(`${url}/${id}`, { headers: { 'accept-encoding': 'identity' } });
      expect(plain.headers.get('content-encoding')).toBeNull();
      expect(await plain.text()).toBe(text);
      // A plan of many chunks, with text outside ASCII all through it, comes back exactly: a character the
      // network split between two chunks used to be kept as "�" marks.
      const wide = JSON.stringify(plan({ stages: [{ ...plan().stages[0], result: { markov: { expectedCost: 12, note: 'Astrid’s — é中'.repeat(60_000) } } }] }));
      const sentWide = await fetch(url, { method: 'POST', body: wide });
      expect(sentWide.status).toBe(200);
      expect(await (await fetch(`${url}/${(await sentWide.json()).id}`)).text()).toBe(wide);
      // A plan past the 32 MB the server takes sent plain, sent gzipped as the page sends it (sharePlan.ts
      // `savePlan`): a 3-mod belt's plan was about 121 MB, refused, and its link fell back to the craft alone.
      const huge = JSON.stringify(plan({ stages: [{ ...plan().stages[0], result: { markov: { expectedCost: 12, nodes: Array.from({ length: 400_000 }, () => 'x'.repeat(100)) } } }] }));
      const sentHuge = await fetch(url, { method: 'POST', headers: { 'content-encoding': 'gzip' }, body: gzipSync(huge) });
      expect(sentHuge.status).toBe(200);
      expect(await (await fetch(`${url}/${(await sentHuge.json()).id}`)).text()).toBe(huge);
      // A plan that zips to more than 32 MB is still taken (a 5-mod sceptre's zipped to 33.4 MB, 2026-12-21):
      // random text barely compresses, so 48 MB of it zips to about 36 MB. As a route table's keys: a plan's bulk is in such lists.
      const dense = JSON.stringify(plan({ stages: [{ ...plan().stages[0], result: { markov: { expectedCost: 12, routes: { keys: Array.from({ length: 36 * 1024 }, () => randomBytes(1024).toString('base64')) } } } }] }));
      const denseZipped = gzipSync(dense);
      expect(denseZipped.length).toBeGreaterThan(32 * 1024 * 1024);
      expect((await fetch(url, { method: 'POST', headers: { 'content-encoding': 'gzip' }, body: denseZipped })).status).toBe(200);
      expect((await fetch(url, { method: 'POST', headers: { 'content-encoding': 'gzip' }, body: 'not gzip' })).status).toBe(400);
      // One that is nearly all something other than those lists is no plan the page wrote, and is not held in memory.
      const odd = JSON.stringify(plan({ stages: [{ ...plan().stages[0], result: { markov: { expectedCost: 12, note: 'x'.repeat(40 * 1024 * 1024) } } }] }));
      expect((await fetch(url, { method: 'POST', headers: { 'content-encoding': 'gzip' }, body: gzipSync(odd) })).status).toBe(413);
      expect((await fetch(url, { method: 'POST', body: '{"v":1}' })).status).toBe(400);
      expect((await fetch(url, { method: 'POST', body: 'not json' })).status).toBe(400);
      expect((await fetch(`${url}/AAAAAAAAAAAAAAAAAAAAAA`)).status).toBe(404);
      expect((await fetch(`${url}/..%2F..%2Fpackage.json`)).status).toBe(404);
    } finally {
      server.kill();
    }
  }, 30_000);
});
