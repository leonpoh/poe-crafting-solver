import type { EngineMod, TargetInput } from '../lib/engineTypes.ts';
import { withTwins } from './essenceTwins.ts';

/** Which ways of splitting a craft the home page solves: one side first, then the other, or all at once. */
/** `runeLastPrefixes` / `runeLastSuffixes`: that side first, the suffix rune socketed last, three steps (runeLast.ts). `fracture`: a clean Rare with one wanted mod fractured first, then the other side, then the rest (fractureFirst.ts). */
export type Order = 'whole' | 'prefixes' | 'suffixes' | 'fracture' | 'runeLastPrefixes' | 'runeLastSuffixes';

/** One thing asked for, against the held item: a mod by its id, or a mod with other ways to it, or a group ("any 1 of"). */
export interface Place {
  /** One of its mods is on the item. */
  readonly on: boolean;
  /** Nothing of it is left to make. */
  readonly done: boolean;
}

/**
 * What one side asks for, place by place: `targets` as the solve asks them, each with its Essence's copy beside it (`withTwins`),
 * `held` the item's mods. Asked by its rolled mod's id alone, a belt with a crafted Cold Resistance had "its suffixes still to
 * make": part 1 was done before it began, and part 2 was priced and drawn from a belt with that Cold and nothing else, its other
 * suffixes gone (2026-12-30). So was a ring that already has one of "any 1 of Fire or Cold".
 */
export function placesOf(
  targets: readonly { readonly modId: string; readonly tierDisplay: number; readonly slot?: number; readonly need?: number; readonly copyOf?: string }[],
  asked: ReadonlySet<string>, held: readonly { readonly modId: string; readonly tierDisplay: number }[],
): Place[] {
  const slots = new Map<string, (typeof targets)[number][]>();
  for (const t of targets) { const k = t.slot === undefined ? t.modId : `slot ${t.slot}`; slots.set(k, [...(slots.get(k) ?? []), t]); }
  const good = (t: (typeof targets)[number]): boolean => held.some((h) => h.modId === t.modId && h.tierDisplay <= t.tierDisplay);
  return [...slots.values()].map((ts) => {
    // A mod asked for by its own id is on the item at any tier; an Essence's copy only where it is good enough to be that mod.
    const on = ts.some((t) => (asked.has(t.modId) ? held.some((h) => h.modId === t.modId) : good(t)));
    const lone = ts.filter((t) => asked.has(t.modId)).length <= 1;
    return { on, done: lone ? on : new Set(ts.filter(good).map((t) => t.copyOf ?? t.modId)).size >= (ts[0]!.need ?? 1) };
  });
}

/**
 * Whether these mods, all on one side, include one that only a regular Essence adds (`all`: every mod the base takes). The planner
 * refuses such a mod on a Rare (markovFromItem.ts), and part 2 starts from one, so this side has to be part 1. Read slot by slot, as
 * the planner reads it: "any 1 of" an Essence's mod and one that rolls is still made on a Rare.
 */
export function essenceFirst(targets: readonly TargetInput[], all: readonly EngineMod[]): boolean {
  const sourceOf = new Map(all.map((m) => [m.id, m.source]));
  const slots = new Map<string, TargetInput[]>();
  for (const t of withTwins(targets, all, { perfectOnly: true })) { const k = t.slot === undefined ? t.modId : `slot ${t.slot}`; slots.set(k, [...(slots.get(k) ?? []), t]); }
  return [...slots.values()].some((ts) => new Set(ts.filter((t) => sourceOf.get(t.modId) !== 'essence').map((t) => t.copyOf ?? t.modId)).size < (ts[0]!.need ?? 1));
}

/**
 * The orders to solve for these targets, from a white base (`held` undefined) or a held item (the mod ids
 * it carries). A split solves the first side while the other side "doesn't matter yet", then starts step 2
 * from an item with only the first side on it. So a split is offered only where that is true of the held
 * item: if it already carries a wanted mod on the OTHER side, step 1 would treat that mod as junk to roll
 * over and step 2 would rebuild it from nothing, pricing the player's own mod as lost. Those crafts are
 * solved all at once, where the held mods are kept and their loss is priced. A held item is always solved all
 * at once as well.
 */
export function ordersToTry(
  prefixIds: readonly (string | Place)[],
  suffixIds: readonly (string | Place)[],
  held: readonly string[] | undefined,
  split: 'auto' | 'prefixes' | 'suffixes',
  mustBeFirst?: 'prefixes' | 'suffixes',
): Order[] {
  if (prefixIds.length === 0 || suffixIds.length === 0) return ['whole'];
  const at = (x: string | Place): Place => (typeof x !== 'string' ? x : { on: held?.includes(x) === true, done: held?.includes(x) === true });
  const usable = (['prefixes', 'suffixes'] as const).filter((o) => {
    const first = o === 'prefixes' ? prefixIds : suffixIds;
    const other = o === 'prefixes' ? suffixIds : prefixIds;
    return !first.every((x) => at(x).done) && !other.some((x) => at(x).on);
  });
  if (usable.length === 0) return ['whole'];
  const asked = split !== 'auto' && mustBeFirst && usable.includes(mustBeFirst) ? mustBeFirst : split;
  const picked: Order[] = asked === 'auto' || !usable.includes(asked) ? [...usable] : [asked];
  // From a held item the whole craft is weighed too: it is the one plan that keeps every held mod AND can set the
  // item aside for a new base where that pays (solve.ts `orFresh`), so the cheapest plan shown is never dearer
  // than starting over. A split's step 1 can too, but its step 2 starts from an item nobody holds yet.
  // A white base keeps to the splits (the maintainer's call, 2026-11-21); its step 2 can start over instead
  // (restartStep.ts), weighed after the first plan is on screen.
  return held ? [...picked, 'whole'] : picked;
}
