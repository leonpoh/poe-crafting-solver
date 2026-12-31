// Which of a craft's results it is priced as ("Sell it?", src/simple/SellPicks.tsx; the maintainer's call, 2026-12-27): a
// tier picked for each wanted mod, and how many of the crafts played out (finishes.ts) land every one of them at that tier
// or better. A price for a result few crafts reach says nothing of what the craft sells for, so only one that at least
// half reach (`COMMON`) can call the craft worth it or list it.
import type { TargetInput } from './engineTypes.ts';
import type { Finishes } from './finishes.ts';

/** Each wanted mod's picked tier. */
export type Tiers = ReadonlyMap<string, number>;

/** The share of crafts that must be at least this good for a result's price to stand for the craft. */
export const COMMON = 0.5;

/** The tiers asked for: every craft reaches them. */
export const askedTiers = (targets: readonly TargetInput[]): Tiers => new Map(targets.map((t) => [t.modId, t.tierDisplay]));

/** The share of crafts with every wanted mod at its picked tier or better; of an "any N of" group, N of its mods. */
export function reachOf({ landed, runs }: Finishes, targets: readonly TargetInput[], tiers: Tiers): number {
  const groups = new Map<string, { ids: Set<string>; need: number }>();
  for (const t of targets) {
    const key = t.slot === undefined ? t.modId : `#${t.slot}`;
    const g = groups.get(key) ?? { ids: new Set<string>(), need: 1 };
    g.ids.add(t.modId);
    if (t.slot !== undefined) g.need = Math.max(g.need, t.need ?? 1);
    groups.set(key, g);
  }
  const all = [...groups.values()];
  let n = 0;
  for (const k of landed) {
    const good = k.finish.filter((l) => l.tier <= (tiers.get(l.modId) ?? 0));
    if (all.every((g) => good.filter((l) => g.ids.has(l.modId)).length >= g.need)) n += k.n;
  }
  return n / runs;
}

/**
 * The result the card starts at: each mod at the tier it lands on most. With many mods few crafts reach all of those at
 * once, so while fewer than `COMMON` do, the mod whose next tier down gains the most crafts goes down one.
 */
export function startTiers(f: Finishes, targets: readonly TargetInput[]): Tiers {
  const asked = askedTiers(targets);
  const tiers = new Map(asked);
  for (const o of f.odds) tiers.set(o.modId, o.tiers.reduce((a, x) => (x.share > a.share ? x : a)).tier);
  let reach = reachOf(f, targets, tiers);
  while (reach < COMMON) {
    let best: { id: string; reach: number } | null = null;
    for (const [id, tier] of tiers) {
      if (tier >= asked.get(id)!) continue;
      const r = reachOf(f, targets, new Map(tiers).set(id, tier + 1));
      if (!best || r > best.reach) best = { id, reach: r };
    }
    if (!best) break;
    tiers.set(best.id, tiers.get(best.id)! + 1);
    reach = best.reach;
  }
  return tiers;
}
