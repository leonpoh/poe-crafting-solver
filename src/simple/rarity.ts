// How rare a modifier is on a base: the chance that ONE new random modifier on a clean item of that base,
// at that item level and with the runes socketed, is this one. Every number comes from the engine's own
// draws — `transmuteProbability` (one random normal mod on an empty item: the combined prefix + suffix
// pool, both sides open, no family excluded) and `desecrationOfferChance` (one unomened Desecration on an
// empty Rare: whether its three offers, three different mods, include the mod). Nothing here
// does weight math of its own, so a weight fixed in the data moves these numbers with no change here.

import type { EngineMod } from '../lib/engineTypes.ts';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { desecrationOfferChance } from '../../packages/engine/src/bone.ts';
import { transmuteProbability } from '../../packages/engine/src/probability.ts';
import { usesAssumedPool, withRunes } from '../../packages/engine/src/runes.ts';
import { whiteItem } from '../../packages/engine/src/item.ts';
import { EN_T, type Msg, type Translator } from '../lib/i18n.ts';

/** What the page can say about how a modifier comes. */
export type ModChance =
  /** A random roll can land it: `p` is the chance, `per` what one try is. `estimate` when a weight behind it is assumed. */
  | { readonly kind: 'chance'; readonly p: number; readonly estimate: boolean; readonly per: 'mod' | 'desecration' }
  /** Every tier asked for needs a higher item level than this one (`needs`: the lowest that would do). */
  | { readonly kind: 'gated'; readonly level: number; readonly needs: number }
  /** Never rolled at random: placed by a named currency (the words, as a catalog key). */
  | { readonly kind: 'from'; readonly how: Msg }
  /** Nothing to say (an unknown mod, or a weight of 0 on this base). */
  | { readonly kind: 'none' };

/**
 * The chance for `mod` on `baseId` at `level`, `tierDisplay` or better (1 = best; omitted = any tier).
 *
 * Desecrated mods answer for one Desecration: the chance that its three offers, three different mods,
 * include the mod (`desecrationOfferChance`), always an estimate since every desecrated weight is assumed
 * (`DESECRATED_ASSUMED_WEIGHT`, apply_pools.mjs). An ordinary mod is an estimate when the base's weights
 * are all assumed (a jewel), a socketed rune adds an assumed pool (`usesAssumedPool`), or one of the
 * tiers it counts has an assumed weight (`Tier.weightSource`).
 */
export function modChance(
  data: PatchData, baseId: string, level: number, runes: readonly string[], mod: EngineMod, tierDisplay?: number,
): ModChance {
  const raw = data.bases.get(baseId);
  const em = data.mods.get(mod.id);
  if (!raw || !em || em.tiers.length === 0) return { kind: 'none' };
  if (mod.bone === 'altered') return { kind: 'from', how: { k: 'rarity.fromAltered' } };
  if (mod.source === 'essence') return { kind: 'from', how: { k: 'rarity.fromEssence' } };
  if (mod.source === 'alloy') return { kind: 'from', how: { k: 'rarity.fromAlloy' } };
  if (mod.source === 'perfect') {
    const emotion = raw.emotions?.[mod.id];
    // Bloodbound Essence and Essence of the Sanguar work as a Perfect Essence does, under their own names.
    const own = emotion ?? (/^Perfect /.test(em.tiers[0]!.name) ? undefined : em.tiers[0]!.name);
    return { kind: 'from', how: own ? { k: 'rarity.fromEmotion', p: { emotion: own } } : { k: 'rarity.fromPerfect' } };
  }
  const n = em.tiers.length;
  // Display 1 = best = the LAST engine tier; display n = any tier (the same mapping `toTierTargets` makes).
  const minTierIndex = tierDisplay === undefined ? 0 : Math.max(0, Math.min(n - 1, n - tierDisplay));
  const counted = em.tiers.slice(minTierIndex);
  const lowest = Math.min(...counted.map((t) => t.ilvl));
  if (lowest > level) return { kind: 'gated', level, needs: lowest };
  // A Bloodforged suffix: only a Bloodvial's reforge makes one (`pools.bloodforged`, apply_bloodforged.mjs), named
  // with its vial(s) (`listBloodforged`). Listed beside the base's own suffixes, so it says so rather than nothing.
  if (mod.source === 'bloodforged') return { kind: 'from', how: { k: 'rarity.fromBloodvial', p: { vial: mod.blood ?? 'a Bloodvial' } } };
  const base = withRunes(raw, runes);
  if (mod.source === 'desecrated') {
    const offered = desecrationOfferChance(data, whiteItem(base, level), mod.id, { minTierIndex });
    return offered > 0 ? { kind: 'chance', p: offered, estimate: true, per: 'desecration' } : { kind: 'none' };
  }
  const p = transmuteProbability(data, base, mod.id, { level, minTierIndex });
  if (p <= 0) return { kind: 'none' };
  const assumedTier = counted.some((t) => t.ilvl <= level && t.weightSource !== undefined && t.weightSource !== 'craftofexile');
  return { kind: 'chance', p, estimate: raw.assumedWeights === true || usesAssumedPool(runes) || assumedTier, per: 'mod' };
}

/**
 * A chance as a player reads it: "1 in 25 (4%)", or "under 0.1%" below one in a thousand — never "0%"
 * nor "1 in 0", which would read as "can't happen". The percentage has two significant figures ("7.1%", "0.25%"),
 * and both numbers are written the page language's way (`T`; English by default).
 */
export function chanceText(p: number, T: Translator = EN_T): string {
  if (!(p >= 0.001)) return T.t('rarity.under');
  return T.t('rarity.chance', { n: T.num(Math.round(1 / p)), pct: T.pct(p) });
}

/** The words a row shows for a `ModChance`, "" when there is nothing to say. */
export function rarityWords(c: ModChance, T: Translator = EN_T): string {
  switch (c.kind) {
    case 'chance': {
      let words = c.p >= 0.001 && c.estimate ? T.t('rarity.approx', { chance: chanceText(c.p, T) }) : chanceText(c.p, T);
      if (c.per === 'desecration') words = T.t('rarity.perDesecration', { chance: words });
      return c.estimate ? T.t('rarity.estimate', { chance: words }) : words;
    }
    case 'gated': return T.t('rarity.gated', { level: c.level, needs: c.needs });
    case 'from': return T.say(c.how);
    case 'none': return '';
  }
}

/** Rarest first: by chance ascending, anything without a chance after, the incoming order kept on ties. */
export function rarestFirst<T>(list: readonly T[], chanceOf: (x: T) => ModChance | undefined): T[] {
  const key = (x: T): number => { const c = chanceOf(x); return c?.kind === 'chance' ? c.p : Infinity; };
  return list.map((x, i) => ({ x, i, k: key(x) })).sort((a, b) => a.k - b.k || a.i - b.i).map((e) => e.x);
}
