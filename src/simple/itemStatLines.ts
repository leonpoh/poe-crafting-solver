// The item box's top lines — Physical Damage, Critical Hit Chance, Attacks per Second, damage per second, Armour… —
// for a base and the modifiers on it, as the game prints them at the top of an item. The formula is the engine's
// (packages/engine/src/itemStats.ts, tested against items the game printed); this file reads the data for it
// (data/simple/item_stats.json, tools/simple/item_stats.mjs) and words the result.
//
// Every box of a craft is worked out at the same quality: the one the craft aims for (qualityPlan.ts), usually 20% (the
// most quality currency gives a normal item, and what trade sites compare weapons at), so the start and the finished item read side by side. Socketed runes are not counted. A modifier
// the plan aims for is a tier, not a roll: its numbers run from every mod at its lowest roll to every mod at its
// highest, and the box says so.
import statsData from '../../data/simple/item_stats.json';
import {
  itemStatsRange, movesStats, DAMAGE_TYPES,
  type BaseStats, type ItemStats, type StatRange, type StatSlots, type DamageType,
} from '../../packages/engine/src/itemStats.ts';
import type { PatchData } from '../../packages/engine/src/types.ts';

/** The quality a box is worked out at when the craft says none. */
export const STAT_QUALITY = 20;

interface Data {
  readonly bases: Readonly<Record<string, BaseStats>>;
  readonly mods: Readonly<Record<string, StatSlots | { readonly byTier: readonly StatSlots[] }>>;
}
const DATA = statsData as unknown as Data;

/** A base's own numbers by its in-game name, or undefined when the data has none (a ring, an ambiguous name). */
export const baseStatsOf = (name: string | undefined): BaseStats | undefined => (name ? DATA.bases[name] : undefined);

/** One modifier on the item: its tier as the planner counts it (1 = best), and its rolled values when known. */
export interface StatMod {
  readonly modId: string;
  readonly tierDisplay: number;
  readonly values?: readonly number[];
  /** A target that says "or better": the best tier it may land at (1), so the high end reads that tier's top roll. */
  readonly upTo?: number;
}

/**
 * A target "or better" as the box counts it: it may land at its own tier or any better one the ITEM LEVEL rolls, so
 * its numbers run up to the best such tier (`upTo`), never to Tier 1's top when Tier 1 needs a higher level. Without
 * the level the high end read Tier 1's roll on every item, one the base could never have.
 */
export function orBetter(data: PatchData, modId: string, tierDisplay: number, level: number): StatMod {
  const best = bestTierAt(data, modId, level);
  return { modId, tierDisplay, ...(best !== undefined && best < tierDisplay ? { upTo: best } : {}) };
}

/** The best tier (1 = best) of a modifier this item level rolls; undefined when it rolls none, or the data lacks it. */
export function bestTierAt(data: PatchData, modId: string, level: number): number | undefined {
  const tiers = data.mods.get(modId)?.tiers ?? [];
  for (let d = 1; d <= tiers.length; d++) if (tiers[tiers.length - d]!.ilvl <= level) return d;
  return undefined;
}

/** Where a modifier's values go on one of its tiers (index in the record's worst-first order), or undefined. */
function slotsOf(modId: string, index: number): StatSlots | undefined {
  const s = DATA.mods[modId];
  if (!s) return undefined;
  return 'byTier' in s ? s.byTier[index] : s;
}

/** A modifier as a range to compute: its known values, else its tier's rolls. Undefined when it moves no number. */
export function statRangeOf(data: PatchData, m: StatMod): StatRange | undefined {
  const mod = data.mods.get(m.modId);
  if (!mod) return undefined;
  const index = mod.tiers.length - m.tierDisplay;
  const tier = mod.tiers[index];
  const slots = slotsOf(m.modId, index);
  if (!tier || !slots || !movesStats(slots) || tier.ranges.length !== slots.length) return undefined;
  if (m.values && m.values.length === slots.length) return { slots, ranges: m.values.map((v): [number, number] => [v, v]) };
  // "Or better": low is this tier's bottom, high the best tier's top (same slots on both, or this tier alone).
  const bestIndex = m.upTo !== undefined ? mod.tiers.length - m.upTo : index;
  const best = mod.tiers[bestIndex];
  const top = best && JSON.stringify(slotsOf(m.modId, bestIndex)) === JSON.stringify(slots) && best.ranges.length === slots.length ? best : tier;
  const lo = (r: readonly number[]): number => Math.min(r[0]!, r[1]!);
  const hi = (r: readonly number[]): number => Math.max(r[0]!, r[1]!);
  return { slots, ranges: tier.ranges.map((r, i): [number, number] => [lo(r), Math.max(hi(r), hi(top.ranges[i]!))]) };
}

/** True when the modifier moves a number the box shows. */
export const modMovesStats = (data: PatchData, m: StatMod): boolean => statRangeOf(data, m) !== undefined;

/** The item's numbers, lowest and highest, at this quality; undefined when the base has none to show. */
export function statsFor(data: PatchData, baseName: string | undefined, mods: readonly StatMod[], quality = STAT_QUALITY): { low: ItemStats; high: ItemStats } | undefined {
  const base = baseStatsOf(baseName);
  if (!base) return undefined;
  const ranges = mods.flatMap((m) => statRangeOf(data, m) ?? []);
  return itemStatsRange(base, ranges, quality);
}

type T = (key: string, params?: Record<string, string | number>) => string;

const int = (n: number): string => Math.round(n).toLocaleString('en-US');
const dec = (n: number, places: number): string => n.toFixed(places);
/** "120" when both ends agree, else "120–135". */
const span = (lo: string, hi: string): string => (lo === hi ? lo : `${lo}–${hi}`);

const DAMAGE_KEY: Record<DamageType, string> = {
  phys: 'card.stat.physical', fire: 'card.stat.fire', cold: 'card.stat.cold', lightning: 'card.stat.lightning', chaos: 'card.stat.chaos',
};

/**
 * The lines, in the game's order: damage per type, Critical Hit Chance, Attacks per Second, then the damage per
 * second a trade listing shows; or the defences and block. A damage range reads "(53–58) to (111–120)": the lowest
 * and highest the minimum can be, then the maximum.
 */
export function statLines(s: { low: ItemStats; high: ItemStats }, t: T): string[] {
  const { low, high } = s;
  const out: string[] = [];
  for (const d of DAMAGE_TYPES) {
    const a = low.damage[d];
    const b = high.damage[d];
    if (!a || !b) continue;
    const value = a[0] === b[0] && a[1] === b[1]
      ? `${int(a[0])}–${int(a[1])}`
      : `(${span(int(a[0]), int(b[0]))}) ${t('card.stat.to')} (${span(int(a[1]), int(b[1]))})`;
    out.push(t(DAMAGE_KEY[d], { value }));
  }
  if (low.crit !== undefined && high.crit !== undefined) out.push(t('card.stat.crit', { value: span(dec(low.crit, 2), dec(high.crit, 2)) }));
  if (low.attacksPerSecond !== undefined && high.attacksPerSecond !== undefined) {
    out.push(t('card.stat.aps', { value: span(dec(low.attacksPerSecond, 2), dec(high.attacksPerSecond, 2)) }));
  }
  const dps = (key: string, a: number | undefined, b: number | undefined): void => {
    if (a === undefined || b === undefined || b <= 0) return;
    out.push(t(key, { value: span(dec(a, 1), dec(b, 1)) }));
  };
  const kinds = [low.physDps, low.eleDps, low.chaosDps].filter((x) => (x ?? 0) > 0).length;
  dps('card.stat.physDps', low.physDps, high.physDps);
  dps('card.stat.eleDps', low.eleDps, high.eleDps);
  dps('card.stat.chaosDps', low.chaosDps, high.chaosDps);
  if (kinds > 1) dps('card.stat.totalDps', low.totalDps, high.totalDps);
  const def = (key: string, a: number | undefined, b: number | undefined, suffix = ''): void => {
    if (a === undefined || b === undefined) return;
    out.push(t(key, { value: `${span(int(a), int(b))}${suffix}` }));
  };
  def('card.stat.block', low.block, high.block);
  def('card.stat.armour', low.armour, high.armour);
  def('card.stat.evasion', low.evasion, high.evasion);
  def('card.stat.es', low.es, high.es);
  def('card.stat.ward', low.ward, high.ward);
  return out;
}

/** True when any line is a range (a modifier's roll is not known). */
export const isRange = (s: { low: ItemStats; high: ItemStats }): boolean => JSON.stringify(s.low) !== JSON.stringify(s.high);

/** The numbers a pasted modifier line shows, in order ("Adds 32 to 59 Physical Damage" -> [32, 59]). */
export const numbersIn = (lines: readonly string[]): number[] =>
  [...lines.join('\n').matchAll(/[+-]?\d+(?:\.\d+)?/g)].map((m) => Math.abs(Number(m[0])));

/** An item box's numbers and the note on how they were worked out. `say`: the same in the language `t` speaks. */
export interface BoxStats { readonly lines: readonly string[]; readonly note: string; readonly say?: (t: T) => { readonly lines: readonly string[]; readonly note: string } }

/** An item box's `stats`: its lines and the note on how they were worked out; undefined when there is nothing to show
 *  (a ring, a belt, a base the data does not know). `leftOut`: wanted mods of an "any N of" group were not counted.
 *  A plan's item boxes are kept as they were when it was solved, so the box says them itself (`say`): after a change of
 *  language they stayed in the old one (2026-12-30). */
export function boxStats(data: PatchData, t: T, baseName: string | undefined, mods: readonly StatMod[], leftOut = false, quality = STAT_QUALITY): BoxStats | undefined {
  const s = statsFor(data, baseName, mods, quality);
  if (!s || statLines(s, t).length === 0) return undefined;
  const say = (at: T): { lines: string[]; note: string } => {
    const note = at(isRange(s) ? 'card.stat.noteRange' : 'card.stat.note', { quality });
    return { lines: statLines(s, at), note: leftOut ? `${note} ${at('card.stat.leftOut')}` : note };
  };
  return { ...say(t), say };
}
