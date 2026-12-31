// SLOTS — the one place that knows which targets are alternatives for each other.
//
// A target carries an optional `slot`. Candidates sharing a slot fill it interchangeably ("Extra Cold
// or Extra Lightning, I don't care which"), so a target list may name more candidates than the six mods
// an item holds. A target with no `slot` is a slot of its own, which is what every target meant before
// slots existed — so a caller that has never heard of them gets one slot per target and every helper
// here reduces to the identity it replaced.
//
// TWO CONSUMERS, AND THEY NEED OPPOSITE THINGS:
//
//   - The MDP (`markovFromItem`) needs `slotIndexGroups`, because it solves the disjunction DIRECTLY.
//     Its goal accepts any one member per slot, so a bad roll on the way to Cold that lands Lightning
//     is simply a finish. That is the whole value of a slot, and it is why the MDP must not be handed
//     an expansion.
//
//   - The linear planners (`optimizePareto`, `optimizeFromItem`, `alternatives`) need `expandSlots`,
//     because what they produce is a FIXED SEQUENCE. A route has to commit to a mod to name it in a
//     step, so a slot becomes one concrete route per member and the frontier carries them all. That is
//     honest for a route, and it also sidesteps the factorial: those planners permute their target
//     list, so nine candidates in one list would be 9! = 362,880 orderings against 6! = 720 for each
//     of three expansions.
//
// Expanding for the MDP would be WRONG, not merely slower: min(cost(Cold), cost(Lightning)) over
// separate solves throws away exactly the option value a slot buys.
//
// What the MDP then does with a slot's members — merge the same-family ones into a single bit, and
// stop distinguishing interchangeable cross-family ones — lives in markovSymmetry.ts. That is a
// SOLVER optimisation and deliberately not here: it changes how a craft is represented, never which
// candidates are alternatives, and the linear planners must not see any of it.

import type { TierTarget } from './optimize.ts';

/**
 * FREE SLOTS — positions on the finished item whose contents are not checked.
 *
 * "Three prefixes I want, and I don't care what the last suffix is." A free slot may hold any mod or
 * nothing at all, which is the whole difference from a slot with alternatives: alternatives enumerate
 * what would satisfy you, a free slot says nothing has to.
 *
 * It is a COUNT PER SIDE and never a target, and that distinction is the reason this feature is cheap.
 * A candidate costs a bit in `present`/`blocked` and doubles the lattice; the junk counters `jp`/`js`
 * are already state axes that `enumerateStates` fills in, so a free slot adds no states at all — it
 * only widens the accepting set, which makes the solve easier rather than harder. Naming every mod
 * that would do instead costs the opposite: nine candidates is ~20,952 states against ~2,916 at six,
 * and that is before anything else is named.
 *
 * Nothing else about the craft changes. `blocked` still has to be empty (see `isAccepting`), the side
 * caps still bound what an item can hold, and a free slot the side has no room for is simply
 * unreachable — `enumerateStates` never emits the state, so no caller has to check for it.
 */
export interface Spare {
  readonly prefixes: number;
  readonly suffixes: number;
  /** The most of them filled at once, over both sides: an item for a Fracturing Orb may hold any three other mods. Absent: no such cap. */
  readonly total?: number;
}

/** No free slots — the finished item is exactly what was named, which is every craft that predates them. */
export const NO_SPARE: Spare = { prefixes: 0, suffixes: 0 };

/**
 * Indices of `targets`, grouped into slots, in order of first appearance.
 *
 * Keyed on `slot === undefined ? unique : slot` so an unslotted target can never collide with a
 * slotted one — including with a caller that numbers its slots 0, 1, 2 while leaving others bare.
 */
export function slotIndexGroups(targets: readonly TierTarget[]): number[][] {
  const groups: number[][] = [];
  const at = new Map<number, number>();
  for (let i = 0; i < targets.length; i++) {
    const slot = targets[i]!.slot;
    if (slot === undefined) { groups.push([i]); continue; }
    const found = at.get(slot);
    if (found === undefined) { at.set(slot, groups.length); groups.push([i]); } else groups[found]!.push(i);
  }
  return groups;
}

/** Does any slot hold more than one candidate? False for every target list that predates slots. */
export function hasAlternatives(targets: readonly TierTarget[]): boolean {
  return slotIndexGroups(targets).some((g) => g.length > 1);
}

/** How many concrete target lists `expandSlots` would produce — the product of the slot sizes. */
export function expansionCount(targets: readonly TierTarget[]): number {
  // Picking k different mods, each in any one of its copies: the k-th elementary symmetric sum of the copies' counts,
  // which is plain "n choose k" where nothing is a copy.
  const picks = (sizes: readonly number[], k: number): number => {
    const e = [1, ...new Array<number>(k).fill(0)];
    for (const n of sizes) for (let j = k; j > 0; j--) e[j] = e[j]! + e[j - 1]! * n;
    return e[k]!;
  };
  return slotIndexGroups(targets).reduce((n, g) => n * picks(copiesIn(targets, g).map((c) => c.length), needOf(targets, g)), 1);
}

/**
 * Every concrete target list: one candidate from each slot, `slot` stripped since nothing downstream
 * of the expansion has a disjunction left to resolve.
 *
 * A list with no alternatives expands to itself, so the callers' single-combination path stays exactly
 * the one they had — same objects, same order, same answer.
 */
export function expandSlots<T extends TierTarget>(targets: readonly T[]): T[][] {
  const groups = slotIndexGroups(targets);
  const strip = (t: T): T => (t.slot === undefined && t.slotNeed === undefined && t.copyOf === undefined ? t
    : ({ ...t, slot: undefined, slotNeed: undefined, copyOf: undefined }));
  let out: T[][] = [[]];
  for (const group of groups) {
    const copies = copiesIn(targets, group);
    const nth = new Map(copies.flatMap((c, k) => c.map((i) => [i, k] as const)));
    const picks = kSubsets(group, needOf(targets, group)).filter((p) => new Set(p.map((i) => nth.get(i))).size === p.length);
    const next: T[][] = [];
    for (const partial of out) for (const pick of picks) next.push([...partial, ...pick.map((i) => strip(targets[i]!))]);
    out = next;
  }
  return out;
}

/** How many members a slot needs: its `slotNeed`, clamped to the different mods it names; one when unset. */
export function needOf(targets: readonly TierTarget[], group: readonly number[]): number {
  const need = Math.max(1, ...group.map((i) => targets[i]!.slotNeed ?? 1));
  return Math.min(need, copiesIn(targets, group).length);
}

/**
 * A slot's members with the copies of one mod together (`TierTarget.copyOf`), in order of first appearance: what a slot
 * that needs several counts. A slot that needs one never tells copies apart, so each member is then by itself.
 */
export function copiesIn(targets: readonly TierTarget[], group: readonly number[]): number[][] {
  const several = group.some((i) => (targets[i]!.slotNeed ?? 1) > 1);
  const out = new Map<string, number[]>();
  for (const i of group) {
    const t = targets[i]!;
    const mod = several ? t.copyOf ?? t.modId : `${i}`;
    const c = out.get(mod);
    if (c) c.push(i); else out.set(mod, [i]);
  }
  return [...out.values()];
}

/** Every way of picking `k` of `items`, in order. */
function kSubsets(items: readonly number[], k: number): number[][] {
  if (k === 1) return items.map((i) => [i]);
  const out: number[][] = [];
  const walk = (from: number, picked: number[]) => {
    if (picked.length === k) { out.push(picked); return; }
    for (let j = from; j < items.length; j++) walk(j + 1, [...picked, items[j]!]);
  };
  walk(0, []);
  return out;
}

/**
 * Drop the expansions that could never be an item, keeping the ones that can.
 *
 * A per-item rule is not a per-target rule once slots exist. "Carved Cast Speed, or failing that a
 * normal one" in two slots is a fine ask — only one carved mod ever lands — but the ONE combination
 * that takes the carved member of both is not an item, and the linear planners rightly throw on it.
 * Throwing there would kill the whole merged search, so the illegal combinations are dropped before
 * they are run and the legal ones still produce routes.
 *
 * Returns every combination unchanged when there is nothing to drop, which is every craft without
 * alternatives — those planners keep exactly the validation, and the exact error messages, they had.
 */
export function itemLegalCombinations<T extends TierTarget>(
  combos: readonly T[][], isDesecrated: (modId: string) => boolean,
  isCrafted: (modId: string) => boolean = () => false, craftedCap = Infinity,
): T[][] {
  // The same holds for the item's crafted modifier (`isEssenceMod`, capped by `limits.crafted`). The
  // simple page asks every rolled mod "or its essence twin" in a slot of its own (essenceTwins.ts), so
  // three resistances are three slots each offering a crafted member: only the combinations taking two
  // or more of those crafted members are not an item (a player's report, 2026-11-25: it refused the craft).
  const legal = combos.filter((c) => c.filter((t) => isDesecrated(t.modId)).length <= 1
    && c.filter((t) => isCrafted(t.modId)).length <= craftedCap);
  // Never return nothing: with no combination left, the caller must run one anyway so the planner's
  // own validator produces the real message rather than the caller inventing an empty frontier.
  return legal.length > 0 ? legal : [...combos];
}
