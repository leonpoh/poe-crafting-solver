import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../engine/src/loadPatch.ts';
import { whiteItem } from '../../engine/src/index.ts';
import type { ItemState, PlacedMod } from '../../engine/src/types.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import type { Prices } from './cost.ts';
import { fluxRoute, voidTier } from './flux.ts';
import { markovFromItem } from './markovFromItem.ts';
import { decodeState, fracTarget, has } from './markovState.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const frozen = loadFrozenPrices();
const priced = (fire: number): Prices => ({ ...frozen, currency: { ...frozen.currency, 'flux:fire': fire, 'flux:chaos': 110.7 } });
const rings = data.bases.get('Rings')!;
const pool = [...rings.pools.normal.prefixes, ...rings.pools.normal.suffixes];
const white = whiteItem(rings, 82);
const tier = (id: string, display: number) => ({ modId: id, minTierIndex: data.mods.get(id)!.tiers.length - display });

describe('a Void Flux raises low tiers (poe2wiki)', () => {
  it('keeps tiers 1-2, raises 3-4 by one and 5-8 by two', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(voidTier)).toEqual([1, 2, 2, 3, 3, 4, 5, 6]);
  });
});

describe('the Flux route', () => {
  it('widens a Fire Resistance to Cold and Lightning at the same tier', () => {
    const r = fluxRoute(data, white, pool, [tier('Rings/IncreasedLife', 1), tier('Rings/FireResistance', 2)], priced(64.86))!;
    expect(r.name).toBe('Blazing Flux');
    expect(r.members).toEqual(['Rings/ColdResistance', 'Rings/LightningResistance']);
    expect(r.targets.filter((t) => t.slot !== undefined).map((t) => t.minTierIndex)).toEqual([6, 6, 6]);
    expect(r.estimate).toBe(true);
  });

  it('widens a Chaos Resistance to the elemental tiers a Void Flux turns into it or better', () => {
    const r = fluxRoute(data, white, pool, [tier('Rings/ChaosResistance', 2)], priced(64.86))!;
    // Chaos tier 2 or better: elemental tiers 1 to 3 (3 goes up one).
    expect(r.targets.find((t) => t.modId === 'Rings/FireResistance')!.minTierIndex).toBe(8 - 3);
  });

  it('is never offered where the Flux would convert another wanted resistance', () => {
    expect(fluxRoute(data, white, pool, [tier('Rings/FireResistance', 1), tier('Rings/ColdResistance', 1)], priced(64.86))).toBeUndefined();
  });

  it('is never offered where the sheet has no price for the Flux', () => {
    expect(fluxRoute(data, white, pool, [tier('Rings/FireResistance', 1)], frozen)).toBeUndefined();
  });
});

// Asked as "rolled or made by an Essence" (the page's `withTwins`), a resistance is a slot of two, and until 2026-12-29 a
// slot was given no Flux: a ring's Life and Fire on a 400 ex base cost 408 ex with the Essence alone, 249 with the Flux.
describe('a resistance also asked as its own Essence copy', () => {
  const twins = (life: number, fire: number) => [
    { ...tier('Rings/FireResistance', fire), slot: 1 }, { modId: 'Rings/Essence_FireResistance', minTierIndex: 1, slot: 1 }, tier('Rings/IncreasedLife', life)];
  it('is widened without the copy, and a slot of the player\'s own is still left alone', () => {
    const r = fluxRoute(data, white, pool, twins(4, 4), priced(64.86))!;
    expect(r.copies).toEqual(['Rings/Essence_FireResistance']);
    expect(r.targets.map((t) => t.modId)).toEqual(['Rings/FireResistance', 'Rings/IncreasedLife', 'Rings/ColdResistance', 'Rings/LightningResistance']);
    const own = [{ ...tier('Rings/FireResistance', 4), slot: 1 }, { ...tier('Rings/Strength', 4), slot: 1 }];
    expect(fluxRoute(data, white, pool, own, priced(64.86))).toBeUndefined();
    const one = data.mods.get('Rings/Essence_FireResistance')!;
    const holds: ItemState = { ...white, rarity: 'rare', suffixes: [{ modId: one.id, tierName: one.tiers.at(-1)!.name }] };
    // One the item holds is the wanted mod, already on: it keeps its place (no Flux was offered there until 2026-12-30),
    // and so does one the new base's plan is told of.
    for (const kept of [fluxRoute(data, holds, pool, twins(4, 4), priced(64.86))!, fluxRoute(data, white, pool, twins(4, 4), priced(64.86), undefined, [one.id])!]) {
      expect(kept.copies).toEqual([]);
      expect(kept.kept).toEqual([one.id]);
      expect(kept.targets.map((t) => t.modId)).toEqual(['Rings/FireResistance', 'Rings/Essence_FireResistance', 'Rings/IncreasedLife', 'Rings/ColdResistance', 'Rings/LightningResistance']);
      expect(new Set(kept.targets.filter((t) => t.modId !== 'Rings/IncreasedLife').map((t) => t.slot)).size).toBe(1);
    }
  });

  it('costs the cheaper of the Essence and the Flux, whichever that is', () => {
    // Life by its Essence too: an item holds one crafted mod, so the Fire is then better rolled and turned.
    const life = [{ ...tier('Rings/IncreasedLife', 4), slot: 2 }, { modId: 'Rings/Essence_IncreasedLife', minTierIndex: 1, slot: 2 }];
    const both = [...twins(4, 4).slice(0, 2), ...life];
    const at = (base: number) => {
      const run = (targets: typeof both, more: object = {}) => markovFromItem(data, priced(64.86), white, targets, { restartCost: base, spare: { prefixes: 2, suffixes: 2 }, ...more });
      return { both: run(both), essence: run(both, { flux: false }), flux: run([tier('Rings/FireResistance', 4), ...life]) };
    };
    const dear = at(400);
    expect(dear.flux.expectedCost).toBeLessThan(0.8 * dear.essence.expectedCost);
    expect(dear.both.expectedCost).toBeCloseTo(dear.flux.expectedCost, 6);
    expect(dear.both.flux?.name).toBe('Blazing Flux');
    const cheap = at(1);
    expect(cheap.essence.expectedCost).toBeLessThan(cheap.flux.expectedCost);
    expect(cheap.both.expectedCost).toBe(cheap.essence.expectedCost);
    expect(cheap.both.flux).toBeUndefined();
  }, 300_000);
});

describe('a craft finished with a Flux', () => {
  const start = whiteItem(rings, 82);
  const targets = [tier('Rings/IncreasedLife', 2), tier('Rings/FireResistance', 2)];
  it('costs no more than without it, and pays the Flux where it ends on a sibling', () => {
    const without = markovFromItem(data, priced(64.86), start, targets, { flux: false, catalysts: false, restartCost: 1 });
    const withFlux = markovFromItem(data, priced(64.86), start, targets, { catalysts: false, restartCost: 1 });
    const free = markovFromItem(data, priced(0), start, targets, { catalysts: false, restartCost: 1 });
    expect(withFlux.flux?.name).toBe('Blazing Flux');
    expect(withFlux.expectedCost).toBeLessThan(without.expectedCost);
    // The Flux's price is in the cost: a free one would be cheaper still.
    expect(free.expectedCost).toBeLessThan(withFlux.expectedCost);
  }, 120_000);

  it('shows no Flux where the plan never finishes with one, and is never dearer than without it', () => {
    // At this price no plan ends on a Flux: no Flux to show, and the cost is at most the solve without it.
    const dear = priced(1e9);
    const without = markovFromItem(data, dear, start, targets, { flux: false, catalysts: false, restartCost: 1 });
    const r = markovFromItem(data, dear, start, targets, { catalysts: false, restartCost: 1 });
    expect(r.flux).toBeUndefined();
    expect(r.expectedCost).toBeLessThanOrEqual(without.expectedCost);
  }, 120_000);
});

describe('what a Flux can finish (2026-12-26)', () => {
  const at = (id: string, display: number, fractured = false): PlacedMod => {
    const { tiers } = data.mods.get(id)!;
    return { modId: id, tierName: tiers[tiers.length - display]!.name, ...(fractured ? { fractured: true } : {}) };
  };
  const held = (...suffixes: PlacedMod[]): ItemState => ({ base: rings, level: 82, rarity: 'rare', prefixes: [at('Rings/IncreasedLife', 1)], suffixes });
  const targets = [tier('Rings/IncreasedLife', 2), tier('Rings/FireResistance', 2)];
  const policy = { excluded: new Set(['fracturing', 'whittling']) };
  const solve = (start: ItemState, suffixes: number, flux?: false) => markovFromItem(data, priced(64.86), start, targets,
    { catalysts: false, policy, spare: { prefixes: 2, suffixes }, ...(flux === false ? { flux } : {}) });

  // "A Fractured Modifier is locked onto the item permanently. It cannot be removed or altered."
  it('never turns a fractured resistance: the wanted one has to land beside it', () => {
    expect(solve(held(at('Rings/ColdResistance', 1, true)), 0).feasible).toBe(false);
    const r = solve(held(at('Rings/ColdResistance', 1, true)), 2);
    // It was "finished" for one Flux, 64.86.
    expect(r.feasible).toBe(true);
    expect(r.expectedCost).toBeGreaterThan(500);
    expect(r.flux?.members ?? []).not.toContain('Rings/ColdResistance');
  }, 120_000);

  it('never finishes on a resistance the craft’s own Fracturing Orb locked', () => {
    // Life wanted beside a Cold Resistance held: a free Fracturing Orb is worth playing, and one time in four it locks
    // the Cold. That item was then "finished" for a Flux, and the craft read a quarter cheap (6,517 against 8,626).
    const start: ItemState = { base: rings, level: 82, rarity: 'rare', prefixes: [at('Rings/IncreasedAccuracy', 5)],
      suffixes: [at('Rings/ColdResistance', 1), at('Rings/Strength', 1), at('Rings/Dexterity', 1)] };
    const base = priced(1);
    const r = markovFromItem(data, { ...base, currency: { ...base.currency, fracturing: 0 } }, start,
      [tier('Rings/IncreasedLife', 1), tier('Rings/FireResistance', 1)], {
        catalysts: false, fractureOrb: true, restartCost: 1000, spare: { prefixes: 2, suffixes: 2 },
        policy: { excluded: new Set(['whittling', 'desecrate']) }, keepRoutes: true,
      });
    const { keys, goal, positions } = r.routes!;
    const coldOrLightning = positions.flatMap((p, i) => (p.some((id) => /Cold|Lightning/.test(id)) ? [i] : []));
    const siblings = new Set(coldOrLightning.map(fracTarget));
    const fire = positions.findIndex((p) => p.includes('Rings/FireResistance'));
    const locked = keys.map(decodeState).filter((s) => s.frac !== undefined && siblings.has(s.frac));
    expect(locked.length).toBeGreaterThan(0); // the plan does lock one on the way
    expect(keys.filter((k, i) => {
      const s = decodeState(k);
      return goal[i] === 1 && s.frac !== undefined && siblings.has(s.frac) && !has(s.present, fire)
        && coldOrLightning.filter((x) => has(s.present, x)).length === 1; // the other one, not locked, a Flux still turns
    })).toEqual([]);
  }, 300_000);

  it('counts a resistance nobody asked for against the free slots, as any other modifier', () => {
    const both = held(at('Rings/FireResistance', 1), at('Rings/ColdResistance', 1));
    expect(solve(both, 1).expectedCost).toBe(0);
    // With every other slot to stay empty, Cold Resistance has to come off: it was "finished" at no cost.
    expect(solve(both, 0).expectedCost).toBeGreaterThan(100);
    const two = held(at('Rings/LightningResistance', 1), at('Rings/ColdResistance', 1));
    expect(solve(two, 1).expectedCost).toBeCloseTo(64.86, 6);
    expect(solve(two, 0).expectedCost).toBeGreaterThan(64.86 + 100);
  }, 120_000);

  // Fracture first's part 1 (2026-12-29): with Fire locked on the ring, a Cold Resistance beside it was drawn as a wanted
  // mod on the card and on the finished item, because the plan told the siblings apart for a Flux it could never use.
  it('tells no other resistance apart from junk once the wanted one is locked on the item, or where no Flux is ever used', () => {
    const start: ItemState = { base: rings, level: 82, rarity: 'rare', prefixes: [], suffixes: [at('Rings/FireResistance', 2, true)] };
    const named = (r: ReturnType<typeof markovFromItem>) => r.nodes.flatMap((n) => n.present).filter((p) => p.some((id) => /Cold|Lightning/.test(id)));
    const r = markovFromItem(data, priced(64.86), start, targets, { catalysts: false, policy, spare: { prefixes: 2, suffixes: 2 } });
    expect(r.feasible).toBe(true);
    expect(named(r)).toEqual([]);
    const dear = markovFromItem(data, priced(1e9), { ...start, suffixes: [] }, targets, { catalysts: false, policy, restartCost: 1, spare: { prefixes: 2, suffixes: 2 } });
    expect(dear.flux).toBeUndefined();
    expect(named(dear)).toEqual([]);
  }, 240_000);

  it('names the Flux on an item only the Flux is missing from', () => {
    const r = solve(held(at('Rings/ColdResistance', 1)), 0);
    expect(r.expectedCost).toBeCloseTo(64.86, 6);
    expect(r.flux?.name).toBe('Blazing Flux');
  });
});
