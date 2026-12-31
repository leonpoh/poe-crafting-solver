import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { carriedCost, carriedIndex, endingsOf, indexEndings } from './carry.ts';
import { withTwins } from './essenceTwins.ts';
import { finishReader } from './realFinish.ts';
import { asAsked } from './useFinishes.ts';
import { listMods } from '../lib/engine.ts';
import { decodeState, FLAG_NONE } from '../../packages/optimizer/src/markovState.ts';

// A SPLIT CRAFT WHOSE STEP 1 CAN END HOLDING TWO FIRE RESISTANCES (2026-12-10). Dexterity boots, Movement Speed and
// Fire Resistance, suffixes first: step 1 asks for Fire Resistance "rolled or from an essence" (essenceTwins.ts).
// An Essence's mod is crafted and excludes only crafted mods of its family (engine pool.ts `familiesOf`, traced to
// real items in craftedFamily.test.ts), so a Magic item that already rolled Fire Resistance takes the Essence too,
// and step 1 finishes holding both. Step 2 is solved holding the rolled one: it had no state for that item, and the
// whole craft's step 2 was drawn from the clean Rare instead. The second copy is one more suffix step 2 never asked
// for: junk on the suffix side.
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const fire = { modId: 'Boots_dex/FireResistance', tierDisplay: 4 };
const speed = { modId: 'Boots_dex/MovementVelocity', tierDisplay: 4 };
const boots = listMods(eng.data, 'Boots_dex');
const all = [...boots.prefixes, ...boots.suffixes];

describe('step 1 ending with both copies of a mod is carried into step 2', () => {
  const targets1 = withTwins([fire], all);
  const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Boots_dex', level: 82 }, targets: targets1, runes: [], playOut: true, spare: { prefixes: 3, suffixes: 0 } };
  const step2: SolveRequest = { kind: 'item', item: { baseId: 'Boots_dex', level: 82, rarity: 'rare', prefixes: [], suffixes: [fire] }, targets: [speed, fire], runes: [], playOut: true };
  const one = runSolve(eng, step1);
  const two = runSolve(eng, step2);

  it('step 1 asks for either copy, and can end holding both', () => {
    expect(targets1.map((t) => t.modId)).toEqual(['Boots_dex/FireResistance', 'Boots_dex/Essence_FireResistance']);
    const both = endingsOf(one.markov.routes!).filter((e) => e.present.length === 2);
    expect(both.length).toBeGreaterThan(0);
  });

  it('finds every step 1 ending in step 2, the second copy read as a junk suffix', () => {
    const t2 = two.markov.routes!;
    const ends = endingsOf(one.markov.routes!);
    const at = indexEndings(t2, ends);
    expect(at).not.toBeNull();
    const k = ends.findIndex((e) => e.present.length === 2);
    // Step 2's own start (the rolled copy alone) with one junk suffix beside it.
    const st = decodeState(t2.keys[at![k]!]!);
    const start = decodeState(t2.keys[t2.restartIdx]!);
    expect({ present: st.present, jp: st.jp, js: st.js }).toEqual({ present: start.present, jp: 0, js: 1 });
    expect(carriedCost(one.markov, two.markov)).not.toBeNull();
    // "Go on to goal 2" from a card that finishes holding both opens step 2 on that item.
    const t1 = one.markov.routes!;
    const end = t1.keys.findIndex((key, i) => {
      const st = decodeState(key);
      return t1.goal[i] === 1 && st.present === 0b11 && st.jp === 0 && st.js === 0 && st.flagged === FLAG_NONE && !st.frac;
    });
    expect(end).toBeGreaterThanOrEqual(0);
    expect(carriedIndex(t1, t1.keys[end]!, t2)).toBe(at![k]);
  });
});

// AND ONE THAT CAN END ON THE ESSENCE'S COPY BESIDE A LOW ROLL (2026-12-29): finished since then, where a suffix may be
// anything. One such ending with no state in step 2 would leave the whole step 1 uncarried (`endingsOf` gives none).
describe('step 1 ending on an essence\'s copy with a low roll of the same mod beside it is carried into step 2', () => {
  // A ring at the frozen sheet, whose plan does end so (about 3 crafts in 100).
  const frozen = { data: eng.data, prices: loadFrozenPrices() };
  const ring = listMods(eng.data, 'Rings');
  const ringFire = { modId: 'Rings/FireResistance', tierDisplay: 3 };
  const life = { modId: 'Rings/IncreasedLife', tierDisplay: 5 };
  const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: withTwins([ringFire], [...ring.prefixes, ...ring.suffixes]), runes: [], spare: { prefixes: 3, suffixes: 2 } };
  const step2: SolveRequest = { kind: 'item', item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [], suffixes: [ringFire] }, targets: [life, ringFire], runes: [], spare: { prefixes: 2, suffixes: 2 } };
  it('the low roll read as a junk suffix', () => {
    const t1 = runSolve(frozen, step1).markov;
    const two = runSolve(frozen, step2).markov;
    const t2 = two.routes!;
    const low = t1.routes!.keys.findIndex((k, i) => { const s = decodeState(k); return t1.routes!.goal[i] === 1 && s.present === 0b10 && s.blocked === 0b01 && s.jp === 0 && s.js === 0 && s.flagged === FLAG_NONE && !s.frac; });
    expect(low).toBeGreaterThanOrEqual(0);
    const at = carriedIndex(t1.routes!, t1.routes!.keys[low]!, t2)!;
    const start = decodeState(t2.keys[t2.restartIdx]!);
    expect(decodeState(t2.keys[at]!)).toMatchObject({ present: start.present, blocked: 0, jp: 0, js: 1 });
    const ends = endingsOf(t1.routes!);
    // The plan does end there: without a reading of it, there would be no endings at all.
    expect(ends.length).toBeGreaterThan(0);
    expect(indexEndings(t2, ends)).not.toBeNull();
    expect(carriedCost(t1, two)).not.toBeNull();
  }, 120_000);
});

// "ANY 2 OF FIRE, COLD AND LIGHTNING" (2026-12-29). Part 1 called a rolled Fire Resistance with an Essence's Fire beside it
// two of the three, and part 2, which reads the second copy as junk, opened at 1 of 2 and paid for another resistance.
describe('part 1 of a craft wanting any 2 of 3 resistances', () => {
  const g = ['Fire', 'Cold', 'Lightning'].map((e) => ({ modId: `Boots_dex/${e}Resistance`, tierDisplay: 5, slot: 1, need: 2 }));
  const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Boots_dex', level: 82 }, targets: withTwins(g, all), runes: [], baseCost: 5, spare: { prefixes: 3, suffixes: 1 } };
  const step2: SolveRequest = {
    kind: 'item', item: { baseId: 'Boots_dex', level: 82, rarity: 'rare', prefixes: [], suffixes: g.slice(0, 2).map(({ modId, tierDisplay }) => ({ modId, tierDisplay })) },
    targets: [speed, ...g], runes: [], spare: { prefixes: 2, suffixes: 1 },
  };
  it('ends on two different ones every time, and part 2 opens on both', () => {
    const one = runSolve(eng, step1).markov;
    const two = runSolve(eng, step2).markov;
    const ends = endingsOf(one.routes!);
    expect(ends.length).toBeGreaterThan(0);
    for (const e of ends) expect(new Set(e.present.map((x) => x.replace('Essence_', ''))).size).toBeGreaterThanOrEqual(2);
    // An Essence is still used: without one part 1 costs three to five times as much.
    expect(ends.some((e) => e.present.some((x) => x.includes('Essence_')))).toBe(true);
    const at = indexEndings(two.routes!, ends)!;
    expect(at).not.toBeNull();
    for (const i of at) expect(decodeState(two.routes!.keys[i]!).present.toString(2).split('1').length - 1).toBeGreaterThanOrEqual(2);
    expect(carriedCost(one, two)!).toBeLessThan(two.expectedCost * 1.5);
    // The finish view's own list of what lacks: a second Fire fills none of the group.
    const t = one.routes!;
    const both = t.keys.find((k) => { const s = decodeState(k); return s.present === 0b11 && s.rarity === 'rare' && !s.blocked && !s.jp && !s.js && !s.flagged && !s.frac; })!;
    const lack = finishReader(eng, one)!.slots!(both)!;
    expect(lack).toHaveLength(1);
    expect(lack[0]!.map((m) => m.text)).toEqual(['+#% to Cold Resistance', '+#% to Lightning Resistance']);
  }, 120_000);

  it('a played-out item with both copies reads the mod once, at its better tier', () => {
    const mods = new Map(all.map((m) => [m.id, m]));
    const got = asAsked([[{ modId: 'Boots_dex/FireResistance', tier: 5 }, { modId: 'Boots_dex/Essence_FireResistance', tier: 1 }, { modId: 'Boots_dex/ColdResistance', tier: 4 }]], g, mods)!;
    expect(got[0]!.map((l) => l.modId)).toEqual(['Boots_dex/FireResistance', 'Boots_dex/ColdResistance']);
    expect(got[0]![0]!.tier).toBeLessThan(5);
  });
});
