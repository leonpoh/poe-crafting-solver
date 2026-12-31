import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { routeFrom } from '../../packages/optimizer/src/markovRoute.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { endingsOf, indexEndings } from './carry.ts';
import { routeOnly } from './routeOnly.ts';

// THE ANSWER A PLAYER IS HANDED (2026-11-25): its route table cut to the plan's route. Nothing on the page may
// change — the drawn route, every cost, and step 2 priced from where step 1 really ends (carry.ts) — while the
// states the plan never walks into are left out.
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const prefix = { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 };
const suffix = { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 5 };
const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [prefix], runes: [], spare: { prefixes: 2, suffixes: 3 } };
const step2: SolveRequest = { kind: 'item', item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [prefix], suffixes: [] }, targets: [prefix, suffix], runes: [] };

describe('a step\'s answer cut to its plan\'s route', () => {
  const one = runSolve(eng, step1);
  const two = runSolve(eng, step2);
  const full = two.markov.routes!;
  const cut = routeOnly(two).markov.routes!;

  it('leaves out states the plan never reaches', () => {
    expect(two.markov.bound).toBe('exact');
    expect(cut.keys.length).toBeLessThan(full.keys.length);
  });

  it('keeps every kept state as it was: its cost, its move and where each outcome lands', () => {
    const at = new Map(full.keys.map((k, i) => [k, i]));
    cut.keys.forEach((k, c) => {
      const i = at.get(k)!;
      expect(cut.value[c]).toBe(full.value[i]);
      expect(cut.act[c]).toBe(full.act[i]);
      expect(cut.actCost[c]).toBe(full.actCost[i]);
      const outs = (t: typeof full, j: number) => Array.from({ length: t.outStart[j + 1]! - t.outStart[j]! }, (_, e) => `${t.keys[t.outTo[t.outStart[j]! + e]!]}@${t.outProb[t.outStart[j]! + e]}`);
      expect(outs(cut, c)).toEqual(outs(full, i));
    });
    expect(cut.keys[cut.restartIdx]).toBe(full.keys[full.restartIdx]);
    expect(cut.keys[cut.goalIdx]).toBe(full.keys[full.goalIdx]);
  });

  it('draws the same route, every outcome of every step', () => {
    const a = routeFrom(full, full.restartIdx);
    const b = routeFrom(cut, cut.restartIdx);
    expect(b.nodes).toEqual(a.nodes);
    expect(b.edges).toEqual(a.edges);
  });

  it('prices step 2 from where step 1 really ends, at the same states and costs', () => {
    const ends = endingsOf(one.markov.routes!);
    expect(ends.length).toBeGreaterThan(1);
    const inFull = indexEndings(full, ends)!;
    const inCut = indexEndings(cut, ends)!;
    expect(inFull).not.toBeNull();
    expect(inCut).not.toBeNull();
    expect(inCut.map((i) => cut.keys[i])).toEqual(inFull.map((i) => full.keys[i]));
    expect(inCut.map((i) => cut.value[i])).toEqual(inFull.map((i) => full.value[i]));
  });
});
