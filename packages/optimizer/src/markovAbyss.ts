// Essence of the Abyss in the from-item MDP: when a craft can play it as the first half of "mark, then
// desecrate".
//
// The essence removes a random modifier and adds "Mark of the Abyssal Lord" (poe2db, 2026-11-24: "Removes a
// random modifier and augments a Rare item with a new guaranteed modifier", required level 0 on every
// class). A Desecration on a marked item always removes the Mark and puts an Unrevealed Desecrated modifier
// on in its place, drawn as a bone draws on the item without the Mark, at a higher modifier level
// (40% of the item level, `abyssMarkFloor`, an estimate): either side with room (the maintainer, tested in game 2026-11-24). No
// Necromancy omen is played on it: the game refuses one naming the side the Mark is not on (the maintainer,
// 2026-12-23), and two crafting tools say it takes none at all (engineering notes: essences). The state carries the Mark as `McState.mark`; markovActions.ts
// plays both halves. Its only use is the bone after it, but a player can still ask for it as a modifier (`wantedMarkOf`).

import type { ItemState, PatchData } from '../../engine/src/types.ts';
import { isEssenceMod } from '../../engine/src/probability.ts';

/** The family every Mark of the Abyssal Lord carries in the data (`apply_pools.mjs`). */
export const ABYSS_MARK_FAMILY = 'EssenceAbyss';

/**
 * The Mark of the Abyssal Lord the item already bears, when nobody asked to keep it and a bone may be played: a player
 * can stop between the essence and the bone. The next bone takes it off, exactly as on one the plan put on itself.
 * It is a position of its own (`resolveSiblings`' `crafted`) rather than `McState.mark`, so every other move stays
 * offered on the item as it is. A fractured one is part of the base: no bone takes it.
 */
export function heldMarkOf(
  data: PatchData, start: ItemState, desecratable: boolean, targetIds: ReadonlySet<string>,
): string | undefined {
  if (!desecratable) return undefined;
  return [...start.prefixes, ...start.suffixes].find((p) => {
    const mod = data.mods.get(p.modId);
    return mod?.family === ABYSS_MARK_FAMILY && mod.source === 'perfect_essence' && p.fractured !== true && !targetIds.has(p.modId);
  })?.modId;
}

/**
 * The Mark of the Abyssal Lord when the player asked for it on the finished item (the picker lists it like any Perfect
 * Essence's modifier). While it is on, a bone replaces it too: until 2026-12-29 the plan landed a bone's modifier beside
 * a wanted Mark, a move the game never makes. One locked on the item is part of the base, as in `heldMarkOf`.
 */
export function wantedMarkOf(data: PatchData, start: ItemState, desecratable: boolean, targetIds: ReadonlySet<string>): string | undefined {
  if (!desecratable) return undefined;
  return [...targetIds].find((id) => {
    const mod = data.mods.get(id);
    return mod?.family === ABYSS_MARK_FAMILY && mod.source === 'perfect_essence'
      && ![...start.prefixes, ...start.suffixes].some((p) => p.modId === id && p.fractured === true);
  });
}

/**
 * The Mark's modifier id on this item's base, when the craft may play Essence of the Abyss: the base's
 * essence pool holds one, Desecration is in play, and nothing on the item already uses its one crafted
 * modifier. A held essence modifier is junk the state cannot tell from any other (engineering notes:
 * essences), so with one on the item the essence is never offered, rather than offered where the game
 * refuses it. The price is the action space's to check, like every other move's.
 */
export function abyssMarkOf(
  data: PatchData, start: ItemState, desecratable: boolean, targetIds: ReadonlySet<string>,
): string | undefined {
  if (!desecratable) return undefined;
  const held = [...start.prefixes, ...start.suffixes];
  if (held.some((p) => {
    const mod = data.mods.get(p.modId);
    return mod !== undefined && isEssenceMod(mod) && !targetIds.has(p.modId);
  })) return undefined;
  const pool = start.base.pools.essence;
  for (const id of [...pool.prefixes, ...pool.suffixes]) {
    const mod = data.mods.get(id);
    if (mod?.family !== ABYSS_MARK_FAMILY || mod.source !== 'perfect_essence') continue;
    const tier = mod.tiers[0];
    if (tier === undefined || tier.ilvl > start.level) continue;
    // Asked for as a modifier of the finished item, it is a Perfect Essence target like any other.
    return targetIds.has(id) ? undefined : id;
  }
  return undefined;
}
