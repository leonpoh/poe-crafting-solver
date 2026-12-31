// A part 2 that starts over begins again where part 1 really leaves the item (2026-12-30): an Acrid Wand read 2.2 div and
// took 2.8 played out, as each start over was priced to lead to a clean item part 1 never makes.
import { describe, it, expect } from 'vitest';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { mulberry32 } from '../../packages/optimizer/src/simulate.ts';
// @ts-expect-error -- the server's module is plain JS
import { noteOf } from '../../server/goals.mjs';
import { cheapestShown } from '../../tools/recipes/fillCore.mjs';
import { runSolve, type SolveRequest, type SolveResult } from '../lib/solve.ts';
import { carriedCost, carriedStep, endingsOf, indexEndings, landedEndings, type Ending } from './carry.ts';
import { sentNote } from './planNote.ts';
import { restartable } from './restartStep.ts';
import { routeOnly } from './routeOnly.ts';
import { knownOver, overOf, overOnce, startsOver, trueRestart, trueSpread, withTrueRestart } from './trueRestart.ts';
import { onTrueTable } from './trueTable.ts';
import { replayFrom } from './wholeBuys.ts';

const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };

/** One part 2 played from part 1's endings, a start over paying `redo` and beginning at one of them again. */
function played(t: RouteTable, ends: readonly Ending[], at: readonly number[], redo: number, seed: number, n = 20_000): { readonly mean: number; readonly err: number } {
  const rnd = mulberry32(seed);
  const begin = (): number => { let r = rnd(); for (let k = 0; k < at.length - 1; k++) { r -= ends[k]!.prob; if (r < 0) return at[k]!; } return at[at.length - 1]!; };
  let sum = 0, squares = 0;
  for (let c = 0; c < n; c++) {
    let i = begin(), cost = 0;
    while (t.goal[i] !== 1) {
      if (t.actions[t.act[i]!]!.currency === 'restart') { cost += redo; i = begin(); continue; }
      cost += t.actCost[i]!;
      let r = rnd(), j = t.outStart[i]!;
      while (j < t.outStart[i + 1]! - 1 && r >= t.outProb[j]!) r -= t.outProb[j++]!;
      i = t.outTo[j]!;
    }
    sum += cost; squares += cost * cost;
  }
  const mean = sum / n;
  return { mean, err: Math.sqrt((squares / n - mean * mean) / n) };
}

describe('a wand whose part 1 always leaves junk', () => {
  // "One of" Spell Damage or its Essence, then "one of" three suffixes: the Essence's Regal leaves a junk mod every time.
  const spell = { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 };
  const cast = { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 3 };
  const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [spell], runes: [], spare: { prefixes: 2, suffixes: 3 } };
  const held: SolveRequest = { kind: 'item', item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [spell], suffixes: [] }, targets: [spell, cast], runes: [], playOut: true };
  const one = runSolve(eng, step1);
  const redo = one.markov.expectedCost + 5;
  const again = restartable(held, redo)!;
  const two = runSolve(eng, again);
  const t = two.markov.routes!;
  const ends = landedEndings(endingsOf(one.markov.routes!), t);
  const at = indexEndings(t, ends)!;
  const got = carriedStep(one.markov, two.markov)!;

  it('costs what it comes to played out, each start over from where part 1 ends', () => {
    expect(startsOver(t)).toBe(true);
    const plain = ends.reduce((a, e, k) => a + e.prob * t.value[at[k]!]!, 0);
    // What it read before: the endings for the first try alone.
    expect(Math.abs(got.cost / plain - 1)).toBeGreaterThan(0.03);
    for (const seed of [1, 2]) {
      const p = played(t, ends, at, redo, seed);
      expect(Math.abs(p.mean - got.cost)).toBeLessThan(4 * p.err);
      expect(Math.abs(p.mean - plain)).toBeGreaterThan(4 * p.err);
    }
  });

  it('every item of the plan costs its move and what follows, a start over what part 1 again and the endings cost', () => {
    const table = withTrueRestart(t, overOf(t), got.restart!.more);
    expect(ends.reduce((a, e, k) => a + e.prob * table.value[at[k]!]!, 0)).toBeCloseTo(got.cost, 6);
    let over = 0;
    for (let i = 0; i < t.keys.length; i++) {
      if (t.act[i]! < 0 || t.goal[i] === 1 || !Number.isFinite(t.value[i]!)) continue;
      if (t.actions[t.act[i]!]!.currency === 'restart') { over++; expect(Math.abs(table.value[i]! / (redo + got.cost) - 1)).toBeLessThan(1e-6); continue; }
      let v = t.actCost[i]!;
      for (let j = t.outStart[i]!; j < t.outStart[i + 1]!; j++) v += t.outProb[j]! * table.value[t.outTo[j]!]!;
      expect(Math.abs(table.value[i]! / v - 1)).toBeLessThan(1e-6);
    }
    expect(over).toBeGreaterThan(0);
    // The drawn plan says the same.
    const drawn = onTrueTable(two.markov, table);
    const by = new Map(t.keys.map((k, i) => [k as string, table.value[i]!]));
    for (const n of drawn.nodes) expect(n.expectedCost).toBe(by.get(n.key));
    expect(drawn.nodes.some((n, i) => n.expectedCost !== two.markov.nodes[i]!.expectedCost)).toBe(true);
  });

  it('compares a move with starting over only where it is still the cheaper one', () => {
    const over = overOf(t);
    const restart = t.actions.findIndex((a) => a.currency === 'restart');
    const i = t.keys.findIndex((_, k) => t.act[k]! >= 0 && t.act[k] !== restart && t.goal[k] !== 1 && over[k]! < 0.999999);
    expect(i).toBeGreaterThanOrEqual(0);
    // Starting over is this item's runner-up, 1 ex dearer than its move.
    const nextAct = Int32Array.from(t.keys, () => -1), nextValue = new Float64Array(t.keys.length).fill(NaN);
    nextAct[i] = restart;
    nextValue[i] = t.value[i]! + 1;
    const at = (by: number): { readonly own: number; readonly next: number } => {
      const x = withTrueRestart({ ...t, nextAct, nextValue }, over, by);
      return { own: x.value[i]!, next: x.nextValue![i]! };
    };
    expect(at(10).next).toBe(t.value[i]! + 11);
    // A start over so much cheaper than reckoned that it would now be the better move: the card says nothing of it.
    const by = -2 / (1 - over[i]!);
    expect(at(by).own).toBeGreaterThan(t.value[i]! + 1 + by);
    expect(at(by).next).toBeNaN();
  });

  it('what it buys and how it spreads go with it', () => {
    const r = replayFrom(eng.data, two.markov, t, ends, at, undefined, got.cost, got.restart)!;
    expect(r.movesPerCraft.restart).toBeCloseTo(got.restart!.again, 9);
    const spent = r.spendByMove.reduce((a, x) => a + x.spent, 0);
    // The played-out crafts it starts from have their own noise.
    expect(Math.abs(spent / got.cost - 1)).toBeLessThan(0.05);
    const mean = trueSpread(t, ends, at)!.reduce((a, x) => a + x, 0) / 101;
    expect(Math.abs(mean / got.cost - 1)).toBeLessThan(0.08);
    expect(r.costPercentiles).toHaveLength(101);
  });

  it('the library reads the same cost from an answer cut to its route, and from the server\'s note', () => {
    const cut = (r: SolveResult) => routeOnly(r).markov;
    expect(carriedCost(cut(one), cut(two))).toBeCloseTo(got.cost, 6);
    const note = (req: SolveRequest, r: SolveResult) => ({ bound: r.markov.bound, carry: noteOf(JSON.parse(JSON.stringify(sentNote(req, r.markov))))!.carry });
    const [n1, n2] = [note(step1, one), note(again, two)];
    expect(Math.abs(carriedCost(n1, n2)! / got.cost - 1)).toBeLessThan(1e-5);
    // A note from before has no start overs in it: read as it was.
    const { over: _over, ...old } = n2.carry;
    expect(carriedCost(n1, { ...n2, carry: old })).toBeCloseTo(ends.reduce((a, e, k) => a + e.prob * t.value[at[k]!]!, 0), 6);
    // One that doesn't fit its values is not read either.
    const sent = JSON.parse(JSON.stringify(sentNote(again, two.markov)));
    sent.carry.over.chance.pop();
    expect(noteOf(sent)!.carry.over).toBeUndefined();
  });

  it('a big table is walked in turns, to the same answer', async () => {
    const copy = { ...t };
    let turns = 0;
    const got2 = await overOnce(copy, () => true, () => { turns++; return Promise.resolve(); }, -1);
    expect(turns).toBeGreaterThan(0);
    expect(got2).toEqual(overOf(t));
    expect(knownOver(copy)).toBe(got2);
    expect(await overOnce({ ...t }, () => false, () => Promise.resolve(), -1)).toBeUndefined();
  });

  it('a part 2 that cannot start over does not move', () => {
    const put = runSolve(eng, held).markov;
    expect(startsOver(put.routes!)).toBe(false);
    const at2 = indexEndings(put.routes!, landedEndings(endingsOf(one.markov.routes!), put.routes!))!;
    const e2 = landedEndings(endingsOf(one.markov.routes!), put.routes!);
    const c = carriedStep(one.markov, put)!;
    expect(c.restart).toBeUndefined();
    expect(c.cost).toBe(e2.reduce((a, e, k) => a + e.prob * put.routes!.value[at2[k]!]!, 0));
    expect(sentNote(held, put).carry.over).toBeUndefined();
  });
});

describe('which part 2 a craft keeps', () => {
  it('is weighed at what starting over really costs: one that looked cheaper as solved is put aside for the one that never does', () => {
    // From the junk part 1 leaves: 20 without starting over; 15 as solved with it, 8 tries in 10 starting over to a clean item worth 10.
    const item = { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [{ modId: 'A', tierDisplay: 1 }], suffixes: [] };
    const at = 'A/0/1/none/none';
    const answer = (expectedCost: number, carry: object) => ({ markov: { applicable: true, feasible: true, bound: 'exact', expectedCost, nodes: [], carry: { endings: null, values: null, ...carry } } });
    const over = answer(10, { values: [[at, 15]], over: { clean: 10, chance: [0.8] } });
    const stages = [
      { req: { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [] }, result: answer(1, { endings: [{ prob: 1, present: ['A'], jp: 0, js: 1, flag: 'none', frac: 'none' }] }) },
      { req: { kind: 'item', item, targets: [] }, result: answer(18, { values: [[at, 20]] }) },
      { req: { kind: 'lab', from: { item }, rebuyable: true, targets: [] }, result: over },
    ];
    expect(cheapestShown(stages as never).cost).toBe(1 + 20);
    // Cheaper than that, it is kept: 10 + 5 / (1 - 0.4).
    const cheap = { ...stages[2]!, result: answer(10, { values: [[at, 15]], over: { clean: 10, chance: [0.4] } }) };
    expect(cheapestShown([stages[0], stages[1], cheap] as never).cost).toBeCloseTo(1 + 10 + 5 / 0.6, 9);
  });
});

describe('the sum itself', () => {
  it('a try that starts over R of the time is played 1 / (1 - R) times', () => {
    // A try costs 10 and finishes 1 in 4; a start over pays 5. Solved to lead to a clean item worth 7.
    const r = trueRestart([{ prob: 1 }], [10 + 0.75 * (5 + 7)], [0.75], 7)!;
    expect(r.cost).toBeCloseTo((10 + 0.75 * 5) / 0.25, 9);
    expect(r.again).toBeCloseTo(3, 9);
    expect(trueRestart([{ prob: 1 }], [10], [0], 7)).toBeUndefined();
    expect(trueRestart([{ prob: 1 }], [10], [1], 7)).toBeUndefined();
  });
});

/** A table of `n` items: item i plays its move, landing as `to[i]` says (nothing listed: []); the last is finished, item 0 the start. */
function tableOf(to: readonly (readonly (readonly [number, number])[])[], restarts: readonly number[]): RouteTable {
  const n = to.length;
  const outStart = Int32Array.from([0, ...to.map((x, i) => to.slice(0, i + 1).reduce((a, y) => a + y.length, 0))]);
  return {
    keys: to.map((_, i) => `k${i}`), value: Float64Array.from(to, (_, i) => (i === n - 1 ? 0 : 1 + i)), act: Int32Array.from(to, (_, i) => (i === n - 1 ? -1 : restarts.includes(i) ? 1 : 0)),
    actions: [{ currency: 'chaos' }, { currency: 'restart' }], actCost: new Float64Array(n).fill(1), outStart,
    outTo: Int32Array.from(to.flat(), (x) => x[0]), outProb: Float64Array.from(to.flat(), (x) => x[1]), goal: Uint8Array.from(to, (_, i) => (i === n - 1 ? 1 : 0)),
    goalIdx: n - 1, restartIdx: 0, canRestart: true, rerollAbove: new Float64Array(n).fill(NaN),
  } as unknown as RouteTable;
}

describe('how often a plan starts over', () => {
  it('is worked out in full where a craft plays thousands of moves', () => {
    // 60 items in a row, each move one up or one down: past the last, finished; under the first, started over. From item i: 1 - i / 61.
    const n = 62;
    const walk = tableOf(Array.from({ length: n }, (_, i) => (i === 0 ? [[0, 1]] : i === n - 1 ? [] : [[i - 1, 0.5], [i + 1, 0.5]])), [0]);
    const over = overOf(walk);
    for (let i = 1; i < n - 1; i++) expect(over[i]).toBeCloseTo(1 - i / (n - 1), 6);
  });

  it('is not known past a move whose outcomes the table leaves out: the cost stays as it was solved', () => {
    // A split plan lists a locked item's outcomes only where its own start leads there (a Warmonger Bow's library plan, 2026-12-30).
    const t = tableOf([[[1, 0.5], [4, 0.5]], [[0, 1]], [], [[2, 0.004], [4, 0.996]], []], [1]);
    const over = overOf(t);
    expect(over[0]).toBeCloseTo(0.5, 9);
    expect(over[2]).toBeNaN();
    // Hardly ever led there, what is known says it.
    expect(over[3]).toBe(0);
    expect(trueRestart([{ prob: 0.9 }, { prob: 0.1 }], [3, 1], [over[2]!, over[0]!], 1)).toBeUndefined();
    expect(trueRestart([{ prob: 0.005 }, { prob: 0.995 }], [3, 1], [over[2]!, over[0]!], 1)).toBeDefined();
    expect(withTrueRestart(t, over, 5).value[2]).toBe(t.value[2]);
    // Played out, what is left from there is its solved cost.
    expect(trueSpread(t, [{ prob: 1 }], [2])![50]).toBe(t.value[2]);
  });
});
