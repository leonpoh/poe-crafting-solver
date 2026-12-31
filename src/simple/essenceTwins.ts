// One mod, however it gets there. Most essence mods print exactly like a rolled mod of the same base
// ("+# to maximum Life" from an Essence of the Body, or rolled by an orb) but are separate mods in the data,
// so a target named one of them never let the planner use the other. The simple page lists each such pair
// once, and when solving asks for either: the pair becomes a slot with both as alternatives, each at the
// tiers that reach the number asked for, and the planner takes whichever route is cheaper.
//
// A Perfect Essence's (or an Alloy's) mod pairs the same way when it prints like a rolled mod with its number
// filled in: "+2 to Level of all Spell Skills" (Perfect Essence of Sorcery) is the rolled "+# to Level of all
// Spell Skills" at +2. Guides get that wand mod from the essence for a few exalts; asked as the rolled mod alone,
// the plan rolled for it at ~13x the cost (2026-12-20, 1.0 prices). A Perfect Essence works on a Rare, so these
// pairs also apply where an ordinary essence can't (`perfectOnly`). Both lines stay listed in the picker.
import type { EngineMod, TargetInput } from '../lib/engineTypes.ts';

/** The lowest number a tier's first range allows: "85–99" → 85, "30" → 30; NaN when it has none. */
export function floorOf(range: string): number {
  const m = /-?\d+(?:\.\d+)?/.exec(range);
  return m ? Number(m[0]) : NaN;
}

/** A Perfect Essence's or an Alloy's mod: added on a Rare, a fixed number in its words. */
const isFixedCrafted = (m: EngineMod): boolean => m.source === 'perfect' || m.source === 'alloy';

/** The words with every number written as the rolled mod writes it: "+2 to Level…" → "+# to Level…". */
const asTemplate = (text: string): string => text.replace(/\d+(?:\.\d+)?/g, '#');

/** Whether a fixed crafted mod prints like a rolled one: the same words, or the same words with its numbers filled in. */
const printsAs = (fixed: EngineMod, rolled: EngineMod): boolean =>
  fixed.type === rolled.type && (fixed.text === rolled.text || asTemplate(fixed.text) === rolled.text);

/**
 * Every Perfect Essence or Alloy mod that prints like this rolled mod, or the rolled mod a Perfect Essence's or
 * Alloy's mod prints like. Empty for any other mod.
 */
export function perfectTwinsOf(mod: EngineMod, all: readonly EngineMod[]): EngineMod[] {
  if (mod.source === 'normal') return all.filter((m) => isFixedCrafted(m) && printsAs(m, mod));
  if (isFixedCrafted(mod)) return all.filter((m) => m.source === 'normal' && printsAs(mod, m));
  return [];
}

/**
 * The other halves of a rolled/essence pair: same side, same words, the other source. A number one of them prints and the
 * other rolls is the same place: the rolled "Adds 1 to # Lightning Damage" is what an Essence of Electricity's "Adds # to #
 * Lightning Damage" adds. It was no pair, so a weapon asked for it rolled for what that Essence gives (2026-12-30). An
 * Essence whose levels print two ways is two mods, so a rolled one can have two.
 */
function essenceHalves(mod: EngineMod, all: readonly EngineMod[]): EngineMod[] {
  if (mod.source !== 'normal' && mod.source !== 'essence') return [];
  const other = mod.source === 'normal' ? 'essence' : 'normal';
  return all.filter((m) => m.source === other && m.type === mod.type && (m.text === mod.text || (mod.text.includes('#') && asTemplate(m.text) === asTemplate(mod.text))));
}

/** The first of them. */
export const twinOf = (mod: EngineMod, all: readonly EngineMod[]): EngineMod | undefined => essenceHalves(mod, all)[0];

/** An essence mod the search needn't list: it has a rolled twin, which stands for both. */
export function hiddenTwin(mod: EngineMod, all: readonly EngineMod[]): boolean {
  return mod.source === 'essence' && twinOf(mod, all) !== undefined;
}

/**
 * The lowest numbers a tier gives, one for each number in the mod's words: "Adds # to # Fire Damage" gives two. A number
 * the words print themselves is that number where the tier has no range for it: "+2 to Level of all Spell Skills" is +2, and
 * a Lesser Essence of Electricity's "Adds 1 to # Lightning Damage" (13–19) is 1 and 13. Only the first number was read, so
 * that Essence passed for a tier 1 "1–12 to 202–234" on a bow (2026-12-30).
 */
function tierLows(mod: EngineMod, tier: EngineMod['tiers'][number]): readonly number[] {
  const values = tier.values?.length ? tier.values : tier.range ? [tier.range] : [];
  const said = mod.text.match(/#|\d+(?:\.\d+)?/g) ?? [];
  if (said.length <= values.length || said.filter((x) => x === '#').length !== values.length) return values.map(floorOf);
  let i = 0;
  return said.map((x) => (x === '#' ? floorOf(values[i++]!) : Number(x)));
}

/** Whether every number of `a` is at least the one in the same place of `b`: never where they count different numbers. */
const reaches = (a: readonly number[], b: readonly number[]): boolean => a.length > 0 && a.length === b.length && a.every((x, i) => x >= b[i]!);

/**
 * The twin's tier that asks for the same numbers or more: the worst of its tiers whose low ends all reach the
 * low ends of the tier asked for ("or better" then covers the rest). Undefined when none reaches it.
 */
export function twinTier(mod: EngineMod, tierDisplay: number, twin: EngineMod): number | undefined {
  const asked = mod.tiers.find((t) => t.display === tierDisplay);
  if (!asked) return undefined;
  const need = tierLows(mod, asked);
  const ok = twin.tiers.filter((t) => reaches(tierLows(twin, t), need));
  return ok.length ? Math.max(...ok.map((t) => t.display)) : undefined;
}

/**
 * The solve's targets with each rolled/essence pair asked as either: a lone target becomes a slot of its
 * own holding both; a target already in a slot ("any 2 of these 3") gets its twin added to that slot.
 * `perfectOnly`: only the Perfect Essence and Alloy pairs, for an item an ordinary Essence can't touch (a Rare).
 * `held`: the mods already on the item. An Essence's copy of a wanted mod it holds is that wanted mod, on a Rare too,
 * unless another wanted mod is itself crafted: an item has one crafted mod, so the held copy has to make way for it.
 * `heldOnly`: no other copy is asked for. The item's crafted mod is fractured (`craftedLocked`), so no second one ever fits,
 * and asking for one had the solver refuse the whole craft (2026-12-30).
 */
export function withTwins(
  targets: readonly TargetInput[], all: readonly EngineMod[],
  opts: { readonly perfectOnly?: boolean; readonly held?: readonly string[]; readonly heldOnly?: boolean } = {},
): TargetInput[] {
  const byId = new Map(all.map((m) => [m.id, m]));
  const slotFree = !targets.some((t) => { const s = byId.get(t.modId)?.source; return !t.okay && t.slot === undefined && (s === 'essence' || s === 'perfect' || s === 'alloy'); });
  const holds = (m: EngineMod): boolean => slotFree && opts.held?.includes(m.id) === true;
  const taken = new Set(targets.map((t) => t.modId));
  let nextSlot = Math.max(0, ...targets.map((t) => t.slot ?? 0)) + 1;
  const out: TargetInput[] = [];
  for (const t of targets) {
    const mod = byId.get(t.modId);
    const essences = mod ? essenceHalves(mod, all).filter((x) => !opts.perfectOnly || holds(x)) : [];
    const candidates = (mod ? [...essences, ...perfectTwinsOf(mod, all)] : []).filter((x) => !opts.heldOnly || holds(x));
    const adds: TargetInput[] = [];
    for (const twin of candidates) {
      const tier = !taken.has(twin.id) ? twinTier(mod!, t.tierDisplay, twin) : undefined;
      if (tier === undefined) continue;
      taken.add(twin.id);
      // In a group that needs several, the copy is that same mod: "any 2 of Fire, Cold, Lightning" is not a rolled Fire and
      // an Essence's Fire (part 1 finished on that and part 2 opened at 1 of 2, 2026-12-29). Okay mods are no such list.
      const copy = !t.okay && (t.need ?? 1) > 1 ? { copyOf: t.modId } : {};
      adds.push({ modId: twin.id, tierDisplay: tier, ...(t.need !== undefined ? { need: t.need } : {}), ...copy, ...(t.okay ? { okay: true as const } : {}) });
    }
    if (adds.length === 0) { out.push(t); continue; }
    const slot = t.slot ?? nextSlot++;
    out.push({ ...t, slot }, ...adds.map((a) => ({ ...a, slot })));
  }
  return out;
}

/**
 * What `mod` landing at `tier` is as `wanted`, the mod it prints like: `wanted`'s best tier whose low end it reaches.
 * An Essence's copy of a mod reads on the item as the rolled one does, so the page names it as the one asked for.
 * Undefined when it reaches none.
 */
export function landedAs(mod: EngineMod, tier: number, wanted: EngineMod): number | undefined {
  const at = mod.tiers.find((t) => t.display === tier);
  if (!at) return undefined;
  const low = tierLows(mod, at);
  const ok = wanted.tiers.filter((t) => reaches(low, tierLows(wanted, t)));
  return ok.length ? Math.min(...ok.map((t) => t.display)) : undefined;
}

/** Every twin of a mod, Essence and Perfect Essence or Alloy alike (`withTwins` adds the same ones). */
export const twinsOf = (mod: EngineMod, all: readonly EngineMod[]): EngineMod[] => [...essenceHalves(mod, all), ...perfectTwinsOf(mod, all)];
