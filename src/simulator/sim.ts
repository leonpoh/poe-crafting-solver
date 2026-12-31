// The crafting simulator's state and its arithmetic, apart from React so the tests can drive it: the orbs on the
// bench, what each costs (through the planners' own price keys, cost.ts), the odds the next click has (from the
// engine's dice, packages/engine/src/emulate.ts), one click rolled, and the item drawn as the site's item box.
import type { AffixType, CurrencyTier, ItemState, Mod, PatchData, PlacedMod } from '../../packages/engine/src/types.ts';
import {
  addDraws, bare, boneLandings, desecrationCandidates, doubleExaltChances, floorOf, moveCheck, moveOutcomes, offerChances, rollBone, rollMove, rollOffers, takeOffer,
  type EmuAdded, type EmuMove, type EmuOutcome,
} from '../../packages/engine/src/emulate.ts';
import { bossOmenAllowed, desecrationBoneFor, GNAWED_BONE_MAX_ITEM_LEVEL } from '../../packages/engine/src/probability.ts';
import { limitsOf, magicLimits } from '../../packages/engine/src/item.ts';
import { floorFor } from '../../packages/engine/src/pool.ts';
import { ANCIENT_BONE_FLOOR } from '../../packages/engine/src/probability.ts';
import { CURRENCY_FLOOR } from '../../packages/engine/src/types.ts';
import { itemWords } from '../../packages/engine/src/resolveMods.ts';
import { pricesForBase, stepCost, stepIsPriced, type Prices, type PricedStep } from '../../packages/optimizer/src/cost.ts';
import { gameTier, type GameTier } from '../lib/gameTier.ts';
import { fillValues, type CardItem, type CardLine } from '../simple/ItemCard.tsx';
import { baseArtUrl, currencyArtUrl } from '../simple/art.ts';
import essences from '../../data/patches/0.5.0/essences.json';

// ── The orbs ─────────────────────────────────────────────────────────────────────────────────────────────────────

export type OrbKind = 'transmute' | 'augment' | 'regal' | 'exalt' | 'chaos' | 'annul' | 'alchemy' | 'fracture';
export type Strength = CurrencyTier;

export interface OrbDef {
  readonly kind: OrbKind;
  /** The game's name at each strength it comes in (the base one always). */
  readonly names: Partial<Record<Strength, string>> & { readonly base: string };
  /** The tile's short name. */
  readonly short: string;
  /** What it does, in one line. */
  readonly effect: string;
  /** Its key on the keyboard, beside F (use), Q, E and R. */
}

export const ORBS: readonly OrbDef[] = [
  { kind: 'transmute', short: 'Transmute', names: { base: 'Orb of Transmutation', greater: 'Greater Orb of Transmutation', perfect: 'Perfect Orb of Transmutation' }, effect: 'Makes a white item Magic with one modifier.' },
  { kind: 'augment', short: 'Augment', names: { base: 'Orb of Augmentation', greater: 'Greater Orb of Augmentation', perfect: 'Perfect Orb of Augmentation' }, effect: 'Adds a modifier to a Magic item with one.' },
  { kind: 'regal', short: 'Regal', names: { base: 'Regal Orb', greater: 'Greater Regal Orb', perfect: 'Perfect Regal Orb' }, effect: 'Makes a Magic item Rare and adds a modifier.' },
  { kind: 'exalt', short: 'Exalt', names: { base: 'Exalted Orb', greater: 'Greater Exalted Orb', perfect: 'Perfect Exalted Orb' }, effect: 'Adds a modifier to a Rare item.' },
  { kind: 'chaos', short: 'Chaos', names: { base: 'Chaos Orb', greater: 'Greater Chaos Orb', perfect: 'Perfect Chaos Orb' }, effect: 'Removes a random modifier from a Rare item, then adds one.' },
  { kind: 'annul', short: 'Annul', names: { base: 'Orb of Annulment' }, effect: 'Removes a random modifier.' },
  { kind: 'alchemy', short: 'Alchemy', names: { base: 'Orb of Alchemy' }, effect: 'Makes a white or Magic item Rare with four new modifiers.' },
  { kind: 'fracture', short: 'Fracture', names: { base: 'Fracturing Orb' }, effect: 'Locks one random modifier of a Rare item with 4 or more, for good.' },
];

/** A strength's minimum modifier level cuts a modifier's weaker tiers, never the modifier (`floorFor`, pool.ts). */
const cuts = (s: 'greater' | 'perfect'): string =>
  `under modifier level ${CURRENCY_FLOOR.transmute[s]} (Transmute, Augment) or ${CURRENCY_FLOOR.exalt[s]} (Regal, Exalt, Chaos). A modifier with only lower tiers still rolls, at its best one.`;
/** What an Ancient bone does with its own minimum, in the bone list. */
export const ANCIENT_WORDS = `leaves out tiers under modifier level ${ANCIENT_BONE_FLOOR}`;
/** What each strength rolls, said in words for the tab's hint. */
export const STRENGTH_WORDS: Record<Strength, string> = {
  base: 'Regular orbs roll any tier the item level allows.',
  greater: `Greater orbs leave out tiers ${cuts('greater')}`,
  perfect: `Perfect orbs leave out tiers ${cuts('perfect')}`,
};

export type OmenId =
  | 'none' | 'sinistral' | 'dextral' | 'greater' | 'light' | 'whittling'
  | 'boss:blackblooded' | 'boss:liege' | 'boss:sovereign' | 'echoes';

export interface OmenChoice {
  readonly id: OmenId; readonly name: string; readonly priceId: string;
  /** What it does, in the omen list. */
  readonly hint: string;
  /** What the click does with it, in the place of the currency's own line. */
  readonly effect: string;
}
/** The omens a click can carry, by what it uses, with their game names and price ids. */
export function omenChoices(sel: Selected, category: string): OmenChoice[] {
  switch (sel.kind) {
    case 'exalt': return [
      { id: 'sinistral', name: 'Omen of Sinistral Exaltation', priceId: 'OmenofSinistralExaltation', hint: 'adds a prefix', effect: 'Adds a prefix to a Rare item.' },
      { id: 'dextral', name: 'Omen of Dextral Exaltation', priceId: 'OmenofDextralExaltation', hint: 'adds a suffix', effect: 'Adds a suffix to a Rare item.' },
      { id: 'greater', name: 'Omen of Greater Exaltation', priceId: 'OmenofGreaterExaltation', hint: 'adds two modifiers', effect: 'Adds two modifiers to a Rare item.' },
    ];
    case 'annul': return [
      { id: 'sinistral', name: 'Omen of Sinistral Annulment', priceId: 'OmenofSinistralAnnulment', hint: 'removes a prefix', effect: 'Removes a random prefix.' },
      { id: 'dextral', name: 'Omen of Dextral Annulment', priceId: 'OmenofDextralAnnulment', hint: 'removes a suffix', effect: 'Removes a random suffix.' },
      { id: 'light', name: 'Omen of Light', priceId: 'OmenofLight', hint: 'removes the desecrated modifier', effect: 'Removes the desecrated modifier.' },
    ];
    case 'chaos': return [
      { id: 'whittling', name: 'Omen of Whittling', priceId: 'OmenofWhittling', hint: 'removes the lowest-level modifier', effect: 'Removes the lowest-level modifier from a Rare item, then adds one.' },
      { id: 'sinistral', name: 'Omen of Sinistral Erasure', priceId: 'OmenofSinistralErasure', hint: 'removes a prefix', effect: 'Removes a random prefix from a Rare item, then adds a modifier.' },
      { id: 'dextral', name: 'Omen of Dextral Erasure', priceId: 'OmenofDextralErasure', hint: 'removes a suffix', effect: 'Removes a random suffix from a Rare item, then adds a modifier.' },
    ];
    case 'perfect-essence': return [
      { id: 'sinistral', name: 'Omen of Sinistral Crystallisation', priceId: 'OmenofSinistralCrystallisation', hint: 'removes a prefix', effect: 'Removes a random prefix from a Rare item and adds its own modifier for sure.' },
      { id: 'dextral', name: 'Omen of Dextral Crystallisation', priceId: 'OmenofDextralCrystallisation', hint: 'removes a suffix', effect: 'Removes a random suffix from a Rare item and adds its own modifier for sure.' },
    ];
    case 'bone': return [
      { id: 'sinistral', name: 'Omen of Sinistral Necromancy', priceId: 'OmenofSinistralNecromancy', hint: 'offers prefixes', effect: 'Desecrates a Rare item: shows 3 prefixes, you keep one.' },
      { id: 'dextral', name: 'Omen of Dextral Necromancy', priceId: 'OmenofDextralNecromancy', hint: 'offers suffixes', effect: 'Desecrates a Rare item: shows 3 suffixes, you keep one.' },
      ...(bossOmenAllowed(category) ? [
        { id: 'boss:blackblooded' as const, name: 'Omen of the Blackblooded', priceId: 'OmenoftheBlackblooded', hint: 'offers Kurgal’s modifiers', effect: 'Desecrates a Rare item: shows 3 of Kurgal’s modifiers, you keep one.' },
        { id: 'boss:liege' as const, name: 'Omen of the Liege', priceId: 'OmenoftheLiege', hint: 'offers Amanamu’s modifiers', effect: 'Desecrates a Rare item: shows 3 of Amanamu’s modifiers, you keep one.' },
        { id: 'boss:sovereign' as const, name: 'Omen of the Sovereign', priceId: 'OmenoftheSovereign', hint: 'offers Ulaman’s modifiers', effect: 'Desecrates a Rare item: shows 3 of Ulaman’s modifiers, you keep one.' },
      ] : []),
      { id: 'echoes', name: 'Omen of Abyssal Echoes', priceId: 'OmenofAbyssalEchoes', hint: 'lets you reroll the three offers once', effect: 'Desecrates a Rare item: shows 3 modifiers, you can reroll them once, then keep one.' },
    ];
    default: return [];
  }
}

// ── Essences and bones ───────────────────────────────────────────────────────────────────────────────────────────

export type EssenceLevel = 'lesser' | 'normal' | 'greater' | 'perfect';
export interface EssenceChoice {
  readonly key: string;
  readonly name: string;
  /** The attribute it gives, where the base takes the same essence for more than one (Essence of the Infinite). */
  readonly attribute?: string;
  readonly level: EssenceLevel;
  readonly modId: string;
  /** The mod's tier it forces: a regular essence's level IS a tier of its mod. */
  readonly tierIndex: number;
}

const LEVEL_KEY: Record<string, EssenceLevel> = { LESSER: 'lesser', NORMAL: 'normal', GREATER: 'greater', PERFECT: 'perfect' };
const LEVEL_WORD: Record<EssenceLevel, string> = { lesser: 'Lesser ', normal: '', greater: 'Greater ', perfect: 'Perfect ' };

/** A currency that has one form and its own name: an Alloy, or an essence no Lesser or Greater form exists of (1.0.1). */
const OWN_NAME = /Alloy$|^Bloodbound Essence$|^Essence of /;

/** The game's name for an essence at a level ("Greater Essence of the Body"); an Alloy is its own name. */
export function essenceName(essence: string, level: EssenceLevel): string {
  return OWN_NAME.test(essence) ? essence : `${LEVEL_WORD[level]}Essence of ${essence}`;
}

/**
 * Every essence that works on this base: its mod in the base's essence pool, at each level the data lists. Essence of
 * the Abyss is left out: its Perfect form places the Mark of the Abyssal Lord, which a bone then replaces, a pair of
 * moves the simulator does not play.
 */
export function essenceChoices(data: PatchData, item: ItemState): EssenceChoice[] {
  const pool = new Set([...item.base.pools.essence.prefixes, ...item.base.pools.essence.suffixes]);
  const out: EssenceChoice[] = [];
  for (const e of essences.essences) {
    if (e.name === 'the Abyss') continue;
    for (const [lvl, ids] of Object.entries(e.tiers as Record<string, string[]>)) {
      const level = LEVEL_KEY[lvl];
      if (!level) continue;
      if (OWN_NAME.test(e.name) && level !== 'perfect') continue;
      for (const id of ids) {
        if (!pool.has(id)) continue;
        const mod = data.mods.get(id);
        if (!mod) continue;
        const wantSource = level === 'perfect' ? 'perfect_essence' : 'essence';
        if (mod.source !== wantSource) continue;
        const tierIndex = level === 'perfect' ? 0 : mod.tiers.findIndex((t) => t.name.toLowerCase().startsWith(level === 'normal' ? 'essence' : level));
        if (tierIndex < 0) continue;
        out.push({ key: `${level}:${id}`, name: essenceName(e.name, level), level, modId: id, tierIndex });
      }
    }
  }
  const twice = (e: EssenceChoice): boolean => out.filter((x) => x.name === e.name).length > 1;
  return out.map((e) => {
    const attribute = twice(e) ? /(Strength|Dexterity|Intelligence)$/.exec(data.mods.get(e.modId)!.family)?.[1] : undefined;
    return attribute ? { ...e, attribute } : e;
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** What an essence adds, with its range, whether or not it can be used now: its side and its words. */
export function essenceAdds(data: PatchData, e: EssenceChoice): { readonly side: AffixType; readonly words: string } {
  const mod = data.mods.get(e.modId)!;
  return { side: mod.type, words: modWords(mod, mod.tiers[e.tierIndex]!.name).join(', ') };
}

export type BoneGrade = 'preserved' | 'ancient' | 'gnawed';
const BONE_WORD: Record<string, string> = { jawbone: 'Jawbone', rib: 'Rib', collarbone: 'Collarbone', cranium: 'Cranium' };

/** The bones this base takes, by grade, with their game names; none for a base no bone desecrates. */
export function boneChoices(item: ItemState): { grade: BoneGrade; name: string }[] {
  const bone = desecrationBoneFor(item.base.category);
  if (!bone) return [];
  const word = BONE_WORD[bone]!;
  // No Gnawed or Ancient Cranium exists (poe2db).
  const grades: BoneGrade[] = bone === 'cranium' ? ['preserved'] : ['preserved', 'ancient', 'gnawed'];
  return grades.map((grade) => ({ grade, name: `${grade[0]!.toUpperCase()}${grade.slice(1)} ${word}` }));
}

// ── What the player has picked ───────────────────────────────────────────────────────────────────────────────────

export type Selected =
  | { readonly kind: OrbKind }
  | { readonly kind: 'essence' | 'perfect-essence'; readonly essence: EssenceChoice }
  | { readonly kind: 'bone'; readonly grade: BoneGrade; readonly name: string };

const STRENGTHS_OF = new Set<OrbKind>(['transmute', 'augment', 'regal', 'exalt', 'chaos']);
export const hasStrengths = (k: string): boolean => STRENGTHS_OF.has(k as OrbKind);

/** The engine's move for a pick, its strength and omen. */
export function moveOf(sel: Selected, strength: Strength, omen: OmenId): EmuMove {
  const tier = hasStrengths(sel.kind) ? strength : 'base';
  const side = omen === 'sinistral' || omen === 'dextral' ? omen : undefined;
  switch (sel.kind) {
    case 'transmute': case 'augment': case 'regal':
      return { kind: sel.kind, tier };
    case 'exalt':
      return { kind: 'exalt', tier, ...(side ? { omen: side } : {}), ...(omen === 'greater' ? { double: true } : {}) };
    case 'chaos':
      return { kind: 'chaos', tier, ...(side ? { omen: side } : omen === 'whittling' ? { omen: 'whittling' } : {}) };
    case 'annul':
      return { kind: 'annul', ...(side ? { omen: side } : omen === 'light' ? { omen: 'light' } : {}) };
    case 'alchemy': return { kind: 'alchemy' };
    case 'fracture': return { kind: 'fracture' };
    case 'essence': return { kind: 'essence', modId: sel.essence.modId, tierIndex: sel.essence.tierIndex };
    case 'perfect-essence': return { kind: 'perfect-essence', modId: sel.essence.modId, ...(side ? { omen: side } : {}) };
    case 'bone': return {
      kind: 'desecrate', grade: sel.grade,
      ...(side ? { side: side === 'sinistral' ? 'prefix' as const : 'suffix' as const } : {}),
      ...(omen.startsWith('boss:') ? { boss: omen.slice(5) as 'blackblooded' | 'liege' | 'sovereign' } : {}),
    };
  }
}

/** The game's name of what a click spends (not its omen). */
export function currencyName(sel: Selected, strength: Strength): string {
  if (sel.kind === 'essence' || sel.kind === 'perfect-essence') return sel.essence.name;
  if (sel.kind === 'bone') return sel.name;
  const def = ORBS.find((o) => o.kind === sel.kind)!;
  return (hasStrengths(sel.kind) ? def.names[strength] : undefined) ?? def.names.base;
}

export const currencyArt = (name: string): string | undefined => currencyArtUrl(name);

// ── Prices ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The click as the planners price it: the same keys, so the simulator and the solver charge one price. */
export function pricedStepOf(sel: Selected, strength: Strength, omen: OmenId): PricedStep {
  const tier = hasStrengths(sel.kind) ? strength : 'base';
  const side = omen === 'sinistral' ? 'prefix' as const : omen === 'dextral' ? 'suffix' as const : undefined;
  switch (sel.kind) {
    case 'exalt': return omen === 'greater'
      ? { currency: 'greater-exalt', tier }
      : { currency: 'exalt', tier, ...(side ? { constrainTo: side } : {}) };
    case 'chaos': return { currency: 'chaos', tier, ...(omen === 'whittling' || omen === 'sinistral' || omen === 'dextral' ? { omen } : {}) };
    case 'annul': return { currency: 'annul', ...(omen === 'light' || omen === 'sinistral' || omen === 'dextral' ? { omen } : {}) };
    case 'fracture': return { currency: 'fracturing' };
    case 'essence': return { currency: 'essence', add: sel.essence.modId, essenceLevel: sel.essence.level };
    case 'perfect-essence': return { currency: 'perfect-essence', add: sel.essence.modId, ...(omen === 'sinistral' || omen === 'dextral' ? { omen } : {}) };
    case 'bone': return {
      currency: 'desecrate',
      ...(sel.grade === 'ancient' ? { ancient: true } : sel.grade === 'gnawed' ? { gnawed: true } : {}),
      ...(side ? { constrainTo: side } : {}),
      ...(omen.startsWith('boss:') ? { boss: omen.slice(5) as 'blackblooded' | 'liege' | 'sovereign' } : {}),
    };
    default: return { currency: sel.kind, tier };
  }
}

/** The sheet as it applies to this base and item level (`pricesForBase`: its bones, Forgemarks, Gnawed's level cap). */
export const pricesFor = (prices: Prices, item: ItemState): Prices => pricesForBase(prices, item.base, item.level);

/** What one click costs, in exalts; undefined when the sheet has no price for it or its omen (never "0 ex"). */
export function clickPrice(prices: Prices, sel: Selected, strength: Strength, omen: OmenId): number | undefined {
  const step = pricedStepOf(sel, strength, omen);
  return stepIsPriced(prices, step) ? stepCost(prices, step) : undefined;
}

/** The Omen of Abyssal Echoes' price: charged only when the offers are rerolled (`ECHOES_OMEN`, cost.ts). */
export const echoesPrice = (prices: Prices): number | undefined => prices.omens.OmenofAbyssalEchoes;

// ── The item ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** The item on the bench: the engine's item, the base's name, and the numbers each modifier rolled. */
export interface SimItem {
  readonly state: ItemState;
  readonly baseName: string;
  /** Rolled numbers by mod id, one per "#" in its text. */
  readonly rolls: Readonly<Record<string, readonly number[]>>;
}

export const whiteSim = (base: ItemState['base'], baseName: string, level: number): SimItem =>
  ({ state: { base, level, rarity: 'normal', prefixes: [], suffixes: [] }, baseName, rolls: {} });

const tierOf = (mod: Mod, tierName: string) => mod.tiers.find((t) => t.name === tierName);
/** A tier's number as the game shows it, 1 = best. */
export const tierNumber = (mod: Mod, tierName: string): number => mod.tiers.length - mod.tiers.findIndex((t) => t.name === tierName);

/** A range's ends as magnitudes, low to high (a "reduced" mod stores negative numbers: `rollLabel`'s rule). */
const ends = (r: readonly number[]): [number, number] => {
  const a = Math.abs(r[0] ?? 0), b = Math.abs(r[1] ?? r[0] ?? 0);
  return a <= b ? [a, b] : [b, a];
};
const decimals = (x: number): number => (Number.isInteger(x) ? 0 : (String(x).split('.')[1]?.length ?? 0));

/**
 * One number per range, each anywhere in its range with every value as likely. An ASSUMPTION the page says out loud:
 * the game does not print how a number inside its tier's range is drawn.
 */
export function rollNumbers(ranges: readonly (readonly number[])[], rng: () => number): number[] {
  return ranges.map((r) => {
    const [lo, hi] = ends(r);
    const dp = Math.max(decimals(lo), decimals(hi));
    const step = 10 ** -dp;
    const n = Math.round((hi - lo) / step);
    return Number((lo + Math.floor(rng() * (n + 1)) * step).toFixed(dp));
  });
}

/**
 * The item after a move, with numbers rolled for each mod it gained and dropped for each it lost. `added` names the
 * mods the move itself added: those roll new numbers even where the item held the same mod at the same tier before (a
 * Chaos Orb that removes a mod and rolls it back), since the old numbers went with the mod the orb removed.
 */
export function withRolls(data: PatchData, before: SimItem, after: ItemState, rng: () => number, added: readonly (EmuAdded | undefined)[] = []): SimItem {
  const rolls: Record<string, readonly number[]> = {};
  const fresh = new Set(added.flatMap((a) => (a ? [a.modId] : [])));
  for (const p of [...after.prefixes, ...after.suffixes]) {
    const was = !fresh.has(p.modId) && [...before.state.prefixes, ...before.state.suffixes].find((q) => q.modId === p.modId && q.tierName === p.tierName);
    const kept = was ? before.rolls[p.modId] : undefined;
    const t = tierOf(data.mods.get(p.modId)!, p.tierName);
    rolls[p.modId] = kept ?? rollNumbers(t?.ranges ?? [], rng);
  }
  return { ...before, state: after, rolls };
}

/** A mod's line(s) with its rolled numbers, or with its tier's ranges when `rolled` is absent. */
export function modWords(mod: Mod, tierName: string, rolled?: readonly number[]): string[] {
  const t = tierOf(mod, tierName);
  const values = rolled ? rolled.map(String) : (t?.ranges ?? []).map((r) => { const [lo, hi] = ends(r); return lo === hi ? `${lo}` : `${lo}–${hi}`; });
  return fillValues(itemWords(mod), values);
}

/** The ranges of a tier, "(30–39)", for the grey note beside a rolled line. */
export function rangeWords(mod: Mod, tierName: string): string {
  const t = tierOf(mod, tierName);
  return (t?.ranges ?? []).map((r) => { const [lo, hi] = ends(r); return lo === hi ? `${lo}` : `${lo}–${hi}`; }).join(', ');
}

/** The item as the site's item box draws it. */
export function cardOf(data: PatchData, sim: SimItem): CardItem {
  const s = sim.state;
  const line = (p: PlacedMod, side: AffixType): CardLine => {
    const mod = data.mods.get(p.modId)!;
    const desecrated = p.desecrated === true || mod.source === 'desecrated';
    const range = rangeWords(mod, p.tierName);
    return {
      lines: modWords(mod, p.tierName, sim.rolls[p.modId]),
      side,
      ...(desecrated ? { desecrated: true } : { tier: gameTier(data, p.modId, tierNumber(mod, p.tierName)) }),
      ...(p.fractured ? { fractured: true } : {}),
      ...(range ? { note: `(${range})` } : {}),
    };
  };
  const lim = limitsOf(s.base);
  const most = s.rarity === 'magic' ? magicLimits(lim) : lim;
  const room = s.rarity === 'normal' ? undefined : [most.prefixes, most.suffixes];
  const art = baseArtUrl(sim.baseName);
  return {
    rarity: s.rarity,
    base: sim.baseName,
    lines: [...s.prefixes.map((p) => line(p, 'prefix')), ...s.suffixes.map((p) => line(p, 'suffix'))],
    ...(art ? { art } : {}),
    ...(room ? { slots: { prefixes: s.prefixes.length, maxPrefixes: room[0]!, suffixes: s.suffixes.length, maxSuffixes: room[1]! } } : {}),
  };
}

// ── The odds of the next click ───────────────────────────────────────────────────────────────────────────────────

/** `number`: the tier as the item shows it (`gameTier`), so an essence's level is not read as the mod's best tier. */
export interface OddsTier { readonly name: string; readonly number: GameTier; readonly range: string; readonly ilvl: number; readonly p: number }
export interface OddsRow {
  readonly modId: string;
  readonly side: AffixType;
  /** The mod's words, with its ranges across the tiers it can come at. */
  readonly text: string;
  readonly p: number;
  /** The weight the row draws on (summed over its tiers), when the move is a weighted draw. */
  readonly weight?: number;
  readonly tiers: readonly OddsTier[];
  readonly desecrated?: boolean;
  /** Its weight is assumed, not published (a jewel's, a desecrated mod's, a tier the sheet has no weight for). */
  readonly estimate?: boolean;
}

export interface Odds {
  /** What the rows mean: what this click adds, removes, locks, or offers. */
  readonly what: 'adds' | 'removes' | 'fractures' | 'offers' | 'each';
  readonly rows: readonly OddsRow[];
  /** The chance this click leaves a starred mod on the item it did not have (undefined with no stars). */
  readonly starChance?: number;
  /** For a click that only takes off or locks: the chance it does so to a starred mod (`starChance` is then absent). */
  readonly starHit?: number;
  /** Whether the chances rest on assumed weights: every row's, or only some (marked `estimate`). */
  readonly estimate?: 'all' | 'some';
  /** True when `starChance` is from rolling the click many times, not exact. */
  readonly approx?: boolean;
  /** A line under the head, when the rows need one. */
  readonly note?: string;
  /** Mods only the item level keeps this click from adding: their first level. */
  readonly locked: readonly { readonly modId: string; readonly text: string; readonly level: number; readonly side: AffixType }[];
}

/** A mod's words with each number's span over the tiers it can come at: "+(30–189) to maximum Mana". */
function spanWords(mod: Mod, tierNames: readonly string[]): string {
  const tiers = tierNames.map((n) => tierOf(mod, n)).filter((t) => t !== undefined);
  const count = Math.max(0, ...tiers.map((t) => t.ranges.length));
  const values = Array.from({ length: count }, (_, i) => {
    const spans = tiers.map((t) => t.ranges[i]).filter((r) => r !== undefined).map(ends);
    if (spans.length === 0) return '#';
    const lo = Math.min(...spans.map((x) => x[0])), hi = Math.max(...spans.map((x) => x[1]));
    return lo === hi ? `${lo}` : `${lo}–${hi}`;
  });
  return fillValues(itemWords(mod), values).join(', ');
}

/** The rows of an add-type outcome list (or a removal list), one per mod, tiers under it. */
function rowsOf(data: PatchData, outs: readonly EmuOutcome[], by: 'added' | 'removed' | 'fractured', weights?: Map<string, number>): OddsRow[] {
  const rows = new Map<string, { modId: string; side: AffixType; p: number; tiers: Map<string, number> }>();
  for (const o of outs) {
    const x = o[by];
    if (!x) continue;
    const r = rows.get(x.modId) ?? { modId: x.modId, side: x.side, p: 0, tiers: new Map() };
    r.p += o.p;
    r.tiers.set(x.tierName, (r.tiers.get(x.tierName) ?? 0) + o.p);
    rows.set(x.modId, r);
  }
  return [...rows.values()].map((r) => {
    const mod = data.mods.get(r.modId)!;
    const tiers = [...r.tiers.entries()].map(([name, p]) => ({ name, number: gameTier(data, r.modId, tierNumber(mod, name)), range: rangeWords(mod, name), ilvl: tierOf(mod, name)?.ilvl ?? 0, p }))
      .sort((a, b) => tierNumber(mod, a.name) - tierNumber(mod, b.name));
    const w = weights?.get(r.modId);
    return { modId: r.modId, side: r.side, text: spanWords(mod, [...r.tiers.keys()]), p: r.p, tiers, ...(w !== undefined ? { weight: w } : {}), ...(mod.source === 'desecrated' ? { desecrated: true } : {}) };
  }).sort((a, b) => b.p - a.p);
}

/** Weighted single-draw rows (an Alchemy draw, a Greater Exaltation draw, a bone's offers). */
function drawRows(data: PatchData, draws: readonly { mod: Mod; tierName: string; w: number }[]): OddsRow[] {
  const sum = draws.reduce((s, d) => s + d.w, 0);
  const outs: EmuOutcome[] = draws.map((d) => ({ p: d.w / sum, item: undefined as unknown as ItemState, added: { modId: d.mod.id, side: d.mod.type, tierName: d.tierName } }));
  const weights = new Map<string, number>();
  for (const d of draws) weights.set(d.mod.id, (weights.get(d.mod.id) ?? 0) + d.w);
  return rowsOf(data, outs, 'added', weights);
}

/** `odds`' rows marked where the weight they draw on is assumed: the planner's own test (`assumedTargets`, `assumedWeights`), and a bone's mods. */
function withEstimates(data: PatchData, item: ItemState, odds: Odds): Odds {
  const rows = odds.rows.map((r): OddsRow => {
    const mod = data.mods.get(r.modId)!;
    const assumed = item.base.assumedWeights === true || mod.source === 'desecrated'
      || r.tiers.some((t) => { const from = tierOf(mod, t.name)?.weightSource; return from !== undefined && from !== 'craftofexile'; });
    return assumed ? { ...r, estimate: true } : r;
  });
  const n = rows.filter((r) => r.estimate).length;
  return n === 0 ? odds : { ...odds, rows, estimate: n === rows.length ? 'all' : 'some' };
}

/** The highest level an item can have: what an orb could add there is what the item level alone can hold back. */
const TOP_ITEM_LEVEL = 100;

/**
 * Mods whose every tier is over the item level, out of `reach`: what the same click adds on
 * this item at the top level. The rest of the base's pool stays off the list: the omen's other side, a full side and a
 * family the item already holds are not opened by any item level.
 */
function lockedMods(data: PatchData, item: ItemState, floor: number, reach: ReadonlySet<string>): Odds['locked'] {
  const out: { modId: string; text: string; level: number; side: AffixType }[] = [];
  for (const id of reach) {
    const mod = data.mods.get(id);
    if (!mod) continue;
    // An orb the item's level refuses adds nothing at all; any other one adds every mod with a tier this level reaches (`floorFor`).
    if (floor <= item.level && mod.tiers.some((t) => t.weight > 0 && t.ilvl <= item.level)) continue;
    const from = floorFor(mod, floor, TOP_ITEM_LEVEL);
    const fit = mod.tiers.filter((t) => t.weight > 0 && t.ilvl >= from);
    if (fit.length === 0) continue;
    out.push({ modId: id, text: spanWords(mod, fit.map((t) => t.name)), level: Math.min(...fit.map((t) => t.ilvl)), side: mod.type });
  }
  return out.sort((a, b) => a.level - b.level);
}

const STAR_SAMPLES = 2000;

/** A fixed-seed generator for the starred-mod estimate, so the number does not flicker between draws of the page. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

const holds = (item: ItemState, ids: ReadonlySet<string>): Set<string> =>
  new Set([...item.prefixes, ...item.suffixes].map((p) => p.modId).filter((id) => ids.has(id)));

/** Everything the odds panel shows for `move` on `item`. */
export function oddsOf(data: PatchData, item: ItemState, move: EmuMove, starred: ReadonlySet<string>): Odds {
  const had = holds(item, starred);
  const gains = (after: ItemState): boolean => [...holds(after, starred)].some((id) => !had.has(id));
  const star = (outs: readonly EmuOutcome[]): number | undefined =>
    starred.size === 0 ? undefined : outs.filter((o) => gains(o.item)).reduce((s, o) => s + o.p, 0);
  if (!moveCheck(data, item, move).ok) return { what: 'adds', rows: [], locked: [] };
  const top: ItemState = { ...item, level: TOP_ITEM_LEVEL };
  if ('double' in move && move.double) {
    const { adds, any } = doubleExaltChances(data, item, move, (id) => starred.has(id) && !had.has(id));
    const weights = new Map<string, number>();
    for (const d of adds) weights.set(d.mod.id, (weights.get(d.mod.id) ?? 0) + d.w);
    const outs: EmuOutcome[] = adds.map((d) => ({ p: d.p, item, added: { modId: d.mod.id, side: d.mod.type, tierName: d.tierName } }));
    const one = adds.reduce((s, d) => s + d.p, 0) < 1 + 1e-9;
    return withEstimates(data, item, {
      what: 'adds', rows: rowsOf(data, outs, 'added', weights),
      locked: lockedMods(data, item, floorOf('exalt', move.tier), new Set(doubleExaltChances(data, top, move).adds.map((d) => d.mod.id))),
      note: one ? 'Only one more modifier fits, so the omen adds one here.' : 'The omen adds 2 modifiers: these are the chances each is one of the two.',
      ...(starred.size > 0 ? { starChance: any } : {}),
    });
  }
  if (move.kind === 'alchemy') {
    const draws = addDraws(data, { ...bare(item), rarity: 'rare' }, 0, 'rare');
    const reach = new Set(addDraws(data, { ...bare(top), rarity: 'rare' }, 0, 'rare').map((d) => d.mod.id));
    let starChance: number | undefined;
    if (starred.size > 0) {
      const rng = seeded(97);
      let hits = 0;
      for (let i = 0; i < STAR_SAMPLES; i++) { const o = rollMove(data, item, move, rng); if (o && gains(o.item)) hits += 1; }
      starChance = hits / STAR_SAMPLES;
    }
    return withEstimates(data, item, {
      what: 'each', rows: drawRows(data, draws), locked: lockedMods(data, item, 0, reach), approx: true,
      note: 'Alchemy rolls 4 modifiers, one after another: these are the chances for the first.',
      ...(starChance !== undefined ? { starChance } : {}),
    });
  }
  if (move.kind === 'desecrate') {
    // On a full item the bone takes a random mod off first: each item that can leave has its own offers, at its own chance.
    const lands = boneLandings(data, item, move).map((l) => ({ ...l, cands: desecrationCandidates(data, l.item, move) }));
    const outs: EmuOutcome[] = lands.flatMap(({ p: at, item: left, cands }) => {
      const chance = offerChances(cands);
      return cands.flatMap((c) => {
        const p = at * (chance.get(c.mod.id) ?? 0);
        const sum = c.tiers.reduce((s, t) => s + t.w, 0);
        return c.tiers.map((t) => ({ p: (p * t.w) / sum, item: left, added: { modId: c.mod.id, side: c.side, tierName: t.name } }));
      });
    });
    const weights = new Map(lands.flatMap((l) => l.cands.map((c) => [c.mod.id, c.w] as const)));
    let starChance: number | undefined;
    if (starred.size > 0) starChance = lands.reduce((sum, { p: at, cands }) => {
      // P(at least one starred mod among the three offers), exact: one minus the chance that every draw misses them.
      const W = cands.reduce((s, c) => s + c.w, 0);
      const out = cands.filter((c) => !starred.has(c.mod.id) || had.has(c.mod.id));
      const wOut = out.reduce((s, c) => s + c.w, 0);
      if (cands.length <= 3) return sum + (out.length === cands.length ? 0 : at);
      let none = 0;
      for (const a of out) for (const b of out) {
        if (a === b) continue;
        const left = W - a.w - b.w;
        none += (a.w / W) * (b.w / (W - a.w)) * (left > 0 ? (wOut - a.w - b.w) / left : 0);
      }
      return sum + at * (1 - none);
    }, 0);
    const comesOff = lands.some((l) => l.removed) ? `${move.side ? `The ${move.side}es are` : 'The item is'} full, so the bone takes a random ${move.side ?? 'modifier'} off first. ` : '';
    return withEstimates(data, item, {
      what: 'offers', rows: rowsOf(data, outs, 'added', weights), locked: [],
      note: `${comesOff}${move.boss ? 'The bone shows 3 different modifiers of that boss (each as likely) and you keep one.' : 'The bone shows 3 different modifiers and you keep one: the chance each is among the three.'}`,
      ...(starChance !== undefined ? { starChance } : {}),
    });
  }
  const outs = moveOutcomes(data, item, move);
  const floor = move.kind === 'chaos' ? floorOf('chaos', move.tier)
    : move.kind === 'transmute' || move.kind === 'augment' || move.kind === 'regal' || move.kind === 'exalt' ? floorOf(move.kind, move.tier) : 0;
  const hit = (by: 'removed' | 'fractured'): { starHit?: number } =>
    starred.size === 0 ? {} : { starHit: outs.filter((o) => o[by] && starred.has(o[by].modId)).reduce((s, o) => s + o.p, 0) };
  if (move.kind === 'annul') return { what: 'removes', rows: rowsOf(data, outs, 'removed'), locked: [], ...hit('removed') };
  if (move.kind === 'fracture') {
    return {
      what: 'fractures', rows: rowsOf(data, outs, 'fractured'), locked: [],
      note: 'Each modifier it can lock is taken as equally likely: the game does not show the chance.',
      ...hit('fractured'),
    };
  }
  const weights = new Map<string, number>();
  if (move.kind !== 'essence' && move.kind !== 'perfect-essence') {
    const into = move.kind === 'transmute' || move.kind === 'augment' ? 'magic' : 'rare';
    for (const d of addDraws(data, item, floor, into)) weights.set(d.mod.id, (weights.get(d.mod.id) ?? 0) + d.w);
  }
  const sc = star(outs);
  const odds: Odds = {
    what: move.kind === 'perfect-essence' ? 'removes' : 'adds',
    rows: rowsOf(data, outs, move.kind === 'perfect-essence' ? 'removed' : 'added', move.kind === 'chaos' ? undefined : weights),
    locked: move.kind === 'essence' || move.kind === 'perfect-essence' ? []
      : lockedMods(data, item, floor, new Set(moveOutcomes(data, top, move).flatMap((o) => (o.added ? [o.added.modId] : [])))),
    ...(move.kind === 'chaos' ? { note: 'Chaos removes one modifier, then adds one: these are the chances of what it adds.' } : {}),
    ...(move.kind === 'perfect-essence' ? { note: 'The essence adds its modifier for sure and removes one at random: these are the chances of what it removes.' } : {}),
    ...(sc !== undefined ? { starChance: sc } : {}),
  };
  // An essence's own mod is certain, and what a Perfect one removes is not drawn by weight.
  return move.kind === 'essence' || move.kind === 'perfect-essence' ? odds : withEstimates(data, item, odds);
}

// ── One click ────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ClickResult {
  readonly item: SimItem;
  /** What happened, in a few words ("added +38 to maximum Life"). */
  readonly said: string;
}

const firstLine = (data: PatchData, sim: SimItem, a: EmuAdded): string =>
  modWords(data.mods.get(a.modId)!, a.tierName, sim.rolls[a.modId]).join(', ');

/** Roll one click (not a bone: `offersFor` and `keepOffer`). */
export function click(data: PatchData, sim: SimItem, move: EmuMove, rng: () => number): ClickResult | undefined {
  const o = rollMove(data, sim.state, move, rng);
  if (!o) return undefined;
  const next = withRolls(data, sim, o.item, rng, [o.added, ...(o.alsoAdded ?? [])]);
  const parts: string[] = [];
  if (o.removed) parts.push(`removed ${modWords(data.mods.get(o.removed.modId)!, o.removed.tierName, sim.rolls[o.removed.modId]).join(', ')}`);
  if (o.fractured) parts.push(`fractured ${modWords(data.mods.get(o.fractured.modId)!, o.fractured.tierName, sim.rolls[o.fractured.modId]).join(', ')}`);
  for (const a of [o.added, ...(o.alsoAdded ?? [])]) if (a) parts.push(`added ${firstLine(data, next, a)}`);
  return { item: next, said: parts.join('; ') || 'nothing changed' };
}

/** One bone used: what it took off a full item (its words), the item that leaves, and its three offers. */
export function boneFor(data: PatchData, sim: SimItem, move: Extract<EmuMove, { kind: 'desecrate' }>, rng: () => number): { readonly left: SimItem; readonly lost?: string; readonly list: readonly EmuAdded[] } | undefined {
  const r = rollBone(data, sim.state, move, rng);
  if (!r || r.offers.length === 0) return undefined;
  if (!r.removed) return { left: sim, list: r.offers };
  const lost = modWords(data.mods.get(r.removed.modId)!, r.removed.tierName, sim.rolls[r.removed.modId]).join(', ');
  return { left: withRolls(data, sim, r.item, rng, []), lost, list: r.offers };
}

/** The bone's offers drawn again (Omen of Abyssal Echoes), on the item it left (`boneFor`). */
export const offersFor = (data: PatchData, sim: SimItem, move: Extract<EmuMove, { kind: 'desecrate' }>, rng: () => number): EmuAdded[] =>
  rollOffers(data, sim.state, move, rng);

/** The item once an offer is kept. `lost`: what the bone took off a full item first. */
export function keepOffer(data: PatchData, sim: SimItem, offer: EmuAdded, rng: () => number, lost?: string): ClickResult {
  const next = withRolls(data, sim, takeOffer(data, sim.state, offer), rng, [offer]);
  return { item: next, said: `${lost ? `removed ${lost}; ` : ''}kept ${firstLine(data, next, offer)} (desecrated)` };
}

/** The words of an offer before it is kept: the tier's ranges. */
export const offerWords = (data: PatchData, a: EmuAdded): string => modWords(data.mods.get(a.modId)!, a.tierName).join(', ');

// ── The item, copied for the planner ─────────────────────────────────────────────────────────────────────────────

/**
 * The item as the game's advanced copy (Ctrl+Alt+C) prints it, so the planner's paste box reads it back mod for mod:
 * the header names each modifier's side, tier name and number (parseItem.ts).
 */
export function itemText(data: PatchData, sim: SimItem): string {
  const s = sim.state;
  const rarity = s.rarity === 'normal' ? 'Normal' : s.rarity === 'magic' ? 'Magic' : 'Rare';
  const head = ['Item Class: ' + s.base.category.replace(/_/g, ' '), `Rarity: ${rarity}`, ...(s.rarity === 'rare' ? ['Simulated Item'] : []), sim.baseName];
  const mods = [...s.prefixes.map((p) => [p, 'Prefix'] as const), ...s.suffixes.map((p) => [p, 'Suffix'] as const)].map(([p, side]) => {
    const mod = data.mods.get(p.modId)!;
    const flags = `${p.fractured ? 'Fractured ' : ''}${p.desecrated || mod.source === 'desecrated' ? 'Desecrated ' : ''}${p.crafted ? 'Crafted ' : ''}`;
    return [`{ ${flags}${side} Modifier "${p.tierName}" (Tier: ${tierNumber(mod, p.tierName)}) }`, ...modWords(mod, p.tierName, sim.rolls[p.modId])].join('\n');
  });
  return [head.join('\n'), `Item Level: ${s.level}`, ...(mods.length ? [mods.join('\n')] : [])].join('\n--------\n');
}

/** A starred mod as a planner target: its tier on the item if it is there, else any tier the item level allows. */
export function targetOf(data: PatchData, sim: SimItem, modId: string): { modId: string; tierDisplay: number } {
  const mod = data.mods.get(modId)!;
  const on = [...sim.state.prefixes, ...sim.state.suffixes].find((p) => p.modId === modId);
  if (on) return { modId, tierDisplay: tierNumber(mod, on.tierName) };
  const fits = mod.tiers.map((t, i) => ({ t, n: mod.tiers.length - i })).filter((x) => x.t.ilvl <= sim.state.level);
  return { modId, tierDisplay: Math.max(...fits.map((x) => x.n), 1) };
}

/** Whether a Gnawed bone may touch an item of this level (its own note says so on the picker). */
export const gnawedFits = (level: number): boolean => level <= GNAWED_BONE_MAX_ITEM_LEVEL;
