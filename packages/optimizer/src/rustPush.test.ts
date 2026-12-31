// Phase A solved exactly in Rust (packages/optimizer-rs/src/push.rs), on crafts small enough to work out by hand and on
// random ones against the TypeScript (`solvePushForwardExactly`). Whole crafts are compared in src/lib/rustSolve.test.ts.
import { describe, expect, it } from 'vitest';
import type { McAction } from './markovActions.ts';
import { solvePushForwardExactly } from './markovExactPhaseA.ts';
import { moveStore, type MoveIn, type MoveStore } from './markovMoves.ts';
import { offerTail } from './markovOffer.ts';
import { RustSolve } from './rustSolve.ts';

interface Act { cost: number; to: number[]; prob: number[]; self?: number; offer?: number; reroll?: number }
const act = (cost: number, to: number[], prob: number[], more: Partial<Act> = {}): Act => ({ cost, to, prob, ...more });

function storeOf(states: readonly (readonly Act[])[]): MoveStore {
  const moves = moveStore(true);
  states.forEach((acts, i) => {
    let at = 0;
    const list: MoveIn[] = acts.map((a) => {
      const from = at;
      at += a.to.length;
      return { action: { currency: 'annul' } as unknown as McAction, cost: a.cost, selfProb: a.self ?? 0, selfAt: -1, offer: a.offer ?? 1,
        rerollCost: a.reroll ?? Infinity, pool: 0, from, end: at, extra: 0 };
    });
    moves.addState(list, Int32Array.from(acts.flatMap((a) => a.to)), Float64Array.from(acts.flatMap((a) => a.prob)), true);
    moves.hold(i, moves.firstAdded(), list.length);
  });
  moves.seal(() => { throw new Error('every state is held'); });
  return moves;
}

interface Craft { states: Act[][]; goals: number[]; dead?: number[] }
const flagsOf = ({ states, goals, dead = [] }: Craft) => {
  const n = states.length;
  const goal = Uint8Array.from({ length: n }, (_, i) => (goals.includes(i) ? 1 : 0));
  const can = Uint8Array.from({ length: n }, (_, i) => (dead.includes(i) ? 0 : 1));
  const finish = Float64Array.from({ length: n }, (_, i) => (goals.includes(i) ? i / 7 : 0));
  return { n, goal, can, finish, V: Float64Array.from({ length: n }, (_, i) => (dead.includes(i) ? Infinity : 0)) };
};
interface Run { ok: boolean; V: number[]; rounds: number }

function inRust(craft: Craft, startPolicy?: Int32Array, V0?: number[], deadline = Infinity): Run {
  const { n, goal, can, finish, V } = flagsOf(craft);
  if (V0) V.set(V0);
  const rs = RustSolve.open(storeOf(craft.states), n, goal, can, can, finish)!;
  let rounds = 0;
  const ok = rs.pushForward(V, { deadline, ...(startPolicy ? { startPolicy } : {}), onRound: () => { rounds++; } });
  rs.free();
  return { ok, V: Array.from(V), rounds };
}

/** The TypeScript on the same moves, an offer kept as markovFromItem.ts `keepWeights` does (independent draws). */
function inTs(craft: Craft, startPolicy?: Int32Array, V0?: number[]): Run {
  const { n, goal, can, finish, V } = flagsOf(craft);
  if (V0) V.set(V0);
  const moves = storeOf(craft.states);
  const orders = new Map<number, number[]>();
  const buf = new Float64Array(64);
  let thrownLast = 0;
  const keep = (m: number, w: Float64Array, fromStart: boolean): number => {
    const K = moves.len(m), v = (j: number): number => V[moves.to(m, j)]!;
    const order = (fromStart ? undefined : orders.get(m)) ?? Array.from({ length: K }, (_, j) => j);
    order.sort((a, b) => (v(a) === v(b) ? 0 : v(a) - v(b)));
    orders.set(m, order);
    let tail = 0;
    for (let j = 0; j < K; j++) tail += moves.prob(m, j);
    let pow = offerTail(tail, moves.offer(m), 0), fresh = 0;
    for (const j of order) {
      tail -= moves.prob(m, j);
      const next = offerTail(tail, moves.offer(m), 0);
      w[j] = pow - next;
      fresh += v(j) * w[j];
      pow = next;
    }
    thrownLast = 0;
    const reroll = moves.rerollCost(m), bar = fresh + reroll;
    if (reroll === Infinity) return fresh;
    let thrown = 0;
    for (let j = 0; j < K; j++) if (v(j) > bar) thrown += w[j]!;
    if (thrown === 0) return fresh;
    let kept = 0;
    for (let j = 0; j < K; j++) { w[j] = (v(j) > bar ? 0 : w[j]!) + thrown * w[j]!; kept += w[j]! * v(j); }
    thrownLast = thrown;
    return kept + thrown * reroll;
  };
  let rounds = 0;
  const ok = solvePushForwardExactly({
    n, moves, isGoal: goal, finishCost: finish, canFinish: can, V, deadline: Infinity, onRound: () => { rounds++; },
    freeze: (m, w) => { keep(m, w, true); return thrownLast > 0 ? thrownLast * moves.rerollCost(m) : 0; },
    valueOf: (m) => {
      if (moves.offer(m) > 1) return moves.cost(m) + keep(m, buf, false);
      if (moves.selfProb(m) >= 1 - 1e-12) return Infinity;
      let s = 0;
      for (let j = 0; j < moves.len(m); j++) s += moves.prob(m, j) * V[moves.to(m, j)]!;
      return (moves.cost(m) + s) / (1 - moves.selfProb(m));
    },
    ...(startPolicy ? { startPolicy } : {}),
  });
  return { ok, V: Array.from(V), rounds };
}

// State 0 starts, 1 is the goal, 2 can never finish. From 0: a sure 3, a coin flip at 1 (worth 2), a step into the dead end.
const small: Craft = {
  states: [[act(3, [1], [1]), act(1, [1], [0.5], { self: 0.5 }), act(1, [2], [1])], [], [act(1, [2], [1])]], goals: [1], dead: [2],
};
const FINISH = 1 / 7;

describe('phase A solved exactly in Rust', () => {
  it('finds the cheaper move, from nothing or from a worse plan', () => {
    for (const start of [undefined, Int32Array.from([0, -1, -1])]) {
      const r = inRust(small, start);
      expect(r.ok).toBe(true);
      expect(r.V[0]).toBeCloseTo(2 + FINISH, 12);
    }
  });

  it('drops a start that walks into a dead end, and still solves', () => {
    const r = inRust(small, Int32Array.from([2, -1, -1]));
    expect(r.ok).toBe(true);
    expect(r.V[0]).toBeCloseTo(2 + FINISH, 12);
  });

  it('refuses a free move that could loop, a craft with nothing to solve and a clock run out, the values left alone', () => {
    const kept = { ok: false, V: [0, 0, 0], rounds: 0 };
    // 0 and 2 pass the item back and forth for nothing; and a free move that may leave it as it was.
    const pair: Craft = { states: [[act(3, [1], [1]), act(0, [2], [1])], [], [act(3, [1], [1]), act(0, [0], [1])]], goals: [1] };
    const self: Craft = { states: [[act(3, [1], [1]), act(0, [1], [0.5], { self: 0.5 })], [], [act(3, [1], [1])]], goals: [1] };
    for (const c of [pair, self]) { expect(inRust(c)).toEqual(kept); expect(inTs(c)).toEqual(kept); }
    expect(inRust({ states: [[], [act(1, [1], [1])]], goals: [0], dead: [1] }).ok).toBe(false);
    expect(inRust(small, undefined, undefined, 1)).toEqual({ ok: false, V: [0, 0, Infinity], rounds: 0 });
  });

  it('takes a free move that lands only where every move is paid: a bone on a full item, its second half', () => {
    // 0 pays 2 to be halfway (state 2), then for nothing finishes or is back at 0, at even odds: 4 on average, under the sure 5.
    const craft: Craft = { states: [[act(5, [1], [1]), act(2, [2], [1])], [], [act(0, [1, 0], [0.5, 0.5])]], goals: [1] };
    for (const r of [inRust(craft), inTs(craft)]) {
      expect(r.ok).toBe(true);
      expect(r.V[0]).toBeCloseTo(4 + FINISH, 12);
      expect(r.V[2]).toBeCloseTo(2 + FINISH, 12);
    }
  });

  it('costs an offer again when its keep rule was read off values since replaced', () => {
    // State 0 shows two draws, each state 1 or 2 at even odds, and keeps the cheaper; those two finish at 5 and 1. Every
    // state has one move, so no change of move ever costs the plan a second time, and state 1 first reads as the cheaper.
    const craft: Craft = { states: [[act(1, [1, 2], [0.5, 0.5], { offer: 2 })], [act(5, [3], [1])], [act(1, [3], [1])], []], goals: [3] };
    const r = inRust(craft, undefined, [0, 1, 2, 0]);
    expect([r.ok, r.rounds]).toEqual([true, 2]);
    // 1 + 0.25 · 5 + 0.75 · 1, then the finish; the outdated rule reads 5.
    expect(r.V[0]).toBeCloseTo(3 + 3 / 7, 12);
  });

  it('gives the TypeScript\'s values to the last bit, in as many rounds, on random crafts', () => {
    let seed = 20261224;
    const rnd = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) / 2 ** 24; };
    let solved = 0, refused = 0, again = 0;
    for (let c = 0; c < 300; c++) {
      const n = 6 + Math.floor(rnd() * 40);
      const states: Act[][] = Array.from({ length: n }, (_, i) => (i < 2 ? [] : Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => {
        const K = 1 + Math.floor(rnd() * 5);
        // Few places to land, so ties on V and the same place twice both come up.
        const to = Array.from({ length: K }, () => Math.floor(rnd() * (rnd() < 0.5 ? n : Math.min(n, i + 1))));
        const offer = rnd() < 0.4 ? 3 : 1;
        const self = offer === 1 && rnd() < 0.3 ? rnd() * 0.9 : 0;
        const odds = to.map(() => 0.05 + rnd());
        const sum = odds.reduce((a, b) => a + b, 0);
        return act(1 + Math.floor(rnd() * 20), to, odds.map((p) => (p / sum) * (1 - self)), { self, offer, reroll: offer > 1 && rnd() < 0.5 ? rnd() * 5 : Infinity });
      })));
      const craft: Craft = { states, goals: [0], dead: [1] };
      const start = rnd() < 0.5 ? Int32Array.from({ length: n }, (_, i) => (i < 2 || rnd() < 0.3 ? -1 : Math.floor(rnd() * 6))) : undefined;
      const V0 = Array.from({ length: n }, (_, i) => (i === 1 ? Infinity : Math.floor(rnd() * 10)));
      const ts = inTs(craft, start, V0), rust = inRust(craft, start, V0);
      expect([c, rust.ok, rust.rounds]).toEqual([c, ts.ok, ts.rounds]);
      if (!ts.ok) { refused++; continue; }
      solved++;
      if (ts.rounds > 2) again++;
      expect(rust.V.every((v, i) => Object.is(v, ts.V[i])), `craft ${c}`).toBe(true);
    }
    // Both answers came up, and plans improved more than once: a run of refusals would prove nothing.
    expect(solved).toBeGreaterThan(50);
    expect(refused).toBeGreaterThan(20);
    expect(again).toBeGreaterThan(20);
  });
});
