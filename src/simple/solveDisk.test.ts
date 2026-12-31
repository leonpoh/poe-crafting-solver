import { describe, it, expect, vi, afterEach } from 'vitest';
import { solveDisk, type Shelf } from './solveDisk.ts';
import type { SolveRequest, SolveResult } from '../lib/solve.ts';

// A REPEAT IS INSTANT, EVEN AFTER A RELOAD. A player solved the same 7-mod Quarterstaff again and again and
// waited an hour every time (2026-11-22): its step 2 starts from the item step 1 made, which the server never
// keeps, and the tab's own memory was lost on reload and refused its "at most X" answer outright.

const mapShelf = (): Shelf & { map: Map<string, unknown> } => {
  const map = new Map<string, unknown>();
  return {
    map,
    get: (k) => Promise.resolve(map.get(k)),
    put: (k, v) => { map.set(k, v); return Promise.resolve(); },
    keys: () => Promise.resolve([...map.keys()]),
    delete: (k) => { map.delete(k); return Promise.resolve(); },
  };
};

/** Step 2 of a split craft: from the Rare step 1 made, so the server never takes its plan. */
const stepTwo = { kind: 'item', item: { baseId: 'Quarterstaves', level: 81, rarity: 'rare', prefixes: [{ modId: 'Quarterstaves/LocalFireDamage', tierDisplay: 1 }], suffixes: [] },
  targets: [{ modId: 'Quarterstaves/LocalIncreasedAttackSpeed', tierDisplay: 1 }], effort: { maxMillis: Infinity } } as unknown as SolveRequest;
const ceiling = { kind: 'item', markov: { bound: 'upper', expectedCost: 7_776 } } as unknown as SolveResult;
const exact = { kind: 'item', markov: { bound: 'exact', expectedCost: 5_000 } } as unknown as SolveResult;
const stopped = { kind: 'item', markov: { bound: 'exact', stoppedEarly: true, expectedCost: Infinity } } as unknown as SolveResult;

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('crafts solved in this browser, kept across reloads', () => {
  it('answers step 2 again after a reload, its "at most" answer included, never one that stopped early', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    const shelf = mapShelf();
    const tab = async () => {
      vi.resetModules(); // a reload: a fresh tab memory over the same disk
      const c = await import('./serverCache.ts');
      c.useShelfForTests(solveDisk<SolveRequest, SolveResult>(shelf, JSON.stringify, (r) => c.keptHere(r), 'v1'));
      return c;
    };
    const first = await tab();
    await first.remember(stepTwo, ceiling);
    expect(await first.lookUp(stepTwo)).toEqual({ result: ceiling, here: true });
    const second = await tab();
    expect(second.memoGet(stepTwo)).toBeNull();
    expect(await second.lookUp(stepTwo)).toEqual({ result: ceiling, here: true });
    // However the solve was paced, it is the same craft.
    expect((await second.lookUp({ ...stepTwo, effort: { maxMillis: 5 }, playOut: true } as SolveRequest))?.result).toEqual(ceiling);
    const other = { ...stepTwo, targets: [{ modId: 'Quarterstaves/LocalCriticalStrikeMultiplier', tierDisplay: 1 }] } as SolveRequest;
    await second.remember(other, stopped);
    expect(await (await tab()).lookUp(other)).toBeNull();
  });

  it('stores a big plan packed, as it crossed from the solver, and opens it after a reload', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    const shelf = mapShelf();
    vi.resetModules();
    const c = await import('./serverCache.ts');
    const lean = await import('../lib/leanPlan.ts');
    c.useShelfForTests(solveDisk<SolveRequest, SolveResult>(shelf, JSON.stringify, () => true, 'v1'));
    lean.leanAt.min = 0;
    const nodes = [{ key: 'a', isGoal: true, present: [], blocked: [] }];
    const big = { kind: 'item', markov: { bound: 'exact', expectedCost: 5_000, nodes, edges: [] } } as unknown as SolveResult;
    await c.remember(stepTwo, lean.openResult(lean.leanResult(big).result));
    const [key] = await shelf.keys();
    expect(lean.isLean(((await shelf.get(key!)) as SolveResult).markov)).toBe(true);
    vi.resetModules();
    const later = await import('./serverCache.ts');
    later.useShelfForTests(solveDisk<SolveRequest, SolveResult>(shelf, JSON.stringify, () => true, 'v1'));
    expect((await later.lookUp(stepTwo))?.result.markov.nodes).toEqual(nodes);
  });

  it('keeps a bound only when the solve had no clock', async () => {
    const { keptHere } = await import('./serverCache.ts');
    expect(keptHere(exact, true)).toBe(true);
    expect(keptHere(ceiling, false)).toBe(true);
    expect(keptHere(ceiling, true)).toBe(false);
    expect(keptHere(stopped, false)).toBe(false);
  });

  it('never answers from other prices, data or solver, and clears those answers', async () => {
    const shelf = mapShelf();
    await solveDisk<SolveRequest, SolveResult>(shelf, JSON.stringify, () => true, 'monday').set(stepTwo, exact);
    const today = solveDisk<SolveRequest, SolveResult>(shelf, JSON.stringify, () => true, 'tuesday');
    expect(await today.get(stepTwo)).toBeNull();
    expect(shelf.map.size).toBe(0);
  });

  it('asks the server first for a craft it can prove when this browser holds only a bound', async () => {
    const white = { kind: 'lab', from: { baseId: 'Quarterstaves', level: 81 }, targets: [{ modId: 'm', tierDisplay: 1 }] } as unknown as SolveRequest;
    const proved = { kind: 'lab', markov: { bound: 'exact', expectedCost: 4_000 } };
    const { pack } = await import('../lib/pack.ts');
    vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(url.endsWith('/answer')
      ? new Response(pack(proved) as BlobPart)
      : new Response(JSON.stringify({ key: 'k', status: 'done', bound: 'exact', bytes: 10, answer: '/api/solve/k/answer' })))));
    const c = await import('./serverCache.ts');
    c.useShelfForTests(solveDisk<SolveRequest, SolveResult>(mapShelf(), JSON.stringify, (r) => c.keptHere(r), 'v1'));
    await c.remember(white, ceiling);
    expect(await c.lookUp(white)).toEqual({ result: proved, here: false });
  });

  it('solves again, never fails, where the browser keeps nothing', async () => {
    const broken: Shelf = { get: () => Promise.reject(new Error('x')), put: () => Promise.reject(new Error('quota')), keys: () => Promise.reject(new Error('x')), delete: () => Promise.reject(new Error('x')) };
    const d = solveDisk<SolveRequest, SolveResult>(broken, JSON.stringify, () => true, 'v1');
    await expect(d.set(stepTwo, exact)).resolves.toBeUndefined();
    await expect(d.get(stepTwo)).resolves.toBeNull();
    await expect(solveDisk<SolveRequest, SolveResult>(null, JSON.stringify, () => true).get(stepTwo)).resolves.toBeNull();
  });
});
