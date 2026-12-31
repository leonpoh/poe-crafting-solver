import { describe, it, expect } from 'vitest';
import { loadPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveProgress, type SolveRequest } from './solve.ts';
import { readSeed, seedable, seedOf, SEED_MAX_STATES } from './planSeed.ts';

// A PLAN SENT FROM A PLAYER'S BROWSER starts the server's solve of the same craft, and never answers it. The
// server shares only its own answer, so what matters is that a seed — however wrong — cannot move the cost.

const eng = { data: loadPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
const wand = eng.data.bases.get('Wands')!.pools.normal;
const three = [wand.prefixes[0]!, wand.prefixes[1]!, wand.suffixes[0]!].map((modId) => ({ modId, tierDisplay: 2 }));
const effort = { maxMillis: 120_000, maxNodes: 100, maxSweeps: 2_000_000 };
const craft: SolveRequest = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: three, effort };
/** As it arrives at the server: plain JSON, no typed arrays. */
const wire = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

// Compared with the policy solver's answer, the one that ends on a proof: a seeded solve runs on it. (The
// value solver's stops on a tolerance, measured here 0.03% above it.)
const plain = runSolve(eng, { ...craft, effort: { ...effort, solver: 'policy' } });
const routes = plain.markov.routes!;

// The craft as the server solves it with no plan: two tests compare with it, so it is solved once.
let usualCost: number | undefined;
const usual = (): number => (usualCost ??= runSolve(eng, craft).markov.expectedCost);

function solved(seed: unknown): { cost: number; bound: string; phases: SolveProgress[] } {
  const phases: SolveProgress[] = [];
  const r = runSolve(eng, { ...craft, seed }, (p) => phases.push(p));
  return { cost: r.markov.expectedCost, bound: r.markov.bound, phases };
}

describe('a craft solved from a plan a browser sent', () => {
  it('is the plain solve’s exact answer, reached without the long first phase', () => {
    expect(plain.markov).toMatchObject({ feasible: true, bound: 'exact' });
    const got = solved(wire(seedOf(routes)));
    expect(got.bound).toBe('exact');
    expect(got.cost).toBeCloseTo(plain.markov.expectedCost, 6);
    // Seeded, the solve without bones (which only exists to make a seed) is skipped, and the value phase
    // reports only its end: the plan settled inside the seed's own budget.
    expect(got.phases.some((p) => p.phase === 'withoutBones')).toBe(false);
    expect(got.phases.filter((p) => p.phase === 'solve').length).toBeLessThanOrEqual(2);
  }, 300_000);

  it('a wrong plan still ends on the same exact cost', () => {
    const n = routes.actions.length;
    // Every move swapped for another of the plan's moves: legal-looking, wrong nearly everywhere.
    const shifted = { ...seedOf(routes), act: Array.from(routes.act, (a) => (a < 0 ? a : (a + 1) % n)) };
    // And one move played everywhere.
    const one = { ...seedOf(routes), act: Array.from(routes.act, () => 0) };
    // It either settles from there (the policy solver's exact cost) or falls back to the solve the server
    // would have run anyway (the value solver's, which stops on a tolerance): never anything else.
    for (const seed of [shifted, one]) {
      const got = solved(wire(seed));
      expect(got.bound).toBe('exact');
      expect([plain.markov.expectedCost, usual()].some((c) => Math.abs(got.cost - c) < 1e-6)).toBe(true);
    }
  }, 300_000);

  it('ignores a plan that is not one, and solves the craft as usual', () => {
    // Every seed reaches the solve through `readSeed`, which reads each of these as no plan at all; the one that
    // looks most like a plan is solved end to end. (All four were solved, each a whole plain solve: 2 minutes.)
    const looksLikeOne = { keys: ['x'], act: [5], actions: [], positions: [] };
    for (const junk of [{}, looksLikeOne, 'plan', 7]) expect(readSeed(wire(junk))).toBeNull();
    expect(solved(looksLikeOne).cost).toBeCloseTo(usual(), 6);
  }, 300_000);
});

describe('an item held, sent a plan anyway', () => {
  // A Rare holding one of the three, two to go: no start over. Its plain solve beats proving a plan (measured,
  // markovFromItem.ts `seedPol`), so a plan is ignored, whatever it holds.
  const held: SolveRequest = {
    kind: 'item', targets: three, effort,
    item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [{ modId: three[0]!.modId, tierDisplay: 2 }], suffixes: [] },
  };
  const plainHeld = runSolve(eng, held);
  const heldRoutes = plainHeld.markov.routes!;

  it('is solved exactly as without one', () => {
    expect(plainHeld.markov).toMatchObject({ feasible: true, bound: 'exact' });
    const n = heldRoutes.actions.length;
    const shifted = { ...seedOf(heldRoutes), act: Array.from(heldRoutes.act, (a) => (a < 0 ? a : (a + 1) % n)) };
    for (const seed of [wire(seedOf(heldRoutes)), wire(shifted), { keys: ['x'], act: [0], actions: [], positions: [] }]) {
      expect(runSolve(eng, { ...held, seed }).markov.expectedCost).toBe(plainHeld.markov.expectedCost);
    }
  }, 300_000);
});

describe('reading a plan from anyone', () => {
  const ok = { keys: ['a', 'b'], act: [0, -1], actions: [{ kind: 'chaos' }], positions: [['m1'], ['m2']] };

  it('takes a well-formed one, as typed arrays', () => {
    const s = readSeed(ok)!;
    expect(s.act).toBeInstanceOf(Int32Array);
    expect([...s.act]).toEqual([0, -1]);
  });

  it('refuses a move it has no entry for, a length mismatch, the wrong types and a giant', () => {
    expect(readSeed({ ...ok, act: [1, -1] })).toBeNull();
    expect(readSeed({ ...ok, act: [0.5, -1] })).toBeNull();
    expect(readSeed({ ...ok, act: [0] })).toBeNull();
    expect(readSeed({ ...ok, keys: [1, 2] })).toBeNull();
    expect(readSeed({ ...ok, actions: ['chaos'] })).toBeNull();
    expect(readSeed({ ...ok, positions: [[1]] })).toBeNull();
    expect(readSeed(null)).toBeNull();
    expect(readSeed({ ...ok, keys: { length: SEED_MAX_STATES + 1 } })).toBeNull();
  });

  it('is every craft the server can check one plan of: from white, rebuyable, or held (not a held item priced against a fresh start)', () => {
    expect(seedable({ kind: 'lab', from: { baseId: 'Wands', level: 82 } })).toBe(true);
    expect(seedable({ kind: 'lab', from: { item: {} } })).toBe(true);
    expect(seedable({ kind: 'lab', from: { item: {} }, rebuyable: true })).toBe(true);
    expect(seedable({ kind: 'item' })).toBe(true);
    expect(seedable({ kind: 'lab', from: { item: {} }, orFresh: true })).toBe(false);
    expect(seedable({ kind: 'lab', from: { item: {} }, orFresh: true, rebuyable: true })).toBe(true);
    expect(seedable({ kind: 'tablet' })).toBe(false);
  });
});
