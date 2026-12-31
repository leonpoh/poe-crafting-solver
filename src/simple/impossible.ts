// A craft that can't be made, said before anything is worked out: more mods on a side than the item holds, a tier the
// item level can't roll, two mods an item can't hold together. It was solved all the same until 2026-12-29, and the
// reason, read off the solver, sat a screen or two below a plan with no price ("no route reaches this target with the
// currencies you have", for an item level too low).
//
// Every rule is asked of the engine: the slots of `limitsOf` (with the runes in the item), the exclusion groups of
// `familiesOf`, each tier's own item level. A case only the solver can judge (a fractured mod on a held item, a price
// that is missing) is left to it: nothing here is refused that some move could still make.
import type { EngineMod, ExistingItem } from '../lib/engineTypes.ts';
import type { ItemBase, PatchData } from '../../packages/engine/src/types.ts';
import type { Prices } from '../../packages/optimizer/src/cost.ts';
import { fluxRoute } from '../../packages/optimizer/src/flux.ts';
import { roomierBy } from '../../packages/engine/src/comesFractured.ts';
import { limitsOf, whiteItem } from '../../packages/engine/src/item.ts';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import { withRunes } from '../../packages/engine/src/runes.ts';
import type { Msg } from '../lib/i18n.ts';
import { perfectTwinsOf, twinOf, twinsOf, twinTier } from './essenceTwins.ts';
import { positionsOf } from './positions.ts';

export interface Wanted {
  readonly modId: string; readonly tierDisplay: number;
  readonly slot?: number | undefined; readonly need?: number | undefined;
  readonly pseudo?: unknown; readonly okay?: true | undefined;
}

export interface Ask {
  readonly data: PatchData; readonly prices: Prices;
  readonly baseId: string; readonly level: number; readonly runes: readonly string[];
  /** Every mod the page lists for the base (rolled, essence, desecrated…). */
  readonly mods: readonly EngineMod[];
  readonly targets: readonly Wanted[];
  readonly held?: ExistingItem | null | undefined;
  /** A mod's words as the page writes them. */
  readonly textOf: (id: string) => string;
}

/** Why this craft can't be made, or undefined when nothing here rules it out. */
export function impossible(a: Ask): Msg | undefined {
  const raw = a.data.bases.get(a.baseId);
  // The mods left okay in "Mods you don't want" are asked for by the page itself, only as far as they fit.
  const asked = a.targets.filter((t) => !t.okay);
  if (!raw || asked.length === 0) return undefined;
  const base = withRunes(raw, a.runes);
  return tooMany(a, asked, base) ?? tooLow(a, asked, base) ?? clash(a, asked);
}

/** More mods on one side than the item holds. */
function tooMany(a: Ask, asked: readonly Wanted[], base: ItemBase): Msg | undefined {
  const limits = roomierBy(limitsOf(base), [...(a.held?.prefixes ?? []), ...(a.held?.suffixes ?? [])].map((m) => m.modId));
  for (const side of ['prefix', 'suffix'] as const) {
    const wanted = positionsOf(asked.filter((t) => a.data.mods.get(t.modId)?.type === side));
    // Potent Liquid Contempt makes room for one more on a jewel (markovFromItem.ts counts it the same way).
    const max = limits[`${side}es`] + (base.contempt === undefined ? 0 : 1);
    if (wanted > max) return { k: `cant.many.${side}`, p: { wanted, max } };
  }
  return undefined;
}

/** The lowest item level at which some move can put this mod on the item at the tier asked for, or better. */
function levelFor(a: Ask, t: Wanted, base: ItemBase): number {
  const mod = a.mods.find((m) => m.id === t.modId);
  if (!mod) return 0;
  const from = (m: EngineMod, display: number): number => Math.min(Infinity, ...m.tiers.filter((x) => x.display <= display).map((x) => x.ilvl));
  // A Perfect Essence's, an Alloy's or a liquid emotion's mod is put on, never rolled: no item level is asked of it.
  if (mod.source === 'perfect' || mod.source === 'alloy' || perfectTwinsOf(mod, a.mods).some((m) => m.source !== 'normal' && twinTier(mod, t.tierDisplay, m) !== undefined)) return 0;
  const made = twinsOf(mod, a.mods).filter((m) => m.source === 'essence').map((m) => { const at = twinTier(mod, t.tierDisplay, m); return at === undefined ? Infinity : from(m, at); });
  let level = Math.min(from(mod, t.tierDisplay), ...made);
  // A resistance can also be another one a Flux turns into it (flux.ts).
  if (level > a.level && t.slot === undefined) {
    const rolls = [...base.pools.normal.prefixes, ...base.pools.normal.suffixes];
    const flux = fluxRoute(a.data, whiteItem(base, a.level), rolls, [{ modId: t.modId, minTierIndex: mod.tiers.length - t.tierDisplay }], a.prices);
    for (const x of flux?.targets ?? []) {
      const tiers = a.data.mods.get(x.modId)?.tiers.slice(x.minTierIndex ?? 0) ?? [];
      level = Math.min(level, ...tiers.map((y) => y.ilvl));
    }
  }
  return level;
}

/** A tier the item level can't roll. In a group, only when too few of its mods are left. */
function tooLow(a: Ask, asked: readonly Wanted[], base: ItemBase): Msg | undefined {
  const heldNow = new Set([...(a.held?.prefixes ?? []), ...(a.held?.suffixes ?? [])].map((m) => m.modId));
  for (const group of groupsOf(asked)) {
    const levels = group.members.map((t) => (heldNow.has(t.modId) ? 0 : levelFor(a, t, base))).sort((x, y) => x - y);
    const needs = levels[group.need - 1]!;
    if (needs <= a.level || !Number.isFinite(needs)) continue;
    const [t] = group.members;
    if (group.members.length === 1) return { k: 'cant.level', p: { mod: a.textOf(t!.modId), tier: t!.tierDisplay, needs, level: a.level } };
    return { k: 'cant.levelGroup', p: { need: group.need, needs, level: a.level } };
  }
  return undefined;
}

interface Group { readonly members: readonly Wanted[]; readonly need: number }
/** The wanted mods as the slots they fill: a lone mod, or a group and how many of it the item needs. */
function groupsOf(asked: readonly Wanted[]): Group[] {
  const slots = new Map<number, Wanted[]>();
  const out: Group[] = [];
  for (const t of asked) {
    if (t.slot === undefined) out.push({ members: [t], need: 1 });
    else slots.set(t.slot, [...(slots.get(t.slot) ?? []), t]);
  }
  for (const members of slots.values()) out.push({ members, need: positionsOf(members) });
  return out;
}

/**
 * Two mods of one exclusion group. An item can't hold both, unless an essence can make one of them: a crafted mod sits
 * beside a rolled one of its group (`familiesOf`), but the planner asks for each mod whichever way it comes, and turns
 * such a pair down (markovFromItem.ts, "two different slots both want family"). The words say which of the two it is.
 */
function clash(a: Ask, asked: readonly Wanted[]): Msg | undefined {
  const families = (t: Wanted): readonly string[] => { const m = a.data.mods.get(t.modId); return m ? familiesOf(m) : []; };
  const crafted = (t: Wanted): boolean => {
    const mod = a.mods.find((m) => m.id === t.modId);
    return !!mod && (twinOf(mod, a.mods) !== undefined || perfectTwinsOf(mod, a.mods).length > 0);
  };
  const lone = asked.filter((t) => t.slot === undefined);
  for (const [i, x] of lone.entries()) {
    const y = lone.slice(i + 1).find((o) => families(o).some((f) => families(x).includes(f)));
    if (y) return { k: crafted(x) || crafted(y) ? 'cant.pairPlanner' : 'cant.pair', p: { a: a.textOf(x.modId), b: a.textOf(y.modId) } };
  }
  return undefined;
}
