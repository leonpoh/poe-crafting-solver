// The keep weights the Rust remembers from one solve to the next (packages/optimizer-rs/src/keeps.rs), against
// `exactKeep` bit for bit: worked out, found again under the same move, found again by a later solve, and once a full
// store has started over.
import { afterEach, describe, expect, it } from 'vitest';
import { atomBlock, exactKeep, type OfferAtom, type OfferScenario } from './markovOffer.ts';
import { kernelExports } from './rustKernel.ts';

function rng(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

interface Offer { readonly block: Float64Array; readonly K: number; readonly sides: number }

/** A random offer: up to 14 mods over up to 9 outcomes, up to 9 sets of held junk (more than two batches of four), of one side or both, some mods desecrated. */
function offerOf(rnd: () => number): Offer {
  const K = 1 + Math.floor(rnd() * 9), n = 1 + Math.floor(rnd() * 14);
  const atoms: OfferAtom[] = [];
  let mass = 0;
  for (let a = 0; a < n; a++) {
    const outs: [number, number][] = [];
    let left = 1;
    const parts = 1 + Math.floor(rnd() * 3);
    for (let q = 0; q < parts; q++) {
      const f = q === parts - 1 ? left : left * rnd();
      left -= f;
      outs.push([Math.floor(rnd() * K), f]);
    }
    const m = 0.01 + rnd();
    mass += m;
    const carved = rnd() < 0.3;
    atoms.push({ m: carved ? 1 : m, side: rnd() < 0.5 ? 0 : 1, carved, outs });
  }
  const scenarios: OfferScenario[] = [];
  const count = 1 + Math.floor(rnd() * 9);
  for (let s = 0; s < count; s++) {
    // Some leave two mods, one, or none to offer; one in ten has no chance at all.
    const share = rnd() * 1.1;
    scenarios.push({ p: rnd() < 0.1 ? 0 : 1 / count, side: rnd() < 0.5 ? 0 : 1, drop: atoms.map((_, a) => a).filter(() => rnd() < share) });
  }
  const block = Float64Array.from(atomBlock(atoms.map((a) => (a.carved ? a : { ...a, m: a.m / mass })), scenarios));
  return { block, K, sides: block[1]! };
}

const shuffled = (K: number, rnd: () => number): Int32Array => {
  const o = Int32Array.from({ length: K }, (_, j) => j);
  for (let j = K - 1; j > 0; j--) { const i = Math.floor(rnd() * (j + 1)); [o[i], o[j]] = [o[j]!, o[i]!]; }
  return o;
};

const bits = (x: Float64Array): string => Array.from(new BigUint64Array(Float64Array.from(x).buffer), (b) => b.toString(16)).join(' ');

const original = (o: Offer, order: Int32Array): string => {
  const w = new Float64Array(o.K * o.sides);
  exactKeep(o.block, 0, o.K, 3, (r) => order[r]!, w);
  return bits(w);
};

/** The Rust's answer for move `m`; `fresh`: a new solve asks. */
function rust(o: Offer, order: Int32Array, m: number, fresh: boolean): string {
  const k = kernelExports();
  const bytes = o.block.byteLength + 8 * o.K * o.sides + 8 * o.K;
  const at = k.kernel_alloc(bytes), w = at + o.block.byteLength, ord = w + 8 * o.K * o.sides;
  new Float64Array(k.memory.buffer, at, o.block.length).set(o.block);
  new Int32Array(k.memory.buffer, ord, o.K).set(order);
  k.keeps_weigh(at, o.block.length, o.K, 3, ord, w, m, fresh ? 1 : 0);
  const got = bits(new Float64Array(k.memory.buffer, w, o.K * o.sides));
  k.kernel_free(at, bytes);
  return got;
}

afterEach(() => { kernelExports().keeps_room(0, 0, 0); });

describe('the keep weights the Rust remembers', () => {
  const rnd = rng(11);
  const asks = Array.from({ length: 1500 }, (_, m) => {
    const o = offerOf(rnd);
    const orders = [shuffled(o.K, rnd), shuffled(o.K, rnd)] as const;
    return { m, o, orders, want: orders.map((x) => original(o, x)) };
  });
  /** Every offer in both orders, twice over, move by move; how many were worked out. */
  const askAll = (): number => {
    const before = kernelExports().keeps_worked();
    asks.forEach(({ m, o, orders, want }) => {
      for (const i of [0, 0, 1, 1, 0]) expect(rust(o, orders[i]!, m, m === 0 && i === 0), `offer ${m}, order ${i}`).toBe(want[i]);
    });
    return kernelExports().keeps_worked() - before;
  };

  it('are exactKeep\'s to the last bit, and a later solve finds them instead of working them out', () => {
    const distinct = new Set(asks.flatMap(({ o, orders }) => orders.map((x) => `${bits(o.block)}|${o.K}|${x.join()}`))).size;
    expect(distinct).toBeGreaterThan(2000);
    expect(askAll()).toBe(distinct);
    expect(askAll()).toBe(0);
  });

  it('of one table in thousands of orders are each their own order\'s', () => {
    // More orders than the store's 131,072 lists can keep apart: some share a list, told apart by the full compare.
    const o = asks.map((a) => a.o).find((x) => x.K === 9 && x.block[0]! >= 8)!;
    const orders = Array.from({ length: 4000 }, () => shuffled(o.K, rnd));
    const wrong = orders.filter((x, m) => rust(o, x, m, m === 0) !== original(o, x));
    expect(wrong.length).toBe(0);
  });

  it('stay exactKeep\'s when the store is full and lets go of answers, tables\' parts and tables', () => {
    const k = kernelExports();
    // A solve of one move, so nearly everything kept is what it no longer uses.
    const oneMove = (): number => {
      const before = k.keeps_worked();
      asks.forEach(({ m, o, orders, want }) => { for (const i of [0, 1, 0]) expect(rust(o, orders[i]!, 0, true), `offer ${m}, order ${i}`).toBe(want[i]); });
      return k.keeps_worked() - before;
    };
    for (const [answers, parts, tables] of [[400, 0, 0], [0, 0, 3000], [400, 3000, 3000], [1, 1, 1]] as const) {
      k.keeps_room(answers, parts, tables);
      expect(oneMove(), `room for ${answers}, ${parts} and ${tables}`).toBeGreaterThan(1000);
      expect(oneMove(), `room for ${answers}, ${parts} and ${tables}, again`).toBeGreaterThan(1000);
    }
    // The answers outlive the parts they were worked out from.
    k.keeps_room(0, 1, 0);
    askAll();
    expect(askAll()).toBe(0);
  });

  // A four-prefix Dusk Amulet never finished (2026-12-27): its tables were past the store's room, so every sweep of
  // the solve emptied the store and worked every answer out again.
  it('are not worked out over and over by a solve that uses more than the store has room for', () => {
    const k = kernelExports();
    k.keeps_room(400, 400, 400);
    const before = k.keeps_worked();
    for (let sweep = 0; sweep < 20; sweep++) {
      asks.forEach(({ m, o, orders, want }) => { expect(rust(o, orders[0], m, sweep === 0 && m === 0)).toBe(want[0]); });
    }
    expect(k.keeps_worked() - before).toBeLessThan(2 * asks.length);
  });
});
