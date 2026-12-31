import { describe, it, expect } from 'vitest';
import { FROZEN_PATCH_DIR, loadPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveRequest } from './solve.ts';
import { readSeed, seedOf } from './planSeed.ts';

/**
 * The server solves nothing (server/solveJob.mjs): it CHECKS a plan a player's browser sent, with `checkOnly`,
 * and keeps only the answer the check reaches. A right plan is certified; a wrong one, or none, is refused —
 * never improved into an answer, which would be solving it.
 *
 * The craft has bones (the frozen sheet prices a Wand's bone), so its plan holds Desecration-flagged states,
 * which a check must read too (`projectPlan`), and Desecration offers, whose keep rule a plan does not carry.
 */
// Wand crafts measured on 0.5.5's data, which guard the code: read on that data (FROZEN_PATCH_DIR).
const eng = { data: loadPatch(FROZEN_PATCH_DIR), prices: loadFrozenPrices() };
const base = eng;
const wand = eng.data.bases.get('Wands')!.pools.normal;
const effort = { maxMillis: 120_000, maxNodes: 100, maxSweeps: 10_000_000, solver: 'policy' as const };
const crafts: [string, SolveRequest][] = [
  ['two prefixes and a suffix, T2', { kind: 'lab', from: { baseId: 'Wands', level: 82 }, effort,
    targets: [wand.prefixes[0]!, wand.prefixes[1]!, wand.suffixes[0]!].map((modId) => ({ modId, tierDisplay: 2 })) }],
  // Its plan keeps Desecration offers, so it is certified only once its keep rules are re-costed.
  ['three spell prefixes, T1', { kind: 'lab', from: { baseId: 'Wands', level: 82 }, effort,
    targets: ['WeaponSpellDamage', 'FireDamageWeaponPrefix', 'WeaponSpellDamageAndMana'].map((m) => ({ modId: `Wands/${m}`, tierDisplay: 1 })) }],
];

describe.each(crafts)('a Wand plan checked, not solved: %s', (_name, req) => {
  const solved = runSolve(eng, req);
  if (solved.kind !== 'lab') throw new Error('a lab request');
  const plan = seedOf(solved.markov.routes!);
  // As it reaches the server: JSON, read back field by field.
  const sent = (p: typeof plan) => readSeed(JSON.parse(JSON.stringify(p)));
  const check = (seed: unknown) => { const r = runSolve(eng, { ...req, seed, checkOnly: true }); return r.kind === 'lab' ? r.markov : undefined!; };

  it('certifies the plan the browser solved, at its cost', () => {
    expect(solved.markov).toMatchObject({ feasible: true, bound: 'exact' });
    const got = check(sent(plan));
    expect(got).toMatchObject({ feasible: true, bound: 'exact' });
    // The check costs the plan exactly; the browser's sweeps stop at their tolerance (1e-3 by contract).
    expect(Math.abs(got.expectedCost / solved.markov.expectedCost - 1)).toBeLessThan(1e-3);
  });

  it('refuses a wrong plan rather than solving the craft from it', () => {
    const wrong = { ...plan, act: Array.from(plan.act, () => 0) };
    expect(check(sent(wrong)).feasible).toBe(false);
  });

  it('refuses when there is no plan to check', () => {
    expect(check(undefined).feasible).toBe(false);
    expect(check({ keys: ['x'], act: [0], actions: [], positions: [] }).feasible).toBe(false);
  });
});

/**
 * A plan the server proved is kept for good (server/library.mjs). When the prices change it is RE-PRICED, with
 * `reprice`: costed at the new prices, and where a move now does better, improved by policy iteration from the
 * plan until no move does. Never dearer than solving the craft afresh at the new prices.
 */
describe('a proven Wand plan re-priced when the prices move', () => {
  const [, req] = crafts[0]!;
  const old = runSolve(eng, req);
  if (old.kind !== 'lab') throw new Error('a lab request');
  const plan = readSeed(JSON.parse(JSON.stringify(seedOf(old.markov.routes!))));
  // A big move in the market: chaos five times dearer, exalts five times cheaper.
  const cur = eng.prices.currency;
  const moved = { ...eng, prices: { ...eng.prices, currency: { ...cur, chaos: cur.chaos! * 5, exalted: (cur.exalted ?? 1) / 5 } } };
  const fresh = runSolve(moved, req);
  const reprice = (seed: unknown) => { const r = runSolve(moved, { ...req, seed, checkOnly: true, reprice: true }); return r.kind === 'lab' ? r.markov : undefined!; };

  it('reaches the new prices\' optimum from the old plan, proven exact', () => {
    if (fresh.kind !== 'lab') throw new Error('a lab request');
    const got = reprice(plan);
    expect(got).toMatchObject({ feasible: true, bound: 'exact' });
    expect(got.expectedCost).toBeLessThanOrEqual(fresh.markov.expectedCost * (1 + 1e-3));
    expect(Math.abs(got.expectedCost / fresh.markov.expectedCost - 1)).toBeLessThan(1e-3);
  });

  it('improves even a plan far from the answer, where a check alone refuses it', () => {
    if (fresh.kind !== 'lab') throw new Error('a lab request');
    const wrong = readSeed({ ...JSON.parse(JSON.stringify(seedOf(old.markov.routes!))), act: Array.from(old.markov.routes!.act, () => 0) });
    const checked = runSolve(moved, { ...req, seed: wrong, checkOnly: true });
    expect(checked.kind === 'lab' && checked.markov.feasible).toBe(false);
    const got = reprice(wrong);
    expect(got).toMatchObject({ feasible: true, bound: 'exact' });
    expect(Math.abs(got.expectedCost / fresh.markov.expectedCost - 1)).toBeLessThan(1e-3);
  });
});

/**
 * A HELD step is kept and re-priced too (2026-11-24, the maintainer's call: the recipe library is served from
 * the server's cache): a split craft's step 2, or any craft from an item the player holds, has no start over,
 * and its plan is checked and re-priced by the same policy iteration, from the plan, to the same certificate.
 * Only the check runs it (`seedOnly`): a browser's own solve of a held item still ignores a plan (planSeed.test.ts).
 */
// Past the default 30 s on a 4-core machine (32 to 37 s, 2026-12-26), so it takes the solve tests' own limit.
describe('a held Wand plan checked and re-priced, not solved', { timeout: 300_000 }, () => {
  const three = crafts[0]![1].targets;
  const req: SolveRequest = {
    kind: 'item', targets: three, effort,
    item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [{ modId: three[0]!.modId, tierDisplay: 2 }], suffixes: [] },
  };
  const solved = runSolve(eng, req);
  const plan = readSeed(JSON.parse(JSON.stringify(seedOf(solved.markov.routes!))));
  const cur = eng.prices.currency;
  const moved = { ...eng, prices: { ...eng.prices, currency: { ...cur, chaos: cur.chaos! * 5, exalted: (cur.exalted ?? 1) / 5 } } };

  it('certifies the plan the browser solved, at its cost, and refuses a wrong one', () => {
    expect(solved.markov).toMatchObject({ feasible: true, bound: 'exact' });
    const got = runSolve(eng, { ...req, seed: plan, checkOnly: true }).markov;
    expect(got).toMatchObject({ feasible: true, bound: 'exact' });
    expect(Math.abs(got.expectedCost / solved.markov.expectedCost - 1)).toBeLessThan(1e-3);
    const wrong = readSeed({ ...JSON.parse(JSON.stringify(seedOf(solved.markov.routes!))), act: Array.from(solved.markov.routes!.act, () => 0) });
    expect(runSolve(eng, { ...req, seed: wrong, checkOnly: true }).markov.feasible).toBe(false);
  });

  it('re-prices it to the new prices\' optimum, proven exact, never dearer than fresh', () => {
    const fresh = runSolve(moved, req).markov;
    const got = runSolve(moved, { ...req, seed: plan, checkOnly: true, reprice: true }).markov;
    expect(got).toMatchObject({ feasible: true, bound: 'exact' });
    expect(got.expectedCost).toBeLessThanOrEqual(fresh.expectedCost * (1 + 1e-3));
    expect(Math.abs(got.expectedCost / fresh.expectedCost - 1)).toBeLessThan(1e-3);
  });

  it('a held Lab step (from an item, not rebuyable) is checked the same way', () => {
    const lab: SolveRequest = { kind: 'lab', from: { item: req.item }, targets: three, effort };
    const plain = runSolve(eng, lab);
    if (plain.kind !== 'lab') throw new Error('a lab request');
    expect(plain.markov).toMatchObject({ feasible: true, bound: 'exact' });
    const seed = readSeed(JSON.parse(JSON.stringify(seedOf(plain.markov.routes!))));
    const got = runSolve(eng, { ...lab, seed, checkOnly: true });
    expect(got.markov).toMatchObject({ feasible: true, bound: 'exact' });
    expect(Math.abs(got.markov.expectedCost / plain.markov.expectedCost - 1)).toBeLessThan(1e-3);
  });
});

/**
 * A split craft's step 2 as the page sends it: the Fracturing Orb weighed (`fractureOrb`, every solve since
 * 2026-11-18). The orb could pay here, so the browser solved the orb's lattice too and kept that plan, which
 * never fractures (it costs the same). The check once read that plan on the orb-free lattice only, where it
 * proves out, then refused it for "never weighing the Fracturing Orb" — so no step 2 was ever kept, and every
 * player solved it again (the Caster wand example, 2026-12-01).
 */
describe('a held Wand step 2 checked with the Fracturing Orb weighed', () => {
  // The frozen sheet has no Fracturing Orb (unpriced = not offered). At 1,000 ex the orb could pay here (its
  // ceiling beats it) but never does: the plan is the orb's lattice's, with no fracture in it.
  const eng = { ...base, prices: { ...base.prices, currency: { ...base.prices.currency, fracturing: 1000 } } };
  const req: SolveRequest = {
    kind: 'item', playOut: true,
    effort: { ...effort, fractureOrb: true },
    item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [{ modId: 'Wands/WeaponSpellDamage', tierDisplay: 4 }], suffixes: [] },
    targets: [{ modId: 'Wands/WeaponSpellDamage', tierDisplay: 4 }, { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 4 }],
    spare: { prefixes: 2, suffixes: 2 },
  };
  const solved = runSolve(eng, req);
  const plan = readSeed(JSON.parse(JSON.stringify(seedOf(solved.markov.routes!))));

  it('certifies the plan the browser solved, at its cost', () => {
    expect(solved.markov).toMatchObject({ feasible: true, bound: 'exact' });
    // The plan is spelt on the orb's lattice and never fractures: the case that was refused.
    expect(JSON.stringify(solved.markov.routes!.actions)).not.toMatch(/fractur/);
    const got = runSolve(eng, { ...req, seed: plan, checkOnly: true }).markov;
    expect(got.reason).toBeUndefined();
    expect(got).toMatchObject({ feasible: true, bound: 'exact' });
    expect(Math.abs(got.expectedCost / solved.markov.expectedCost - 1)).toBeLessThan(1e-3);
  });

  it('still refuses a wrong one', () => {
    const wrong = readSeed({ ...JSON.parse(JSON.stringify(seedOf(solved.markov.routes!))), act: Array.from(solved.markov.routes!.act, () => 0) });
    expect(runSolve(eng, { ...req, seed: wrong, checkOnly: true }).markov.feasible).toBe(false);
  });
});
