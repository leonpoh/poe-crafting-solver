// What a craft keeps when the player picks another kind of base: each wanted mod the new base also has, by its words,
// and what has to go, named so the page can say it. Until 2026-12-29 every pick cleared the whole list without a word.
//
// A mod is kept only as the same mod of the new base: the same words and side, from the same source (rolled,
// desecrated, an essence's…) where the base has it so, at the tier that gives the same number or more (Life has other tiers on a belt than on a ring).
import type { PatchData } from '../../packages/engine/src/types.ts';
import { listAltered, listBloodforged, listDesecrated, listMods, listPerfectEssences } from '../lib/engine.ts';
import type { EngineMod } from '../lib/engineTypes.ts';
import { twinTier } from './essenceTwins.ts';
import { withoutTarget } from './positions.ts';
import { maxOf, membersOf, pseudoTargets, type Element } from './pseudo.ts';

/** Every mod the page offers on a base with these runes, those only a bone, a vial or a Perfect Essence gives included. */
export function offeredMods(data: PatchData, baseId: string, runes: readonly string[]): { prefixes: EngineMod[]; suffixes: EngineMod[] } {
  const own = listMods(data, baseId, [...runes]);
  const extra = [...listDesecrated(data, baseId), ...listPerfectEssences(data, baseId), ...listAltered(data, baseId), ...listBloodforged(data, baseId)];
  const byText = (a: EngineMod, b: EngineMod): number => a.text.localeCompare(b.text);
  return {
    prefixes: [...own.prefixes, ...extra.filter((m) => m.type === 'prefix')].sort(byText),
    suffixes: [...own.suffixes, ...extra.filter((m) => m.type === 'suffix')].sort(byText),
  };
}

interface Kept {
  readonly modId: string; readonly tierDisplay: number;
  readonly slot?: number; readonly need?: number;
  readonly pseudo?: { readonly el: Element; readonly min: number };
}

/** The tier of `to` that asks for what `tier` of `from` does; undefined when no tier of it reaches that number. */
function sameTier(from: EngineMod, tier: number, to: EngineMod): number | undefined {
  const same = from.tiers.length === to.tiers.length && from.tiers.every((t, i) => t.range === to.tiers[i]!.range && t.display === to.tiers[i]!.display);
  return same ? tier : twinTier(from, tier, to);
}

/** `targets` of a base whose mods are `was`, as the mods `now` of the new one, and those that had to go. */
export function keepMods<T extends Kept>(targets: readonly T[], was: readonly EngineMod[], now: readonly EngineMod[]): { targets: T[]; left: T[] } {
  const wasById = new Map(was.map((m) => [m.id, m]));
  const left: T[] = [];
  let kept: T[] = [];
  const pseudos = new Set<number>();
  for (const t of targets) {
    // "At least 30% Fire Resistance" is asked again of the mods that give it here.
    if (t.pseudo && t.slot !== undefined) {
      if (pseudos.has(t.slot)) continue;
      pseudos.add(t.slot);
      const members = membersOf(now, t.pseudo.el);
      const { pseudo, slot } = t;
      if (members.length < 2 || maxOf(members) < pseudo.min) left.push(t);
      else kept.push(...pseudoTargets(members, pseudo.min).map((m) => ({ ...t, ...m, slot, need: 1 })));
      continue;
    }
    const from = wasById.get(t.modId);
    const same = from ? now.filter((m) => m.text === from.text && m.type === from.type) : [];
    // From its own source first, then as the base rolls it, then any other way.
    const order = (m: EngineMod): number => (m.source === from!.source ? 0 : m.source === 'normal' ? 1 : 2);
    const to = same.map((m) => ({ m, tier: sameTier(from!, t.tierDisplay, m) })).filter((x) => x.tier !== undefined).sort((x, y) => order(x.m) - order(y.m))[0];
    if (to) kept.push({ ...t, modId: to.m.id, tierDisplay: to.tier! });
    else {
      left.push(t);
      kept.push(t);
    }
  }
  // Taken out as the page's own Remove does, so a group left with one mod is no group.
  for (const t of left) kept = withoutTarget(kept, t.modId);
  return { targets: kept, left };
}
