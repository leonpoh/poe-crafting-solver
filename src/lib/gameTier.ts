// The tier a player reads on an item for a modifier an essence placed.
//
// An essence mod is its own entry in the data (`Amulets/Essence_ColdResistance`), and its "tiers" are the
// essence LEVELS (Lesser, normal, Greater), best-first like any other mod. Drawn as-is, a Greater Essence's
// mod read "S1" — the best essence level — when the game names it by the ordinary mod's tier it rolls
// (Greater Essence of Thawing grants the Polar Bear tier of Cold Resistance, tier 3 on an amulet). This
// finds that ordinary tier: the same base group, side and family, matched on the roll ranges, else on the
// item level (a few essence mods state their roll in another unit, e.g. critical chance in percent where
// the ordinary mod is in hundredths). A Perfect Essence mod, and the odd essence mod a base cannot roll
// otherwise, has no ordinary tier: it reads as essence-only.

import type { Mod, PatchData } from '../../packages/engine/src/types.ts';

/** A tier number (1 = best), or `'essence'` for an essence-only mod with no ordinary tier. */
export type GameTier = number | 'essence';

const index = new WeakMap<PatchData, Map<string, Mod[]>>();

const keyOf = (group: string, family: string, type: string): string => `${group}|${family}|${type}`;

function ordinaryMods(data: PatchData, group: string, mod: Mod): readonly Mod[] {
  let by = index.get(data);
  if (!by) {
    by = new Map();
    for (const m of data.mods.values()) {
      if (m.source !== 'normal' || m.rune !== undefined) continue;
      const k = keyOf(m.id.split('/')[0]!, m.family, m.type);
      const list = by.get(k);
      if (list) list.push(m); else by.set(k, [m]);
    }
    index.set(data, by);
  }
  // An attribute-split group (`Staves_chaos`) may hold only the essence rows: fall back to its parent group.
  for (let g = group; ; g = g.slice(0, g.lastIndexOf('_'))) {
    const list = by.get(keyOf(g, mod.family, mod.type));
    if (list) return list;
    if (!g.includes('_')) return [];
  }
}

const sameRanges = (a: readonly (readonly number[])[], b: readonly (readonly number[])[]): boolean =>
  a.length === b.length && a.every((r, i) => r.length === b[i]!.length && r.every((x, j) => x === b[i]![j]));

/**
 * The tier to show for `modId` asked at `tierDisplay` (1 = best). An ordinary mod answers `tierDisplay`
 * itself; an essence mod answers the ordinary tier its essence level grants.
 */
export function gameTier(data: PatchData, modId: string, tierDisplay: number): GameTier {
  const mod = data.mods.get(modId);
  if (!mod || (mod.source !== 'essence' && mod.source !== 'perfect_essence')) return tierDisplay;
  const level = mod.tiers[mod.tiers.length - tierDisplay];
  if (!level) return 'essence';
  const pool = ordinaryMods(data, mod.id.split('/')[0]!, mod);
  const find = (hit: (t: Mod['tiers'][number]) => boolean): GameTier | undefined => {
    const found = pool.flatMap((m) => m.tiers.flatMap((t, i) => (hit(t) ? [m.tiers.length - i] : [])));
    return found.length === 1 ? found[0] : undefined;
  };
  return (level.ranges.length > 0 ? find((t) => sameRanges(t.ranges, level.ranges)) : undefined)
    // Only a regular essence falls back on item level: a Perfect Essence's level sits at ilvl 72, where an
    // unrelated ordinary tier of the family can sit too.
    ?? (mod.source === 'essence' ? find((t) => t.ilvl === level.ilvl) : undefined)
    ?? 'essence';
}
