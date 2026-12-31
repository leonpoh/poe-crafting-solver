import { afterEach, describe, it, expect } from 'vitest';
import type { ItemBase, Mod, PatchData } from '../../engine/src/index.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { Prices } from './cost.ts';
import type { MarkovOptions, MarkovResult } from './markovFromItem.ts';
import { fractureAxisSolver, markovFromItem } from './markovFromItem.ts';
import type { PieceOutcome, PieceRunnerFactory, PieceSpec } from './markovSplit.ts';
import { solvePiece } from './markovSplit.ts';
import type { LaneEndpoint, LaneMessage } from './markovSplitLanes.ts';
import { decodeOutcome, encodeOutcome, lanesRunner, pieceHost } from './markovSplitLanes.ts';
import { REUSE_BYTE_BUDGET } from './markovSplit.ts';
import { collectNow } from './collectNow.ts';
import { kernelExports, kernelMemoryBytes, spaceHosts } from './rustKernel.ts';
import { nodePieceRunner } from './markovSplitNode.ts';

/**
 * The split solve's locked pieces solved side by side (`pieceRunner`, markovSplitLanes.ts, 2026-11-19): the
 * same answer, bit for bit, as one after another, whatever order the pieces finish in. On the fixtures of
 * markovSplit.test.ts (starting over at 50, 400, 1500) and markovWhittleAfterFracture.test.ts.
 */

const mod = (id: string, type: 'prefix' | 'suffix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id,
  tiers: [['low', 3], ['high', 1]].map(([name, weight]) => ({ name: name as string, ilvl: 1, weight: weight as number, ranges: [] })),
});
const ids: [string, 'prefix' | 'suffix'][] = [['A', 'prefix'], ['B', 'prefix'], ['J', 'prefix'], ['C', 'suffix'], ['D', 'suffix'], ['K', 'suffix']];
const base: ItemBase = {
  id: 'B', name: 'B', category: 'C',
  pools: {
    normal: { prefixes: ['A', 'B', 'J'], suffixes: ['C', 'D', 'K'] },
    desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] },
  },
};
const data: PatchData = { patch: 't', mods: new Map(ids.map(([id, t]) => [id, mod(id, t)])), bases: new Map([[base.id, base]]) };
const targets = ['A', 'B', 'C', 'D'].map((modId) => ({ modId, minTierIndex: 1 }));
const sheet: Prices = { currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, fracturing: 2 }, omens: {} };

// markovWhittleAfterFracture.test.ts's craft: targets at level 60, junk at 1 or 40.
const tier = (name: string, ilvl: number, weight: number) => ({ name, ilvl, weight, ranges: [] });
const target = (id: string, type: 'prefix' | 'suffix'): Mod => ({ id, source: 'normal', type, family: id, tags: [], text: id, tiers: [tier('t', 60, 1)] });
const junk = (id: string, type: 'prefix' | 'suffix'): Mod => ({
  id, source: 'normal', type, family: id, tags: [], text: id, tiers: [tier('low', 1, 6), tier('mid', 40, 2)],
});
const wBase: ItemBase = { ...base, pools: { ...base.pools, normal: { prefixes: ['A', 'B', 'J1'], suffixes: ['C', 'J2', 'J3'] } } };
const wMods = [target('A', 'prefix'), target('B', 'prefix'), junk('J1', 'prefix'), target('C', 'suffix'), junk('J2', 'suffix'), junk('J3', 'suffix')];
const wData: PatchData = { patch: 't', mods: new Map(wMods.map((m) => [m.id, m])), bases: new Map([[wBase.id, wBase]]) };
const wTargets = ['A', 'B', 'C'].map((modId) => ({ modId }));
const wSheet: Prices = {
  currency: { transmute: 1, augment: 1, regal: 2, exalt: 3, annul: 4, chaos: 5, chaos_greater: 6, chaos_perfect: 9, fracturing: 3 },
  omens: { OmenofWhittling: 2 },
};

interface Craft { readonly name: string; readonly solve: (o: MarkovOptions) => MarkovResult }
const crafts: Craft[] = [
  ...[50, 400, 1500].map((restartCost) => ({
    name: `starting over at ${restartCost}`,
    solve: (o: MarkovOptions) => markovFromItem(data, sheet, whiteItem(base, 100), targets, { tolerance: 1e-12, fractureOrb: true, restartCost, keepRoutes: true, ...o }),
  })),
  {
    name: 'Whittling only after the fracture',
    solve: (o: MarkovOptions) => markovFromItem(wData, wSheet, whiteItem(wBase, 100), wTargets,
      { restartCost: 30, tolerance: 1e-12, fractureOrb: true, whittleAfterFracture: true, keepRoutes: true, ...o }),
  },
];

/** Every number of the answer, bit for bit: the cost, the plan, its graph and its route table. */
function expectSame(a: MarkovResult, b: MarkovResult): void {
  expect(Object.is(a.expectedCost, b.expectedCost)).toBe(true);
  expect(a.bound).toBe(b.bound);
  expect([...a.policy]).toEqual([...b.policy]);
  expect(a.nodes).toEqual(b.nodes);
  expect(a.edges).toEqual(b.edges);
  expect(a.routes).toEqual(b.routes);
}

/** Counts the pieces a runner was asked for and answered itself (none left to the solving thread). */
function counted(inner: PieceRunnerFactory): { factory: PieceRunnerFactory; asked: () => number; answered: () => number } {
  let asked = 0;
  let answered = 0;
  const factory: PieceRunnerFactory = (craft, opts) => {
    const r = inner(craft, opts);
    if (!r) return undefined;
    return {
      run: (specs, onDone) => {
        const out = r.run(specs, onDone);
        asked += specs.length;
        answered += out.filter((o) => o !== undefined).length;
        return out;
      },
      written: (specs) => r.written?.(specs) ?? [],
      rest: () => { r.rest?.(); },
      close: () => { r.close(); },
    };
  };
  return { factory, asked: () => asked, answered: () => answered };
}

/** A runner in this thread that solves the pieces LAST first, and answers each at its own index. */
const backwards: PieceRunnerFactory = (craft, opts) => {
  const solve = fractureAxisSolver(craft);
  return {
    run: (specs) => {
      const out: (PieceOutcome | undefined)[] = new Array<PieceOutcome | undefined>(specs.length).fill(undefined);
      for (let i = specs.length - 1; i >= 0; i--) out[i] = solvePiece(solve, opts, specs[i]!);
      return out;
    },
    close: () => undefined,
  };
};

/**
 * `lanesRunner` over lanes in this thread, the first of which holds a pass's first piece back until another
 * lane's outcome is fetched: it finishes after a piece handed out after it. (The second piece goes out in the
 * same breath as the first, so the hold always ends.) `order` records the codes in the order they were solved.
 */
function heldBackLanes(n: number, order: number[]): PieceRunnerFactory {
  return (craft, opts) => {
    let first: PieceSpec | undefined;
    let held: (() => void) | undefined;
    const lanes: LaneEndpoint[] = Array.from({ length: n }, (_, i) => {
      const host = pieceHost(() => craft.data);
      let dead = false;
      return {
        post: (msg: LaneMessage) => {
          if (msg.type === 'piece' && i === 0 && msg.spec === first) {
            held = () => { order.push(msg.spec.code); host(msg); };
            return;
          }
          if (msg.type === 'piece') order.push(msg.spec.code);
          host(msg);
          if (msg.type === 'buffer' && i !== 0 && held) {
            const h = held;
            held = undefined;
            h();
          }
        },
        terminate: () => { dead = true; },
        get dead() { return dead; },
      };
    });
    const r = lanesRunner(lanes, craft, opts, 1_000, () => undefined);
    if (!r) return undefined;
    return { run: (specs, onDone) => { first = specs.length > 1 ? specs[0] : undefined; return r.run(specs, onDone); }, written: (specs) => r.written?.(specs) ?? [], close: () => { r.close(); } };
  };
}

describe('the split solve with its pieces side by side', () => {
  for (const craft of crafts) {
    describe(craft.name, () => {
      let solved: MarkovResult | undefined;
      /** The pieces solved one after another, in this thread. */
      const aloneOf = (): MarkovResult => (solved ??= craft.solve({}));

      it('is a real split: pieces were solved, and the plan fractures', () => {
        const alone = aloneOf();
        expect(alone.bound).toBe('exact');
        expect([...alone.policy.values()].some((a) => a.currency === 'fracture')).toBe(true);
        const one = craft.solve({ splitAtFracture: false });
        expect(Math.abs(alone.expectedCost - one.expectedCost)).toBeLessThan(1e-9 * one.expectedCost);
      }, 300_000);

      it('is the same answer with the pieces solved last first', () => {
        const c = counted(backwards);
        expectSame(craft.solve({ pieceRunner: c.factory }), aloneOf());
        expect(c.asked()).toBeGreaterThan(0);
        expect(c.answered()).toBe(c.asked());
      }, 300_000);

      it('is the same answer through lanes that finish out of order', () => {
        const order: number[] = [];
        const c = counted(heldBackLanes(3, order));
        expectSame(craft.solve({ pieceRunner: c.factory }), aloneOf());
        expect(c.answered()).toBe(c.asked());
        expect(c.asked()).toBeGreaterThan(3);
        // The lanes really did finish out of the pieces' order.
        expect(order.some((code, i) => i > 0 && code < order[i - 1]!)).toBe(true);
      }, 300_000);
    });
  }

  // A worker thread loads its entry as TypeScript: Node 20 (CI) cannot, and there the runner falls back to one
  // piece after another (the case `asked` is 0), which the tests above cover.
  const typescriptWorkers = (process.features as { typescript?: string }).typescript !== undefined;
  it.skipIf(!typescriptWorkers)('is the same answer on node worker threads', () => {
    for (const craft of [crafts[0]!, crafts[3]!]) {
      const c = counted(nodePieceRunner({ lanes: 3 }));
      expectSame(craft.solve({ pieceRunner: c.factory }), craft.solve({}));
      expect(c.asked()).toBeGreaterThan(0);
      expect(c.answered()).toBe(c.asked());
    }
  }, 300_000);
});

describe('an outcome as text', () => {
  it('reads back every number exactly, and the Maps, Sets and arrays of a whole result', () => {
    const o = {
      kind: 'big' as const, seconds: 1.5,
      result: {
        expectedCost: Infinity, feasible: false, converged: true, bound: 'exact' as const, nodes: [], edges: [],
        policy: new Map([['k', { currency: 'chaos' as const }]]),
        plainValues: { keys: ['a', 'b'], V: Float64Array.from([0.1 + 0.2, -0, Number.NaN, -Infinity, 1e-320]) },
      } as unknown as MarkovResult,
    };
    const back = decodeOutcome(encodeOutcome(o));
    expect(back).toEqual(o);
    if (back.kind !== 'big') throw new Error('kind');
    const V = back.result.plainValues!.V;
    expect(V).toBeInstanceOf(Float64Array);
    expect(Object.is(V[1], -0)).toBe(true);
    expect(V[0]).toBe(0.1 + 0.2);
    expect(back.result.policy).toBeInstanceOf(Map);
  });
});

// Each lane is a worker of its own, and each keeps the pieces it solved built for the next pass (`Built`): they share
// the split's one budget, never take it each (a held amulet's step 2 with three lanes ran the page out of memory,
// 2026-12-19).
describe('lanes keeping built pieces', () => {
  it('share the split\'s one budget between them', () => {
    const craft = crafts[0]!;
    const told: number[] = [];
    const factory: PieceRunnerFactory = (c, opts) => {
      const lanes: LaneEndpoint[] = Array.from({ length: 3 }, () => {
        const host = pieceHost(() => c.data);
        return {
          post: (msg: LaneMessage) => { if (msg.type === 'context') told.push(msg.keepBytes ?? REUSE_BYTE_BUDGET); host(msg); },
          terminate: () => undefined,
          dead: false,
        };
      });
      return lanesRunner(lanes, c, opts, 1_000, () => undefined);
    };
    expect(craft.solve({ pieceRunner: factory }).bound).toBe('exact');
    expect(told.length).toBeGreaterThanOrEqual(3);
    // Per split (each split tells its three lanes once).
    for (let i = 0; i + 3 <= told.length; i += 3) {
      expect(told[i]! + told[i + 1]! + told[i + 2]!).toBeLessThanOrEqual(REUSE_BYTE_BUDGET);
      expect(told[i]!).toBeGreaterThan(0);
    }
  }, 300_000);
});

// The whole plan's solve is the biggest and comes after every piece: what idle lanes kept for another pass (~330 MB
// each on a held Greatsword) sat beside it, in a page that peaked at 5.1 GB (2026-12-27).
describe('lanes with no piece left', () => {
  it('are told to rest once, after the last piece, and serve the next split with the same answers', () => {
    const craft = crafts[1]!;
    const sent: string[] = [];
    let lanes: LaneEndpoint[] | undefined;
    // One set of lanes for every split, as the page's pool hands them out (src/lib/splitLanes.ts).
    const factory: PieceRunnerFactory = (c, opts) => {
      lanes ??= Array.from({ length: 2 }, () => {
        const host = pieceHost(() => c.data);
        return { post: (msg: LaneMessage) => { sent.push(msg.type); host(msg); }, terminate: () => undefined, dead: false };
      });
      return lanesRunner(lanes, c, opts, 1_000, () => undefined);
    };
    const alone = craft.solve({});
    for (let split = 0; split < 2; split++) {
      sent.length = 0;
      const c = counted(factory);
      expectSame(craft.solve({ pieceRunner: c.factory }), alone);
      expect(c.asked()).toBeGreaterThan(0);
      expect(c.answered()).toBe(c.asked());
      expect(sent.filter((t) => t === 'rest')).toHaveLength(2);
      expect(sent.slice(-2)).toEqual(['rest', 'rest']);
    }
  }, 300_000);

  it('let go of the module and its memory, and a piece asked for later starts a new one', () => {
    const host = pieceHost(() => data);
    kernelExports();
    expect(kernelMemoryBytes()).toBeGreaterThan(0);
    host({ type: 'rest' });
    expect(kernelMemoryBytes()).toBe(0);
    // A module whose memory an action space still lives in stays.
    kernelExports();
    spaceHosts.set(-1, { deref: () => undefined });
    try {
      host({ type: 'rest' });
      expect(kernelMemoryBytes()).toBeGreaterThan(0);
    } finally { spaceHosts.delete(-1); }
  });
});

// An idle worker never collects on its own: lanes that had dropped everything still kept ~350 MB each (2026-12-27).
describe('collecting what was let go', () => {
  const g = globalThis as { gc?: (() => void) | undefined; process?: unknown; ArrayBuffer: unknown };
  const saved = { gc: g.gc, process: g.process, ArrayBuffer: g.ArrayBuffer };
  afterEach(() => { Object.assign(g, saved); });

  it('asks a browser for an allocation it must refuse, and goes on when it does', () => {
    const asked: number[] = [];
    g.gc = undefined;
    g.ArrayBuffer = function refuses(n: number) { asked.push(n); throw new RangeError('Array buffer allocation failed'); };
    g.process = undefined;
    try { collectNow(); } finally { Object.assign(g, saved); }
    expect(asked).toEqual([2 ** 34]);
  });

  it('never asks node for it', () => {
    let asked = 0;
    g.gc = undefined;
    g.ArrayBuffer = function counts() { asked++; };
    try { collectNow(); } finally { Object.assign(g, saved); }
    expect(asked).toBe(0);
  });

  it('is done by a resting lane, once its message is handled', async () => {
    await new Promise((r) => { setTimeout(r, 5); }); // (the lanes of the tests above, resting in this thread)
    let collected = 0;
    g.gc = () => { collected++; };
    pieceHost(() => data)({ type: 'rest' });
    expect(collected).toBe(0);
    await new Promise((r) => { setTimeout(r, 5); });
    expect(collected).toBe(1);
  });
});
