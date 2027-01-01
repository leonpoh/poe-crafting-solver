// Catalyst quality raises the numbers a ring, amulet or jewel PRINTS: +98 to maximum Life on a ring with 20% Life
// quality reads "+117". A tier is a range of rolls, so the quality comes off before the roll is matched to one. Read as
// printed, 32 of the 68 raised life, mana and resistance lines on real rings and amulets took a wrong tier, most of them
// one too good (poe.ninja's gear, which serves both the printed line and the roll, read 2026-12-18).

import { tierFit, type TierFit } from './tierFit.ts';
import { CATALYST_BY_ID, CATALYSTS } from './quality.ts';
import type { Mod } from './types.ts';

/** The catalyst quality an item prints: whose modifiers it raises (`Catalyst.id`), and by how many percent. */
export interface RaisedBy {
  readonly catalyst: string;
  readonly quality: number;
  /**
   * What an Alloy's "28% increased Explicit Resistance Modifier magnitudes" adds to the item's resistances. Three real belts
   * and rings hold it (poe.ninja, 2026-12-30), and each prints every resistance raised by it, the fraction dropped: 42 at 28% reads +53%.
   */
  readonly resistances?: number;
  /**
   * What a jewel's "54% increased Effect of Prefixes" (or "of Suffixes", Potent Liquid Ferocity) adds to that side's
   * modifiers: 18 prints 27 and a desecrated prefix's 9 prints 13, the fraction dropped (a listed Emerald, 2027-01-01).
   */
  readonly sides?: Readonly<Partial<Record<'prefix' | 'suffix', number>>>;
}

const CATALYST_TAGS: ReadonlySet<string> = new Set(CATALYSTS.map((c) => c.tag));

/**
 * Whether that quality raises this modifier: by its tags where they say. Our record of a desecrated or crafted modifier
 * often lacks the game's type tags (`+#% to Fire and Chaos Resistances` carries only `amanamu_mod`), so for one of those
 * with no type at all the answer is unknown.
 */
function raises(mod: Mod, by: RaisedBy): boolean | undefined {
  const tag = CATALYST_BY_ID.get(by.catalyst)?.tag;
  if (tag === undefined || by.quality <= 0) return false;
  if (mod.tags.includes(tag)) return true;
  return mod.source === 'normal' || mod.tags.some((t) => CATALYST_TAGS.has(t)) ? false : undefined;
}

/**
 * The roll behind a printed number. The game drops the fraction (36 at 20% prints 43, 98 prints 117), so a whole
 * number has at most one whole roll behind it, and some have none: 119 is no roll raised by 20%. Undefined there.
 */
function rollBehind(printed: number, quality: number, whole: boolean): number | undefined {
  const f = 100 + quality;
  const v = Math.abs(printed);
  if (!whole || !Number.isInteger(v)) return Math.sign(printed) * Math.round((v * 10000) / f) / 100;
  const roll = Math.ceil((v * 100) / f);
  return Math.floor((roll * f) / 100) === v ? Math.sign(printed) * roll : undefined;
}

/** The rolls behind a modifier's printed numbers, or undefined when one of them can't have been raised. */
function rollsBehind(mod: Mod, printed: readonly number[], quality: number): readonly number[] | undefined {
  const out: number[] = [];
  for (const [i, v] of printed.entries()) {
    const roll = rollBehind(v, quality, mod.tiers.every((t) => (t.ranges[i] ?? []).every(Number.isInteger)));
    if (roll === undefined) return undefined;
    out.push(roll);
  }
  return out;
}

/** What the item adds to this modifier apart from a catalyst's quality, in percent. */
const magnitudeOn = (mod: Mod, by: RaisedBy): number =>
  (by.resistances !== undefined && /\bResistances?$/.test(mod.text ?? '') ? by.resistances : 0) + (by.sides?.[mod.type] ?? 0);

/** What `range` of a modifier prints as under that quality, for a line two modifiers share: each is raised, then they are added. */
export const raisedRange = (mod: Mod, range: readonly number[], by: RaisedBy | undefined): readonly number[] => {
  const percent = by === undefined ? 0 : (raises(mod, by) === true ? by.quality : 0) + magnitudeOn(mod, by);
  return percent === 0 ? range : range.map((v) => Math.floor((v * (100 + percent)) / 100));
};

const fits = (f: TierFit): boolean => f.names.length > 0 && !f.sanctified && !f.beyond;

/**
 * The tiers a printed line allows on an item with catalyst quality, and the values they were read from. The rolls behind
 * the numbers decide where the quality raises the modifier; the printed numbers do where they can't have been raised, or
 * where only they fit a tier (a list that gives the plain rolls). Where our data can't say whether it is raised, both
 * readings' tiers stay possible.
 */
export function raisedFit(
  mod: Mod, printed: readonly number[], level: number | undefined, by: RaisedBy | undefined,
): { readonly fit: TierFit; readonly values: readonly number[] } {
  const plain = { fit: tierFit(mod, printed, level), values: printed };
  const magnitude = by ? magnitudeOn(mod, by) : 0;
  // A modifier an Alloy or a jewel's own effect line raises is raised for sure, whatever a catalyst does to it.
  const known = magnitude > 0 ? true : by ? raises(mod, by) : false;
  if (by === undefined || known === false) return plain;
  const rolls = rollsBehind(mod, printed, (raises(mod, by) === false ? 0 : by.quality) + magnitude);
  if (!rolls) return plain;
  const raised = { fit: tierFit(mod, rolls, level), values: rolls };
  // Every modifier of that side is raised, and a jewel's have one tier: the number as printed is no second way to read it.
  if (by.sides?.[mod.type] !== undefined) return raised;
  if (!fits(raised.fit)) return known && raised.fit.beyond && !fits(plain.fit) ? raised : plain;
  if (known || !fits(plain.fit)) return raised;
  const names = mod.tiers.map((t) => t.name).filter((n) => raised.fit.names.includes(n) || plain.fit.names.includes(n));
  return { fit: { ...plain.fit, names }, values: printed };
}
