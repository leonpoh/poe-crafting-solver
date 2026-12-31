// The Best items pages' facts (public/best-items/, written by best.test.tsx): each item is a craft-library recipe
// (data/simple/recipes.json) whose six modifiers are the ones top players wear most on that kind of item, read from
// the popular builds file (data/popular/<league>.json). Costs are the recipe's grades, worked out by
// tools/recipes/presolve.mjs: never typed here.
import { readFileSync } from 'node:fs';
import { RECIPES, GRADES, costOf, type Recipe, type RecipeCost } from '../simple/recipes.ts';
import { LADDER } from './ladder.ts';
import type { PlanSummary } from './planSummary.ts';

export { LADDER };

interface ItemRow {
  readonly recipe: string; readonly kind: string; readonly kindName: string; readonly name: string; readonly headline: string;
  readonly build: string; readonly group: 'Weapons' | 'Armour' | 'Jewellery'; readonly wornSlot: string;
  readonly strong: string; readonly starter: string;
}
interface Popular {
  readonly league: string; readonly readAt: string; readonly characters: number;
  readonly builds: readonly { readonly slots: readonly { readonly slot: string; readonly rare: number; readonly pool: readonly { readonly modId: string; readonly text: string; readonly wearers: number }[] }[] }[];
}

/** Each saved plan's steps and figures, by plan id (scripts/best-plans.mts): shown only while a recipe still names that plan. */
const SUMMARIES = JSON.parse(readFileSync('data/best/plans.json', 'utf8')) as Readonly<Record<string, PlanSummary>>;
const FILE = JSON.parse(readFileSync('data/best/items.json', 'utf8')) as { readonly popular: string; readonly items: readonly ItemRow[] };
export const POPULAR = JSON.parse(readFileSync(FILE.popular, 'utf8')) as Popular;
/** The day poe.ninja was read, as YYYY-MM-DD. */
export const READ_ON = POPULAR.readAt.slice(0, 10);
export const BUILDS_READ = POPULAR.builds.length;

/** The file names a mod by its base's id ("Daggers/LocalFireDamage"), so the words after the slash are the mod itself;
 *  a single fire, cold or lightning resistance is counted as one, "~elemental-res" (tools/popular: worn as any of the three). */
const POOLED_RES = /^(Fire|Cold|Lightning)Resistance$/;
const modKey = (modId: string): string => {
  const id = modId.includes('/') ? modId.split('/')[1]! : modId;
  return POOLED_RES.test(id) ? '~elemental-res' : id;
};

/** Per slot ("Amulet", "Bows"): the rare items read in it, and how many of them wear each modifier (by its words). */
const slots = new Map<string, { rare: number; byMod: Map<string, number> }>();
for (const b of POPULAR.builds) {
  for (const s of b.slots) {
    const key = s.slot.replace(/^(Weapon|Off hand) — /, '');
    const t = slots.get(key) ?? { rare: 0, byMod: new Map<string, number>() };
    t.rare += s.rare;
    for (const p of s.pool) { const id = modKey(p.modId); t.byMod.set(id, (t.byMod.get(id) ?? 0) + p.wearers); }
    slots.set(key, t);
  }
}

export interface Grade {
  readonly name: (typeof LADDER)[number]['name']; readonly says: string;
  /** The recipe this version crafts, and the library grade it is worked out at. */
  readonly recipe: Recipe; readonly id: string; readonly label: string; readonly cost: RecipeCost | null;
  /** The saved plan's steps and figures, in exalt-equivalents at its own prices; absent until scripts/best-plans.mts reads it. */
  readonly plan?: PlanSummary;
}
export interface BestItem {
  readonly recipe: Recipe;
  readonly kind: string; readonly kindName: string; readonly name: string; readonly headline: string;
  readonly build: string; readonly group: ItemRow['group'];
  /** Rare items read in this slot across the builds (a player in two builds counts twice). */
  readonly worn: number;
  /** Each modifier with the share of those items that carry it, 0..1. */
  readonly shares: readonly { readonly modId: string; readonly share: number; readonly pooled: boolean }[];
  /** Best first: six at tier 1, then the five worn most at tier 1 to 2, then the three worn most (LADDER). */
  readonly grades: readonly Grade[];
}

const recipeOf = (id: string): Recipe => RECIPES.find((r) => r.id === id) ?? (() => { throw new Error(`data/best/items.json: no recipe ${id}`); })();

export const ITEMS: readonly BestItem[] = FILE.items.map((row) => {
  const recipe = recipeOf(row.recipe);
  const slot = slots.get(row.wornSlot);
  if (!slot) throw new Error(`data/best/items.json: no slot ${row.wornSlot} in ${FILE.popular}`);
  return {
    recipe, kind: row.kind, kindName: row.kindName, name: row.name, headline: row.headline, build: row.build, group: row.group,
    worn: slot.rare,
    shares: recipe.mods.map((modId) => ({ modId, share: Math.min(1, (slot.byMod.get(modKey(modId)) ?? 0) / Math.max(1, slot.rare)), pooled: modKey(modId) === '~elemental-res' })),
    grades: LADDER.map((l, i) => {
      const r = i === 0 ? recipe : recipeOf(i === 1 ? row.strong : row.starter);
      if (r.mods.length !== l.count || r.base !== recipe.base || r.mods.some((m) => !recipe.mods.includes(m))) throw new Error(`${r.id}: needs ${l.count} of ${recipe.id}'s modifiers on its base`);
      const g = GRADES.find((x) => x.id === l.grade)!;
      const plan = SUMMARIES[r.grades[g.id]?.share ?? ''];
      return { name: l.name, says: l.says, recipe: r, id: g.id, label: g.label, cost: costOf(r.grades[g.id]), ...(plan ? { plan } : {}) };
    }),
  };
});

/** One entry per kind of item, its versions (one per build) in the file's order. */
export const KINDS: readonly (readonly BestItem[])[] = [...new Map(ITEMS.map((i) => [i.kind, ITEMS.filter((x) => x.kind === i.kind)])).values()];
