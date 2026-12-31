import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import type { ItemState } from '../../packages/engine/src/types.ts';
import { checkItemMarkov } from '../lib/engine.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { rulesOf } from '../lib/solveRules.ts';
import { endingsOf, landedEndings } from './carry.ts';
import { heldMods } from './positions.ts';

// A Chaos Orb that takes a junk suffix off and rolls another leaves the item reading the same, but that suffix is now a plain
// orb's roll. Counted as still the Perfect Exalted Orb's, whose floor is above every Attack Speed worth having, a bow's part 1
// was said to leave the Attack Speed part 2 wants 3.1 times in 100, and left it 4.0 (20,000 crafts played, 2026-12-30).
describe('the junk a Chaos Orb rolled again is read at that orb\'s floor', () => {
  it('a bow: how often part 1 leaves the suffix part 2 wants, against the items it really makes', () => {
    const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
    const no = ['desecrate', 'desecrate_ancient', 'desecrate_gnawed', 'desecrate_altered', 'fracturing', 'OmenofWhittling'];
    const first = ['LocalPhysicalDamagePercent', 'LocalIncreasedPhysicalDamagePercentAndAccuracyRating'].map((m) => ({ modId: `Bows/${m}`, tierDisplay: 4, slot: 1, need: 1 }));
    const speed = { modId: 'Bows/LocalIncreasedAttackSpeed', tierDisplay: 3 };
    const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Bows', level: 82 }, targets: first, runes: [], excluded: no, spare: { prefixes: 2, suffixes: 3 }, baseCost: 660 };
    const step2: SolveRequest = { kind: 'item', item: { baseId: 'Bows', level: 82, rarity: 'rare', prefixes: heldMods(first), suffixes: [] }, targets: [...first, speed], runes: [], excluded: no, spare: { prefixes: 2, suffixes: 2 } };
    const one = runSolve(eng, step1).markov, two = runSolve(eng, step2).markov;
    expect(one.routes!.actions.some((a) => a.currency === 'chaos')).toBe(true);
    const made: ItemState[] = [];
    checkItemMarkov(eng, { baseId: 'Bows', level: 82, rarity: 'normal', prefixes: [], suffixes: [] }, first,
      { ...rulesOf(eng, step1), restartCost: 660, checkRoute: one.routes!, playRoute: { runs: 20_000, seed: 7, onFinish: (x) => { made.push(x); } } });
    expect(made).toHaveLength(20_000);
    const tiers = eng.data.mods.get(speed.modId)!.tiers;
    const good = made.filter((x) => x.suffixes.some((m) => m.modId === speed.modId && tiers.findIndex((t) => t.name === m.tierName) >= tiers.length - speed.tierDisplay)).length / made.length;
    const said = landedEndings(endingsOf(one.routes!), two.routes!).reduce((a, e) => a + (e.present.includes(speed.modId) ? e.prob : 0), 0);
    expect(Math.abs(said - good)).toBeLessThan(4 * Math.sqrt((good * (1 - good)) / made.length));
  }, 120_000);
});

// A quiver has seven prefixes: each one nobody asked for that is on the item leaves the others that much likelier. Counted as if
// every roll were made on an empty side, part 1 was said to leave a wanted prefix less often than it does (2026-12-30).
describe('the junk already on a side is out of its next roll', () => {
  it('a quiver: how often part 1 leaves the prefix part 2 wants, against the items it really makes', () => {
    const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
    const no = ['desecrate', 'desecrate_ancient', 'desecrate_gnawed', 'desecrate_altered', 'fracturing', 'OmenofWhittling'];
    const first = [{ modId: 'Quivers/IncreasedAttackSpeed', tierDisplay: 2 }, { modId: 'Quivers/AttackCriticalStrikeMultiplier', tierDisplay: 3 }];
    const one = (m: string) => ({ modId: `Quivers/${m}`, tierDisplay: 4, slot: 1, need: 1 });
    const wanted = [one('PhysicalDamage'), one('LightningDamage')];
    const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Quivers', level: 82 }, targets: first, runes: [], excluded: no, spare: { prefixes: 3, suffixes: 1 }, baseCost: 1 };
    const step2: SolveRequest = { kind: 'item', item: { baseId: 'Quivers', level: 82, rarity: 'rare', prefixes: [], suffixes: heldMods(first) }, targets: [...first, ...wanted], runes: [], excluded: no, spare: { prefixes: 2, suffixes: 1 } };
    const a = runSolve(eng, step1).markov, b = runSolve(eng, step2).markov;
    const made: ItemState[] = [];
    checkItemMarkov(eng, { baseId: 'Quivers', level: 82, rarity: 'normal', prefixes: [], suffixes: [] }, first,
      { ...rulesOf(eng, step1), restartCost: 1, checkRoute: a.routes!, playRoute: { runs: 20_000, seed: 7, onFinish: (x) => { made.push(x); } } });
    expect(made).toHaveLength(20_000);
    const hits = (x: ItemState): boolean => x.prefixes.some((m) => wanted.some((w) => {
      const tiers = eng.data.mods.get(w.modId)!.tiers;
      return m.modId === w.modId && tiers.findIndex((t) => t.name === m.tierName) >= tiers.length - w.tierDisplay;
    }));
    const good = made.filter(hits).length / made.length;
    const said = landedEndings(endingsOf(a.routes!), b.routes!).reduce((s, e) => s + (e.present.some((p) => p.includes('PhysicalDamage') || p.includes('LightningDamage')) ? e.prob : 0), 0);
    expect(Math.abs(said - good)).toBeLessThan(4 * Math.sqrt((good * (1 - good)) / made.length));
  }, 240_000);
});

// Attack and Cast Speed as "any 1 of" are one mod to the solver, under the first one's name. A low Attack Speed found no state
// under its own, so it was counted as junk in nobody's way, though no Speed can land beside it (2026-12-30).
describe('a low roll of a mod the table keeps under another\'s name', () => {
  it('a sceptre: how often part 1 leaves a low Attack or Cast Speed, against the items it really makes', () => {
    const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
    const no = ['desecrate', 'desecrate_ancient', 'desecrate_gnawed', 'desecrate_altered', 'fracturing', 'OmenofWhittling'];
    const first = [{ modId: 'Sceptres/LocalIncreasedSpiritPercent', tierDisplay: 4 }];
    const speeds = ['Cast', 'Attack'].map((m) => ({ modId: `Sceptres/AlliesInPresenceIncreased${m}Speed`, tierDisplay: 2, slot: 1, need: 1 }));
    const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Sceptres', level: 82 }, targets: first, runes: [], excluded: no, spare: { prefixes: 2, suffixes: 3 }, baseCost: 1 };
    const step2: SolveRequest = { kind: 'item', item: { baseId: 'Sceptres', level: 82, rarity: 'rare', prefixes: heldMods(first), suffixes: [] }, targets: [...first, ...speeds], runes: [], excluded: no, spare: { prefixes: 2, suffixes: 2 } };
    const a = runSolve(eng, step1).markov, b = runSolve(eng, step2).markov;
    const made: ItemState[] = [];
    checkItemMarkov(eng, { baseId: 'Sceptres', level: 82, rarity: 'normal', prefixes: [], suffixes: [] }, first,
      { ...rulesOf(eng, step1), restartCost: 1, checkRoute: a.routes!, playRoute: { runs: 20_000, seed: 7, onFinish: (x) => { made.push(x); } } });
    expect(made).toHaveLength(20_000);
    const low = made.filter((x) => x.suffixes.some((m) => speeds.some((w) => {
      const tiers = eng.data.mods.get(w.modId)!.tiers;
      return m.modId === w.modId && tiers.findIndex((t) => t.name === m.tierName) < tiers.length - w.tierDisplay;
    }))).length / made.length;
    const said = landedEndings(endingsOf(a.routes!), b.routes!).reduce((s, e) => s + (e.under?.some((u) => u.includes('Speed')) ? e.prob : 0), 0);
    // The plan's own endings are off by a few in a hundred of themselves (it averages the junk's families).
    expect(said, `${said} said, ${low} made`).toBeGreaterThan(0.85 * low);
    expect(said, `${said} said, ${low} made`).toBeLessThan(1.15 * low);
  }, 240_000);
});
