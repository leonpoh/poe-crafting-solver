// A poe.ninja character's items (the popular-items pipeline, tools/popular/; once the extension's reads), worked out
// against the full game data. Done here, not in the player's page: the page carries the shipped mods file, which has
// no `tiers[].stats`, so no stat line resolves there.
import { loadPatch } from '../packages/engine/src/loadPatch.ts';
import { resolveProfileItems } from '../packages/engine/src/profileItems.ts';

/**
 * The mods a craft on this base may aim for, as the page's own check (src/simple/recipes.ts `offered`): the
 * rolled pool, the desecrated one and the Perfect Essence mods (since 2026-12-07: a finished item is grouped whole, and
 * the most-worn finished Absent Amulet of the top build holds one, so leaving them out dropped the very item that pays).
 * An Alloy mod a character wears is still left out: the page refuses a craft that asks for one.
 */
export function craftableIds(data, baseId) {
  const base = data.bases.get(baseId);
  if (!base) return new Set();
  const ids = (pool, source) => [...(pool?.prefixes ?? []), ...(pool?.suffixes ?? [])].filter((id) => data.mods.get(id)?.source === source);
  // The rune pools too (since 2026-12-07): a recipe socketing the rune aims for them (recipes.ts `offered` with the
  // recipe's runes, which profitShared.ts reads off these mods), and the +2 Projectile gloves top builds wear are one.
  const rune = Object.values(base.pools.rune ?? {}).flatMap((p) => ids(p, 'normal'));
  return new Set([...ids(base.pools.normal, 'normal'), ...ids(base.pools.essence, 'normal'), ...ids(base.pools.essence, 'perfect_essence'),
    ...ids(base.pools.desecrated, 'desecrated'), ...rune]);
}

/** The items worth grouping: uncorrupted, every mod placed, no family clash, two or more mods a craft may aim for. */
export function usableItems(resolved, craftable = () => null) {
  const out = [];
  for (const it of resolved) {
    if (it.corrupted || it.unresolved.length > 0 || it.familyConflict.length > 0) continue;
    const ok = craftable(it.baseId);
    const mods = it.mods.filter((m) => !ok || ok.has(m.modId)).map((m) => ({ modId: m.modId, tierDisplay: m.tierDisplay }));
    if (mods.length >= 2) out.push({ baseId: it.baseId, baseName: it.baseName, slot: it.slot, level: it.level, mods });
  }
  return out;
}

/** A resolver over one patch folder, loaded on first use (the data is large; most servers never need it). */
export function itemResolver(patchDir) {
  let data = null;
  const craftable = new Map();
  const craftableOf = (baseId) => {
    if (!craftable.has(baseId)) craftable.set(baseId, craftableIds(data, baseId));
    return craftable.get(baseId);
  };
  return (items) => {
    data ??= loadPatch(patchDir);
    try { return usableItems(resolveProfileItems(data, Array.isArray(items) ? items : []).items, craftableOf); } catch { return []; }
  };
}
