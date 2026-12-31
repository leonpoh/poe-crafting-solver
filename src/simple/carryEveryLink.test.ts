import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { decodeState, has } from '../../packages/optimizer/src/markovState.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { carriedIndex } from './carry.ts';

// EVERY WAY STEP 1 CAN FINISH OPENS STEP 2 ON EXACTLY THAT ITEM (2026-12-17). A split craft is two solves, each with
// its own state ids, and the links from step 1's finishes ("Go on to goal N", and "go on with it: <mod>" for a mod
// step 1 left "for step 2") translate one into the other (carry.ts `carriedIndex`). Three player reports (2026-12-09,
// 2026-12-10, 2026-12-17) were each a link whose translation failed and fell back to a card holding other mods. This
// checks the translation on real solves, for every finished item and every mod of yours, against the states' own
// contents read here independently: the same wanted mods, the same junk on each side, the same marks.
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const speed = { modId: 'Boots_dex/MovementVelocity', tierDisplay: 4 };
const fire = { modId: 'Boots_dex/FireResistance', tierDisplay: 4 };
const cold = { modId: 'Boots_dex/ColdResistance', tierDisplay: 4 };

/** A state's item in words both tables share: each wanted mod by its ids, junk per side, the bone's and the fracture's marks. */
function item(t: RouteTable, i: number) {
  const s = decodeState(t.keys[i]!);
  const mods: string[] = [];
  let { jp, js } = s;
  t.positions.forEach((ids, p) => {
    if (!has(s.present, p)) return;
    if (has(t.obstacles.prefix, p)) jp++;
    else if (has(t.obstacles.suffix, p)) js++;
    else mods.push([...ids].sort().join('|'));
  });
  return { mods: mods.sort(), jp, js, flagged: s.flagged, frac: s.frac, blocked: s.blocked, rarity: s.rarity };
}

describe('every step 1 finish of a split craft opens step 2 on the same item', () => {
  // Movement Speed first (prefixes), then Fire and Cold Resistance (suffixes): step 1's suffixes are "for step 2".
  const step1: SolveRequest = { kind: 'lab', from: { baseId: 'Boots_dex', level: 82 }, targets: [speed], runes: [], playOut: true, spare: { prefixes: 0, suffixes: 3 } };
  const step2: SolveRequest = { kind: 'item', item: { baseId: 'Boots_dex', level: 82, rarity: 'rare', prefixes: [speed], suffixes: [] }, targets: [speed, fire, cold], runes: [], playOut: true };
  const t1 = runSolve(eng, step1).markov.routes!;
  const t2 = runSolve(eng, step2).markov.routes!;
  const finishes = t1.keys.map((_, i) => i).filter((i) => t1.goal[i] === 1 && item(t1, i).rarity === 'rare');

  it('has finishes to check, some with suffixes left for step 2', () => {
    expect(finishes.length).toBeGreaterThan(1);
    expect(finishes.some((i) => item(t1, i).js > 0)).toBe(true);
  });

  it('"Go on to part 2": the same item, junk and marks included', () => {
    for (const i of finishes) {
      const j = carriedIndex(t1, t1.keys[i]!, t2);
      expect(j, `finish ${JSON.stringify(item(t1, i))} has a step 2 state`).toEqual(expect.any(Number));
      expect(item(t2, j as number)).toEqual(item(t1, i));
    }
  });

  it('"go on with it: <mod>": the same item with that suffix wanted in place of one for step 2', () => {
    let checked = 0;
    for (const i of finishes) {
      const was = item(t1, i);
      if (was.js === 0) continue;
      for (const mod of [fire, cold]) {
        const j = carriedIndex(t1, t1.keys[i]!, t2, mod.modId);
        expect(j, `finish ${JSON.stringify(was)} with ${mod.modId} yours has a step 2 state`).toEqual(expect.any(Number));
        const got = item(t2, j as number);
        const pos = t2.positions.find((ids) => ids.includes(mod.modId))!;
        expect({ ...got, flagged: undefined }).toEqual({ ...was, flagged: undefined, mods: [...was.mods, [...pos].sort().join('|')].sort(), js: was.js - 1 });
        // The bone's mark stays on the item: on the junk left, or on the mod of yours where it was the only one.
        expect(got.flagged === was.flagged || was.js === 1).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
