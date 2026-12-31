// What a bone offers: three modifiers, dealt together. No single draw stands for them.
//
//   1. Using the bone settles the SIDE, before anything is shown: a Necromancy omen fixes it, and an Omen of Abyssal
//      Echoes rerolls what is shown, so its fresh three are of the same side. With room on both, each is taken as even.
//   2. One of the three is desecrated wherever that side has a desecrated modifier the item can take. Each of the
//      other two is one 8% of the time (`BONE_CARVED_CHANCE`), each desecrated modifier as likely as the next;
//      otherwise it is an ordinary modifier, by weight.
//   3. No modifier is offered twice.
//   With a BOSS omen all three are that boss's, of one side, each as likely; fewer than three left are shown whole.
//
// WHERE IT COMES FROM. Worked out by POE2_HTC (github.com/Dboire9/POE2_HTC, AGPL-3.0), whose code this follows. Krakenbul,
// of the Prohibited Library Discord, counted 200 bones on a bow of item level 65 with one prefix open (2026-12-26): none
// without a desecrated modifier, 170 with one, 30 with two. One pool by weight, as this engine read it until 2026-12-31,
// expects 13, 58, 86 and 43 with none, one, two and three.
// NOT CONFIRMED, so estimates: that the two sides are even, and that every kind of bone has the 8%.

import { limitsOf, prefixCount, suffixCount } from './item.ts';
import { excluded, itemFamilies, modTierWeight } from './pool.ts';
import {
  DESECRATION_OFFER_COUNT, desecrationBoneFor, desecrationOmenForMod, rollsAtItemLevel, type DesecrationBossOmen,
} from './probability.ts';
import type { AffixType, ItemState, Mod, PatchData } from './types.ts';

/** How often each of a bone's other two offers is a desecrated modifier. */
export const BONE_CARVED_CHANCE = 0.08;

/**
 * P(0, 1, 2, 3 of the three offers are desecrated), on a side with `carved` desecrated modifiers and `ordinary` other
 * ones left to offer. With nothing ordinary, as under a boss omen, the desecrated ones are all there is.
 */
export function carvedCounts(carved: number, ordinary: number): readonly [number, number, number, number] {
  const most = Math.min(DESECRATION_OFFER_COUNT, carved);
  const all = [0, 0, 0, 0] as [number, number, number, number];
  if (most === 0) return [1, 0, 0, 0];
  if (ordinary === 0) { all[most] = 1; return all; }
  if (most === 1) return [0, 1, 0, 0];
  const c = BONE_CARVED_CHANCE;
  const none = (1 - c) * (1 - c);
  return most === 2 ? [0, none, 1 - none, 0] : [0, none, 2 * c * (1 - c), c * c];
}

/** One modifier a bone can deal: its side, whether it is a desecrated one, and its weight among the ordinary ones. */
export interface BoneCard { readonly side: AffixType; readonly carved: boolean; readonly w: number }

/** P(the entry at `i` is among `draws` drawn by weight, none twice). */
function drawnAmong(ws: readonly number[], i: number, draws: number): number {
  const go = (left: number, total: number, out: readonly number[]): number => {
    if (left === 0 || !(total > 0)) return 0;
    let p = ws[i]! / total;
    if (left > 1) ws.forEach((w, a) => { if (a !== i && !out.includes(a)) p += (w / total) * go(left - 1, total - w, [...out, a]); });
    return p;
  };
  return Math.min(1, go(draws, ws.reduce((s, w) => s + w, 0), []));
}

/** The chance each of `cards` is among the three a bone offers. */
export function boneOffers(cards: readonly BoneCard[]): number[] {
  const sides = (['prefix', 'suffix'] as const).filter((s) => cards.some((c) => c.side === s));
  const out = new Array<number>(cards.length).fill(0);
  for (const side of sides) {
    const of = (carved: boolean): number[] => cards.flatMap((c, j) => (c.side === side && c.carved === carved ? [j] : []));
    const plain = of(false), carved = of(true);
    const ws = plain.map((j) => cards[j]!.w);
    carvedCounts(carved.length, plain.length).forEach((p, k) => {
      if (p === 0) return;
      for (const j of carved) out[j]! += p * k / carved.length / sides.length;
      const draws = Math.min(DESECRATION_OFFER_COUNT - k, plain.length);
      plain.forEach((j, at) => { out[j]! += p * (draws === plain.length ? 1 : drawnAmong(ws, at, draws)) / sides.length; });
    });
  }
  return out;
}

/**
 * P(every offer lands in a set), `share[j]` the part of card `j` that does (1 or 0 for a whole modifier, between for some of
 * its tiers). One less the chance that something outside it is offered.
 */
export function boneAllIn(cards: readonly BoneCard[], share: readonly number[]): number {
  const sides = (['prefix', 'suffix'] as const).filter((s) => cards.some((c) => c.side === s));
  /** Σ over the ways `draws` cards of `js` come, each by its weight among those left, of the chance and the shares. */
  const go = (js: readonly number[], w: (j: number) => number, draws: number): number => {
    if (draws === 0 || js.length === 0) return 1;
    const total = js.reduce((s, j) => s + w(j), 0);
    return js.reduce((s, j) => s + (w(j) / total) * share[j]! * (share[j]! > 0 ? go(js.filter((x) => x !== j), w, draws - 1) : 0), 0);
  };
  return sides.reduce((sum, side) => {
    const of = (carved: boolean): number[] => cards.flatMap((c, j) => (c.side === side && c.carved === carved ? [j] : []));
    const plain = of(false), carved = of(true);
    return sum + carvedCounts(carved.length, plain.length).reduce((s, p, k) => (p === 0 ? s
      : s + p * go(carved, () => 1, k) * go(plain, (j) => cards[j]!.w, DESECRATION_OFFER_COUNT - k)), 0) / sides.length;
  }, 0);
}

/** One hand of a bone's three offers, as places in `cards`. */
export function dealBone(cards: readonly BoneCard[], rng: () => number): number[] {
  const sides = (['prefix', 'suffix'] as const).filter((s) => cards.some((c) => c.side === s));
  if (sides.length === 0) return [];
  const side = sides.length === 1 ? sides[0]! : sides[rng() < 0.5 ? 0 : 1]!;
  const plain: number[] = [], carved: number[] = [];
  cards.forEach((c, j) => { if (c.side === side) (c.carved ? carved : plain).push(j); });
  const counts = carvedCounts(carved.length, plain.length);
  let r = rng();
  let k = counts.findIndex((p) => (r -= p) < 0);
  if (k < 0) k = counts.reduce((last, p, i) => (p > 0 ? i : last), 0);
  const hand: number[] = [];
  const take = (from: number[], w: (j: number) => number): void => {
    let x = rng() * from.reduce((s, j) => s + w(j), 0);
    let at = from.findIndex((j) => (x -= w(j)) < 0);
    if (at < 0) at = from.length - 1;
    hand.push(...from.splice(at, 1));
  };
  for (let n = 0; n < k; n++) take(carved, () => 1);
  while (hand.length < DESECRATION_OFFER_COUNT && plain.length > 0) take(plain, (j) => cards[j]!.w);
  return hand;
}

export interface BoneOptions {
  /** The bone's minimum modifier level: `ANCIENT_BONE_FLOOR` for an Ancient one. Default 0. */
  readonly floor?: number;
  /** Desired tier or better. Default 0 (any tier). */
  readonly minTierIndex?: number;
  /** Necromancy omen: 'prefix' (Sinistral) or 'suffix' (Dextral) settles the side. */
  readonly constrainTo?: AffixType;
  /**
   * An ALTERED COLLARBONE: the base's otherworldly mods (`pools.altered`) are among the ordinary ones, at their assumed
   * weight (`apply_altered.mjs`). Without it those mods are in no bone's offer.
   */
  readonly altered?: boolean;
  /** A boss omen: only that boss's modifiers. The caller checks that the base takes one (`bossOmenAllowed`). */
  readonly boss?: DesecrationBossOmen;
  /** An Omen of Abyssal Echoes: the three thrown back once when `modId` is not among them. */
  readonly reroll?: boolean;
}

/** Every modifier a bone can offer on this item, with its place in `boneOffers`' cards. */
function cardsOn(data: PatchData, item: ItemState, opts: BoneOptions): (BoneCard & { readonly mod: Mod })[] {
  const limits = limitsOf(item.base), occupied = itemFamilies(data, item), floor = opts.floor ?? 0;
  const open = { prefix: prefixCount(item) < limits.prefixes, suffix: suffixCount(item) < limits.suffixes };
  const { normal, desecrated, altered } = item.base.pools;
  return (['prefix', 'suffix'] as const).flatMap((side) => {
    if (!open[side] || (opts.constrainTo !== undefined && opts.constrainTo !== side)) return [];
    const at = side === 'prefix' ? 'prefixes' as const : 'suffixes' as const;
    const from = (ids: readonly string[], carved: boolean): (BoneCard & { readonly mod: Mod })[] => ids.flatMap((id) => {
      const mod = data.mods.get(id);
      if (!mod || excluded(mod, occupied)) return [];
      if (carved && (!rollsAtItemLevel(mod, item.level) || (opts.boss !== undefined && desecrationOmenForMod(mod) !== opts.boss))) return [];
      const w = carved ? 1 : modTierWeight(mod, floor, item.level);
      return w > 0 ? [{ mod, side, carved, w }] : [];
    });
    return [...(opts.boss ? [] : from([...normal[at], ...(opts.altered ? altered?.[at] ?? [] : [])], false)), ...from(desecrated[at], true)];
  });
}

/**
 * The chance that one Desecration OFFERS `modId` at `minTierIndex` or better. 0 where it can't: no bone desecrates the
 * base, its family is on the item, its side is full, or it is in no pool this bone deals from.
 */
export function desecrationOfferChance(data: PatchData, item: ItemState, modId: string, opts: BoneOptions = {}): number {
  if (desecrationBoneFor(item.base.category) === undefined) return 0;
  const cards = cardsOn(data, item, opts);
  const at = cards.findIndex((c) => c.mod.id === modId);
  if (at < 0) return 0;
  const { mod, side, w, carved } = cards[at]!;
  const share = carved ? ((opts.minTierIndex ?? 0) > 0 ? modTierWeight(mod, 0, item.level, opts.minTierIndex) / modTierWeight(mod, 0, item.level) : 1)
    : modTierWeight(mod, opts.floor ?? 0, item.level, opts.minTierIndex ?? 0) / w;
  const once = boneOffers(cards)[at]! * share;
  if (!opts.reroll) return once;
  // The fresh three are of the side the bone settled on, so the reroll helps only there.
  const both = cards.some((c) => c.side !== side) ? 2 : 1;
  return (1 - (1 - once * both) ** 2) / both;
}
