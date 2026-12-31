// A plan that sockets its rune last has three steps, each beginning where the one before really leaves the item (2026-12-30): the
// middle one was priced from the clean item step 1 is asked for, and the last from where the middle one ends from there.
import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { mulberry32 } from '../../packages/optimizer/src/simulate.ts';
import { cheapestShown } from '../../tools/recipes/fillCore.mjs';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { carriedStep, endingsOf, indexEndings, landedEndings, startsOf } from './carry.ts';
import { redoCost, restartable } from './restartStep.ts';

const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
const B = 'Quarterstaves', BASE = 5, RUNES = ['serles-triumph'];
const mod = (id: string, tierDisplay: number) => ({ modId: `${B}/${id}`, tierDisplay });
const pre = mod('LocalFireDamage', 5), suf = mod('LocalIncreasedAttackSpeed', 7), late = mod('LocalCriticalStrikeMultiplier', 3);
const rare = (suffixes: object[], runes: string[] = []) => ({ baseId: B, level: 82, rarity: 'rare', prefixes: [pre], suffixes, ...(runes.length ? { runes } : {}) });

describe('a rune socketed last: three steps, each from where the one before leaves the item', () => {
  const one: SolveRequest = { kind: 'lab', from: { baseId: B, level: 82 }, targets: [pre], runes: [], spare: { prefixes: 2, suffixes: 3 }, baseCost: BASE };
  const two = { kind: 'item', item: rare([]), targets: [pre, suf], runes: [], spare: { prefixes: 2, suffixes: 0 } } as unknown as SolveRequest;
  const held = { kind: 'item', item: rare([suf], RUNES), targets: [pre, suf, late], runes: RUNES, spare: { prefixes: 2, suffixes: 0 } } as unknown as SolveRequest;
  const [r1, r2] = [runSolve(eng, one), runSolve(eng, two)];
  const redo = redoCost([r1, r2], BASE);
  const three = restartable(held, redo)!;
  const r3 = runSolve(eng, three);
  const [t1, t2, t3] = [r1, r2, r3].map((r) => r.markov.routes!) as [RouteTable, RouteTable, RouteTable];
  const starts = startsOf(t1, t2)!;
  const middle = carriedStep(r1.markov, r2.markov)!;
  const side = { ...r2.markov, routes: t2, starts, more: middle.cost - r2.markov.expectedCost };
  const last = carriedStep(side, r3.markov)!;

  const rnd = mulberry32(11);
  const pick = (ps: readonly number[]): number => { let r = rnd() * ps.reduce((a, b) => a + b, 0); const k = ps.findIndex((p) => (r -= p) < 0); return k < 0 ? ps.length - 1 : k; };
  /** One craft from state `i`: what it pays, and the state it ends on, or null where it starts over. */
  const walk = (t: RouteTable, at: number): { readonly cost: number; readonly end: number | null } => {
    let i = at, cost = 0;
    while (t.goal[i] !== 1) {
      if (t.actions[t.act[i]!]!.currency === 'restart') return { cost, end: null };
      cost += t.actCost[i]!;
      i = t.outTo[t.outStart[i]! + pick([...t.outProb.slice(t.outStart[i], t.outStart[i + 1])])]!;
    }
    return { cost, end: i };
  };
  const ends1 = landedEndings(endingsOf(t1), t2), at1 = indexEndings(t2, ends1)!;
  /** Step 1 costs what it is solved to, and leaves one of its endings; step 2 is played from there. */
  const playTwo = (): { readonly cost: number; readonly end: number } => { const r = walk(t2, at1[pick(ends1.map((e) => e.prob))]!); return { cost: r.cost, end: r.end! }; };
  const left = new Map<number, { readonly ps: number[]; readonly at: readonly number[] }>();
  const into3 = (end: number): number => {
    let l = left.get(end);
    if (!l) { const es = landedEndings(endingsOf(t2, undefined, { ends: [{ prob: 1 }], at: [end] }), t3); left.set(end, l = { ps: es.map((e) => e.prob), at: indexEndings(t3, es)! }); }
    return l.at[pick(l.ps)]!;
  };
  const mean = (xs: readonly number[]): { readonly m: number; readonly err: number } => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return { m, err: Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0)) / xs.length }; };

  it('prices the middle step from there, not from a clean item', () => {
    expect(t2.actions.some((a, k) => a.currency === 'restart' && t2.act.includes(k))).toBe(false);
    const played = mean(Array.from({ length: 6_000 }, () => playTwo().cost));
    expect(Math.abs(played.m - middle.cost)).toBeLessThan(4 * played.err);
    // As the page read it: over a third too cheap.
    expect(r2.markov.expectedCost).toBeLessThan(0.7 * middle.cost);
  });

  it('prices the last step from where that leaves it, each start over making the first two again at what they really cost', () => {
    const v1 = r1.markov.expectedCost;
    const played = mean(Array.from({ length: 6_000 }, () => {
      let sum = 0;
      let i = into3(playTwo().end);
      for (;;) {
        const w = walk(t3, i);
        sum += w.cost;
        if (w.end !== null) return sum;
        const again = playTwo();
        sum += BASE + v1 + again.cost;
        i = into3(again.end);
      }
    }));
    expect(last.restart!.again).toBeGreaterThan(1);
    expect(Math.abs(played.m - last.cost)).toBeLessThan(4 * played.err);
    // Its start overs priced as if the middle step cost what it does from a clean item.
    expect(carriedStep({ ...side, more: 0 }, r3.markov)!.cost).toBeLessThan(last.cost - 500);
  });

  it('is what the library, the preview and the page add up', () => {
    const { shown } = cheapestShown([{ req: one, result: r1 }, { req: two, result: r2 }, { req: three, result: r3 }] as never);
    expect(shown.map((x: { readonly markov: { readonly expectedCost: number } }) => x.markov.expectedCost)).toEqual([r1.markov.expectedCost, middle.cost, last.cost]);
  });
});
