// Catalyst quality on rings and amulets: what each catalyst acts on, how high a base's quality goes, how
// much one catalyst adds at an item level, and how much the Omen of Catalysing Exaltation helps. Every
// number is in `data/quality/quality.json` with its source; this file only reads it. Two of them are
// ESTIMATES the app must label (`perUse` and `omen`): the game shows neither.

import file from '../../../data/quality/quality.json' with { type: 'json' };
import type { ItemBase, Mod } from './types.ts';

export interface Catalyst {
  /** Short id: `flesh`, `xophs`, … — also the price key's tail (`catalyst:<id>`). */
  readonly id: string;
  readonly name: string;
  /** The quality's type as the game prints it: "Life" in "Quality (Life Modifiers)". */
  readonly type: string;
  /** The modifier tag it enhances, and the one the omen favours. */
  readonly tag: string;
  /** poe.ninja's exchange id (type=Breach). */
  readonly ninja: string;
}

export const CATALYSTS: readonly Catalyst[] = file.catalysts.list;
export const CATALYST_BY_ID: ReadonlyMap<string, Catalyst> = new Map(CATALYSTS.map((c) => [c.id, c]));

/** The price key of one catalyst on the sheet. */
export const catalystPriceKey = (id: string): string => `catalyst:${id}`;
/** The omen's id on the sheet's `omens`. */
export const CATALYSING_OMEN: string = file.omen.id;
/** The Vaal Catalysing Infuser's price key. */
export const INFUSER_KEY = 'vaal_catalysing_infuser';
/** How much quality the infuser adds over the cap, at most. */
export const INFUSER_PLUS: number = file.maxQuality.infuser.plus;
export const INFUSER_NAME: string = file.maxQuality.infuser.name;

/** The quality catalysts raise a ring or amulet to, on a base with no cap of its own. */
export const DEFAULT_MAX_QUALITY: number = file.maxQuality.default;

const CATEGORIES: ReadonlySet<string> = new Set(file.categories.list);

/** Whether catalysts work on this base: rings and amulets. */
export const takesCatalysts = (base: Pick<ItemBase, 'category'>): boolean => CATEGORIES.has(base.category);

/** The catalysts whose type matches a modifier, by its tags. */
export const catalystsFor = (mod: Pick<Mod, 'tags'>): readonly Catalyst[] => CATALYSTS.filter((c) => mod.tags.includes(c.tag));

/**
 * The quality a base can be raised to with catalysts: 20%, or the Breach Rings' own cap (by the concrete
 * base name, which the picker's row does not carry), plus what a held "+X% to Maximum Quality" mod adds: 60% on a
 * Breach Ring that has it (`maxQuality.sumNote`).
 * A mod named twice (held, and listed again as wanted) counts once: an item holds a modifier once.
 */
export function maxQualityOf(baseName: string | undefined, modIds: readonly string[] = []): number {
  const bases: Readonly<Record<string, number>> = file.maxQuality.bases;
  const bonus: Readonly<Record<string, number>> = file.maxQuality.modBonus;
  let q = (baseName !== undefined ? bases[baseName] : undefined) ?? file.maxQuality.default;
  for (const id of new Set(modIds)) q += bonus[id] ?? 0;
  return q;
}

/** The +X% to Maximum Quality a mod grants (0 for any other). */
export const qualityBonusOf = (modId: string): number => (file.maxQuality.modBonus as Readonly<Record<string, number>>)[modId] ?? 0;

/** Quality one catalyst adds at this item level, before the random extra point: the formula's value. */
export function qualityPerUse(level: number): number {
  const p = file.perUse;
  return Math.max(p.min, Math.min(p.scale * Math.exp(-level / p.decay) - p.offset, p.max));
}

/**
 * Expected catalysts to take an item from `from`% to at least `to`% quality at this item level. Each use
 * adds the whole part of `qualityPerUse`, and one point more with the chance of its fraction; quality stops
 * at the cap, so the last use can overshoot. Exact over that model (a small recursion on whole points).
 */
export function catalystsToReach(level: number, from: number, to: number): number {
  if (from >= to) return 0;
  const f = qualityPerUse(level);
  const lo = Math.floor(f);
  const pHi = f - lo;
  const memo = new Map<number, number>();
  const need = (q: number): number => {
    if (q >= to) return 0;
    const hit = memo.get(q);
    if (hit !== undefined) return hit;
    const v = 1 + (1 - pHi) * need(q + lo) + (pHi > 0 ? pHi * need(q + lo + 1) : 0);
    memo.set(q, v);
    return v;
  };
  return need(Math.max(0, Math.floor(from)));
}

/**
 * How many times more likely the omen makes a modifier of the quality's type, at this much quality: a
 * straight line through the measured points (x5 at 20%, x7.5 at 40%), held at the last one above it.
 */
export function omenMultiplier(quality: number): number {
  const pts = file.omen.points as unknown as readonly (readonly [number, number])[];
  if (quality <= pts[0]![0]) return pts[0]![1];
  for (let i = 1; i < pts.length; i++) {
    const [q1, m1] = pts[i]!;
    const [q0, m0] = pts[i - 1]!;
    if (quality <= q1) return m0 + ((m1 - m0) * (quality - q0)) / (q1 - q0);
  }
  return pts[pts.length - 1]![1];
}

/**
 * The quality levels worth filling to before a catalysing Exalt: 20%, and the base's cap when it is higher, but never
 * past the last measured point of the omen: it uses all the quality up and helps no more above it (`omenMultiplier`).
 */
export function fillLevels(maxQuality: number): readonly number[] {
  const base = file.maxQuality.default;
  const top = Math.min(maxQuality, file.omen.points[file.omen.points.length - 1]![0]!);
  return top > base ? [base, top] : [top];
}

/** "Quality (Life Modifiers): +20%" → the catalyst and the amount. Undefined for any other line. */
export function readQualityLine(line: string): { readonly catalyst?: Catalyst; readonly quality: number } | undefined {
  const m = /^Quality(?:\s*\(([A-Za-z ]+?) Modifiers\))?:\s*\+?(\d+)%/.exec(line.trim());
  if (!m) return undefined;
  const type = m[1]?.trim().toLowerCase();
  // By the first four letters: the game's wording for some types ("Defence"? "Defences"?) is untraced, and the
  // four letters tell every type apart (Attack / Attribute included).
  const catalyst = type === undefined ? undefined : CATALYSTS.find((c) => c.type.toLowerCase().slice(0, 4) === type.slice(0, 4));
  return { ...(catalyst ? { catalyst } : {}), quality: Number(m[2]) };
}

/** What raises a weapon's or an armour's quality: a Whetstone, a Scrap or an Etcher, and the Vaal Infuser past its cap. */
export interface QualityCurrency {
  /** Also its price key on the sheet. */
  readonly id: string;
  readonly name: string;
  readonly infuser: { readonly name: string; readonly key: string };
}

const BY_CATEGORY: ReadonlyMap<string, QualityCurrency> = new Map(
  file.currencies.list.flatMap((c) => c.categories.map((k) => [k, { id: c.id, name: c.name, infuser: c.infuser }] as const)));

/** The currency that raises this base's quality, for one catalysts don't work on; undefined where nothing does (a belt). */
export const qualityCurrencyOf = (category: string): QualityCurrency | undefined => BY_CATEGORY.get(category);
