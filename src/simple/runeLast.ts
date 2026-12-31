// SOCKETING A SLOT RUNE LAST.
//
// Serle's Triumph allows a fourth suffix. Socketed from the start, the item has four suffix slots the whole
// craft, so while the prefixes are made an Exalt can land on a suffix slot nobody wants filled yet. Socketed
// last, the item holds three suffixes until the very end: with those full, every Exalt lands a prefix, and the
// rune opens the fourth slot only for the one mod left.
//
// A player's recipe for a 7-mod Bolting Quarterstaff (3 of 4 T1 elemental prefixes, T1 crit chance, crit damage,
// +5 melee and attack speed, ilvl 81, compared 2026-12-05) did exactly that and cost a third of our plan. On the
// shipped sheet then (1 div = 660.1 ex), with crit damage left for last, solved one core each:
//   rune in from the start, suffixes first: step 1 (the four suffixes) alone 20,289 div;
//   suffixes first, rune last: 3,856 (three suffixes) + 2,712 (the prefixes) + 1,050 (rune, crit damage) = 7,618;
//   prefixes first, rune last:   260 (prefixes) + 15,105 (three suffixes) + 1,050 = 16,415.
//
// So two plans of three steps, beside the splits (orders.ts), one from each side:
//   1. one side: the prefixes, or every wanted suffix but one, on the base without the rune;
//   2. the other, still without the rune: the suffix side is full when this step ends;
//   3. socket the rune, and add the one suffix left (the same step from either side: solved once).
// The one mod left is the one most likely to land (`pickLast`): step 3 has one open slot and the other side full,
// so its cost is mostly how often a try lands that mod. Leaving another one could be cheaper; the page says so.

import type { ItemLimits } from '../../packages/engine/src/types.ts';
import { RUNE_BY_ID } from '../../packages/engine/src/runes.ts';

/** The socketed rune that allows one more suffix (Serle's Triumph), if one is among `runes`. */
export function suffixRuneOf(runes: readonly string[]): string | undefined {
  return runes.find((id) => RUNE_BY_ID.get(id)?.effect.kind === 'suffix');
}

/**
 * Whether socketing `rune` last is a plan of its own for this craft: from a white base, with wanted mods on both
 * sides, where the wanted suffixes need the slot the rune adds (without it they don't fit), and with a wanted
 * suffix that can be left for the end (`lastCandidates` not empty).
 */
export function runeLastApplies(o: {
  readonly fromWhite: boolean; readonly rune: string | undefined; readonly prefixPositions: number; readonly suffixPositions: number;
  readonly limitsWithout: Pick<ItemLimits, 'prefixes' | 'suffixes'>; readonly candidates: number;
}): boolean {
  return o.fromWhite && o.rune !== undefined && o.prefixPositions > 0 && o.candidates > 0
    && o.suffixPositions > o.limitsWithout.suffixes && o.prefixPositions <= o.limitsWithout.prefixes;
}

/**
 * The wanted suffix step 3 adds: of `candidates` (each with its chance that one new random mod is it, or
 * undefined where nothing can be said), the most likely to land; ties go to the first listed. Undefined when
 * none has a chance.
 */
export function pickLast<T>(candidates: readonly T[], chance: (t: T) => number | undefined): T | undefined {
  let best: T | undefined;
  let bestP = 0;
  for (const t of candidates) {
    const p = chance(t);
    if (p !== undefined && p > bestP) { best = t; bestP = p; }
  }
  return best;
}

/** Whether `order` (orders.ts) is a plan that sockets the suffix rune last, from either side first. */
export const isRuneLast = (order: string): boolean => order === 'runeLastPrefixes' || order === 'runeLastSuffixes';
