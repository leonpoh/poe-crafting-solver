import { describe, it, expect } from 'vitest';
import type { Finishes } from './finishes.ts';
import { askedTiers, COMMON, reachOf, startTiers } from './sellPicks.ts';

// WHICH RESULT A CRAFT IS PRICED AS: how many crafts are at least as good as the tiers picked, and where the card starts.
const of = (...kinds: [Record<string, number>, number][]): Finishes => {
  const landed = kinds.map(([f, n]) => ({ finish: Object.entries(f).map(([modId, tier]) => ({ modId, tier })), n }));
  const runs = landed.reduce((a, k) => a + k.n, 0);
  const ids = [...new Set(landed.flatMap((k) => k.finish.map((l) => l.modId)))];
  const odds = ids.map((modId) => {
    const by = new Map<number, number>();
    for (const k of landed) for (const l of k.finish) if (l.modId === modId) by.set(l.tier, (by.get(l.tier) ?? 0) + k.n);
    const total = [...by.values()].reduce((a, n) => a + n, 0);
    return { modId, share: total / runs, tiers: [...by].sort(([a], [b]) => b - a).map(([tier, n]) => ({ tier, share: n / total })) };
  });
  return { runs, better: 1, typical: landed[0]!.finish, landed, odds };
};

describe('how many crafts are at least this good', () => {
  const T = [{ modId: 'a', tierDisplay: 3 }, { modId: 'b', tierDisplay: 3 }];
  const f = of([{ a: 3, b: 1 }, 50], [{ a: 1, b: 3 }, 30], [{ a: 1, b: 1 }, 20]);
  it('counts only crafts with every mod at its tier or better at once', () => {
    expect(reachOf(f, T, askedTiers(T))).toBe(1);
    expect(reachOf(f, T, new Map([['a', 1], ['b', 3]]))).toBe(0.5);
    expect(reachOf(f, T, new Map([['a', 1], ['b', 1]]))).toBe(0.2);
  });
  it('asks of a group only as many of its mods as the craft needs', () => {
    const G = [{ modId: 'fire', tierDisplay: 3, slot: 1, need: 1 }, { modId: 'cold', tierDisplay: 3, slot: 1, need: 1 }];
    const g = of([{ fire: 1 }, 40], [{ cold: 3 }, 60]);
    expect(reachOf(g, G, askedTiers(G))).toBe(1);
    expect(reachOf(g, G, new Map([['fire', 3], ['cold', 1]]))).toBe(0.4);
  });
});

describe('where the card starts', () => {
  const T = [{ modId: 'a', tierDisplay: 3 }, { modId: 'b', tierDisplay: 3 }];
  it('is each mod at the tier it lands on most', () => {
    expect([...startTiers(of([{ a: 2, b: 3 }, 70], [{ a: 3, b: 1 }, 30]), T)]).toEqual([['a', 2], ['b', 3]]);
  });
  // Each at tier 1 more often than not, but together in one craft in five: a price for that is a lucky craft's.
  it('steps down until at least half of the crafts reach it', () => {
    const f = of([{ a: 1, b: 3 }, 40], [{ a: 3, b: 1 }, 40], [{ a: 1, b: 1 }, 20]);
    const s = startTiers(f, T);
    expect(reachOf(f, T, s)).toBeGreaterThanOrEqual(COMMON);
    expect([...s.values()].some((t) => t < 3)).toBe(true);
  });
});
