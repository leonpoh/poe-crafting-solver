import type { PatchData } from '../../engine/src/types.ts';

/** A modifier as a player reads it: its own words, an X where a number rolls. Its id where the data has no words for it. */
export const modInWords = (data: PatchData, id: string): string =>
  data.mods.get(id)?.text?.split('\n').map((l) => l.replace(/#/g, 'X').trim()).filter(Boolean).join(' and ') || id;

/**
 * Why a craft has no plan, for the page: a modifier's id in the game's files ("Rings/Blood_MarakethRingWindSkillLevel1")
 * said in the modifier's own words, and the base's as "this base" (2026-12-29).
 */
export function reasonInWords(data: PatchData, reason: string, baseId: string): string {
  return reason.split(`${baseId}'s `).join("this base's ").replace(/[\w-]+\/[\w%-]+/g, (id) => modInWords(data, id));
}
