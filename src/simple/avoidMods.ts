// Crafting by the mods a player does NOT want ("Anything except mods I don't want", section 2 of the planner).
//
// The player names the mods the item must have, then crosses mods out of the list of everything else the base can roll,
// with the lowest tier that is still okay. What is left is asked for as one group per side, "any N of these mods, each at its
// tier or better", N being the slots that side still has open (slots.ts), each target marked `okay`. The solve then counts
// the okay mods instead of keeping track of each (src/lib/okayMods.ts): seconds, at a cost that is an estimate.
//
// Two things follow from that, both said on the page:
//   - Every open slot on a side with something crossed out has to be filled with an okay mod.
//   - A side with NOTHING crossed out, every mod okay at any tier, is the page's "Anything is fine": its slots are free
//     (`spare`), rather than a group of every mod there is, which would say that each of them has to be filled.
//
// Desecrated mods come from a bone only, and few players mean them when they cross nothing out there, so on a side with something crossed out they start as not wanted, and the player ticks the ones they'd keep.
import type { PatchData } from '../../packages/engine/src/types.ts';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import { isRollable, type EngineMod } from '../lib/engineTypes.ts';
import { PREFS_PREFIX } from '../lib/currencyPrefs.ts';
import { readStored, writeStored } from './share.ts';
import { NEW_AVOID, readAvoid, type AvoidList } from './avoidList.ts';

export { NEW_AVOID, type AvoidList } from './avoidList.ts';

export type Side = 'prefix' | 'suffix';

export interface AvoidRow {
  readonly mod: EngineMod;
  readonly side: Side;
  readonly desecrated: boolean;
  readonly okay: boolean;
  /** The item level can't roll it at the tier set: not okay, whatever the player ticked. */
  readonly gated: boolean;
  /** The lowest tier that is okay, within the mod's own tiers (its last tier: any). */
  readonly tier: number;
}

export interface AvoidView {
  readonly rows: readonly AvoidRow[];
  /** A side with nothing crossed out and every tier okay: its open slots can hold anything. */
  readonly free: Readonly<Record<Side, boolean>>;
}

const tierOf = (list: AvoidList, m: EngineMod): number => {
  const asked = list.own[m.id] ?? list.tier;
  return asked < 1 ? m.tiers.length : Math.min(asked, m.tiers.length);
};

/**
 * The list as the page draws it: every mod a random roll or a Desecration can put on this base, but for those that
 * can't join the mods it must have (one mod per family, and a must-have holds its own).
 * `reachable`: whether the item level rolls the mod at this tier or better.
 */
export function avoidView(
  data: PatchData, list: AvoidList, mods: readonly EngineMod[], must: readonly { readonly modId: string }[],
  reachable: (m: EngineMod, tier: number) => boolean,
): AvoidView {
  const held = new Set(must.flatMap((t) => { const m = data.mods.get(t.modId); return m ? familiesOf(m) : []; }));
  const wanted = new Set(must.map((t) => t.modId));
  const no = new Set(list.no), also = new Set(list.also);
  const listed = mods.filter((m) => (isRollable(m.source) || (m.source === 'desecrated' && m.bone !== 'altered')) && !wanted.has(m.id)
    && !(data.mods.has(m.id) && familiesOf(data.mods.get(m.id)!).some((f) => held.has(f))) && reachable(m, m.tiers.length));
  const free = (side: Side): boolean => listed.every((m) => m.type !== side
    || (!no.has(m.id) && (m.source === 'desecrated' || tierOf(list, m) >= m.tiers.length)));
  const sides = { prefix: free('prefix'), suffix: free('suffix') };
  return {
    free: sides,
    rows: listed.map((mod) => {
      const desecrated = mod.source === 'desecrated';
      const tier = tierOf(list, mod);
      const gated = !reachable(mod, tier);
      const okay = !no.has(mod.id) && (!desecrated || sides[mod.type] || also.has(mod.id)) && !gated;
      return { mod, side: mod.type, desecrated, okay, gated, tier };
    }),
  };
}

/** The list with one mod crossed out, or put back. */
export function flipMod(list: AvoidList, row: AvoidRow): AvoidList {
  const id = row.mod.id;
  const no = list.no.filter((x) => x !== id), also = list.also.filter((x) => x !== id);
  if (row.okay) return { ...list, no: [...no, id], also };
  // At the tier set, this item level can't roll it, so it would stay unwanted: it comes back at any tier.
  const own = row.gated ? { ...list.own, [id]: row.mod.tiers.length } : list.own;
  return { ...list, no, also: row.desecrated ? [...also, id] : also, own };
}

/** The list with every mod of `rows` crossed out, or every one okay. */
export function setAll(list: AvoidList, rows: readonly AvoidRow[], okay: boolean): AvoidList {
  const ids = new Set(rows.map((r) => r.mod.id));
  const no = list.no.filter((x) => !ids.has(x)), also = list.also.filter((x) => !ids.has(x));
  return okay ? { ...list, no, also: [...also, ...rows.filter((r) => r.desecrated).map((r) => r.mod.id)] } : { ...list, no: [...no, ...ids], also };
}

/** How many of a side's okay mods the item could hold at once: one per family, and one desecrated mod in all. */
export function roomFor(data: PatchData, view: AvoidView, side: Side): number {
  const familyKey = (r: AvoidRow): string => { const m = data.mods.get(r.mod.id); return m ? [...familiesOf(m)].sort().join('+') || r.mod.id : r.mod.id; };
  const okay = view.rows.filter((r) => r.side === side && r.okay);
  const rolled = new Set(okay.filter((r) => !r.desecrated).map(familyKey));
  return rolled.size + (okay.some((r) => r.desecrated && !rolled.has(familyKey(r))) ? 1 : 0);
}

export interface OkayTarget { readonly modId: string; readonly tierDisplay: number; readonly slot: number; readonly need: number; readonly okay: true }

/** The okay mods as the solver's targets: per side with a slot open and something crossed out, "any N of these". */
export function okayTargets(view: AvoidView, open: Readonly<Record<Side, number>>, firstSlot: number): OkayTarget[] {
  return (['prefix', 'suffix'] as const).flatMap((side, i) => (open[side] <= 0 || view.free[side] ? []
    : view.rows.filter((r) => r.side === side && r.okay)
      .map((r) => ({ modId: r.mod.id, tierDisplay: r.tier, slot: firstSlot + i, need: open[side], okay: true as const }))));
}

// ── What this device remembers: one list per kind of item, so a player crosses mods out once ─────────────────────────

const KEPT_KEY = `${PREFS_PREFIX}simple.avoid.v1`;
const MAX_KEPT = 60;

function keptAll(): Record<string, unknown> {
  try {
    const x: unknown = JSON.parse(readStored(KEPT_KEY) ?? '{}');
    return x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {};
  } catch { return {}; }
}

/** The list this device last used on this kind of item, or a new one with nothing crossed out. */
export function keptAvoid(baseId: string, tiersOf: (id: string) => number | undefined): AvoidList {
  return readAvoid(new Map(Object.entries(keptAll())).get(baseId), tiersOf) ?? NEW_AVOID;
}

export function keepAvoid(baseId: string, list: AvoidList): void {
  const { [baseId]: _was, ...rest } = keptAll();
  // The kinds used longest ago make way: the newest is written last.
  const entries = [...Object.entries(rest).slice(-(MAX_KEPT - 1)), [baseId, list] as const];
  writeStored(KEPT_KEY, JSON.stringify(Object.fromEntries(entries)));
}
