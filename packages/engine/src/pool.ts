import type { ItemState, Mod, PatchData, Tier } from './types.ts';

export function resolveMod(data: PatchData, id: string): Mod {
  const m = data.mods.get(id);
  if (!m) throw new Error(`unknown mod id: ${id}`);
  return m;
}

/**
 * The lowest tier level of `mod` a currency with "Minimum Modifier Level" `floor` can place on an item of `level`.
 *
 * The game's own glossary (client 1.0.1, "Minimum Modifier Level"): "Added random Modifiers are at least this level or
 * higher, except if a specific Modifier type would be excluded entirely from being able to roll. Currency with a Minimum
 * Modifier Level cannot be used on items with an item level below the Minimum Modifier Level." So a mod with no tier
 * between the floor and the item level still rolls, at the best tier the item level allows, and an item below the floor
 * takes nothing (Infinity). Until 2026-12-30 such a mod was left out of the draw, which read every Greater and Perfect
 * orb better than it is.
 */
export function floorFor(mod: Mod, floor: number, level: number): number {
  if (floor <= 0) return 0;
  if (floor > level) return Infinity;
  let best = Infinity;
  for (const t of mod.tiers) {
    if (t.weight <= 0 || t.ilvl > level) continue;
    if (t.ilvl >= floor) return floor;
    if (best === Infinity || t.ilvl > best) best = t.ilvl;
  }
  return mod.lowPart ? Infinity : best;
}

/**
 * Sum of the tier weights of a mod a draw can place, from tier index `minIndex` upward.
 * - `floor` = the currency's Minimum Modifier Level (base 0 / greater 35 / perfect 50), as `floorFor` reads it.
 * - `level` = item level (a tier can only roll if its ilvl <= item level).
 * - `minIndex` = only count this tier and better ones (higher ilvl); default 0 = any tier.
 * - `below` = only count tiers under this level (a Whittling line); which tiers can roll is still the floor's say.
 */
export function modTierWeight(mod: Mod, floor: number, level: number, minIndex = 0, below = Infinity): number {
  const from = floorFor(mod, floor, level);
  let w = 0;
  for (let i = minIndex; i < mod.tiers.length; i++) {
    const t: Tier = mod.tiers[i]!;
    if (t.ilvl >= from && t.ilvl <= level && t.ilvl < below) w += t.weight;
  }
  return w;
}

/**
 * Total weight of a pool (list of mod ids) at an orb floor and an item level (`cap`), as `modTierWeight` reads them.
 * With `exclude`, mods whose family is already on the item are dropped — the real game can't roll a
 * family it already carries, so the denominator shrinks as the item fills (family exclusion, D6).
 * Omit `exclude` for the Java-parity denominator (Crafting_Item.get_Base_Affixes_Total_Weight_By_Tier,
 * which does NOT exclude).
 */
export function poolTotalWeight(
  data: PatchData, modIds: readonly string[], floor: number, cap: number, exclude?: ReadonlySet<string>,
): number {
  let total = 0;
  for (const id of modIds) {
    const mod = resolveMod(data, id);
    if (exclude && excluded(mod, exclude)) continue;
    total += modTierWeight(mod, floor, cap);
  }
  return total;
}

/**
 * EVERY exclusion group a mod belongs to. Usually one, but some mods legitimately span several — a
 * desecrated "+Str +Int" rolls in both the Strength and Intelligence groups and must be blocked by,
 * and block, mods in either. `families` carries the full list when there's more than one; `family`
 * stays the primary (it keys the poe2db weight join and is what the UI labels).
 *
 * An empty family means "no exclusion group" and yields none, so unrelated blank-family mods can
 * never collide.
 */
export const CRAFTED_SOURCES: ReadonlySet<Mod['source']> = new Set(['essence', 'perfect_essence']);

export function familiesOf(mod: Mod): readonly string[] {
  // Whatever put it there. The game's own glossary (client 1.0.1, "Crafted Modifiers"): "An item can only have one
  // Crafted Modifier, but they otherwise behave identically to other Modifiers." From 2026-09-16 to 2026-12-31 a crafted
  // mod had groups of its own, on three real items holding a rolled and a crafted resistance of one kind; a Flux, which
  // turns one resistance into another, makes such a pair without breaking the rule (docs/engineering-notes.md).
  return mod.families && mod.families.length > 0 ? mod.families : mod.family ? [mod.family] : [];
}

/** A modifier's exclusion groups as one key: two mods with the same key never share an item. A mod of no family has its own. */
export const familyKey = (mod: Mod): string => [...familiesOf(mod)].sort().join('|') || `:${mod.id}`;

/**
 * Does `mod` collide with a set of already-occupied families? True if ANY of its groups is taken.
 * This is the single place exclusion is decided — call it rather than testing `.family` directly,
 * or multi-family mods silently lose the groups beyond the first.
 */
export function excluded(mod: Mod, occupied: ReadonlySet<string>): boolean {
  return familiesOf(mod).some((f) => occupied.has(f));
}

/** Families currently present on the item (used for family-exclusion). A mod with no family has no
 * exclusion group and contributes none; a multi-family mod contributes all of its groups. */
export function itemFamilies(data: PatchData, item: ItemState): Set<string> {
  const fams = new Set<string>();
  for (const p of [...item.prefixes, ...item.suffixes]) {
    // A throwaway names no mod, so it has no family to contribute — and none is needed: the only step
    // that ever sees one adds a CRAFTED mod, whose groups no rolled family can share (see `Throwaway`).
    if (p.throwaway) continue;
    for (const f of familiesOf(resolveMod(data, p.modId))) fams.add(f);
  }
  return fams;
}

/** True if `mod` may still be added to `item` (none of its families is already present). A mod with
 * no family has no exclusion group and is always available. */
export function familyAvailable(data: PatchData, item: ItemState, mod: Mod): boolean {
  return !excluded(mod, itemFamilies(data, item));
}

/** The family every Mark of the Abyssal Lord carries in the data (`apply_pools.mjs`). */
export const ABYSS_MARK_FAMILY = 'EssenceAbyss';
/** The modifier an Essence of the Abyss puts on, for the next Desecration to replace. */
export const isAbyssMark = (mod: Mod): boolean => mod.family === ABYSS_MARK_FAMILY && mod.source === 'perfect_essence';
