// A part 2 solved in pieces split at the Fracturing Orb (markovSplit.ts) lists where its moves lead from every item part 1 can
// leave too, so how often it starts over is known and each start over is priced to lead back there (2026-12-30): from those
// items the plan stopped at the fracture, and the library's Warmonger Bow kept too low a price.
import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { reachableFrom } from '../../packages/optimizer/src/markovRoutePrune.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { carriedStep, carryRoots, endingsOf, indexEndings, landedEndings } from './carry.ts';
import { restartable } from './restartStep.ts';
import { routeOnly } from './routeOnly.ts';
import { overOf } from './trueRestart.ts';

const frozen = loadFrozenPrices();
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: { ...frozen, currency: { ...frozen.currency, fracturing: 2 } } };
const mod = (id: string) => ({ modId: `Belts/${id}`, tierDisplay: 3 });
const life = mod('IncreasedLife');

/** Every state's chance to start over before it finishes, by plain sweeps of the plan's own moves; an unlisted one never settles. */
function sweep(t: RouteTable, from: readonly number[]): number[] {
  const p = new Float64Array(t.keys.length);
  for (let round = 0; round < 20_000; round++) {
    let moved = 0;
    for (let i = p.length - 1; i >= 0; i--) {
      if (t.goal[i] === 1 || t.act[i]! < 0) continue;
      let v = 0;
      if (t.actions[t.act[i]!]!.currency === 'restart') v = 1;
      else for (let j = t.outStart[i]!; j < t.outStart[i + 1]!; j++) v += t.outProb[j]! * p[t.outTo[j]!]!;
      moved = Math.max(moved, Math.abs(v - p[i]!));
      p[i] = v;
    }
    if (moved < 1e-12) break;
  }
  return from.map((i) => p[i]!);
}

describe('a belt whose part 2 fractures and starts over', () => {
  const one = runSolve(eng, { kind: 'lab', from: { baseId: 'Belts', level: 82 }, targets: [life], runes: [], spare: { prefixes: 2, suffixes: 3 } });
  const held = { kind: 'item', item: { baseId: 'Belts', level: 82, rarity: 'rare', prefixes: [life], suffixes: [] }, targets: [life, mod('FireResistance'), mod('ColdResistance')],
    runes: [], effort: { fractureOrb: true, solver: 'policy' }, excluded: ['OmenofWhittling'] } as unknown as SolveRequest;
  const redo = 1000;
  const two = runSolve(eng, restartable(held, redo)!);

  // The answer as solved, and as the server hands it out.
  for (const [what, r] of [['as solved', two], ['as served', routeOnly(two)]] as const) {
    it(`says how often it starts over from every item part 1 can leave, ${what}`, () => {
      const t = r.markov.routes!;
      expect(t.actions.some((a, k) => a.currency === 'fracture' && t.act.includes(k))).toBe(true);
      const bare = Array.from(reachableFrom(t, carryRoots(t))).filter((i) => t.act[i]! >= 0 && t.goal[i] !== 1 && t.outStart[i] === t.outStart[i + 1] && t.actions[t.act[i]!]!.currency !== 'restart');
      expect(bare).toEqual([]);
      const over = overOf(t);
      expect(carryRoots(t).filter((i) => Number.isNaN(over[i]!))).toEqual([]);
    });
  }

  it('prices each start over to lead back to where part 1 ends', () => {
    const t = two.markov.routes!;
    const ends = landedEndings(endingsOf(one.markov.routes!), t);
    const at = indexEndings(t, ends)!;
    const { cost, restart } = carriedStep(one.markov, two.markov)!;
    const chance = sweep(t, at).reduce((a, p, k) => a + p * ends[k]!.prob, 0);
    const plain = ends.reduce((a, e, k) => a + e.prob * t.value[at[k]!]!, 0);
    expect(restart!.chance).toBeCloseTo(chance, 6);
    // W = E + R (W - clean).
    expect(cost).toBeCloseTo((plain - chance * t.value[t.restartIdx]!) / (1 - chance), 3);
    expect(Math.abs(cost - plain)).toBeGreaterThan(0.01 * plain);
  });
});
