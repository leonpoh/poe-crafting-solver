// The simulator's dice: what one click does to a REAL item, every result and its chance, and one roll of it.
//
// The solver works on an abstraction of the item; a player clicking orbs on the crafting simulator page
// (/simulator/, src/simulator/) holds a concrete one. This module lists every result a move can have on that item —
// each mod at each tier for an add, each mod for a removal — with its exact chance, and rolls one. It holds as few
// rules of its own as it can: the pools, the weights, the orb-strength floors, family exclusion, the slot limits, the
// fractured lock, the one-essence-mod cap and Whittling's lowest level all come from the functions the solver prices
// with, and the tests check every chance here against those functions and against the audit's independent game
// emulator (`emulate.test.ts`). A rule fixed there is fixed here.
//
// Three moves are rolled rather than listed: an Orb of Alchemy (four mods at once), an Exalted Orb under the Omen
// of Greater Exaltation (two at once), and a Desecration, whose three offers the player picks from
// (`desecrationCandidates`, `offerChances`, `rollOffers`).

import type { AffixType, CurrencyTier, ItemState, Mod, PlacedMod, Rarity } from './types.ts';
import { CURRENCY_FLOOR, TABLET_CATEGORY } from './types.ts';
import { boneOffers, dealBone, type BoneCard } from './bone.ts';
import { comesFractured } from './comesFractured.ts';
import { CRAFTED_SOURCES, excluded, floorFor, isAbyssMark, itemFamilies, resolveMod } from './pool.ts';
import { limitsOf, sideCap } from './item.ts';
import {
  ALCHEMY_MOD_COUNT, ANCIENT_BONE_FLOOR, GNAWED_BONE_MAX_ITEM_LEVEL, GREATER_EXALT_MOD_COUNT,
  annulProbability, bossOmenAllowed, chaosRemovalProbability, desecrationBoneFor, desecrationOmenForMod, perfectEssenceProbability,
  type AnnulOmen, type ChaosOmen, type DesecrationBossOmen, type EssenceOmen, type NormalAddCurrency,
} from './probability.ts';
import type { PatchData } from './types.ts';

/** A Desecration's bone grade: Preserved (no floor), Ancient ("Minimum Modifier Level: 40"), Gnawed (item level 64 or lower). */
export type BoneGrade = 'preserved' | 'ancient' | 'gnawed';

/** One click: an orb, its strength, and the omen played with it. */
export type EmuMove =
  | { readonly kind: NormalAddCurrency; readonly tier?: CurrencyTier; readonly omen?: 'sinistral' | 'dextral'; readonly double?: boolean }
  | { readonly kind: 'annul'; readonly omen?: AnnulOmen }
  | { readonly kind: 'chaos'; readonly tier?: CurrencyTier; readonly omen?: ChaosOmen }
  | { readonly kind: 'alchemy' }
  | { readonly kind: 'fracture' }
  | { readonly kind: 'essence'; readonly modId: string; readonly tierIndex: number }
  | { readonly kind: 'perfect-essence'; readonly modId: string; readonly omen?: EssenceOmen }
  | { readonly kind: 'desecrate'; readonly grade?: BoneGrade; readonly side?: AffixType; readonly boss?: DesecrationBossOmen };

/** A mod a move placed: which, on which side, at which tier. */
export interface EmuAdded { readonly modId: string; readonly side: AffixType; readonly tierName: string }
/** A mod a move took off (or fractured), with the side it sat on. */
export type EmuRemoved = PlacedMod & { readonly side: AffixType };

/** One way a move can end: its chance, the item after it, and what it took, placed or fractured. */
export interface EmuOutcome {
  readonly p: number;
  readonly item: ItemState;
  readonly removed?: EmuRemoved;
  readonly added?: EmuAdded;
  /** A second mod placed by the same click (an Omen of Greater Exaltation, an Orb of Alchemy's other three). */
  readonly alsoAdded?: readonly EmuAdded[];
  readonly fractured?: EmuRemoved;
}

export type EmuCheck = { readonly ok: true } | { readonly ok: false; readonly reason: string };

const NAME: Record<EmuMove['kind'], string> = {
  transmute: 'Orbs of Transmutation', augment: 'Orbs of Augmentation', regal: 'Regal Orbs', exalt: 'Exalted Orbs',
  annul: 'Orbs of Annulment', chaos: 'Chaos Orbs', alchemy: 'Orbs of Alchemy', fracture: 'Fracturing Orbs',
  essence: 'Essences', 'perfect-essence': 'Perfect Essences', desecrate: 'Bones',
};
/** The rarity each orb acts on, and the words for it. Same table as `addNormalAffixProbability`'s. */
const ACTS_ON: Record<EmuMove['kind'], { readonly rarity: Rarity; readonly words: string }> = {
  transmute: { rarity: 'normal', words: 'Normal (white)' }, augment: { rarity: 'magic', words: 'Magic' },
  regal: { rarity: 'magic', words: 'Magic' }, exalt: { rarity: 'rare', words: 'Rare' },
  chaos: { rarity: 'rare', words: 'Rare' }, annul: { rarity: 'rare', words: 'Rare' },
  alchemy: { rarity: 'normal', words: 'Normal (white) and Magic' }, fracture: { rarity: 'rare', words: 'Rare' },
  essence: { rarity: 'magic', words: 'Magic' }, 'perfect-essence': { rarity: 'rare', words: 'Rare' },
  desecrate: { rarity: 'rare', words: 'Rare' },
};
/** What an add leaves the item at (`RESULT_RARITY` in probability.ts): one mod a side while Magic. */
const LEAVES: Record<NormalAddCurrency, Rarity> = { transmute: 'magic', augment: 'magic', regal: 'rare', exalt: 'rare' };

const isAdd = (m: EmuMove): m is Extract<EmuMove, { kind: NormalAddCurrency }> =>
  m.kind === 'transmute' || m.kind === 'augment' || m.kind === 'regal' || m.kind === 'exalt';

/** How many mods a side may hold at `rarity`. */
const capOf = (item: ItemState, rarity: Rarity, side: AffixType): number => sideCap(item.base, rarity, side);

const held = (item: ItemState): PlacedMod[] => [...item.prefixes, ...item.suffixes];
const sideOf = (item: ItemState, side: AffixType): readonly PlacedMod[] => (side === 'prefix' ? item.prefixes : item.suffixes);
/** A mod a bone placed: flagged so, or from the desecrated pool. */
const isBoneMod = (data: PatchData, p: PlacedMod): boolean => p.desecrated === true || data.mods.get(p.modId)?.source === 'desecrated';
/** Crafted (essence) mods on the item, counted with the same sources `isEssenceMod` reads. */
const craftedCount = (data: PatchData, item: ItemState): number =>
  held(item).filter((p) => !p.throwaway && CRAFTED_SOURCES.has(resolveMod(data, p.modId).source)).length;
/** The item's `desecrated` flag kept true exactly while a bone's mod is on it (what the Omen of Light reads). */
const flagged = (data: PatchData, item: ItemState): ItemState => {
  const has = held(item).some((p) => isBoneMod(data, p));
  if (has) return { ...item, desecrated: true };
  const { desecrated: _gone, ...rest } = item;
  return rest;
};

/**
 * Every mod at every tier an add can place, with its weight — the same window `modTierWeight` sums
 * (`floorFor`: a mod with no tier at the orb's floor rolls its best one), from the base's normal pool, on the open sides only, with
 * every family on the item out of the draw. Normalised, these are exactly `addNormalAffixProbability`.
 */
export function addDraws(data: PatchData, item: ItemState, floor: number, into: Rarity, only?: AffixType): { mod: Mod; tierName: string; w: number }[] {
  const occupied = itemFamilies(data, item);
  const out: { mod: Mod; tierName: string; w: number }[] = [];
  const side = (ids: readonly string[], type: AffixType, count: number): void => {
    if (only !== undefined && only !== type) return;
    if (count >= capOf(item, into, type)) return;
    for (const id of ids) {
      const mod = resolveMod(data, id);
      if (excluded(mod, occupied)) continue;
      const from = floorFor(mod, floor, item.level);
      for (const t of mod.tiers) if (t.ilvl >= from && t.ilvl <= item.level && t.weight > 0) out.push({ mod, tierName: t.name, w: t.weight });
    }
  };
  side(item.base.pools.normal.prefixes, 'prefix', item.prefixes.length);
  side(item.base.pools.normal.suffixes, 'suffix', item.suffixes.length);
  return out;
}

/** The minimum modifier level an orb of this strength draws at; a Chaos Orb's add is an Exalted Orb's. */
export const floorOf = (kind: NormalAddCurrency | 'chaos', tier: CurrencyTier = 'base'): number =>
  CURRENCY_FLOOR[kind === 'chaos' ? 'exalt' : kind][tier];

function placed(item: ItemState, add: EmuAdded, rarity: Rarity, flags: Partial<PlacedMod> = {}): ItemState {
  const p: PlacedMod = { modId: add.modId, tierName: add.tierName, ...flags };
  return {
    ...item, rarity,
    prefixes: add.side === 'prefix' ? [...item.prefixes, p] : item.prefixes,
    suffixes: add.side === 'suffix' ? [...item.suffixes, p] : item.suffixes,
  };
}

function without(item: ItemState, side: AffixType, index: number): ItemState {
  return side === 'prefix'
    ? { ...item, prefixes: item.prefixes.filter((_, i) => i !== index) }
    : { ...item, suffixes: item.suffixes.filter((_, i) => i !== index) };
}

/** The add half of a move as outcomes on `item`, each chance scaled by `scale`. */
function addOutcomes(data: PatchData, item: ItemState, floor: number, only: AffixType | undefined, scale: number, into: Rarity, removed?: EmuRemoved): EmuOutcome[] {
  const draws = addDraws(data, item, floor, into, only);
  const sum = draws.reduce((s, d) => s + d.w, 0);
  if (sum <= 0) return removed ? [{ p: scale, item: { ...item, rarity: into }, removed }] : [];
  return draws.map((d) => {
    const added: EmuAdded = { modId: d.mod.id, side: d.mod.type, tierName: d.tierName };
    return { p: scale * d.w / sum, item: placed(item, added, into), added, ...(removed ? { removed } : {}) };
  });
}

type Removal = { removed: EmuRemoved; p: number; after: ItemState };

/** Each removable mod with the chance this move takes it (`annulProbability` / `chaosRemovalProbability` / `perfectEssenceProbability`). */
function removals(data: PatchData, item: ItemState, move: Extract<EmuMove, { kind: 'annul' | 'chaos' | 'perfect-essence' }>): Removal[] {
  const out: Removal[] = [];
  // The engine's odds name the item's mods by id; the Omen of Light reads the item's desecrated flag.
  const seen = flagged(data, item);
  const each = (list: readonly PlacedMod[], side: AffixType): void => { list.forEach((pm, i) => {
    // Redundant with the removal odds (each gives a fractured mod 0), kept so the rule reads here too.
    if (pm.fractured) return;
    // The engine's removal odds are per mod id; an item never holds one id twice (family exclusion).
    const p = move.kind === 'annul'
      ? annulProbability(data, seen, pm.modId, { omen: move.omen ?? 'none' })
      : move.kind === 'chaos'
        ? chaosRemovalProbability(data, seen, pm.modId, move.omen ?? 'none')
        : perfectEssenceProbability(data, seen, resolveMod(data, move.modId).type, pm.modId, { omen: move.omen ?? 'none' });
    if (p > 0) out.push({ removed: { ...pm, side }, p, after: flagged(data, without(item, side, i)) });
  }); };
  each(item.prefixes, 'prefix');
  each(item.suffixes, 'suffix');
  // The Omen of Light takes the bone's mod: one per item, so its chance is 1 whichever side holds it.
  return out;
}

const omenSide = (omen: 'sinistral' | 'dextral' | undefined): AffixType | undefined =>
  omen === 'sinistral' ? 'prefix' : omen === 'dextral' ? 'suffix' : undefined;

/** Whether the base's essence pool holds `modId` (a regular essence's or a Perfect Essence's mod). */
const inEssencePool = (item: ItemState, modId: string): boolean =>
  item.base.pools.essence.prefixes.includes(modId) || item.base.pools.essence.suffixes.includes(modId);

/** An Essence of the Abyss is refused beside a desecrated mod, even one it would take off (the maintainer, 2026-12-31). */
const markBesideBone = (data: PatchData, item: ItemState, mod: Mod): boolean =>
  isAbyssMark(mod) && held(item).some((p) => isBoneMod(data, p));
const MARK_BESIDE_BONE = "An Essence of the Abyss can't be used on an item with a desecrated modifier.";

/** An item takes no essence while it holds its crafted modifier, not even one that would take that off (the maintainer, 2026-12-31). */
const craftedFull = (data: PatchData, item: ItemState): boolean => craftedCount(data, item) >= limitsOf(item.base).crafted;
const CRAFTED_FULL = 'The item already holds an essence modifier: one per item.';

/** Why an essence's mod can't go on the item as it stands (after a Perfect Essence's removal), or undefined. */
function essenceBlock(data: PatchData, item: ItemState, mod: Mod, tierIndex: number): string | undefined {
  const tier = mod.tiers[tierIndex];
  if (!tier) return 'This essence has no such level.';
  if (tier.ilvl > item.level) return `This essence's modifier needs item level ${tier.ilvl} (the item is ${item.level}).`;
  if (craftedFull(data, item)) return CRAFTED_FULL;
  if (sideOf(item, mod.type).length >= capOf(item, 'rare', mod.type)) return `The item has no free ${mod.type} slot for this essence.`;
  if (excluded(mod, itemFamilies(data, item))) return 'A modifier of the same kind is already on the item.';
  return undefined;
}

/** Where a draw that came up empty looked: the sides and pool it draws from, its floor, and the words for each. */
interface EmptyDraw {
  readonly into: Rarity;
  readonly only: AffixType | undefined;
  /** The orb's or bone's own minimum modifier level (0: none). */
  readonly floor: number;
  readonly ids: (side: AffixType) => readonly string[];
  /** Said when no side is open and no omen names one. */
  readonly full: string;
  /** "This orb", before "works on items of level N or higher": below its floor it can't be used at all (`floorFor`). */
  readonly what: string;
  /** "The modifiers this orb can roll here", before "need item level N or higher". */
  readonly theirs: string;
}

/**
 * Why nothing can be drawn onto `item`, from the same limits the draw itself reads (`addDraws`,
 * `desecrationCandidates`): no open slot, a floor above the item's level, modifiers that all need a higher item
 * level, or only modifiers whose family is on the item already.
 */
function noDrawReason(data: PatchData, item: ItemState, d: EmptyDraw): string {
  const open = (['prefix', 'suffix'] as const).filter((s) => (d.only === undefined || d.only === s) && sideOf(item, s).length < capOf(item, d.into, s));
  if (open.length === 0) return d.only ? `The item has no free ${d.only} slot.` : d.full;
  if (d.floor > item.level) return `${d.what} works on items of level ${d.floor} or higher (this one is ${item.level}).`;
  const levels = open.flatMap((s) => d.ids(s)).flatMap((id) => resolveMod(data, id).tiers.filter((t) => t.weight > 0).map((t) => t.ilvl));
  const where = open.length === 1 ? `${open[0]} ` : '';
  if (levels.length === 0) return `This kind of item has no ${where}modifier this can add.`;
  const first = levels.reduce((a, b) => Math.min(a, b));
  if (first > item.level) return `${d.theirs} need item level ${first} or higher, and the item is level ${item.level}.`;
  return `Every ${where}modifier that could be added is blocked by one of the same kind already on the item.`;
}

/** The item with nothing on it: what an Orb of Alchemy rolls on ("Current modifiers are not retained"). */
export const bare = (item: ItemState): ItemState => ({ ...item, prefixes: [], suffixes: [] });

/** Whether `move` can be used on `item`, and if not, why — in the words the simulator shows. */
export function moveCheck(data: PatchData, item: ItemState, move: EmuMove): EmuCheck {
  const need = ACTS_ON[move.kind];
  if (item.rarity !== need.rarity) {
    if (move.kind === 'annul' && item.rarity === 'magic') {
      // An Orb of Annulment works on Magic items too.
    } else if (move.kind === 'alchemy' && item.rarity === 'magic') {
      // So does an Orb of Alchemy: the item's own modifiers are not kept.
    } else return { ok: false, reason: `${NAME[move.kind]} work on ${need.words} items only.` };
  }
  if (isAdd(move)) {
    if (move.double && move.kind !== 'exalt') return { ok: false, reason: 'The Omen of Greater Exaltation works with Exalted Orbs only.' };
    if (addDraws(data, item, floorOf(move.kind, move.tier), LEAVES[move.kind], omenSide(move.omen)).length > 0) return { ok: true };
    return { ok: false, reason: noDrawReason(data, item, {
      into: LEAVES[move.kind], only: omenSide(move.omen), floor: floorOf(move.kind, move.tier),
      ids: (side) => item.base.pools.normal[side === 'prefix' ? 'prefixes' : 'suffixes'],
      full: 'The item has no free slot for this orb.', what: 'This orb', theirs: 'The modifiers this orb can roll here',
    }) };
  }
  switch (move.kind) {
    case 'alchemy':
      return addDraws(data, bare(item), 0, 'rare').length > 0 ? { ok: true } : { ok: false, reason: 'Nothing can roll on this base.' };
    case 'fracture': {
      const all = held(item);
      if (all.some((p) => p.fractured)) return { ok: false, reason: 'This item already has a fractured modifier.' };
      if (all.length < 4) return { ok: false, reason: `This item has ${all.length} modifier${all.length === 1 ? '' : 's'}; a Fracturing Orb needs 4.` };
      const can = all.filter((p) => !isBoneMod(data, p)).length;
      if (can < 4) return { ok: false, reason: `A desecrated modifier can't be fractured, so this item has ${can} of the 4 a Fracturing Orb needs.` };
      return { ok: true };
    }
    case 'essence': {
      const mod = data.mods.get(move.modId);
      if (!mod || mod.source !== 'essence' || !inEssencePool(item, move.modId)) return { ok: false, reason: 'This essence does not work on this base.' };
      const block = essenceBlock(data, item, mod, move.tierIndex);
      return block ? { ok: false, reason: block } : { ok: true };
    }
    case 'perfect-essence': {
      const mod = data.mods.get(move.modId);
      if (!mod || mod.source !== 'perfect_essence' || !inEssencePool(item, move.modId)) return { ok: false, reason: 'This essence does not work on this base.' };
      const lvl = mod.tiers[0]?.ilvl ?? 0;
      if (lvl > item.level) return { ok: false, reason: `This essence's modifier needs item level ${lvl} (the item is ${item.level}).` };
      if (markBesideBone(data, item, mod)) return { ok: false, reason: MARK_BESIDE_BONE };
      if (craftedFull(data, item)) return { ok: false, reason: CRAFTED_FULL };
      if (moveOutcomes(data, item, move).length > 0) return { ok: true };
      const rs = removals(data, item, move);
      if (rs.length === 0) {
        const any = held(item).some((p) => !p.fractured);
        return { ok: false, reason: any ? 'This omen has nothing on the item to remove.' : 'Nothing on the item can be removed for it: fractured mods stay.' };
      }
      if (rs.every((r) => essenceBlock(data, r.after, mod, 0) !== undefined)) return { ok: false, reason: essenceBlock(data, rs[0]!.after, mod, 0)! };
      // Only the removal of one modifier (one of its own kind) would let it land, and it may take another.
      return { ok: false, reason: 'A modifier on the item keeps this one off, and the random removal could take another. The simulator plays it only when every removal lets it on.' };
    }
    case 'desecrate': {
      const why = boneBlock(data, item, move);
      return why ? { ok: false, reason: why } : { ok: true };
    }
    case 'annul':
    case 'chaos': {
      const rs = removals(data, item, move);
      if (rs.length === 0) {
        const any = held(item).some((p) => !p.fractured);
        return { ok: false, reason: any ? 'This omen has nothing on the item to remove.' : 'Nothing on the item can be removed: fractured mods stay.' };
      }
      if (move.kind === 'annul') return { ok: true };
      // A Chaos Orb that could take a mod off but add none back (a Greater or Perfect one under its own floor) is
      // refused as the Exalted Orb of its strength is: the game's glossary says so ("Minimum Modifier Level", `floorFor`).
      const floor = floorOf('chaos', move.tier);
      if (rs.some((r) => addDraws(data, r.after, floor, 'rare').length > 0)) return { ok: true };
      return { ok: false, reason: noDrawReason(data, rs[0]!.after, {
        into: 'rare', only: undefined, floor,
        ids: (side) => item.base.pools.normal[side === 'prefix' ? 'prefixes' : 'suffixes'],
        full: 'The item has no free slot for this orb.', what: 'This orb', theirs: 'The modifiers this orb can roll here',
      }) };
    }
  }
  return { ok: true };
}

/**
 * Every result `move` can have on `item`, with its exact chance; they add up to 1. Empty when the move
 * can't be used (`moveCheck` says why) or is one that is rolled, not listed (Alchemy, Greater Exaltation,
 * a Desecration). A Chaos Orb's result is one removal and one add together: it takes a mod as an Annulment
 * (or as its omen says), then adds as an Exalted Orb of its strength on what is left.
 */
export function moveOutcomes(data: PatchData, item: ItemState, move: EmuMove): EmuOutcome[] {
  if (move.kind === 'perfect-essence') {
    const mod = data.mods.get(move.modId);
    if (!mod || mod.source !== 'perfect_essence' || item.rarity !== 'rare' || !inEssencePool(item, move.modId) || markBesideBone(data, item, mod) || craftedFull(data, item)) return [];
    const tierName = mod.tiers[0]!.name;
    const add = (after: ItemState): { added: EmuAdded; item: ItemState } => {
      const added: EmuAdded = { modId: mod.id, side: mod.type, tierName };
      return { added, item: placed(after, added, 'rare', comesFractured(mod) ? { fractured: true } : {}) };
    };
    // A Rare with nothing on it has nothing to take off, so the essence only adds its own (the maintainer, 2026-07-05), as
    // `stepProbability` and the MDP's `perfectEssenceOutcomes` have it.
    if (held(item).length === 0) return essenceBlock(data, item, mod, 0) === undefined ? [{ p: 1, ...add(item) }] : [];
    // A full side makes its own room (`perfectEssenceProbability`). Only the other side's omen leaves it none, and then
    // it is refused (`moveCheck` says so).
    const rs = removals(data, item, move);
    if (rs.length === 0 || rs.some((r) => essenceBlock(data, r.after, mod, 0) !== undefined)) return [];
    return rs.map((r) => ({ p: r.p, ...add(r.after), removed: r.removed }));
  }
  if (!moveCheck(data, item, move).ok) return [];
  if (isAdd(move)) return move.double ? [] : addOutcomes(data, item, floorOf(move.kind, move.tier), omenSide(move.omen), 1, LEAVES[move.kind]);
  switch (move.kind) {
    case 'annul': return removals(data, item, move).map((r) => ({ p: r.p, item: r.after, removed: r.removed }));
    case 'chaos': return removals(data, item, move).flatMap((r) => addOutcomes(data, r.after, floorOf('chaos', move.tier), undefined, r.p, 'rare', r.removed));
    case 'fracture': {
      const spots: EmuRemoved[] = [];
      for (const side of ['prefix', 'suffix'] as const) sideOf(item, side).forEach((p) => { if (!isBoneMod(data, p)) spots.push({ ...p, side }); });
      // Which modifier a Fracturing Orb locks: each fracturable one equally likely. An ASSUMPTION — the game does not
      // print the chance — disclosed on the page (docs/copy-audit.md).
      return spots.map((s) => {
        const lock = (arr: readonly PlacedMod[]): PlacedMod[] => arr.map((p) => (p.modId === s.modId ? { ...p, fractured: true } : p));
        const after = s.side === 'prefix' ? { ...item, prefixes: lock(item.prefixes) } : { ...item, suffixes: lock(item.suffixes) };
        return { p: 1 / spots.length, item: after, fractured: s };
      });
    }
    case 'essence': {
      const mod = resolveMod(data, move.modId);
      const added: EmuAdded = { modId: mod.id, side: mod.type, tierName: mod.tiers[move.tierIndex]!.name };
      return [{ p: 1, item: placed(item, added, 'rare'), added }];
    }
    default: return [];
  }
}

/** One weighted pick from `xs` with `rng` (a number in [0, 1)). */
function pick<T extends { w: number }>(xs: readonly T[], rng: () => number): T | undefined {
  const total = xs.reduce((s, x) => s + x.w, 0);
  if (!(total > 0)) return undefined;
  let r = rng() * total;
  for (const x of xs) { r -= x.w; if (r < 0) return x; }
  return xs.filter((x) => x.w > 0).at(-1);
}

/** One draw of an add onto `item`, as the game rolls it: a mod by its weight, then its tier by weight. */
function rollAdd(data: PatchData, item: ItemState, floor: number, into: Rarity, only: AffixType | undefined, rng: () => number): { item: ItemState; added: EmuAdded } | undefined {
  const draws = addDraws(data, item, floor, into, only);
  // Mod first, then tier: the same chance per (mod, tier) as one pick over every tier, drawn the way the game reads.
  const byMod = new Map<string, { mod: Mod; w: number; tiers: { name: string; w: number }[] }>();
  for (const d of draws) {
    const m = byMod.get(d.mod.id) ?? { mod: d.mod, w: 0, tiers: [] };
    m.w += d.w;
    m.tiers.push({ name: d.tierName, w: d.w });
    byMod.set(d.mod.id, m);
  }
  const m = pick([...byMod.values()], rng);
  if (!m) return undefined;
  const t = pick(m.tiers, rng)!;
  const added: EmuAdded = { modId: m.mod.id, side: m.mod.type, tierName: t.name };
  return { item: placed(item, added, into), added };
}

/** One roll of `move`: an outcome picked at its chance with `rng` (a number in [0, 1)). Not for a Desecration (`rollOffers`). */
export function rollMove(data: PatchData, item: ItemState, move: EmuMove, rng: () => number): EmuOutcome | undefined {
  if (move.kind === 'desecrate') return undefined;
  if (move.kind === 'alchemy') {
    if (!moveCheck(data, item, move).ok) return undefined;
    // An Orb of Alchemy: a white or Magic item becomes Rare with ALCHEMY_MOD_COUNT mods, each drawn onto what the last left.
    let at: ItemState = { ...bare(item), rarity: 'rare' };
    const adds: EmuAdded[] = [];
    for (let k = 0; k < ALCHEMY_MOD_COUNT; k++) {
      const next = rollAdd(data, at, 0, 'rare', undefined, rng);
      if (!next) break;
      at = next.item;
      adds.push(next.added);
    }
    return adds.length === 0 ? undefined : { p: 1, item: at, added: adds[0]!, alsoAdded: adds.slice(1) };
  }
  if (isAdd(move) && move.double) {
    if (!moveCheck(data, item, move).ok) return undefined;
    // The Omen of Greater Exaltation: GREATER_EXALT_MOD_COUNT mods, each onto what the last left; a second with no
    // room left is simply not added (as the audit's emulator plays it).
    let at = item;
    const adds: EmuAdded[] = [];
    for (let k = 0; k < GREATER_EXALT_MOD_COUNT; k++) {
      const next = rollAdd(data, at, floorOf('exalt', move.tier), 'rare', omenSide(move.omen), rng);
      if (!next) break;
      at = next.item;
      adds.push(next.added);
    }
    return adds.length === 0 ? undefined : { p: 1, item: at, added: adds[0]!, alsoAdded: adds.slice(1) };
  }
  const outs = moveOutcomes(data, item, move);
  if (outs.length === 0) return undefined;
  let r = rng();
  for (const o of outs) {
    r -= o.p;
    if (r < 0) return o;
  }
  return outs[outs.length - 1];
}

/**
 * What an Exalted Orb under the Omen of Greater Exaltation can add, exactly: for each mod at each tier the chance it is
 * one of the two (they are drawn one after the other, the second onto what the first left, and never the same mod
 * twice), with its weight in the first draw; and the chance at least one of the two is `wanted`. The chances add up to
 * two, or to less where the first can leave nothing for the second.
 */
export function doubleExaltChances(data: PatchData, item: ItemState, move: Extract<EmuMove, { kind: NormalAddCurrency }>, wanted: (modId: string) => boolean = () => false): {
  readonly adds: readonly { readonly mod: Mod; readonly tierName: string; readonly w: number; readonly p: number }[]; readonly any: number;
} {
  const floor = floorOf('exalt', move.tier), only = omenSide(move.omen);
  const first = addDraws(data, item, floor, 'rare', only);
  const total = first.reduce((s, d) => s + d.w, 0);
  if (total <= 0) return { adds: [], any: 0 };
  const key = (d: { mod: Mod; tierName: string }): string => `${d.mod.id}\n${d.tierName}`;
  const p = new Map(first.map((d) => [key(d), d.w / total]));
  // What the second draw sees depends on the first's mod (its side and families), not on its tier.
  const byMod = new Map<string, { mod: Mod; tierName: string; w: number }>();
  for (const d of first) byMod.set(d.mod.id, { ...d, w: (byMod.get(d.mod.id)?.w ?? 0) + d.w });
  let any = 0;
  for (const m of byMod.values()) {
    const at = m.w / total;
    const second = addDraws(data, placed(item, { modId: m.mod.id, side: m.mod.type, tierName: m.tierName }, 'rare'), floor, 'rare', only);
    const sum = second.reduce((s, d) => s + d.w, 0);
    let hit = 0;
    for (const d of second) {
      p.set(key(d), (p.get(key(d)) ?? 0) + at * d.w / sum);
      if (wanted(d.mod.id)) hit += d.w / sum;
    }
    any += at * (wanted(m.mod.id) ? 1 : hit);
  }
  return { adds: first.map((d) => ({ ...d, p: p.get(key(d))! })), any };
}

// ── Desecration ──────────────────────────────────────────────────────────────────────────────────────────────────

/** A mod a Desecration can offer, whether it is a desecrated one, its weight among the ordinary ones, and the tiers it can come at. */
export interface BoneCandidate extends BoneCard {
  readonly mod: Mod;
  readonly tiers: readonly { readonly name: string; readonly w: number }[];
}

/** What a bone lands on: the item with room for its mod, how likely, and the mod it took off to make that room, if any. */
export interface BoneLanding { readonly p: number; readonly item: ItemState; readonly removed?: EmuRemoved }

/**
 * The items a bone can land on. With room it is the item itself. On a full item the bone first takes a random mod off
 * ("If modifiers are full then a random modifier is also removed", the game's Desecration text): full meaning every
 * slot, or with a Necromancy omen every slot on the omen's side, the mod then coming off that side (the maintainer,
 * 2026-12-26). Empty when nothing can come off.
 */
export function boneLandings(data: PatchData, item: ItemState, move: Extract<EmuMove, { kind: 'desecrate' }>): BoneLanding[] {
  const sides = move.side ? [move.side] : (['prefix', 'suffix'] as const);
  if (sides.some((s) => sideOf(item, s).length < capOf(item, 'rare', s))) return [{ p: 1, item }];
  return removals(data, item, { kind: 'annul', ...(move.side ? { omen: move.side === 'prefix' ? 'sinistral' : 'dextral' } : {}) })
    .map((r) => ({ p: r.p, item: r.after, removed: r.removed }));
}

/** One bone used: the item it lands on (`boneLandings`), what came off, and its offers. Undefined when it can't be used. */
export function rollBone(data: PatchData, item: ItemState, move: Extract<EmuMove, { kind: 'desecrate' }>, rng: () => number): (BoneLanding & { readonly offers: readonly EmuAdded[] }) | undefined {
  if (boneBlock(data, item, move)) return undefined;
  const lands = boneLandings(data, item, move);
  const at = lands.length === 1 ? lands[0]! : pick(lands.map((l) => ({ ...l, w: l.p })), rng)!;
  return { p: at.p, item: at.item, ...(at.removed ? { removed: at.removed } : {}), offers: rollOffers(data, at.item, move, rng) };
}

/** Why a bone can't be used on `item`, or undefined. */
function boneBlock(data: PatchData, item: ItemState, move: Extract<EmuMove, { kind: 'desecrate' }>): string | undefined {
  if (item.rarity !== 'rare') return 'Bones work on Rare items only.';
  if (item.base.category === TABLET_CATEGORY || desecrationBoneFor(item.base.category) === undefined) return 'No bone desecrates this kind of item.';
  if (move.grade === 'gnawed' && item.level > GNAWED_BONE_MAX_ITEM_LEVEL) return `A Gnawed bone works on items of level ${GNAWED_BONE_MAX_ITEM_LEVEL} or lower (this one is ${item.level}).`;
  if (move.boss && !bossOmenAllowed(item.base.category)) return 'Boss omens work on weapons and jewellery only.';
  if (held(item).some((p) => isBoneMod(data, p))) return 'The item already holds a desecrated modifier: one per item.';
  const lands = boneLandings(data, item, move);
  if (lands.length === 0) return `The item is full${move.side ? ` of ${move.side}es` : ''}, and nothing can come off to make room: fractured mods stay.`;
  const stuck = lands.find((l) => desecrationCandidates(data, l.item, move).length === 0);
  if (stuck) {
    const { boss } = move;
    return noDrawReason(data, stuck.item, {
      into: 'rare', only: move.side, floor: move.grade === 'ancient' && !boss ? ANCIENT_BONE_FLOOR : 0,
      ids: (side) => {
        const at = side === 'prefix' ? 'prefixes' as const : 'suffixes' as const;
        const des = item.base.pools.desecrated[at];
        return boss ? des.filter((id) => desecrationOmenForMod(resolveMod(data, id)) === boss) : [...item.base.pools.normal[at], ...des];
      },
      full: 'Nothing can be desecrated onto this item: its slots are full.',
      what: 'This bone', theirs: `The modifiers this ${boss ? 'omen' : 'bone'} offers`,
    });
  }
  return undefined;
}

/**
 * Every mod one of a Desecration's offers can be (`offerChances` says how often): the base's ordinary and desecrated
 * pools on the open sides (one side under a Necromancy omen), families on the item out, tiers at or under the item
 * level and at or over the bone's floor. A full item has none: ask for each item the bone can land on (`boneLandings`). Under a boss omen, that boss's desecrated mods only, at the best
 * tier the item level allows.
 */
export function desecrationCandidates(data: PatchData, item: ItemState, move: Extract<EmuMove, { kind: 'desecrate' }>): BoneCandidate[] {
  const floor = move.grade === 'ancient' ? ANCIENT_BONE_FLOOR : 0;
  const occupied = itemFamilies(data, item);
  const out: BoneCandidate[] = [];
  for (const side of ['prefix', 'suffix'] as const) {
    if (move.side && move.side !== side) continue;
    if (sideOf(item, side).length >= capOf(item, 'rare', side)) continue;
    const des = side === 'prefix' ? item.base.pools.desecrated.prefixes : item.base.pools.desecrated.suffixes;
    const normal = side === 'prefix' ? item.base.pools.normal.prefixes : item.base.pools.normal.suffixes;
    for (const id of move.boss ? des : [...normal, ...des]) {
      const mod = resolveMod(data, id);
      if (excluded(mod, occupied)) continue;
      if (move.boss) {
        if (mod.source !== 'desecrated' || desecrationOmenForMod(mod) !== move.boss) continue;
        const best = mod.tiers.filter((t) => t.ilvl <= item.level).at(-1);
        if (best) out.push({ mod, side, carved: true, w: 1, tiers: [{ name: best.name, w: 1 }] });
        continue;
      }
      const from = floorFor(mod, floor, item.level);
      const tiers = mod.tiers.filter((t) => t.ilvl >= from && t.ilvl <= item.level && t.weight > 0).map((t) => ({ name: t.name, w: t.weight }));
      const w = tiers.reduce((s, t) => s + t.w, 0);
      if (w > 0) out.push({ mod, side, carved: mod.source === 'desecrated', w, tiers });
    }
  }
  return out;
}

/** The chance each candidate is among a Desecration's offers (bone.ts). */
export function offerChances(cands: readonly BoneCandidate[]): Map<string, number> {
  const p = boneOffers(cands);
  return new Map(cands.map((c, i) => [c.mod.id, p[i]!]));
}

/** One Desecration's offers on an item with room (`rollBone` makes it on a full one): up to three different mods of one side, each at a tier drawn by weight. */
export function rollOffers(data: PatchData, item: ItemState, move: Extract<EmuMove, { kind: 'desecrate' }>, rng: () => number): EmuAdded[] {
  if (boneBlock(data, item, move)) return [];
  const cands = desecrationCandidates(data, item, move);
  return dealBone(cands, rng).map((i) => { const c = cands[i]!; return { modId: c.mod.id, side: c.side, tierName: pick(c.tiers, rng)!.name }; });
}

/** The item once the player keeps one offer: the mod placed, marked as the bone's. */
export function takeOffer(data: PatchData, item: ItemState, offer: EmuAdded): ItemState {
  return flagged(data, placed(item, offer, 'rare', { desecrated: true }));
}
