import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import type { ItemState } from '../../packages/engine/src/types.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { decodeState, encodeState, popcount } from '../../packages/optimizer/src/markovState.ts';
import { rulesOf } from '../lib/solveRules.ts';
// @ts-expect-error -- plain JavaScript, no declarations: the server's own reader, so the two halves can't drift
import { noteOf } from '../../server/goals.mjs';
import { carriedCost, endingsOf, indexEndings, landedEndings, okayEndings } from './carry.ts';
import { okayShare } from '../lib/okayMods.ts';
import { carryNote, sentNote } from './planNote.ts';
import { heldMods, positionsOf } from './positions.ts';
import { routeOnly } from './routeOnly.ts';
import { withTwins } from './essenceTwins.ts';
import { checkItemMarkov, listMods } from '../lib/engine.ts';

// A SPLIT CRAFT WHOSE STEP 1 MAKES A GROUP ("any 1 of these three"), OPENED FROM THE SOLVE SERVER (2026-12-24). Step 2
// is asked from an item holding the group's first mod, and step 1 lands any of them. The page that solved the craft
// has step 2's whole table and prices it from each item step 1 really makes; the server hands every other player a
// table cut to the plan's route, and its library card reads a note. Both kept only the states holding the first mod.
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const life = { modId: 'Rings/IncreasedLife', tierDisplay: 5 };
const belt = listMods(eng.data, 'Belts');
const all = [...belt.prefixes, ...belt.suffixes];
const group = (need: number) => (['Fire', 'Cold', 'Lightning'] as const).map((el, i) => ({ modId: `Rings/${el}Resistance`, tierDisplay: 4 + i, slot: 1, need }));

describe('a step 1 that makes a group is carried into a step 2 served by the server at the same cost', () => {
  for (const need of [1, 2]) {
    it(`any ${need} of 3`, () => {
      const g = group(need);
      const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: g, runes: [], spare: { prefixes: 3, suffixes: 3 - need }, baseCost: 100 };
      const held = heldMods(g);
      expect(held).toHaveLength(positionsOf(g));
      const step2: SolveRequest = { kind: 'item', item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [], suffixes: held },
        targets: [life, ...g], runes: [], spare: { prefixes: 2, suffixes: 3 - need } };
      const one = runSolve(eng, step1);
      const two = runSolve(eng, step2);
      // Step 1 really does end on mods step 2's start does not name, and on more of them than it needs.
      const ends = endingsOf(one.markov.routes!);
      expect(new Set(ends.map((e) => e.present.join())).size).toBeGreaterThan(3);
      const page = carriedCost(one.markov, two.markov);
      expect(page).not.toBeNull();
      expect(carriedCost(one.markov, routeOnly(two).markov)).toBe(page);
      const noted = (req: SolveRequest, m: typeof one.markov) => ({ bound: m.bound, carry: carryNote(req, m) });
      expect(carriedCost(noted(step1, one.markov), noted(step2, two.markov))).toBe(page);
    }, 60_000);
  }

  // Part 2 keeps three mods of one weight under two names; part 1, which tells an Essence's copy from the rolled mod, names all
  // three. A belt ended on Cold and Lightning, a name part 2 has not, once in a hundred, and the whole part was then priced
  // from a clean item: 469 ex for 529 (played out on real items, 505 +- 14; 2026-12-29).
  it('any 2 of 3 of one weight, an Essence for one: every ending is found, under whatever name part 2 has for it', () => {
    const g = ['Fire', 'Cold', 'Lightning'].map((el) => ({ modId: `Belts/${el}Resistance`, tierDisplay: 5, slot: 1, need: 2 }));
    const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Belts', level: 82 }, targets: withTwins(g, all), runes: [], spare: { prefixes: 3, suffixes: 1 }, baseCost: 660 };
    const step2: SolveRequest = { kind: 'item', item: { baseId: 'Belts', level: 82, rarity: 'rare', prefixes: [], suffixes: heldMods(g) },
      targets: [{ modId: 'Belts/IncreasedLife', tierDisplay: 5 }, ...g], runes: [], spare: { prefixes: 2, suffixes: 1 } };
    const one = runSolve(eng, step1);
    const two = runSolve(eng, step2);
    const names = new Set(endingsOf(one.markov.routes!).map((e) => e.present.map((k) => k.replace('Essence_', '')).sort().join()));
    expect(names).toContain('Belts/ColdResistance,Belts/LightningResistance');
    const page = carriedCost(one.markov, two.markov);
    expect(page).not.toBeNull();
    expect(page!).toBeGreaterThan(two.markov.expectedCost);
    expect(carriedCost(one.markov, routeOnly(two).markov)).toBeCloseTo(page!, 6);
    const noted = (req: SolveRequest, m: typeof one.markov) => ({ bound: m.bound, carry: carryNote(req, m) });
    expect(carriedCost(noted(step1, one.markov), noted(step2, two.markov))).toBeCloseTo(page!, 6);
  }, 120_000);
});

// Part 1 counts everything on part 2's side as junk, but now and then it rolled a mod part 2 wants. Read as junk, part 2 was
// dearer than following it: 5,016 ex said on these boots for 4,537 at the items part 1 really makes (2026-12-29). The anchor here is
// that figure: part 1 played on real items, and part 2's own cost read at each.
describe('what part 1 leaves on part 2\'s side is read as the mods it may be', () => {
  const frozen = { data: eng.data, prices: loadFrozenPrices() };
  const no = ['desecrate', 'desecrate_ancient', 'desecrate_gnawed', 'desecrate_altered', 'fracturing', 'OmenofWhittling'];
  const mod = (id: string, tierDisplay: number, need?: number) => ({ modId: id, tierDisplay, ...(need ? { slot: 1, need } : {}) });
  const crafts = [
    { name: 'boots: Movement Speed, then two resistances', first: [mod('Boots_dex/MovementVelocity', 4)], then: [mod('Boots_dex/FireResistance', 4), mod('Boots_dex/ColdResistance', 4)] },
    { name: 'gloves: Life, then any 2 of 3 resistances', first: [mod('Gloves_str/IncreasedLife', 4)], then: ['Fire', 'Cold', 'Lightning'].map((e) => mod(`Gloves_str/${e}Resistance`, 4, 2)) },
  ];
  for (const { name, first, then } of crafts) {
    it(name, () => {
      const baseId = first[0]!.modId.split('/')[0]!;
      const step1: SolveRequest = { kind: 'lab', from: { baseId, level: 82 }, targets: first, runes: [], excluded: no, spare: { prefixes: 2, suffixes: 3 }, baseCost: 660 };
      const step2: SolveRequest = { kind: 'item', item: { baseId, level: 82, rarity: 'rare', prefixes: heldMods(first), suffixes: [] }, targets: [...first, ...then], runes: [], excluded: no, spare: { prefixes: 2, suffixes: 1 } };
      const one = runSolve(frozen, step1);
      const two = runSolve(frozen, step2);
      const made: ItemState[] = [];
      const white = { baseId, level: 82, rarity: 'normal' as const, prefixes: [], suffixes: [] };
      checkItemMarkov(frozen, white, first, { ...rulesOf(frozen, step1), restartCost: 660, checkRoute: one.markov.routes!, playRoute: { runs: 4000, seed: 11, onFinish: (x) => { made.push(x); } } });
      expect(made).toHaveLength(4000);
      const t2 = two.markov.routes!;
      const at = new Map(t2.keys.map((k, i) => [k as string, i]));
      const list = t2.positions.map((ids) => ids.map((id) => ({ id, min: eng.data.mods.get(id)!.tiers.length - [...first, ...then].find((t) => t.modId === id)!.tierDisplay })));
      const costs = made.map((x) => {
        let present = 0, blocked = 0;
        const junk = { prefix: 0, suffix: 0 };
        for (const m of [...x.prefixes, ...x.suffixes]) {
          const mine = eng.data.mods.get(m.modId)!;
          const p = list.findIndex((ids) => ids.some((y) => y.id === m.modId));
          if (p < 0) junk[mine.type]++;
          else if (mine.tiers.findIndex((t) => t.name === m.tierName) >= list[p]!.find((y) => y.id === m.modId)!.min) present |= 1 << p;
          else blocked |= 1 << p;
        }
        const s = { ...decodeState(t2.keys[t2.restartIdx]!), present, blocked, jp: junk.prefix, js: junk.suffix };
        const i = stateAt(t2, at, s);
        return t2.value[i]!;
      });
      const mean = costs.reduce((a, c) => a + c, 0) / costs.length;
      const err = Math.sqrt(costs.reduce((a, c) => a + (c - mean) ** 2, 0)) / costs.length;
      const page = carriedCost(one.markov, two.markov)!;
      const asJunk = carriedCost({ bound: 'exact', carry: { endings: endingsOf(one.markov.routes!).map(({ rolled: _, ...e }) => e), values: null } }, two.markov)!;
      expect(asJunk).toBeGreaterThan(mean * 1.05);
      expect(Math.abs(page - mean)).toBeLessThan(4 * err + 0.01 * mean);
      // The same from a plan cut to its route, and from the notes the library's cards are priced from, through the server's own reading.
      expect(carriedCost(one.markov, routeOnly(two).markov)).toBeCloseTo(page, 6);
      const noted = (req: SolveRequest, r: typeof one) => ({ bound: r.markov.bound, carry: noteOf(JSON.parse(JSON.stringify(sentNote(req, r.markov))))!.carry });
      expect(carriedCost(noted(step1, one), noted(step2, two))).toBeCloseTo(page, 6);
      // The items it is split into are the same craft: their shares add up, and each has its cost in part 2's table.
      const split = landedEndings(endingsOf(one.markov.routes!), t2);
      expect(split.reduce((a, e) => a + e.prob, 0)).toBeCloseTo(1, 9);
      expect(indexEndings(t2, split)!.reduce((a, i, k) => a + split[k]!.prob * t2.value[i]!, 0)).toBeCloseTo(page, 6);
    }, 120_000);
  }

  it('"Anything except mods I don\'t want": the library card, from the notes, adds up what the page shows', () => {
    // The page read most of what part 1 left as okay and the card read all of it as junk: 2,637 ex on the card for 2,154 (2026-12-29).
    const okay = ['FireResistance', 'ColdResistance', 'LightningResistance', 'Strength'].map((m) => ({ modId: `Belts/${m}`, tierDisplay: 5, slot: 1, need: 3, okay: true }));
    const life = mod('Belts/IncreasedLife', 5);
    const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Belts', level: 82 }, targets: [life], runes: [], excluded: no, spare: { prefixes: 2, suffixes: 3 }, baseCost: 660 };
    const step2: SolveRequest = { kind: 'item', item: { baseId: 'Belts', level: 82, rarity: 'rare', prefixes: [life], suffixes: [] }, targets: [life, ...okay], runes: [], excluded: no, spare: { prefixes: 2, suffixes: 0 } };
    const one = runSolve(frozen, step1).markov;
    const two = runSolve(frozen, step2).markov;
    const ends = endingsOf(one.routes!).map(({ rolled: _, ...e }) => e);
    const page = carriedCost(one, two)!;
    // As the page read it until then, by one share for every roll, within a few in a hundred.
    const asOkay = carriedCost(one, two, okayEndings(ends, two.routes!, 'suffix', okayShare(frozen, step2, 'suffix')))!;
    const asJunk = carriedCost({ bound: 'exact', carry: { endings: ends, values: null } }, two)!;
    expect(asJunk).toBeGreaterThan(page * 1.05);
    expect(Math.abs(page / asOkay - 1)).toBeLessThan(0.05);
    const noted = (req: SolveRequest, m: typeof one) => ({ bound: m.bound, carry: noteOf(JSON.parse(JSON.stringify(sentNote(req, m))))!.carry });
    expect(carriedCost(noted(step1, one), noted(step2, two))).toBeCloseTo(page, 6);
  }, 120_000);

  it('an okay mod takes its family out of the rolls after it, so a small side holds fewer of them (2026-12-30)', () => {
    // A quiver has seven kinds of prefix. Each junk mod read as okay as often as the first one was, part 1 seemed to leave more okay
    // prefixes than it does, and part 2 read 475 ex for 518 played out. The anchor: the okay prefixes on items part 1 really makes.
    const wanted = mod('Quivers/IncreasedAttackSpeed', 5);
    const pool = eng.data.bases.get('Quivers')!.pools.normal.prefixes.map((id) => eng.data.mods.get(id)!);
    const okay = pool.slice(0, 4).map((m) => ({ modId: m.id, tierDisplay: m.tiers.length, slot: 1, need: 2, okay: true }));
    const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Quivers', level: 82 }, targets: [wanted], runes: [], excluded: no, spare: { prefixes: 3, suffixes: 2 }, baseCost: 660 };
    const step2: SolveRequest = { kind: 'item', item: { baseId: 'Quivers', level: 82, rarity: 'rare', prefixes: [], suffixes: [wanted] }, targets: [wanted, ...okay], runes: [], excluded: no, spare: { prefixes: 1, suffixes: 2 } };
    const one = runSolve(frozen, step1);
    const two = runSolve(frozen, step2);
    const made: number[] = [];
    const ids = new Set(okay.map((t) => t.modId));
    const white = { baseId: 'Quivers', level: 82, rarity: 'normal' as const, prefixes: [], suffixes: [] };
    checkItemMarkov(frozen, white, [wanted], { ...rulesOf(frozen, step1), restartCost: 660, checkRoute: one.markov.routes!, playRoute: { runs: 6000, seed: 5, onFinish: (x) => { made.push(Math.min(2, x.prefixes.filter((m) => ids.has(m.modId)).length)); } } });
    expect(made).toHaveLength(6000);
    const split = landedEndings(endingsOf(one.markov.routes!), two.markov.routes!);
    const both = split.reduce((a, e) => a + (e.present.filter((k) => k.includes('/Okay_prefix')).length >= 2 ? e.prob : 0), 0);
    const real = made.filter((n) => n === 2).length / made.length;
    expect(real).toBeGreaterThan(0.05);
    expect(Math.abs(both - real), `${both} said, ${real} played`).toBeLessThan(4 * Math.sqrt((real * (1 - real)) / made.length));
  }, 120_000);

  it('a table or a note from before reads all of it as junk, as it did', () => {
    const { rolls: _, ...old } = runSolve(frozen, { kind: 'item', item: { baseId: 'Boots_dex', level: 82, rarity: 'rare', prefixes: heldMods(crafts[0]!.first), suffixes: [] }, targets: [...crafts[0]!.first, ...crafts[0]!.then], runes: [], excluded: no, spare: { prefixes: 2, suffixes: 1 } }).markov.routes!;
    const ends = [{ prob: 1, present: ['Boots_dex/MovementVelocity'], jp: 0, js: 1, flag: 'none' as const, frac: 'none' as const, rolled: [[0, 1]] as const }];
    expect(landedEndings(ends, old)).toBe(ends);
  });
});

/** The state holding this item, under whichever name the table keeps a group's mods. */
function stateAt(t: RouteTable, at: ReadonlyMap<string, number>, s: ReturnType<typeof decodeState>): number {
  const i = at.get(encodeState(s.present, s.blocked, s.jp, s.js, s.flagged, s.rarity));
  if (i !== undefined) return i;
  const n = t.positions.length;
  const cost = new Map(t.keys.map((k, j) => { const x = decodeState(k); return [`${popcount(x.present)}/${popcount(x.blocked)}/${x.present & 1}/${x.jp}/${x.js}/${x.flagged}/${x.rarity}`, j]; }));
  const j = cost.get(`${popcount(s.present)}/${popcount(s.blocked)}/${s.present & 1}/${s.jp}/${s.js}/${s.flagged}/${s.rarity}`);
  if (j === undefined) throw new Error(`no state for ${JSON.stringify(s)} of ${n} mods`);
  return j;
}
