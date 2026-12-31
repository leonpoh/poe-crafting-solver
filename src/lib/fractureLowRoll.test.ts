import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { runSolve } from './solve.ts';
import { START_OVER, outcomeWords } from './stateWords.ts';

// A Fracturing Orb picks its mod at random, so on an item holding a wanted resistance below its tier it can lock that
// low roll, and the resistance can never land any more. The result read "The Fracturing Orb locks +#% to Lightning
// Resistance", the same words as the lock the plan hopes for, beside "start over" (2026-12-29).
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
const effort = { maxMillis: Infinity, maxNodes: 4_000, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };

describe('a solved plan whose Fracturing Orb can lock a low roll', () => {
  it('never words that lock as the wanted mod being locked in', () => {
    const targets = ['FireResistance', 'ColdResistance', 'LightningResistance'].map((id) => ({ modId: `Rings/${id}`, tierDisplay: 1 }));
    const m = runSolve(eng, { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets, runes: [], spare: { prefixes: 1, suffixes: 1 }, effort, baseCost: 300 }).markov;
    const byKey = new Map(m.nodes.map((n) => [n.key, n]));
    const locks = m.edges.flatMap((e) => {
      const from = byKey.get(e.from)!;
      const to = byKey.get(e.to)!;
      return e.action === 'Fracturing Orb' && !to.isGoal && to.fracturedTarget !== undefined ? [{ to, what: outcomeWords(from, to, e) }] : [];
    });
    const low = locks.filter(({ to }) => to.blocked.some((x) => x.text === to.fracturedTarget));
    const good = locks.filter(({ to }) => to.present.some((x) => x.text === to.fracturedTarget));
    expect(low.length).toBeGreaterThan(0);
    expect(good.length).toBeGreaterThan(0);
    for (const { to, what } of low) {
      expect(to.action).toBe(START_OVER);
      expect(what).toBe(`The Fracturing Orb locks the low roll of ${to.fracturedTarget}`);
    }
    for (const { to, what } of good) expect(what).toBe(`The Fracturing Orb locks ${to.fracturedTarget}`);
  }, 300_000);
});
