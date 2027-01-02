// LETTING A SPLIT CRAFT'S STEP 2 START OVER.
//
// A white-base craft wanting mods on both sides is solved one side at a time (orders.ts): step 1 from the white
// base, step 2 from a Rare holding step 1's mods. Solved as a held item, that step 2 cannot start over: a held
// Rare cannot be bought again, so a lost step-1 mod was priced as rebuilt on the same item. On an Acrid Wand
// wanting T1 Spell Damage and T1 Cast Speed (2026-11-20, shipped sheet) step 2 cost 395,158 ex that way, and
// 126,046 ex once it could start over by redoing step 1 on a new base.
//
// A step 2 that can start over can take far longer than the held one: it weighs the Fracturing Orb wherever a
// lock on junk can now start over instead of ending the craft, and its lattice holds the states a lost step-1
// mod leaves (on the wand 6,140 states against 2,068). So it is a second round, run after the first plan is on
// screen: the first answer comes as fast as before, and a second-round step replaces the held one only where it
// is final, exact and cheaper (`cheaperStage`).
//
// There is no size cap. Until 2026-11-21 the round ran only where the held step 2 had at most 50,000 states,
// and skipped bigger crafts, where it costs most to wait. The maintainer's rule is that a speed-up never
// compromises the cost of a craft: a shortcut must be exact or provably no dearer, and skipping a cheaper
// plan because it is slow to find is neither. Measured 2026-11-20 on the shipped sheet, one thread, step 2
// from a held Rare → the same step able to start over / the craft all at once (for reference: the page no
// longer offers it from a white base, the maintainer's call on 2026-11-21 to keep the splits), and in brackets
// the cheapest held split's total → the craft all at once's:
//   Acrid Wand, T1 Spell Damage + T1 Cast Speed:     2,068 states, 1.4 s →  10.3 s / 10.6 s (649 → 154 div)
//   Amulet, T2 Life + T2 Fire Resistance:            9,540 states, 6.9 s →  17.0 s / 16.6 s (18.9 → 16.2 div)
//   Boots, T2 Movement Speed, Life + Fire Resistance: 48,655 states, 40 s → 111 s / 17.2 s (15.6 → 9.7 div)
//   Boots, T2 Movement Speed, Life, Fire + Lightning: 108,610 states, 96 s → 716 s / 380 s (34.2 → 31.2 div)
// The second round takes 2–8x the time of step 2, so on the 4-mod boots it runs about twelve minutes after the
// plan is shown; the page says it is still checking until it is done (SimpleApp's `checking`), and the player
// can follow or share the plan on screen meanwhile.

import type { SolveRequest, SolveResult } from '../lib/solve.ts';
import { costed } from './carry.ts';

/**
 * Whether the second round runs: from a white base, on every split's step 2 once it is back, or stopped because its
 * plan lost (`'lost'`, `splitStepTwos`). Nothing about the
 * craft's size or how its step 2 came out (an exact answer or a bound) stops it: only the step that can start
 * over decides, and it is kept only exact and cheaper.
 */
export function weighsRestarts(fromWhite: boolean, step2s: readonly (SolveResult | 'lost' | undefined)[]): boolean {
  return fromWhite && step2s.length > 0 && step2s.every((r) => r !== undefined);
}

/**
 * Each split's step 2 (prefixes first, suffixes first) among `shapes`, as `weighsRestarts` reads it: its answer,
 * `'lost'` where it was stopped or never started because its plan could no longer be the cheapest (`lost`, by job
 * index: planSkip.ts), else undefined (not back). A lost step is settled: it comes back with no answer, and it must
 * not hold the round back from the plans still in the running (a white Quarterstaff with Serle's Triumph,
 * 2026-12-05: suffixes first was stopped, and no plan could start over).
 */
export function splitStepTwos<S>(
  shapes: readonly string[], jobs: readonly StageJob<S>[], results: readonly (SolveResult | undefined)[], lost: ReadonlySet<number>,
): (SolveResult | 'lost' | undefined)[] {
  return (['prefixes', 'suffixes'] as const).filter((o) => shapes.includes(o)).map((o) => {
    const k = jobs.findIndex((j) => j.order === o && j.i === 1 && !j.alt);
    return lost.has(k) ? 'lost' : results[k];
  });
}

/**
 * What starting step 2 over costs: redoing every step before it on a new white base. Each earlier step's
 * expected cost holds its own start overs; the first base is the one the plan's total adds once (a fracture-first
 * plan's step 0 is priced without it too, SimpleApp's `results`). Infinity when one has no finite cost.
 */
export function redoCost(before: readonly SolveResult[], baseCost: number): number {
  return before.reduce((a, r) => a + r.markov.expectedCost, baseCost);
}

/**
 * Step 2 able to start over, at `redo` (`redoCost`): the same item, targets and free slots, solved as an item
 * that can be had again at that price (`rebuyable`). Null where there is nothing to turn (a step that is not
 * from a held item) or no finite price to start over at.
 */
export function restartable(step2: SolveRequest, redo: number): SolveRequest | null {
  if (step2.kind !== 'item' || !Number.isFinite(redo) || redo < 0) return null;
  const { kind: _kind, item, ...rest } = step2;
  return { kind: 'lab', from: { item }, ...rest, rebuyable: true, baseCost: redo };
}

/**
 * Which step 2 the plan keeps: the one able to start over only when it is exact and cheaper, or a kept plan costed again at
 * today's prices and cheaper (`costed`: it can be followed at that cost). A negative cost is no
 * craft's (every move costs at least nothing): a solver fault, never kept (a white Shrine Sceptre's, 2026-12-03).
 */
export function cheaperStage(primary: SolveResult, alt: SolveResult | undefined): 'primary' | 'alt' {
  if (!alt) return 'primary';
  const a = alt.markov;
  return a.feasible && costed(a) && Number.isFinite(a.expectedCost) && a.expectedCost >= 0
    && a.expectedCost < primary.markov.expectedCost ? 'alt' : 'primary';
}

/** One solve the page runs: step `i` of an order. `alt`: a step 2 able to start over, beside step `i`. */
export interface StageJob<S> { readonly order: string; readonly i: number; readonly spec: S; readonly alt?: true }

/**
 * An order's steps once every one is back, or null. A step 2 able to start over replaces the first one where it
 * is final, exact and cheaper (`cheaperStage`), and the replaced step is returned in `superseded`; one that is
 * not, or that failed, is dropped without a word.
 */
export function assemble<S>(
  order: string, jobs: readonly StageJob<S>[], results: readonly (SolveResult | undefined)[], finals: readonly boolean[],
): { stages: { spec: S; result: SolveResult }[]; superseded: { spec: S; result: SolveResult }[] } | null {
  const mine = jobs.map((j, k) => ({ j, k })).filter(({ j }) => j.order === order);
  if (mine.length === 0) return null;
  const stages: { spec: S; result: SolveResult }[] = [];
  const superseded: { spec: S; result: SolveResult }[] = [];
  for (const { j, k } of mine.filter((x) => !x.j.alt)) {
    const r = results[k];
    if (!r) return null;
    const alt = mine.find((x) => x.j.alt && x.j.i === j.i);
    const a = alt && finals[alt.k] ? results[alt.k] : undefined;
    if (alt && a && cheaperStage(r, a) === 'alt') {
      stages.push({ spec: alt.j.spec, result: a });
      superseded.push({ spec: j.spec, result: r });
    } else stages.push({ spec: j.spec, result: r });
  }
  return { stages, superseded };
}

/**
 * The same plan with its last step as first solved, the one able to start over put aside instead. The two were compared as
 * solved, from a clean item, and a saved plan from before 2026-12-30 without the quality of the bases it throws away: a white
 * ring wanting Cold Damage and Lightning Resistance read 7.7 div that way, 7.0 of it catalysts.
 */
export function withoutStartOver<S>(p: { stages: { spec: S; result: SolveResult }[]; superseded: { spec: S; result: SolveResult }[] }): typeof p {
  const [first, ...rest] = p.superseded;
  const last = p.stages[p.stages.length - 1];
  if (!first || !last || rest.length) return p;
  return { stages: [...p.stages.slice(0, -1), first], superseded: [last] };
}
