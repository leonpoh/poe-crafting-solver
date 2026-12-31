import { describe, it, expect, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { encode, decode } from './json.mjs';
import { keyOf } from './cacheKey.mjs';
import { answerOf } from './answerOf.mjs';
import { pack } from '../src/lib/pack.ts';

/** An answer as a job leaves it: packed and gzipped (solveJob.mjs `keep`), in a file of its own. */
const packedFile = (value) => {
  const f = join(mkdtempSync(join(tmpdir(), 'packed-')), 'answer.pack.gz');
  writeFileSync(f, gzipSync(pack(value)));
  return f;
};

// THE SHARED CACHE: one answer per craft, for everyone, for an hour.

describe('a cached answer on the wire', () => {
  it('keeps the route table, typed arrays, Infinity and NaN included', () => {
    const routes = { keys: ['a', 'b'], value: Float64Array.from([1.5, Infinity, NaN]), act: Int32Array.from([0, -1]), goal: Uint8Array.from([0, 1]) };
    const back = decode(encode({ markov: { expectedCost: Infinity, routes } }));
    expect(back.markov.expectedCost).toBe(Infinity);
    expect(back.markov.routes.value).toBeInstanceOf(Float64Array);
    expect([...back.markov.routes.value]).toEqual([1.5, Infinity, NaN]);
    expect(back.markov.routes.act).toBeInstanceOf(Int32Array);
    expect([...back.markov.routes.act]).toEqual([0, -1]);
    expect([...back.markov.routes.goal]).toEqual([0, 1]);
  });

  it('drops a route table too big to send', async () => {
    vi.resetModules();
    process.env.SOLVE_ROUTES_MAX = '50';
    const { encode: small } = await import('./json.mjs?cap');
    delete process.env.SOLVE_ROUTES_MAX;
    const back = decode(small({ markov: { expectedCost: 3, routes: { value: Float64Array.from({ length: 100 }, (_, i) => i) } } }));
    expect(back.markov.expectedCost).toBe(3);
    expect(back.markov.routes).toBeUndefined();
  });
});

describe('which crafts the server checks and keeps', () => {
  it('is the page\'s own rule (src/lib/planSeed.ts `seedable`), held steps included', async () => {
    const { seedable } = await import('../src/lib/planSeed.ts');
    const { seedableCraft } = await import('./library.mjs');
    const item = { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [], suffixes: [] };
    const reqs = [
      { kind: 'lab', from: { baseId: 'Wands', level: 82 } }, { kind: 'lab', from: { item } }, { kind: 'lab', from: { item }, rebuyable: true },
      { kind: 'lab', from: { item }, orFresh: true }, { kind: 'lab', from: { item }, orFresh: true, rebuyable: true }, { kind: 'item', item },
      { kind: 'tablet' },
    ];
    for (const r of reqs) expect(seedableCraft(r)).toBe(seedable(r));
    expect(seedableCraft({ kind: 'item', item })).toBe(true);
  });
});

describe('a craft\'s key', () => {
  it('ignores what only paces the solve, and changes with the data it is solved on', () => {
    const req = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 }] };
    expect(keyOf({ ...req, effort: { maxMillis: 1 }, playOut: true, seed: { keys: ['a'] } }, 'v1')).toBe(keyOf(req, 'v1'));
    expect(keyOf(req, 'v2')).not.toBe(keyOf(req, 'v1'));
    expect(keyOf({ ...req, targets: [] }, 'v1')).not.toBe(keyOf(req, 'v1'));
  });
});

describe('the solve server\'s cache', () => {
  it('hands out a cached answer, never starts a solve on a peek, and drops the answer after its hour', async () => {
    const cache = mkdtempSync(join(tmpdir(), 'solve-cache-'));
    const kept = mkdtempSync(join(tmpdir(), 'solve-answers-'));
    const port = 18000 + Math.floor(Math.random() * 1000);
    const server = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, SOLVE_LIBRARY: mkdtempSync(join(tmpdir(), 'solve-library-')), PORT: String(port), SOLVE_CACHE: cache, SOLVE_ANSWERS: kept, SOLVE_TTL_MS: '1500', MAX_JOBS: '1' }, stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      await new Promise((ok) => server.stdout.once('data', ok));
      const req = { kind: 'item', item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [], suffixes: [] }, targets: [] };
      const peek = async (r) => (await fetch(`http://localhost:${port}/api/solve/peek`, { method: 'POST', body: JSON.stringify(r) })).json();
      // Unknown: nothing is queued or written.
      expect((await peek({ ...req, targets: [{ modId: 'x', tierDisplay: 1 }] })).status).toBe('unknown');
      // A finished answer, as a job leaves it.
      const key = keyOf(req);
      const { answerStore } = await import('./answers.mjs');
      await answerStore(kept, { ttl: 1500 }).put(key, packedFile({ markov: { expectedCost: 42, bound: 'exact', routes: { value: Float64Array.from([42, Infinity]) } } }), { bound: 'exact', expectedCost: 42 });
      const hit = await peek({ ...req, effort: { maxMillis: 5 } });
      // The look-up says what the answer is and where; the answer itself comes packed (src/lib/pack.ts).
      expect(hit).toMatchObject({ status: 'done', bound: 'exact', expectedCost: 42, answer: `/api/solve/${key}/answer` });
      const got = await answerOf(`http://localhost:${port}`, hit);
      expect(got.markov.expectedCost).toBe(42);
      expect([...got.markov.routes.value]).toEqual([42, Infinity]);
      // A checked answer is never dropped on a browser's say-so (only an unchecked one is: secondPlayer.test.ts).
      const drop = await (await fetch(`http://localhost:${port}/api/solve/${key}/drop`, { method: 'POST' })).json();
      expect(drop).toEqual({ key, dropped: false });
      expect((await peek(req)).status).toBe('done');
      // With a checker here (MAX_JOBS), a whole plan is kept unchecked only when it is too big to check here: a small one
      // is refused. Since 2026-12-16 the server ships with none, and keeps every plan unchecked (browserReprice.test.ts).
      const small = gzipSync(pack({ req: { ...req, targets: [{ modId: 'Wands/IncreasedCastSpeed', tierDisplay: 8 }] },
        answer: { kind: 'item', markov: { feasible: true, expectedCost: 1, bound: 'exact', routes: { keys: ['a', 'b'] } } } }));
      const sent = await fetch(`http://localhost:${port}/api/solve/seed`, { method: 'POST', headers: { 'content-type': 'application/x-poe2-plan+gzip' }, body: small });
      expect(sent.status).toBe(400);
      // Past its lifetime it is gone, and the next ask would solve afresh.
      await new Promise((ok) => setTimeout(ok, 1800));
      expect((await peek(req)).status).toBe('unknown');
      expect(existsSync(join(kept, `${key}.pack.gz`))).toBe(false);
      expect((await fetch(`http://localhost:${port}/api/solve/${key}/answer`)).status).toBe(404);
    } finally {
      server.kill();
    }
  }, 30_000);
});

describe('the server, asked for a craft it has no answer to', () => {
  it('solves nothing: a look-up says unknown, and a tab from before the switch is told to solve it itself', async () => {
    const cache = mkdtempSync(join(tmpdir(), 'solve-cache-'));
    const kept = mkdtempSync(join(tmpdir(), 'solve-answers-'));
    const work = mkdtempSync(join(tmpdir(), 'solve-work-'));
    const port = 19000 + Math.floor(Math.random() * 1000);
    const server = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, SOLVE_LIBRARY: mkdtempSync(join(tmpdir(), 'solve-library-')), PORT: String(port), SOLVE_CACHE: cache, SOLVE_ANSWERS: kept, SOLVE_WORK: work, MAX_JOBS: '1' }, stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      await new Promise((ok) => server.stdout.once('data', ok));
      const req = { kind: 'item', item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 8 }], suffixes: [] },
        targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 8 }] };
      const ask = async (path) => (await fetch(`http://localhost:${port}/api/solve${path}`, { method: 'POST', body: JSON.stringify(req) })).json();
      expect(await ask('/peek')).toEqual({ key: keyOf(req), status: 'unknown' });
      expect(await ask('')).toEqual({ key: keyOf(req), status: 'busy' });
      expect((await fetch(`http://localhost:${port}/api/solve/${keyOf(req)}`)).status).toBe(404);
      // Nothing was started: no job folder, no answer, a moment later too.
      await new Promise((ok) => setTimeout(ok, 1500));
      expect(readdirSync(work)).toEqual([]);
      expect(readdirSync(cache)).toEqual([]);
      expect(readdirSync(kept)).toEqual([]);
    } finally {
      server.kill();
    }
  }, 60_000);
});

describe('a plan sent from a player\'s browser', () => {
  it('is checked, and only a plan that proves out is kept and handed to the next player', async () => {
    // The browser's own solve, and its plan as the page sends it (src/simple/serverCache.ts, `sendPlan`).
    const { loadPatch } = await import('../packages/engine/src/loadPatch.ts');
    const { loadPrices } = await import('../packages/optimizer/src/loadPrices.ts');
    const { runSolve } = await import('../src/lib/solve.ts');
    const { seedOf } = await import('../src/lib/planSeed.ts');
    const req = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 8 }] };
    const solved = runSolve({ data: loadPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') }, req);
    const plan = seedOf(solved.markov.routes);

    const cache = mkdtempSync(join(tmpdir(), 'solve-cache-'));
    const port = 20000 + Math.floor(Math.random() * 1000);
    const server = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, SOLVE_LIBRARY: mkdtempSync(join(tmpdir(), 'solve-library-')), PORT: String(port), SOLVE_CACHE: cache, SOLVE_WORK: mkdtempSync(join(tmpdir(), 'solve-work-')), MAX_JOBS: '1' }, stdio: ['ignore', 'pipe', 'inherit'],
    });
    const post = async (path, body) => { const r = await fetch(`http://localhost:${port}${path}`, { method: 'POST', body: JSON.stringify(body) }); return { code: r.status, body: await r.json() }; };
    const settle = async () => {
      let st = { status: 'running' };
      for (let i = 0; i < 240 && st.status === 'running'; i++) {
        await new Promise((ok) => setTimeout(ok, 500));
        st = await (await post('/api/solve/peek', req)).body;
      }
      return st;
    };
    try {
      await new Promise((ok) => server.stdout.once('data', ok));
      expect((await post('/api/solve/seed', { req })).code).toBe(400);
      expect((await post('/api/solve/seed', { req: { kind: 'nope' }, seed: {} })).code).toBe(400);
      // A held item priced against a fresh start is not checked from one plan (its answer is the cheaper of two
      // solves); a held step is (secondPlayer.test.ts).
      const item = { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [], suffixes: [] };
      expect((await post('/api/solve/seed', { req: { kind: 'lab', from: { item }, targets: [], orFresh: true }, seed: {} })).code).toBe(400);
      // A wrong plan (sent as JSON, as a tab opened before 2026-11-25 sends it): checked, refused, and nothing
      // kept — the craft is not solved here instead.
      const wrong = await post('/api/solve/seed', { req, seed: { ...plan, act: plan.act.map(() => 0) } });
      expect(wrong).toEqual({ code: 202, body: { key: keyOf(req), used: true } });
      expect((await settle()).status).toBe('unknown');
      // Not a plan at all, sent as one: refused, never read past its head.
      const junk = await fetch(`http://localhost:${port}/api/solve/seed`, { method: 'POST', headers: { 'content-type': 'application/x-poe2-plan+gzip' }, body: gzipSync(Buffer.from('not a plan')) });
      expect(junk.status).toBe(400);
      // The right plan, packed and gzipped as the page sends it now (serverCache.ts `sendPlan`): checked and kept,
      // for the next player who asks.
      const body = gzipSync(pack({ req, seed: { ...plan, act: Int32Array.from(plan.act) } }));
      const right = await fetch(`http://localhost:${port}/api/solve/seed`, { method: 'POST', headers: { 'content-type': 'application/x-poe2-plan+gzip' }, body });
      expect(right.status).toBe(202);
      expect(await right.json()).toEqual({ key: keyOf(req), used: true });
      const st = await settle();
      expect(st.status).toBe('done');
      const m = (await answerOf(`http://localhost:${port}`, st)).markov;
      expect(m).toMatchObject({ feasible: true, bound: 'exact' });
      expect(Math.abs(m.expectedCost / solved.markov.expectedCost - 1)).toBeLessThan(1e-3);
      // Checked already: a plan sent now changes nothing.
      expect((await post('/api/solve/seed', { req, seed: plan })).body).toEqual({ key: keyOf(req), used: false });
    } finally {
      server.kill();
    }
  }, 180_000);
});

describe('the plan library, after a price refresh', () => {
  it('serves an answer kept at today\'s prices, and re-prices one kept at older prices from its own plan', async () => {
    const { loadPatch } = await import('../packages/engine/src/loadPatch.ts');
    const { loadPrices } = await import('../packages/optimizer/src/loadPrices.ts');
    const { runSolve } = await import('../src/lib/solve.ts');
    const { dataHash, libraryKey, libraryStore, priceHash } = await import('./library.mjs');
    const eng = { data: loadPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
    const req = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 }, { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 5 }] };
    // Today's answer, and one proved on an older sheet where every currency cost something else.
    const today = runSolve(eng, req);
    const older = Object.fromEntries(Object.entries(eng.prices.currency).map(([k, v], i) => [k, typeof v === 'number' ? v * (0.3 + (i % 7) * 0.5) : v]));
    const before = runSolve({ ...eng, prices: { ...eng.prices, currency: older } }, req);
    expect(before.markov.expectedCost).not.toBeCloseTo(today.markov.expectedCost, 3);

    const lib = mkdtempSync(join(tmpdir(), 'solve-library-'));
    const library = libraryStore(lib);
    const lkey = libraryKey(req, dataHash());
    // Kept in the form a library had before 2026-11-25 (the prices, a line break, the answer as JSON, gzipped):
    // the server reads it once and keeps it packed from then on.
    writeFileSync(join(lib, `${lkey}.json.gz`), gzipSync(`an-older-sheet\n${encode(before)}`));
    const port = 21000 + Math.floor(Math.random() * 1000);
    const server = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, PORT: String(port), SOLVE_LIBRARY: lib, SOLVE_CACHE: mkdtempSync(join(tmpdir(), 'solve-cache-')), SOLVE_WORK: mkdtempSync(join(tmpdir(), 'solve-work-')), MAX_JOBS: '1' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const peek = async () => (await fetch(`http://localhost:${port}/api/solve/peek`, { method: 'POST', body: JSON.stringify(req) })).json();
    try {
      await new Promise((ok) => server.stdout.once('data', ok));
      // Re-priced, not served stale and not left to the browser: running, then today's optimum, proved.
      let st = await peek();
      expect(st.status).toBe('running');
      for (let i = 0; i < 240 && st.status === 'running'; i++) { await new Promise((ok) => setTimeout(ok, 500)); st = await peek(); }
      expect(st.status).toBe('done');
      const m = (await answerOf(`http://localhost:${port}`, st)).markov;
      expect(m).toMatchObject({ feasible: true, bound: 'exact' });
      expect(m.expectedCost).toBeLessThanOrEqual(today.markov.expectedCost * (1 + 1e-3));
      expect(Math.abs(m.expectedCost / today.markov.expectedCost - 1)).toBeLessThan(1e-3);
      // The library now holds it at today's prices, packed: the next server serves it from there at once.
      expect((await library.get(lkey)).prices).toBe(priceHash());
      // (Big plans no server checked live apart, in `unchecked`: solveServer.mjs `bigPlans`.)
      // Beside it, what carrying it into a step 2 needs (goals.mjs `carryNote`): a step from a white base keeps its endings.
      expect(readdirSync(lib).filter((f) => f !== 'unchecked').sort()).toEqual([`${lkey}.carry.json`, `${lkey}.pack.gz`, `${lkey}.prices`]);
      expect((await library.get(lkey)).carry).toMatchObject({ values: null });
      expect((await library.get(lkey)).carry.endings.length).toBeGreaterThan(0);
    } finally {
      server.kill();
    }

    const port2 = port + 1;
    const again = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, PORT: String(port2), SOLVE_LIBRARY: lib, SOLVE_CACHE: mkdtempSync(join(tmpdir(), 'solve-cache-')), SOLVE_WORK: mkdtempSync(join(tmpdir(), 'solve-work-')), MAX_JOBS: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      await new Promise((ok) => again.stdout.once('data', ok));
      const st = await (await fetch(`http://localhost:${port2}/api/solve/peek`, { method: 'POST', body: JSON.stringify(req) })).json();
      expect(st.status).toBe('done');
      // The library's copy is the whole answer, whole route table included.
      const m = (await answerOf(`http://localhost:${port2}`, st)).markov;
      expect(m.routes.keys.length).toBeGreaterThan(0);
      expect(Math.abs(m.expectedCost / today.markov.expectedCost - 1)).toBeLessThan(1e-3);
    } finally {
      again.kill();
    }
  }, 240_000);
});

describe('a held step in the plan library, after a price refresh', () => {
  // A split craft's step 2 (2026-11-24): kept for good like a white-base craft, and re-priced from its own plan
  // by the same policy iteration, to today's optimum, proved.
  it('is re-priced from its own plan, never served stale', async () => {
    const { loadPatch } = await import('../packages/engine/src/loadPatch.ts');
    const { loadPrices } = await import('../packages/optimizer/src/loadPrices.ts');
    const { runSolve } = await import('../src/lib/solve.ts');
    const { dataHash, libraryKey, libraryStore, priceHash } = await import('./library.mjs');
    const eng = { data: loadPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
    const prefix = { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 };
    const req = { kind: 'item', item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [prefix], suffixes: [] }, targets: [prefix, { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 5 }] };
    const today = runSolve(eng, req);
    const older = Object.fromEntries(Object.entries(eng.prices.currency).map(([k, v], i) => [k, typeof v === 'number' ? v * (0.3 + (i % 7) * 0.5) : v]));
    const before = runSolve({ ...eng, prices: { ...eng.prices, currency: older } }, req);
    expect(before.markov).toMatchObject({ feasible: true, bound: 'exact' });
    expect(before.markov.expectedCost).not.toBeCloseTo(today.markov.expectedCost, 3);

    const lib = mkdtempSync(join(tmpdir(), 'solve-library-'));
    const library = libraryStore(lib);
    const lkey = libraryKey(req, dataHash());
    await library.put(lkey, 'an-older-sheet', packedFile(before));
    const port = 23000 + Math.floor(Math.random() * 1000);
    const server = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, PORT: String(port), SOLVE_LIBRARY: lib, SOLVE_CACHE: mkdtempSync(join(tmpdir(), 'solve-cache-')), SOLVE_WORK: mkdtempSync(join(tmpdir(), 'solve-work-')), MAX_JOBS: '1' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const peek = async () => (await fetch(`http://localhost:${port}/api/solve/peek`, { method: 'POST', body: JSON.stringify(req) })).json();
    try {
      await new Promise((ok) => server.stdout.once('data', ok));
      let st = await peek();
      expect(st.status).toBe('running');
      for (let i = 0; i < 240 && st.status === 'running'; i++) { await new Promise((ok) => setTimeout(ok, 500)); st = await peek(); }
      expect(st.status).toBe('done');
      const m = (await answerOf(`http://localhost:${port}`, st)).markov;
      expect(m).toMatchObject({ feasible: true, bound: 'exact' });
      expect(m.expectedCost).toBeLessThanOrEqual(today.markov.expectedCost * (1 + 1e-3));
      expect(Math.abs(m.expectedCost / today.markov.expectedCost - 1)).toBeLessThan(1e-3);
      expect((await library.get(lkey)).prices).toBe(priceHash());
    } finally {
      server.kill();
    }
  }, 240_000);
});

describe('the recipe library\'s costs (GET /api/recipes)', () => {
  // A grade's saved plan, worked out at older prices. The server holds none of its steps, so it re-prices them from
  // the plan's own answers in the background, and the grade is then priced at today's sheet. A grade whose step
  // can't be re-priced (an answer that is only a bound carries no plan to start from) keeps its saved cost and date.
  it('prices a grade at today\'s prices once its steps are re-priced, and keeps a saved plan\'s cost where it can\'t', async () => {
    const { loadPatch } = await import('../packages/engine/src/loadPatch.ts');
    const { loadPrices } = await import('../packages/optimizer/src/loadPrices.ts');
    const { runSolve } = await import('../src/lib/solve.ts');
    const { shareStore } = await import('./shares.mjs');
    const eng = { data: loadPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
    const prefix = { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 };
    const step1 = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [prefix] };
    const step2 = { kind: 'item', item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [prefix], suffixes: [] }, targets: [prefix, { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 5 }] };
    const older = Object.fromEntries(Object.entries(eng.prices.currency).map(([k, v], i) => [k, typeof v === 'number' ? v * (0.3 + (i % 7) * 0.5) : v]));
    const then = { ...eng, prices: { ...eng.prices, currency: older } };
    const before = [runSolve(then, step1), runSolve(then, step2)];
    const today = [runSolve(eng, step1), runSolve(eng, step2)];
    const plan = (stages) => encode({ v: 1, craft: 'eyJ2IjoxfQ', asOf: '2026-11-01T06:00:00Z', rates: { divine: 300 }, stages });
    const shareDir = mkdtempSync(join(tmpdir(), 'solve-shares-'));
    const shares = shareStore(shareDir);
    const fresh = await shares.put(plan([{ req: step1, result: before[0] }, { req: step2, result: before[1] }]));
    const bounded = { ...before[1], markov: { ...before[1].markov, bound: 'upper', routes: undefined } };
    const stale = await shares.put(plan([{ req: step1, result: before[0] }, { req: { ...step2, targets: [prefix, { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 6 }] }, result: bounded }]));
    const recipes = join(mkdtempSync(join(tmpdir(), 'recipes-')), 'recipes.json');
    writeFileSync(recipes, JSON.stringify({ recipes: [{ id: 'wand', grades: { t1: { share: fresh }, t12: { share: stale } } }] }));
    const port = 24000 + Math.floor(Math.random() * 1000);
    const server = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, PORT: String(port), SHARE_DIR: shareDir, RECIPES_FILE: recipes, RECIPES_EVERY_MS: '1000', MAX_JOBS: '1',
        SOLVE_LIBRARY: mkdtempSync(join(tmpdir(), 'solve-library-')), SOLVE_CACHE: mkdtempSync(join(tmpdir(), 'solve-cache-')), SOLVE_WORK: mkdtempSync(join(tmpdir(), 'solve-work-')) },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const sheet = JSON.parse(readFileSync('data/patches/0.5.0/prices.json', 'utf8'));
    try {
      await new Promise((ok) => server.stdout.once('data', ok));
      let got = await (await fetch(`http://localhost:${port}/api/recipes`)).json();
      for (let i = 0; i < 240 && got.grades['wand/t1']?.pricesOf !== got.prices; i++) {
        await new Promise((ok) => setTimeout(ok, 500));
        got = await (await fetch(`http://localhost:${port}/api/recipes`)).json();
      }
      expect(got.prices).toBe(String(sheet.updated ?? sheet.generated).slice(0, 10));
      const sum = today[0].markov.expectedCost + today[1].markov.expectedCost;
      expect(got.grades['wand/t1']).toMatchObject({ bound: 'exact', pricesOf: got.prices, divine: sheet.prices.divine });
      expect(got.grades['wand/t1'].cost).toBeLessThanOrEqual(sum * (1 + 1e-3));
      expect(Math.abs(got.grades['wand/t1'].cost / sum - 1)).toBeLessThan(1e-3);
      // The other grade: its step 2 is only a bound, so it keeps the saved plan's cost and date.
      expect(got.grades['wand/t12']).toEqual({ cost: before[0].markov.expectedCost + before[1].markov.expectedCost, bound: 'upper', pricesOf: '2026-11-01', divine: 300 });
    } finally {
      server.kill();
    }
  }, 240_000);
});

describe('the craft library on the solve server', () => {
  it('starts every saved solve over on a new game patch, keeps the shared links, and counts different players', async () => {
    const library = mkdtempSync(join(tmpdir(), 'solve-library-'));
    const shares = mkdtempSync(join(tmpdir(), 'solve-shares-'));
    const answers = mkdtempSync(join(tmpdir(), 'solve-answers-'));
    writeFileSync(join(library, 'craft-index.json'), JSON.stringify({ v: 1, patch: '0.4.0', resetAt: null, crafts: {}, recipes: {} }));
    writeFileSync(join(library, 'old.pack.gz'), 'x');
    writeFileSync(join(answers, 'old.gz'), 'x');
    writeFileSync(join(shares, 'AbCdEfGhIjKlMnOpQrStUv.json.gz'), 'x');
    const port = 18000 + Math.floor(Math.random() * 1000);
    const server = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, SOLVE_LIBRARY: library, SHARE_DIR: shares, PORT: String(port), SOLVE_CACHE: mkdtempSync(join(tmpdir(), 'solve-cache-')), SOLVE_ANSWERS: answers, RECIPES_EVERY_MS: '3600000' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      await new Promise((ok) => { const on = (b) => { if (String(b).includes('solve server on')) { server.stdout.off('data', on); ok(); } }; server.stdout.on('data', on); });
      expect(existsSync(join(library, 'old.pack.gz'))).toBe(false);
      expect(readdirSync(answers)).toEqual([]);
      expect(existsSync(join(shares, 'AbCdEfGhIjKlMnOpQrStUv.json.gz'))).toBe(true);
      const view = await (await fetch(`http://localhost:${port}/api/library`)).json();
      const patch = JSON.parse(readFileSync('data/patches/0.5.0/mods.json', 'utf8')).patch;
      expect(view.patch).toBe(patch);
      expect(view.resetAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(view.crafts).toEqual([]);
      const craft = Buffer.from(JSON.stringify({ v: 1, m: 'w', b: 'Wands', lv: 82, t: [['Wands/WandMoreSpellDamage', 4]], sp: 1, o: 'a' })).toString('base64url');
      const reqs = [{ kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 }] }];
      const seen = async (from) => (await fetch(`http://localhost:${port}/api/library/seen`, {
        method: 'POST', body: JSON.stringify({ craft, reqs }), headers: { 'x-forwarded-for': from, 'user-agent': 'test' },
      })).json();
      expect((await seen('203.0.113.1')).status).toBe('counted');
      expect((await seen('203.0.113.1')).status).toBe('again');
      expect((await seen('203.0.113.2')).status).toBe('counted');
      const bad = await fetch(`http://localhost:${port}/api/library/seen`, { method: 'POST', body: '{"craft":"x"}' });
      expect(bad.status).toBe(400);
    } finally {
      server.kill();
    }
  }, 60_000);
});
