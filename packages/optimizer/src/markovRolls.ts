// How often a mod an orb rolls is each of a craft's wanted mods, by the orb's floor: what a solve that ignored a side
// left there (src/simple/carry.ts). Step 1 of a split craft counts everything on step 2's side as junk, though now and
// then it rolled the Life step 2 wants. Which mod it was changes nothing in step 1's plan, so the weights alone say.

import { CURRENCY_FLOOR, type ItemBase, type PatchData } from '../../engine/src/types.ts';
import { familiesOf, familyKey, modTierWeight, poolTotalWeight, resolveMod } from '../../engine/src/pool.ts';
import { anyWeightOf, representative, succWeightOf, type McTarget } from './markovState.ts';
import type { Siblings } from './markovSiblings.ts';
import { drawnWeight } from './markovOffer.ts';
import type { McAction } from './markovActions.ts';

/** By floor, then by position: the share of its own side's rolls that land it (`hit`), or its family below its tier (`low`). */
export interface SideRolls {
  readonly floors: readonly number[];
  readonly hit: readonly (readonly number[])[];
  readonly low: readonly (readonly number[])[];
  /** By floor, how often a roll on an item with both sides open is a prefix. Absent on a table built before 2026-12-30. */
  readonly prefix?: readonly number[];
  /**
   * By floor, the share of a side's rolls that one mod nobody asked for takes out of the draw once it is on the item, and that two
   * do: their families can't roll again, so each next roll there is a wanted mod that much more often. The average over which
   * mods they are, as the plan itself reckons them (`junkFamilyWeight`, markovActions.ts). Absent on a table built before 2026-12-30.
   */
  readonly takes?: { readonly prefix: readonly (readonly number[])[]; readonly suffix: readonly (readonly number[])[] };
}

/** Every floor an orb that adds a random mod can roll at. */
const FLOORS: readonly number[] = [...new Set(Object.values(CURRENCY_FLOOR).flatMap((l) => Object.values(l)))].sort((a, b) => a - b);

export function sideRolls(data: PatchData, pools: ItemBase['pools'], level: number, siblings: Siblings): SideRolls {
  const total = (side: 'prefixes' | 'suffixes', floor: number): number => poolTotalWeight(data, pools.normal[side], floor, level);
  const share = (of: (t: McTarget, i: number, floor: number) => number): number[][] => FLOORS.map((floor) => {
    const all = { prefix: total('prefixes', floor), suffix: total('suffixes', floor) };
    return siblings.list.map((t, i) => (all[t.type] > 0 ? of(t, i, floor) / all[t.type] : 0));
  });
  const asked = new Set([...siblings.list.flatMap((t) => t.mods.map((m) => m.mod)), ...siblings.sameSide.flat()].flatMap((m) => familiesOf(m)));
  const takes = (side: 'prefixes' | 'suffixes'): number[][] => FLOORS.map((floor) => {
    const families = new Map<string, number>();
    for (const id of pools.normal[side]) {
      const m = resolveMod(data, id), w = modTierWeight(m, floor, level);
      if (w > 0 && !familiesOf(m).some((f) => asked.has(f))) families.set(familyKey(m), (families.get(familyKey(m)) ?? 0) + w);
    }
    const each = [...families.values()].map((w) => [w, w] as const);
    return [1, 2].map((held) => (each.length === 0 ? 0 : drawnWeight(each, Math.min(held, each.length)) / total(side, floor)));
  });
  const rolled = (t: McTarget): boolean => representative(t).source === 'normal';
  return {
    floors: FLOORS,
    prefix: FLOORS.map((floor) => { const p = total('prefixes', floor); return p > 0 ? p / (p + total('suffixes', floor)) : 0; }),
    takes: { prefix: takes('prefixes'), suffix: takes('suffixes') },
    hit: share((t, _i, floor) => (rolled(t) ? succWeightOf(t, floor, level) : 0)),
    low: share((t, i, floor) => (rolled(t) ? anyWeightOf(t, floor, level) - succWeightOf(t, floor, level) : 0)
      + (siblings.sameSide[i] ?? []).reduce((w, m) => w + (m.source === 'normal' ? modTierWeight(m, floor, level) : 0), 0)),
  };
}

/** The floor a move rolls its random mods at. 0 for a move that rolls none. */
export function rollFloorOf(a: McAction): number {
  switch (a.currency) {
    case 'transmute': case 'augment': case 'regal': case 'exalt': return CURRENCY_FLOOR[a.currency][a.strength];
    case 'chaos': return CURRENCY_FLOOR.exalt[a.strength ?? 'base'];
    case 'lock': return rollFloorOf(a.orb);
    default: return 0;
  }
}
