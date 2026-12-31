// The Fluxes as a way to finish a resistance (data/flux/flux.json).
//
// A Flux turns another elemental resistance modifier on an item, picked at random, into its own type (every one of
// them before 1.0): a Blazing Flux makes a Cold or Lightning Resistance a Fire Resistance, of a similar tier; a Void
// Flux makes one Chaos Resistance, one or two tiers better below tier 2. Never a fractured one, which "cannot be
// removed or altered". An item the craft finishes on holds none under its tier, so whichever is picked will do. So a craft that wants ONE resistance can take whichever of them lands
// and pay a Flux at the end when it is not the one wanted. That is the craft with that resistance's slot
// widened to its convertible siblings, and finishing on a sibling costing one Flux (`fluxFinish`,
// markovFromItem.ts): one exact solve, which plays the Flux only where it pays.
//
// Offered only where the conversion cannot hurt the rest of the target: no other wanted modifier is a
// resistance the Flux would convert, and the wanted one is not already in a slot of alternatives. Its own Essence copy
// (essenceTwins.ts) is no alternative but the same mod got another way: the Flux route leaves it out (`copies`), and the
// solve with it is the one the Flux's is weighed against. One the held item carries is the wanted mod, already on, and
// keeps its place (`kept`), in the held item's own plan and in the new base's it is read in (`keepCopies`).

import FLUX from '../../../data/flux/flux.json' with { type: 'json' };
import type { ItemState, PatchData } from '../../engine/src/types.ts';
import { isEssenceMod } from '../../engine/src/probability.ts';
import type { CurrencyPolicy, Prices } from './cost.ts';
import type { TierTarget } from './optimize.ts';

export type FluxElement = 'fire' | 'cold' | 'lightning' | 'chaos';
const ELEMENTAL: readonly FluxElement[] = ['fire', 'cold', 'lightning'];
const ALL: readonly FluxElement[] = [...ELEMENTAL, 'chaos'];

export interface FluxRoute {
  readonly element: FluxElement;
  /** The Flux's name ("Blazing Flux") and its price key (`flux:fire`). */
  readonly name: string;
  readonly key: string;
  readonly price: number;
  /** The wanted resistance's mod id: finishing with it on costs nothing more. */
  readonly wanted: string;
  /** The resistances the Flux turns into it, by mod id. */
  readonly members: readonly string[];
  /** The targets with the wanted resistance's slot widened to `members`. */
  readonly targets: readonly TierTarget[];
  /** The tier a sibling turns into is an estimate (an elemental Flux's "similar tier"). */
  readonly estimate: boolean;
  /** The Essence copies of the wanted resistance the craft also asked for, which this route goes without. */
  readonly copies: readonly string[];
  /** The Essence copies the item holds: the wanted resistance, already on, so finishing with one costs nothing more either. */
  readonly kept: readonly string[];
}

/** A base's plain resistance modifier of this element, as the data names it: `<base>/FireResistance`. */
const resistanceOf = (baseId: string, el: FluxElement): string => `${baseId}/${(FLUX.families as Record<FluxElement, string>)[el]}`;

/** The element of a plain resistance modifier on this base, when it is one. */
function elementOf(baseId: string, modId: string): FluxElement | undefined {
  return ALL.find((el) => resistanceOf(baseId, el) === modId);
}

/** The Void Flux's tier: an elemental resistance at tier `t` (1 = best) becomes Chaos Resistance at this tier. */
export function voidTier(t: number): number {
  for (const [lo, hi, up] of FLUX.voidTier.shift as unknown as readonly (readonly [number, number, number])[]) {
    if (t >= lo && t <= hi) return Math.max(1, t - up);
  }
  return t;
}

/** The Essence copies of a wanted resistance that an item holding `held` carries: what `FluxRoute.kept` keeps a place for. */
export function heldFluxCopies(
  data: PatchData, baseId: string, held: readonly string[], targets: readonly { readonly modId: string; readonly slot?: number }[],
): readonly string[] {
  return targets.flatMap((x) => {
    const m = data.mods.get(x.modId);
    return x.slot !== undefined && held.includes(x.modId) && m !== undefined && isEssenceMod(m)
      && targets.some((t) => t !== x && t.slot === x.slot && elementOf(baseId, t.modId) !== undefined && data.mods.get(t.modId)?.family === m.family) ? [x.modId] : [];
  });
}

/** Every Flux's price key, as a player's left-out list names it. */
export const FLUX_KEYS: readonly string[] = Object.values(FLUX.fluxes as Record<FluxElement, { key: string }>).map((f) => f.key);

/**
 * The Flux route for this craft, when there is one: the wanted resistance's siblings, at the tiers that convert
 * to its tier or better, and the Flux that converts them. Undefined where none applies, or the sheet does not
 * price the Flux, or the player has none. `keepCopies`: Essence copies to keep a place for though `start` holds none.
 */
export function fluxRoute(
  data: PatchData, start: ItemState, pool: readonly string[], targets: readonly TierTarget[], prices: Prices, policy?: CurrencyPolicy, keepCopies?: readonly string[],
): FluxRoute | undefined {
  const baseId = start.base.id;
  // A fractured modifier "cannot be removed or altered" (the game's text): no Flux turns one the item holds.
  const locked = new Set([...start.prefixes, ...start.suffixes].flatMap((p) => (p.fractured ? [p.modId] : [])));
  const fluxes = FLUX.fluxes as Record<FluxElement, { name: string; key: string }>;
  const els = targets.map((t) => elementOf(baseId, t.modId));
  // A resistance already in a slot of alternatives is the player's own choice of what may fill it, unless the others
  // are its own Essence copies.
  const held = new Set([...start.prefixes, ...start.suffixes].map((p) => p.modId));
  const copiesOf = (t: TierTarget): string[] | undefined => {
    const mates = t.slot === undefined ? [] : targets.filter((x) => x !== t && x.slot === t.slot);
    const own = data.mods.get(t.modId);
    const same = mates.every((x) => {
      const m = data.mods.get(x.modId);
      return m !== undefined && own !== undefined && isEssenceMod(m) && m.family === own.family;
    });
    return same && (t.slotNeed ?? 1) === 1 ? mates.map((x) => x.modId) : undefined;
  };
  if (targets.some((t, i) => els[i] !== undefined && copiesOf(t) === undefined)) return undefined;
  const inPool = new Set(pool);
  for (let i = 0; i < targets.length; i++) {
    const el = els[i];
    const t = targets[i]!;
    // Locked on the item already: nothing is left for a Flux to make.
    if (el === undefined || locked.has(t.modId)) continue;
    // Every other wanted resistance this Flux would convert must be absent: an elemental Flux converts the other
    // elemental ones, a Void Flux all three.
    const converts = el === 'chaos' ? ELEMENTAL : ELEMENTAL.filter((x) => x !== el);
    if (els.some((x, j) => j !== i && x !== undefined && converts.includes(x))) continue;
    const flux = fluxes[el];
    const price = prices.currency[flux.key];
    if (price === undefined || policy?.excluded.has(flux.key)) continue;
    const mod = data.mods.get(t.modId);
    if (!mod) continue;
    const display = mod.tiers.length - (t.minTierIndex ?? 0); // 1 = best
    const members: string[] = [];
    const widened: TierTarget[] = [];
    for (const from of converts) {
      const id = resistanceOf(baseId, from);
      const m = data.mods.get(id);
      if (!m || !inPool.has(id) || locked.has(id)) continue;
      // The worst sibling tier that still converts to the wanted tier or better.
      let worst = 0;
      for (let d = 1; d <= m.tiers.length; d++) if ((el === 'chaos' ? voidTier(d) : d) <= display) worst = d;
      if (worst === 0) continue;
      members.push(id);
      widened.push({ modId: id, minTierIndex: m.tiers.length - worst });
    }
    if (members.length === 0) continue;
    const mates = copiesOf(t)!;
    // One the item holds is the wanted mod, already on: it keeps its place in the slot.
    const kept = mates.filter((id) => held.has(id) || keepCopies?.includes(id) === true);
    const copies = mates.filter((id) => !kept.includes(id));
    const slot = Math.max(-1, ...targets.map((x) => x.slot ?? -1)) + 1000;
    return {
      element: el, name: flux.name, key: flux.key, price, wanted: t.modId, members,
      copies, kept,
      targets: [...targets.flatMap((x, j) => (j === i || kept.includes(x.modId) ? [{ ...x, slot }] : copies.includes(x.modId) ? [] : [x])), ...widened.map((x) => ({ ...x, slot }))],
      estimate: el !== 'chaos' && FLUX.elementalTier.estimate,
    };
  }
  return undefined;
}
