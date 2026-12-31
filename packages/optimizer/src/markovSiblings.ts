// FAMILY SIBLINGS — the other mods a target shares a family with, and what rolling one does to it.
//
// A family is an exclusion group: an item holds at most one mod of it. For most targets the family IS
// the target — one mod at several tiers — and the lattice's `blocked` bit ("the family is taken by an
// off-tier roll") covers every collision there is. But a family can hold DIFFERENT mods. A Wand's Fire,
// Cold, Lightning, Chaos and Physical spell-damage prefixes are one family, and so are its six "+level
// to … spell skills" suffixes; a Precursor Tablet's "additional Essence" prefix shares a family with its
// "chance to contain Essences" suffix. Rolling any of them blocks the target exactly as an off-tier roll
// does, until it is removed. The lattice used to count them as junk that blocks nothing, which made the
// true expected cost too LOW — measured at 2.8 standard errors on a Wand wanting +Fire spell levels.
//
// Two treatments, by what the sibling can be told apart from:
//
//   - SAME SIDE, blocking ONE target: it is `blocked`, full stop. It sits in the target's family on the
//     target's side, one pick of a removal takes it, and after that the family is free — every property
//     an off-tier roll has. Its weight joins the target's below-tier weight and no state changes shape.
//     A carved hybrid ("+Str +Dex" against a Strength target) qualifies too: its other family touches no
//     target, and the lattice never tracks a family no target is in — the same approximation it makes
//     for every junk mod.
//     Not so where the item already holds TWO of them (`held`): "+Strength and Intelligence" (a carved mod of
//     two families) is blocked by a Strength suffix and an Intelligence suffix side by side, and one bit
//     read both as one mod in one slot, so a held ring's plan annulled once where it takes two. There the
//     target's siblings become obstacles, as below. A craft whose item doesn't hold two keeps the bit: it
//     can still roll the pair on the way, but that moved no measured cost by more than 0.03%, and the
//     obstacles cost up to six times the states.
//     Several positions of ONE family on that side ("rolled Cast Speed, or the Essence's") are one case too: it is
//     `blocked` on the rolled one (`oneBlock`), and the family they share keeps the rest off the item.
//   - The OTHER side, or two targets of DIFFERENT families blocked at once: `blocked` counts a slot on the target's side and
//     marks one target, so it cannot say this. The sibling becomes a position of its own, an OBSTACLE:
//     in no slot, never wanted, tracked like a target and conflicting with whatever it blocks.
//     `isAccepting` treats one on the item as junk.
//   - An unwanted CRAFTED mod the item already holds is an obstacle too: the plan has to know when the item's one
//     crafted slot is free again, and which family is out of the pool until then.
//
// Crafts whose targets share a family with nothing the base can roll get no siblings and no obstacles,
// and every number they produce is unchanged — `siblings.test.ts` holds that to the byte.

import type { ItemBase, Mod, PatchData } from '../../engine/src/types.ts';
import { CRAFTED_SOURCES, familiesOf, resolveMod } from '../../engine/src/pool.ts';
import type { McTarget, ObstacleMasks } from './markovState.ts';
import { bit, representative } from './markovState.ts';

export interface Siblings {
  /** The targets, then any obstacle positions — the list the lattice indexes. */
  readonly list: readonly McTarget[];
  readonly obstacles: ObstacleMasks;
  /** Per position: the same-side siblings whose roll lands it as `blocked`. Empty for an obstacle. */
  readonly sameSide: readonly (readonly Mod[])[];
  /** Mod id → the position a same-side sibling blocks, for reading a real item and a boss's draw. */
  readonly blocks: ReadonlyMap<string, number>;
}

/**
 * Find every mod the base can roll — normal pool, and the desecrated one when a Desecration is in play —
 * that shares a family with a target without being one, and sort it into a same-side block or an
 * obstacle position. With no Desecration a carved mod can never land, so it is not looked at: an
 * obstacle nothing can place would only double the lattice.
 *
 * `held` is the starting item's mods: a target two of them block at once has its siblings tracked one by one.
 */
export function resolveSiblings(
  data: PatchData, pools: ItemBase['pools'], targets: readonly McTarget[], desecratable: boolean,
  held: readonly string[] = [],
  /**
   * The held crafted mods (an essence's, a liquid emotion's) nobody asked for: each tracked by itself, so the plan
   * knows when the crafted slot is free and never reads one as a rolled mod whose family can't roll again.
   */
  crafted: readonly string[] = [],
): Siblings {
  const members = new Set(targets.flatMap((t) => t.mods.map((m) => m.mod.id)));
  const famsOf = targets.map((t) => familiesOf(representative(t)));
  const sameSide: Mod[][] = targets.map(() => []);
  const blocks = new Map<string, number>();
  // Obstacles are grouped by side, source and their FULL family set: members then exclude each other
  // (they share a family), are removed and re-added by the same actions, and occupy the same families
  // once on the item — the conditions `mergeSlots` asks of a merged position.
  const groups = new Map<string, Mod[]>();

  // The Altered Collarbone's otherworldly mods land only when it is played, which is only when a target is one.
  const altered = desecratable && pools.altered !== undefined && targets.some((t) => t.mods.some((m) => m.mod.bone === 'altered'));
  const rollable = [...new Set([
    ...pools.normal.prefixes, ...pools.normal.suffixes,
    ...(desecratable ? [...pools.desecrated.prefixes, ...pools.desecrated.suffixes] : []),
    ...(altered ? [...pools.altered.prefixes, ...pools.altered.suffixes] : []),
  ])];
  /**
   * The one position to write a block on when every position it hits is one family on one side ("rolled Cast Speed, or
   * the Essence's"), else -1. The rolled one: the family they share keeps the rest off, and a crafted one stays unblocked.
   */
  const oneBlock = (hit: readonly number[]): number => {
    const key = (i: number): string => `${targets[i]!.type}|${[...famsOf[i]!].sort().join('+')}`;
    if (hit.length === 0 || hit.some((i) => key(i) !== key(hit[0]!))) return -1;
    return hit.find((i) => !CRAFTED_SOURCES.has(representative(targets[i]!).source)) ?? hit[0]!;
  };
  const found = rollable.filter((id) => !members.has(id) && !crafted.includes(id)).map((id) => {
    const mod = resolveMod(data, id);
    const fams = familiesOf(mod);
    const hit = famsOf.flatMap((f, i) => (f.some((x) => fams.includes(x)) ? [i] : []));
    const at = oneBlock(hit);
    const only = at >= 0 && mod.type === targets[at]!.type ? at : -1;
    return { id, mod, fams, hit, only };
  }).filter((x) => x.hit.length > 0);
  // The targets the starting item blocks twice over: `blocked` would count the two mods as one.
  const twice = new Set(targets.flatMap((_, i) => (found.filter((x) => x.only === i && held.includes(x.id)).length > 1 ? [i] : [])));
  for (const { id, mod, fams, only } of found) {
    if (only >= 0 && !twice.has(only)) {
      sameSide[only]!.push(mod);
      blocks.set(id, only);
      continue;
    }
    const key = `${mod.type}|${mod.source}|${mod.bone ?? ''}|${[...fams].sort().join('+')}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(mod);
  }

  for (const id of crafted) if (!members.has(id)) groups.set(`crafted|${id}`, [resolveMod(data, id)]);

  const list: McTarget[] = [...targets];
  let prefix = 0;
  let suffix = 0;
  for (const mods of groups.values()) {
    const type = mods[0]!.type;
    if (type === 'prefix') prefix |= bit(list.length); else suffix |= bit(list.length);
    // Any tier of an obstacle blocks, so every tier "fills" it: it is present or absent, never blocked.
    list.push({ mods: mods.map((mod) => ({ mod, minIndex: 0 })), type, fractured: false, obstacle: true });
    sameSide.push([]);
  }
  return { list, obstacles: { prefix, suffix }, sameSide, blocks };
}
