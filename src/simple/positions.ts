// How many of an item's positions a list of wanted mods takes: one per lone mod, and per group the number
// of its members the item needs. A free slot on a side is that side's limit less this count, so counting
// too many takes a free slot away and prices the craft dearer than it is.

export interface PositionTarget { readonly modId: string; readonly slot?: number | undefined; readonly need?: number | undefined }

/** A Bloodforged mod, by its id (`apply_bloodforged.mjs` names every one so). */
export const isBloodforged = (id: string): boolean => /\/Blood_/.test(id);

export function positionsOf(list: readonly PositionTarget[]): number {
  const need = new Map<number, number>();
  const members = new Map<number, number>();
  let lone = 0;
  for (const t of list) {
    if (t.slot === undefined) { lone++; continue; }
    need.set(t.slot, Math.max(need.get(t.slot) ?? 1, t.need ?? 1));
    members.set(t.slot, (members.get(t.slot) ?? 0) + 1);
  }
  // A group never takes more positions than it has members (the solve asks for no more: SimpleApp's `toInput`).
  // It can say more: "all 3" with one member then removed, or a shared link's number.
  let grouped = 0;
  for (const [slot, n] of need) grouped += Math.min(n, members.get(slot)!);
  return lone + grouped;
}

/**
 * The mods an item holds once a step has made every mod of `list`, as the next step's held item names them: each lone
 * mod, and of a group the first members, as many as it needs (which ones step 1 really lands is read when the steps
 * are joined, carry.ts). Every plan of several steps starts its later ones from this. Fracture first's step 2 left
 * every group out until 2026-12-24, and was asked to make its mods a second time.
 *
 * A Bloodforged mod is locked: only a Bloodvial makes one, and it lands fractured. Held loose, the next step weighed moves that
 * took it off, and was priced from an item no player can hold (2026-12-29).
 */
export function heldMods(list: readonly (PositionTarget & { readonly tierDisplay: number })[]): { modId: string; tierDisplay: number; fractured?: true }[] {
  const taken = new Map<number, number>();
  return list.filter((t) => {
    if (t.slot === undefined) return true;
    const n = taken.get(t.slot) ?? 0;
    taken.set(t.slot, n + 1);
    return n < (t.need ?? 1);
  }).map((t) => ({ modId: t.modId, tierDisplay: t.tierDisplay, ...(isBloodforged(t.modId) ? { fractured: true as const } : {}) }));
}

/**
 * Is `x` the target row `row` stands for: the same mod in the same slot (undefined: a lone mod)? A mod is once
 * in the list except that a lone mod may also be a member of a pseudo resistance (or two), each at its own tier
 * (pseudo.ts `tierReaching`): a row's tier box or Remove that went by the mod alone changed those too.
 */
export const isRow = (x: { readonly modId: string; readonly slot?: number | undefined }, row: { readonly modId: string; readonly slot?: number | undefined }): boolean =>
  x.modId === row.modId && x.slot === row.slot;

/**
 * The wanted mods with one taken out (the page's Remove). A group left with one member is no group, and a group
 * left with fewer members than it needed now needs them all: "all 3 of" a group with one removed is "all 2". It
 * used to keep the 3, which the target card printed as "any 3 of 2" and a link or a reload carried on.
 */
export function withoutTarget<T extends { readonly modId: string; readonly tierDisplay?: number; readonly slot?: number; readonly need?: number }>(
  list: readonly T[], modId: string, where?: { readonly slot: number | undefined },
): T[] {
  // `where`: only the row in that slot (undefined: the lone row). One mod can be wanted on its own and inside a
  // pseudo resistance at another tier (`isRow`); removing the lone row must leave the pseudo one.
  const rest = list.filter((x) => !(x.modId === modId && (where === undefined || x.slot === where.slot)));
  return rest.map((x) => {
    if (x.slot === undefined) return x;
    const members = rest.filter((y) => y.slot === x.slot).length;
    if (members < 2) {
      const { slot: _slot, need: _need, pseudo: _pseudo, ...lone } = x as T & { pseudo?: unknown };
      return lone as T;
    }
    return x.need !== undefined && x.need > members ? { ...x, need: members } : x;
  });
}

/**
 * How many of the item's positions ask for tier 1 (the best tier): the count the popup before a solve gives its
 * rough time by, and calls a craft big from (SimpleApp `BIG_CRAFT_TIER1`). A group counts as many as it needs, and
 * never more than its tier 1 members: "any 1 of" three tier 1 resistances is one, as the solve holds one position
 * for it and the plan's heading counts one (`positionsOf`). It counted every member until 2026-12-17.
 */
export function tier1Positions(list: readonly (PositionTarget & { readonly tierDisplay: number })[]): number {
  return positionsOf(list.filter((t) => t.tierDisplay === 1));
}
