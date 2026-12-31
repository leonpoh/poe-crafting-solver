import { sameSign } from './signWords.ts';
import type { Mod, Tier } from './types.ts';

/**
 * Which tier produced a roll — the one place that decides it.
 *
 * Two resolvers need this answer and must never disagree about it: `resolveMods` reads the printed
 * text a player pastes, and `statLookup` reads the structured stat values a profile API serves. They
 * differ entirely in how they find the MOD and not at all in how they pin the TIER, so the tier half
 * lives here rather than being written twice. Two copies of "did this roll come from this tier" is
 * exactly the shape of the D8 pricing bug: one mechanic, two implementations, quietly diverging.
 */

/**
 * Is a value inside a tier's range?
 *
 * A "reduced" mod stores its range NEGATIVE — `#% reduced Attribute Requirements` keeps `[-35,-35]` —
 * and the two readers meet it with opposite signs: pasted text prints the magnitude (`35`; the wording
 * carries the sign), while a profile API sends the signed stat value (`-35`). So a negative range is
 * judged by MAGNITUDE, which reads both, as `aboveEveryTier` below always did. This used to flip the
 * sign unconditionally — right for text, wrong for stats — so the gear reader could place none of the
 * 52 shipped "reduced" mods, while pasting the same item read them fine.
 *
 * A positive range compares raw, and so does the one shipped range that spans zero. A modifier that rolls both signs
 * is told apart by `sameSign` before its magnitude is read.
 */
export function within(range: readonly number[], v: number): boolean {
  const lo = Math.min(...range);
  const hi = Math.max(...range);
  if (hi <= 0 && lo < 0) {
    const magnitude = Math.abs(v);
    return magnitude >= -hi && magnitude <= -lo;
  }
  return v >= lo && v <= hi;
}

/**
 * Could this tier have produced these values?
 *
 * A tier is ruled OUT only by evidence. Where the counts disagree the roll says nothing about the
 * tier and the tier stays a candidate: `Loads an additional bolt` prints no number at all yet stores
 * a range per tier, so demanding a match would rule out every tier of it and claim the mod could not
 * exist — which is the opposite of what an unnumbered line means.
 */
export const fitsTier = (mod: Mod, t: Tier, values: readonly number[]): boolean =>
  t.ranges.length !== values.length || t.ranges.every((r, i) => sameSign(mod, i, r, values[i]!) && within(r, values[i]!));

/**
 * Which tiers of `mod` could have produced `values`.
 *
 * A single-tier mod returns that tier whatever the values say — there is nothing to choose between,
 * and 144 shipped mods (flat desecrated and perfect-essence lines) carry no ranges at all to check.
 * The consequence is worth knowing: a single-tier mod can never be reported Sanctified, because it
 * never fails to fit. That costs only the label, since there is one tier either way. A mod with ONE TIER LEFT at a low item level
 * is no such mod: its other tiers say what a bigger roll is (a level 24 ring's 24% Item Rarity, 2026-12-30).
 */
export function tiersFitting(mod: Mod, values: readonly number[], level: number | undefined): readonly Tier[] {
  const rollable = level === undefined ? mod.tiers : mod.tiers.filter((t) => t.ilvl <= level);
  if (mod.tiers.length <= 1) return rollable;
  return rollable.filter((t) => fitsTier(mod, t, values));
}

/**
 * The best tier an item of this level can roll (tiers run worst-first), or the best tier when the level is
 * unknown. Undefined when the level rolls none.
 */
function bestRollable(mod: Mod, level: number | undefined): Tier | undefined {
  return level === undefined ? mod.tiers.at(-1) : mod.tiers.filter((t) => t.ilvl <= level).at(-1);
}

/**
 * Is this roll above everything the mod can produce? Then it was Sanctified.
 *
 * "Everything" is what an item of `level` can roll, as `tiersFitting` and `sanctifiedTier` read it: until
 * 2026-12-03 this alone ignored the level, so a roll over the top of an item level 60 was read as a tier that
 * needs level 78, one the item can never hold.
 *
 * Sanctification raises a modifier's value past what any tier of it rolls (user ruling, 2026-09-09).
 * It is NOT modelled as a mechanic and nothing here tries to reproduce it — the only claim made is
 * about READING: a roll over the top is at least the best tier, so that is what it reports.
 *
 * Judged against the BEST tier rather than against "no tier fits", because those are different
 * claims: a roll can fit no tier by being too small, by being read as the wrong mod, or by two
 * printed lines having been grouped as one modifier they are not. Only "at or above the top, and
 * below none of it" is evidence of the mechanic — two of the nine over-range lines on a real
 * character were a misread, and labelling those Sanctified would have buried the bug.
 */
export function aboveEveryTier(mod: Mod, values: readonly number[], level?: number): boolean {
  const best = bestRollable(mod, level);
  if (!best || best.ranges.length !== values.length || values.length === 0) return false;
  let higher = false;
  for (const [i, range] of best.ranges.entries()) {
    // MAGNITUDES, which makes one comparison serve both directions. A "reduced" mod stores its range
    // negative and the game prints the magnitude, so "more than the mod can roll" is a bigger number
    // on screen either way; comparing raw would need the sign flip `within` does, and would then have
    // to flip the direction of the comparison as well, since more negative is BETTER there. A modifier
    // that rolls both signs (`signWords.ts`) is the exception: a roll of the other sign is not this tier's.
    if (!sameSign(mod, i, range, values[i]!)) return false;
    const lo = Math.min(...range.map(Math.abs));
    const hi = Math.max(...range.map(Math.abs));
    const v = Math.abs(values[i]!);
    if (v < lo) return false;
    if (v > hi) higher = true;
  }
  return higher;
}

/**
 * What Sanctification does to a roll (poe2db, Sanctified Items, read 2026-11-16): it "will multiply the values
 * of an items modifiers by a random value ranging from 78% to 122% for each modifier". So a sanctified roll
 * can sit above the best tier, below the worst, or between two tiers.
 */
export const SANCTIFY_LOW = 0.78;
export const SANCTIFY_HIGH = 1.22;

/**
 * The tier a roll that fits NO tier most likely came from, if Sanctification could explain it: among the
 * tiers whose range, stretched to 78–122%, holds every value, the one whose own range is nearest the roll
 * (the lower one on a tie, so a target never asks for more than the item shows). Undefined when no tier
 * can explain it — a misread, which must stay unread rather than be guessed into a tier.
 */
export function sanctifiedTier(mod: Mod, values: readonly number[], level?: number): Tier | undefined {
  const rollable = level === undefined ? mod.tiers : mod.tiers.filter((t) => t.ilvl <= level);
  let best: Tier | undefined;
  let bestGap = Infinity;
  for (const t of rollable) {
    if (t.ranges.length !== values.length || values.length === 0) continue;
    let gap = 0;
    let ok = true;
    for (const [i, range] of t.ranges.entries()) {
      // Magnitudes, as in `aboveEveryTier`: a "reduced" mod stores its range negative.
      if (!sameSign(mod, i, range, values[i]!)) { ok = false; break; }
      const lo = Math.min(...range.map(Math.abs));
      const hi = Math.max(...range.map(Math.abs));
      const v = Math.abs(values[i]!);
      if (v < lo * SANCTIFY_LOW - 1e-9 || v > hi * SANCTIFY_HIGH + 1e-9) { ok = false; break; }
      gap += v < lo ? lo - v : v > hi ? v - hi : 0;
    }
    // Tiers run worst-first, so a strict `<` keeps the lower tier on a tie.
    if (ok && gap < bestGap) { best = t; bestGap = gap; }
  }
  return best;
}

/**
 * Could this modifier have printed these numbers at any tier? Asked of a modifier of several lines before it may take
 * them all, since `tiersFitting` lets a one-tier modifier fit any roll: a Celestial Alloy's `+# to Accuracy Rating` /
 * `#% increased Critical Hit Chance` (327 to 427, 5 to 8) took a spear's own `+175` and `22%` (2026-12-30).
 * A number its text writes out ("+1 to Level of all Spell Skills") has to be that number, where the ranges are those of
 * its `#`s alone. Ranges that match neither count say nothing, so the answer is yes, as in `fitsTier`.
 */
export function couldPrint(mod: Mod, values: readonly number[], sanctified = false): boolean {
  const places = (mod.text ?? '').match(/[+-]?(?:#|\d+(?:\.\d+)?)/g) ?? [];
  if (places.length !== values.length) return true;
  const [low, high] = sanctified ? [SANCTIFY_LOW, SANCTIFY_HIGH] : [1, 1];
  // A scaled roll is printed rounded, so half a unit either side still holds it.
  const near = (range: readonly number[], v: number): boolean => {
    const size = range.map(Math.abs);
    const half = sanctified ? 0.5 : 0;
    return Math.abs(v) >= Math.min(...size) * low - half && Math.abs(v) <= Math.max(...size) * high + half;
  };
  const inRange = (range: readonly number[], v: number): boolean => (sanctified ? near(range, v) : within(range, v));
  const rolled = places.flatMap((x, i) => (x.endsWith('#') ? [i] : []));
  return mod.tiers.some((t) => {
    if (t.ranges.length === values.length) return t.ranges.every((r, i) => inRange(r, values[i]!));
    if (t.ranges.length !== rolled.length) return true;
    return rolled.every((at, k) => inRange(t.ranges[k]!, values[at]!))
      && places.every((x, i) => x.endsWith('#') || near([Number(x)], values[i]!));
  });
}

/** What a roll says about the tier: the candidates, and whether it sits above them all. */
export interface TierFit {
  /** Every tier the roll allows, in the data's order. A Sanctified roll yields the best tier alone. */
  readonly names: readonly string[];
  readonly sanctified: boolean;
  /**
   * Only tiers the item's level could not roll hold it. Real items below item level 72 carry such modifiers (a level 15
   * bow with 28% increased Attack Speed, a level 35 amulet with an Essence's defences; poe.ninja's gear, 2026-12-30), so the
   * line says what it is; but a reading the level allows is the better one where there is one.
   */
  readonly beyond?: true;
}

/** The whole tier question in one call, so a caller cannot get half of it right. */
export function tierFit(mod: Mod, values: readonly number[], level?: number): TierFit {
  const fitting = tiersFitting(mod, values, level).map((t) => t.name);
  if (fitting.length > 0) return { names: fitting, sanctified: false };
  const higher = level === undefined ? [] : tiersFitting(mod, values, undefined).map((t) => t.name);
  if (higher.length > 0) return { names: higher, sanctified: false, beyond: true };
  if (aboveEveryTier(mod, values, level)) return { names: [bestRollable(mod, level)!.name], sanctified: true };
  // Below the worst, or between two tiers: the tier Sanctification would have moved it from, if any.
  const moved = sanctifiedTier(mod, values, level);
  return moved ? { names: [moved.name], sanctified: true } : { names: [], sanctified: false };
}

/**
 * A tier's number as every picker in the app shows it: 1 is the BEST.
 *
 * The engine stores tiers ascending by ilvl, so `tiers[0]` is the worst and the last is the best —
 * the exact inverse of what a player reads. Two readers needed this conversion (a pasted item and a
 * fetched profile) and a second copy of an inversion is a coin-flip waiting to land wrong, so it
 * lives here beside the rest of the tier question.
 *
 * An unknown tier name yields the worst position rather than throwing: it means "any tier", which is
 * the safe reading for a target and the honest one for a held mod.
 */
export function tierDisplay(mod: Mod, tierName: string): number {
  const i = mod.tiers.findIndex((t) => t.name === tierName);
  return i < 0 ? mod.tiers.length : mod.tiers.length - i;
}
