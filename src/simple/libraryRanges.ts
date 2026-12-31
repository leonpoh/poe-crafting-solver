// The numbers a library card prints on each mod: what the mod can roll at the tier a grade asks for or any better
// tier (tier 1 is the best), e.g. "+(150–174) to maximum Life" for "tier 1 to 2". Read from the game data's tiers,
// so the card never states a number the data doesn't hold; a mod the data has no numbers for keeps its X.
import type { PatchData } from '../../packages/engine/src/types.ts';
import { rollsBothSigns, textFor } from '../../packages/engine/src/signWords.ts';
import { fillValues } from './ItemCard.tsx';
import { bestTierAt } from './itemStatLines.ts';

/**
 * "+(150–174) to maximum Life": `modId` at display tier `tier` or better. Null when the data has no template. With the
 * craft's item `level`, "better" stops at the best tier that level rolls (`bestTierAt`): a tier it can't roll is no
 * number the item can have.
 */
export function modAtTierOrBetter(data: PatchData, modId: string, tier: number, level?: number): string | null {
  const mod = data.mods.get(modId);
  const text = mod?.text;
  const tiers = mod?.tiers ?? [];
  const n = tiers.length;
  if (!text || n === 0) return null;
  // Tiers are kept worst first: display d is tiers[n - d]. Tier `tier` or better is tiers[n - tier .. n - 1].
  const d = Math.min(Math.max(1, Math.round(tier)), n);
  const best = level === undefined ? undefined : bestTierAt(data, modId, level);
  const kept = tiers.slice(n - d, best !== undefined && best <= d ? n - best + 1 : n);
  const count = Math.max(...kept.map((t) => t.ranges.length));
  const values: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = kept.flatMap((t) => t.ranges[i] ?? []);
    // Magnitudes, the words carrying the sign (`rollLabel`), unless the tiers asked for reach both sides of zero.
    const both = rollsBothSigns(mod, i) && raw.some((v) => v < 0) && raw.some((v) => v > 0);
    const nums = both ? raw : raw.map((v) => Math.abs(v));
    if (nums.length === 0) continue;
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    values.push(lo === hi ? `${lo}` : `${lo}–${hi}`);
  }
  // "slower" only where every tier asked for is below zero.
  const words = new Set(kept.map((t) => textFor(mod, t.ranges)));
  const worded = words.size === 1 ? [...words][0]! : text;
  return fillValues(worded, values).join(', ');
}
