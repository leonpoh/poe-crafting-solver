// A pasted item's fractured mods, among the mods the player wants.
//
// Nothing takes a fractured mod off, so every item made from that one has it. Left out of the wanted mods it is junk to the
// solver, and the plan can set the item aside for a new white base: a bow bought for its fractured Physical Damage was
// (2026-12-31), and nothing on the form said why. So pasting the item puts the mod in the list, and the form says so where
// it is missing (taken out again, or a craft saved without it).
import type { EngineMod } from '../lib/engineTypes.ts';
import type { PasteReading } from '../lib/pasteItem.ts';
import { twinOf, twinsOf, twinTier } from './essenceTwins.ts';

export interface LockedMod {
  readonly modId: string;
  readonly tierDisplay: number;
  /** Its line as the item prints it. */
  readonly line: string;
  /** The mods that ask for it: itself, and its copies from another source. */
  readonly same: readonly string[];
}

export interface LockAsk {
  /** Every mod the page lists for the item's base. */
  readonly mods: readonly EngineMod[];
  /** Whether one item can hold these (impossible.ts). */
  readonly possible: (targets: readonly { readonly modId: string; readonly tierDisplay: number }[]) => boolean;
}

/** The item's fractured mods the page can ask for, each as the form lists it: an Essence's as the rolled one it copies. */
export function lockedMods(reading: PasteReading | null | undefined, mods: readonly EngineMod[]): LockedMod[] {
  return (reading?.rows ?? []).flatMap((r) => {
    const mod = r.fractured && r.assumed ? mods.find((m) => m.id === r.assumed!.modId) : undefined;
    if (!mod) return [];
    const { tierDisplay } = r.assumed!;
    const twin = mod.source === 'essence' ? twinOf(mod, mods) : undefined;
    const tier = twin && twinTier(mod, tierDisplay, twin);
    const as = twin && tier !== undefined ? { modId: twin.id, tierDisplay: tier } : { modId: mod.id, tierDisplay };
    return [{ ...as, line: r.lines.join(', '), same: [mod.id, as.modId, ...twinsOf(mod, mods).map((m) => m.id)] }];
  });
}

/**
 * The wanted mods once this item is the one to start from. `added`: those the page put there for the item before it, which
 * go where this one has no such mod. A mod already asked for keeps the player's tier; one that can't be beside the others
 * is left out, and the form says so.
 */
export function wantLocked<T extends { readonly modId: string; readonly tierDisplay: number; readonly slot?: number | undefined }>(
  targets: readonly T[], added: readonly string[], reading: PasteReading | null | undefined, ask: LockAsk,
): { targets: (T | { modId: string; tierDisplay: number })[]; added: string[] } {
  const locks = lockedMods(reading, ask.mods);
  const gone = added.filter((id) => !locks.some((l) => l.modId === id));
  let out: readonly (T | { modId: string; tierDisplay: number })[] = targets.some((t) => t.slot === undefined && gone.includes(t.modId))
    ? targets.filter((t) => t.slot !== undefined || !gone.includes(t.modId)) : targets;
  const now = added.filter((id) => !gone.includes(id));
  for (const l of locks) {
    if (out.some((t) => l.same.includes(t.modId))) continue;
    const next = [{ modId: l.modId, tierDisplay: l.tierDisplay }, ...out];
    if (!ask.possible(next)) continue;
    out = next;
    now.push(l.modId);
  }
  return { targets: out as (T | { modId: string; tierDisplay: number })[], added: now };
}
