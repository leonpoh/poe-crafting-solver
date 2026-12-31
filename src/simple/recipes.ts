// The recipe library: ready crafts a player can browse by slot and budget and open straight into the planner
// (data/simple/recipes.json). "Try an example" and "Popular crafts" read the same list (those with an `example`
// grade). Pure: the game data comes in as an argument, so every function here is tested on the shipped data.
//
// A recipe names its mods only; its GRADE says how good each must be. A grade asks every mod at its floor tier
// or better ("Tier 1 to 2"), capped where it cannot: a mod with fewer tiers than the floor is asked at any tier,
// and one whose better tiers the item level gates is asked at the best tier that level reaches. The card says
// which mods were capped.
//
// A grade's cost is not worked out here. It is a plan a player's browser worked out and shared (sharePlan.ts),
// recorded by the maintainer's script (tools/recipes/fill.mjs) with its bound, price date and divine rate. The
// solve server re-prices it at today's prices where it holds every step (recipePrices.ts, GET /api/recipes); the
// card shows whichever it has with its date, and opening the grade opens that plan, each step at today's prices
// where the server serves them all (SimpleApp `run`, `today`), else exactly as saved.
import file from '../../data/simple/recipes.json';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { limitsOf } from '../../packages/engine/src/item.ts';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import { runesFor, withRunes } from '../../packages/engine/src/runes.ts';
import { baseNameIndex } from '../../packages/engine/src/baseLookup.ts';
import { listDesecrated, listMods, listPerfectEssences } from '../lib/engine.ts';
import { formatBoundedCost, type CostUnit } from '../lib/currency.ts';
import { parsePrice } from '../lib/startingItem.ts';
import { modName } from './words.ts';
import { SHARE_PARAM } from './share.ts';
import { PLAN_PARAM } from './sharePlan.ts';
import { EN_T, type Translator } from '../lib/i18n.ts';

export type Bound = 'exact' | 'lower' | 'upper';
export interface Grade { readonly id: string; readonly label: string; readonly floor: number }
/** What the maintainer recorded for one grade (fill.mjs); every field optional until it is worked out. */
export interface GradeRecord {
  readonly share?: string;
  /** The craft as the share link spells it (share.ts), from the saved plan. */
  readonly craft?: string;
  /** Exalt-equivalents, the white base left out. */
  readonly cost?: number;
  readonly bound?: Bound;
  readonly pricesOf?: string;
  /** Exalts per divine on that day. */
  readonly divine?: number;
}
export interface Recipe {
  readonly id: string;
  readonly title: string;
  /** The white base's in-game name. */
  readonly base: string;
  readonly level: number;
  readonly slot: string;
  readonly mods: readonly string[];
  /** Any `need` of these mods, whichever (a Profit crafts item's fire, cold and lightning resistances, src/lib/pooled.ts):
   *  one slot of alternatives, worked out as "any N of them" and searched on trade the same way. */
  readonly anyOf?: AnyOf;
  /** Mods held at Tier 1 in every grade (a Profit crafts item's skill level and Spirit, src/lib/topTier.ts): the grade
   *  lowers only the others. */
  readonly topTier?: readonly string[];
  readonly runes: readonly string[];
  /** The grade "Try an example" opens; absent for a recipe that is not an example. */
  readonly example?: string;
  readonly grades: Readonly<Record<string, GradeRecord>>;
  /** A ladder-read "Profit crafts" recipe (its reader was removed 2026-12-18; kept so older data still reads): how many of the ladder's top characters wear an item with every one of
   *  its mods on this base, out of how many were read, and the day poe.ninja was read. */
  readonly worn?: Worn;
}
export interface AnyOf { readonly mods: readonly string[]; readonly need: number }
export interface Worn {
  readonly by: number; readonly of: number; readonly read: string;
  /** The classes that wear it most, most first (at most 3); absent when the ladder read named none. */
  readonly classes?: readonly { readonly name: string; readonly n: number }[];
}
export interface RecipesFile { readonly grades: readonly Grade[]; readonly slots: readonly string[]; readonly recipes: readonly Recipe[] }

const BOUNDS: readonly Bound[] = ['exact', 'lower', 'upper'];
const SHARE_ID = /^[A-Za-z0-9_-]{22}$/;

/** The recipes file, read strictly: a field the page relies on that is missing or malformed throws, naming it. */
export function readRecipes(x: unknown): RecipesFile {
  const f = (x ?? {}) as Record<string, unknown>;
  const fail = (what: string): never => { throw new Error(`recipes.json: ${what}`); };
  const str = (v: unknown, what: string): string => (typeof v === 'string' && v.trim() !== '' ? v : fail(`${what} must be text`));
  const strs = (v: unknown, what: string): string[] => (Array.isArray(v) && v.every((s) => typeof s === 'string') ? [...v] : fail(`${what} must be a list of text`));
  if (!Array.isArray(f.grades)) fail('grades must be a list');
  const grades: Grade[] = (f.grades as unknown[]).map((g, i) => {
    const o = (g ?? {}) as Record<string, unknown>;
    const floor = typeof o.floor === 'number' && Number.isInteger(o.floor) && o.floor >= 1 ? o.floor : fail(`grade ${i} needs a whole floor of 1 or more`);
    return { id: str(o.id, `grade ${i} id`), label: str(o.label, `grade ${i} label`), floor };
  });
  const gradeIds = new Set(grades.map((g) => g.id));
  const slots = strs(f.slots, 'slots');
  if (!Array.isArray(f.recipes)) fail('recipes must be a list');
  const seen = new Set<string>();
  const recipes: Recipe[] = (f.recipes as unknown[]).map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const id = str(o.id, `recipe ${i} id`);
    if (seen.has(id)) fail(`recipe ${id} is listed twice`);
    seen.add(id);
    const level = typeof o.level === 'number' && Number.isInteger(o.level) && o.level >= 1 && o.level <= 100 ? o.level : fail(`${id}: level must be 1 to 100`);
    const mods = strs(o.mods, `${id}: mods`);
    if (mods.length === 0) fail(`${id}: mods must name at least one mod`);
    const example = o.example === undefined ? undefined : str(o.example, `${id}: example`);
    if (example !== undefined && !gradeIds.has(example)) fail(`${id}: example names no grade`);
    const g = (o.grades ?? {}) as Record<string, unknown>;
    if (typeof g !== 'object' || Array.isArray(g)) fail(`${id}: grades must be an object`);
    const records: Record<string, GradeRecord> = {};
    for (const [k, v] of Object.entries(g)) {
      if (!gradeIds.has(k)) fail(`${id}: no grade "${k}"`);
      const e = (v ?? {}) as Record<string, unknown>;
      const num = (n: unknown, what: string): number | undefined => (n === undefined ? undefined
        : typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : fail(`${id} ${k}: ${what} must be a number`));
      const text = (s: unknown, what: string): string | undefined => (s === undefined ? undefined : str(s, `${id} ${k}: ${what}`));
      const bound = e.bound === undefined ? undefined : BOUNDS.includes(e.bound as Bound) ? e.bound as Bound : fail(`${id} ${k}: bound must be exact, lower or upper`);
      const rec = { share: text(e.share, 'share'), craft: text(e.craft, 'craft'), cost: num(e.cost, 'cost'), bound, pricesOf: text(e.pricesOf, 'pricesOf'), divine: num(e.divine, 'divine') };
      records[k] = Object.fromEntries(Object.entries(rec).filter(([, val]) => val !== undefined));
    }
    const worn = o.worn === undefined ? undefined : readWorn(o.worn, id, fail);
    return {
      id, title: str(o.title, `${id}: title`), base: str(o.base, `${id}: base`), level, slot: str(o.slot, `${id}: slot`),
      mods, runes: o.runes === undefined ? [] : strs(o.runes, `${id}: runes`), ...(example ? { example } : {}), grades: records,
      ...(worn ? { worn } : {}),
    };
  });
  return { grades, slots, recipes };
}

function readWorn(x: unknown, id: string, fail: (what: string) => never): Worn {
  const o = (x ?? {}) as Record<string, unknown>;
  const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1;
  if (!whole(o.by) || !whole(o.of) || o.by > o.of) fail(`${id}: worn needs whole numbers by <= of`);
  if (typeof o.read !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.read)) fail(`${id}: worn.read must be a date (YYYY-MM-DD)`);
  let classes: { name: string; n: number }[] | undefined;
  if (o.classes !== undefined) {
    if (!Array.isArray(o.classes) || o.classes.length > 3) fail(`${id}: worn.classes must be a list of at most 3`);
    classes = (o.classes as unknown[]).map((c) => {
      const k = (c ?? {}) as Record<string, unknown>;
      if (typeof k.name !== 'string' || k.name.trim() === '' || k.name.length > 60 || !whole(k.n) || k.n > (o.by as number)) fail(`${id}: worn.classes needs a name and a count up to by`);
      return { name: k.name, n: k.n };
    });
  }
  return { by: o.by, of: o.of, read: o.read, ...(classes?.length ? { classes } : {}) };
}

const READ = readRecipes(file);
export const GRADES: readonly Grade[] = READ.grades;
export const SLOTS: readonly string[] = READ.slots;
export const RECIPES: readonly Recipe[] = READ.recipes;

/** The base row a recipe's base name belongs to; undefined when no row, or more than one, claims it. */
export function recipeBaseId(data: PatchData, r: Recipe): string | undefined {
  const ids = baseNameIndex(data).get(r.base.toLowerCase().replace(/\s+/g, ' ').trim()) ?? [];
  return ids.length === 1 ? ids[0] : undefined;
}

/** The mods a recipe may ask for on its base: the rolled pool (with its runes) and the desecrated one. */
function offered(data: PatchData, baseId: string, runes: readonly string[]): Set<string> {
  const own = listMods(data, baseId, runes);
  // Perfect Essence mods too (2026-12-07): the planner works them out (share.ts reads them), and a Profit crafts item
  // is its wearers' whole finished set, which can hold one.
  return new Set([...own.prefixes, ...own.suffixes].filter((m) => m.source === 'normal' || m.source === 'rune').map((m) => m.id)
    .concat(listDesecrated(data, baseId).map((m) => m.id), listPerfectEssences(data, baseId).map((m) => m.id)));
}

/**
 * What is wrong with a recipe against the game data, in words; empty when it is a craft the data allows: the base
 * exists, its runes fit it, every mod is one the base can carry at that item level, the prefixes and suffixes fit
 * `limitsOf` the base with its runes, and no two mods share a family (`familiesOf`).
 */
export function recipeProblems(data: PatchData, r: Recipe, slots: readonly string[] = SLOTS): string[] {
  const out: string[] = [];
  if (!slots.includes(r.slot)) out.push(`slot "${r.slot}" is not one of ${slots.join(', ')}`);
  const baseId = recipeBaseId(data, r);
  const raw = baseId ? data.bases.get(baseId) : undefined;
  if (!baseId || !raw) return [...out, `base "${r.base}" is not exactly one base in the game data`];
  const fit = new Set(runesFor(raw).map((x) => x.id));
  for (const id of r.runes) if (!fit.has(id)) out.push(`rune ${id} does not fit ${r.base}`);
  const base = withRunes(raw, r.runes.filter((id) => fit.has(id)));
  const pool = offered(data, baseId, r.runes.filter((id) => fit.has(id)));
  const families = new Map<string, string>();
  let prefixes = 0;
  let suffixes = 0;
  for (const id of r.mods) {
    const mod = data.mods.get(id);
    if (!mod || !pool.has(id)) { out.push(`${id} is not a mod ${r.base} can carry`); continue; }
    if (!mod.tiers.some((t) => t.ilvl <= r.level)) out.push(`${id} needs a higher item level than ${r.level}`);
    if (mod.type === 'prefix') prefixes++; else suffixes++;
    for (const fam of familiesOf(mod)) {
      const other = families.get(fam);
      if (other) out.push(`${id} and ${other} are of one family (${fam})`);
      families.set(fam, id);
    }
  }
  if (r.anyOf) {
    const { mods: members, need } = r.anyOf;
    if (!Number.isInteger(need) || need < 1 || need > members.length) out.push(`any ${need} of ${members.length} mods`);
    const sides = new Set<string>();
    for (const id of members) {
      const mod = data.mods.get(id);
      if (!mod || !pool.has(id)) { out.push(`${id} is not a mod ${r.base} can carry`); continue; }
      if (r.mods.includes(id)) out.push(`${id} is wanted alone and in a group`);
      if (!mod.tiers.some((t) => t.ilvl <= r.level)) out.push(`${id} needs a higher item level than ${r.level}`);
      sides.add(mod.type);
      // A group's members are alternatives: they may not clash with a mod wanted alone (they could never sit beside
      // it), and the `need` of them that land sit together, so they may not share a family with each other either.
      for (const fam of familiesOf(mod)) if (families.has(fam)) out.push(`${id} and ${families.get(fam)} are of one family (${fam})`);
    }
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const a = data.mods.get(members[i]!); const b = data.mods.get(members[j]!);
        if (a && b && familiesOf(a).some((f) => familiesOf(b).includes(f))) out.push(`${members[i]} and ${members[j]} are of one family`);
      }
    }
    if (sides.size > 1) out.push('a group mixes prefixes and suffixes');
    if (sides.has('prefix')) prefixes += need; else suffixes += need;
  }
  const lim = limitsOf(base);
  if (prefixes > lim.prefixes) out.push(`${prefixes} prefixes, but ${r.base} holds ${lim.prefixes}`);
  if (suffixes > lim.suffixes) out.push(`${suffixes} suffixes, but ${r.base} holds ${lim.suffixes}`);
  return out;
}

/** A mod at its tier; `slot` and `need` for a member of the recipe's `anyOf` (slot 1, any `need` of its members). */
export interface GradeTarget { readonly modId: string; readonly tierDisplay: number; readonly slot?: number; readonly need?: number }
/** A mod asked at a worse tier than the grade's floor: it has fewer tiers, or the item level gates the better ones. */
export interface Capped { readonly modId: string; readonly why: 'tiers' | 'level'; readonly tierDisplay: number }

/** Each mod's tier for a grade (display numbering, 1 = best), and which were capped. */
export function gradeTargets(data: PatchData, r: Recipe, gradeId: string): { targets: GradeTarget[]; capped: Capped[] } {
  const floor = GRADES.find((g) => g.id === gradeId)?.floor ?? 1;
  const targets: GradeTarget[] = [];
  const capped: Capped[] = [];
  const add = (modId: string, group?: { slot: number; need: number }): void => {
    const tiers = data.mods.get(modId)?.tiers ?? [];
    const n = tiers.length;
    if (n === 0) return;
    // Tiers are kept worst first; display d is tiers[n - d]. The best one the item level reaches:
    let best = n;
    for (let d = 1; d <= n; d++) if (tiers[n - d]!.ilvl <= r.level) { best = d; break; }
    const own = r.topTier?.includes(modId) ? 1 : floor;
    const tierDisplay = Math.max(Math.min(own, n), best);
    targets.push({ modId, tierDisplay, ...(group ?? {}) });
    if (best > own) capped.push({ modId, why: 'level', tierDisplay });
    else if (n < own) capped.push({ modId, why: 'tiers', tierDisplay });
  };
  for (const modId of r.mods) add(modId);
  if (r.anyOf) for (const modId of r.anyOf.mods) add(modId, { slot: 1, need: r.anyOf.need });
  return { targets, capped };
}

/** What the planner is loaded with when a grade is opened without a saved plan. */
export interface RecipeCraft {
  readonly baseId: string;
  readonly baseName: string;
  readonly level: number;
  readonly runes: readonly string[];
  readonly targets: readonly GradeTarget[];
}
export function recipeCraft(data: PatchData, r: Recipe, gradeId: string): RecipeCraft {
  return { baseId: recipeBaseId(data, r) ?? '', baseName: r.base, level: r.level, runes: [...r.runes], targets: gradeTargets(data, r, gradeId).targets };
}

/** The planner's targets for a craft opened from a recipe: each mod at its tier, and a group's members (Profit crafts'
 *  fire, cold or lightning resistance) with their slot and how many it needs, so it is worked out as "any N of them". */
export function craftTargets(c: RecipeCraft): { modId: string; tierDisplay: number; slot?: number; need?: number }[] {
  return c.targets.map((t) => ({ modId: t.modId, tierDisplay: t.tierDisplay, ...(t.slot !== undefined ? { slot: t.slot, need: t.need ?? 1 } : {}) }));
}

// ── Costs ────────────────────────────────────────────────────────────────────

export interface RecipeCost { readonly exalts: number; readonly bound: Bound; readonly divine: number; readonly div: number; readonly pricesOf: string }

/** A grade's recorded cost; null until it is worked out, and unless it carries the rate and date it was made at. */
export function costOf(rec: GradeRecord | undefined): RecipeCost | null {
  if (!rec || rec.cost === undefined || !rec.bound || !rec.divine || !rec.pricesOf) return null;
  return { exalts: rec.cost, bound: rec.bound, divine: rec.divine, div: rec.cost / rec.divine, pricesOf: rec.pricesOf };
}

/**
 * A card's grades grouped by the prices their costs are at: `today` when the page's own sheet (its date), else the
 * day. In the order of GRADES; a grade with no cost is in no group.
 */
export function priceGroups(r: Recipe, today: string | undefined): { today: boolean; date: string; grades: string[] }[] {
  const out: { today: boolean; date: string; grades: string[] }[] = [];
  for (const g of GRADES) {
    const c = costOf(r.grades[g.id]);
    if (!c) continue;
    const isToday = !!today && c.pricesOf === today;
    const at = out.find((x) => x.date === c.pricesOf);
    if (at) at.grades.push(g.id); else out.push({ today: isToday, date: c.pricesOf, grades: [g.id] });
  }
  return out;
}

/** "about 212 div", "at most 13,216 div", "at least 40 div": in divine at the day's own rate, bound first. */
export function costWords(c: RecipeCost, T: Translator = EN_T): string {
  const unit: CostUnit = { key: 'divine', label: 'div', perExalt: c.divine };
  const s = formatBoundedCost(c.bound, c.exalts, undefined, unit);
  return s.startsWith('≤ ') ? T.t('cost.atMost', { cost: s.slice(2) }) : s.startsWith('≥ ') ? T.t('cost.atLeast', { cost: s.slice(2) }) : T.t('cost.about', { cost: s });
}

/** A recipe's, grade's or slot's name in the page's language: its catalog key's words, else the data's own (English). */
export function namedIn(T: Translator, key: string, fallback: string): string {
  const s = T.t(key);
  return s === key ? fallback : s;
}

/** The saved plan's share link (share.ts, sharePlan.ts), or null when the grade has none (or a malformed one). */
export function shareLink(rec: GradeRecord | undefined, loc: { origin: string; pathname: string }): string | null {
  if (!rec?.share || !SHARE_ID.test(rec.share) || !rec.craft || !/^[A-Za-z0-9_-]{1,20000}$/.test(rec.craft)) return null;
  return `${loc.origin}${loc.pathname}?${SHARE_PARAM}=${rec.craft}&${PLAN_PARAM}=${rec.share}`;
}

// ── Cards, filters and sort ──────────────────────────────────────────────────

export interface RecipeView {
  readonly recipe: Recipe;
  readonly baseId: string;
  readonly mods: readonly { readonly id: string; readonly text: string; readonly side: 'prefix' | 'suffix'; readonly desecrated: boolean }[];
  /** Everything the text search reads, lower case. */
  readonly haystack: string;
}

export function recipeView(data: PatchData, r: Recipe): RecipeView {
  const mods = r.mods.map((id) => {
    const m = data.mods.get(id);
    return { id, text: m?.text ? modName(m) : id, side: m?.type ?? 'prefix', desecrated: m?.source === 'desecrated' };
  });
  const anyOf = (r.anyOf?.mods ?? []).map((id) => { const m = data.mods.get(id); return m?.text ? modName(m) : id; });
  return { recipe: r, baseId: recipeBaseId(data, r) ?? '', mods, haystack: [r.title, r.base, r.slot, ...mods.map((m) => m.text), ...anyOf].join(' ').toLowerCase() };
}

export type Sort = 'cheap' | 'dear' | 'az';
export interface Filters { readonly text: string; readonly slot: string; readonly grade: string; readonly budget: string; readonly sort: Sort }
export const NO_FILTERS: Filters = { text: '', slot: '', grade: '', budget: '', sort: 'cheap' };

/** The budget box in divine (`parsePrice`: "0,5" is a half); undefined when empty or not a number. */
export const budgetOf = (f: Filters): number | undefined => (f.budget.trim() === '' ? undefined : parsePrice(f.budget));

/**
 * A cost against the budget: 'unknown' while there is no cost; with no budget every cost is 'within'. A bound says
 * only one side: "at most X" (`upper`) is within when X is and unknown above the budget, "at least X" (`lower`) is
 * over when X is and unknown under it. Calling "at most 120 div" over a 100 div budget stated what the app can't know.
 */
export function budgetStatus(c: RecipeCost | null | undefined, budget: number | undefined): 'within' | 'over' | 'unknown' {
  if (!c) return 'unknown';
  if (budget === undefined) return 'within';
  const within = c.div <= budget;
  if (c.bound === 'upper') return within ? 'within' : 'unknown';
  if (c.bound === 'lower') return within ? 'unknown' : 'over';
  return within ? 'within' : 'over';
}

/** A grade against the budget (`budgetStatus`). */
export function gradeStatus(v: RecipeView, gradeId: string, budget: number | undefined): 'within' | 'over' | 'unknown' {
  return budgetStatus(costOf(v.recipe.grades[gradeId]), budget);
}

const considered = (f: Filters): string[] => (f.grade ? [f.grade] : GRADES.map((g) => g.id));

/**
 * The recipes the filters keep: every word of the text in the title, base, slot or mod text; the slot; and under
 * a budget, a recipe with a considered grade within it, or one not worked out yet (shown as "cost unknown").
 */
export function filterRecipes(views: readonly RecipeView[], f: Filters): RecipeView[] {
  const words = f.text.toLowerCase().split(/\s+/).filter(Boolean);
  const budget = budgetOf(f);
  return views.filter((v) => words.every((w) => v.haystack.includes(w))
    && (!f.slot || v.recipe.slot === f.slot)
    && (budget === undefined || considered(f).some((g) => gradeStatus(v, g, budget) !== 'over')));
}

/** The cost a recipe sorts by: its cheapest considered grade with a cost, in divine; undefined when none has one. */
export function sortCost(v: RecipeView, f: Filters): number | undefined {
  const known = considered(f).map((g) => costOf(v.recipe.grades[g])?.div).filter((d): d is number => d !== undefined);
  return known.length ? Math.min(...known) : undefined;
}

/** Cheapest or dearest first (recipes with no cost last, either way), or A to Z by title. */
export function sortRecipes(views: readonly RecipeView[], f: Filters): RecipeView[] {
  const byTitle = (a: RecipeView, b: RecipeView): number => a.recipe.title.localeCompare(b.recipe.title);
  if (f.sort === 'az') return [...views].sort(byTitle);
  const sign = f.sort === 'dear' ? -1 : 1;
  return [...views].sort((a, b) => {
    const x = sortCost(a, f);
    const y = sortCost(b, f);
    if (x === undefined || y === undefined) return x === y ? byTitle(a, b) : x === undefined ? 1 : -1;
    return x === y ? byTitle(a, b) : sign * (x - y);
  });
}
