// The craft library as the player browses it (RecipeLibrary.tsx): the hand-picked recipes (recipes.ts) and the crafts
// players worked out from a white base that the solve server lists (libraryData.ts), read as one list of entries, with
// the search, filters and sorts the page offers, a cost's trend over the week, the crafts one mod away, and the crafts
// a player saved in this browser. Pure, but for the saved list's storage: tested on the shipped data.
import type { PatchData } from '../../packages/engine/src/types.ts';
import { PREFS_PREFIX } from '../lib/currencyPrefs.ts';
import { isPlainBase } from '../lib/plainBase.ts';
import { decodeCraft, fingerprint } from './share.ts';
import { modName, modWords } from './words.ts';
import { currentText, SAME, type TextTranslator } from '../lib/gameText.ts';
import { pooledLine } from '../lib/pooled.ts';
import type { ItemStats } from '../../packages/engine/src/itemStats.ts';
import { orBetter, statsFor } from './itemStatLines.ts';
import {
  GRADES, SLOTS, budgetOf, budgetStatus, costOf, gradeTargets, type Filters as RecipeFilters, type RecipeCost, type RecipeView, type Worn,
} from './recipes.ts';
import type { DayCost, LibraryData, PlayerCraft } from './libraryData.ts';

export type Source = 'pick' | 'player';
export interface EntryMod {
  /** What the modifier filter matches on: the same words on another base are the same modifier to a player. */
  readonly key: string;
  readonly id: string;
  readonly text: string;
  readonly side: 'prefix' | 'suffix';
  readonly desecrated: boolean;
  /** A player's craft asks each mod at this tier or better (1 = best); a recipe's grade says it instead. */
  readonly tier?: number;
  /** Any `need` of these mods as one line (`id` is the first): a recipe's `anyOf`, or a group in a player's craft, whose
   *  `members` are each a mod with a tier of its own. */
  readonly anyOf?: { readonly need: number; readonly ids: readonly string[]; readonly members?: readonly EntryMod[] };
}
/** Every mod named, a player's groups taken apart: what the filters, the kinds of mod and the tiers read. */
export const eachMod = (mods: readonly EntryMod[]): EntryMod[] => mods.flatMap((m) => m.anyOf?.members ?? [m]);
/** How many mods the finished item needs: any `need` of a group, not all of it. */
export const modCount = (mods: readonly EntryMod[]): number => mods.reduce((n, m) => n + (m.anyOf?.need ?? 1), 0);

/** The planner's choices a player's craft was worked out with, which its card does not show by themselves. */
export interface CraftOptions {
  readonly spare: boolean;
  readonly split: 'auto' | 'prefixes' | 'suffixes';
  readonly fracture: boolean;
  readonly whittle: boolean;
  /** Runes in it, and the quality asked for (absent: the usual one). */
  readonly runes: number;
  readonly quality?: number;
}
export interface EntryGrade {
  /** A recipe grade's id; a player's craft has one, `asked`. */
  readonly id: string;
  readonly cost: RecipeCost | null;
  /** Its cost day by day this week, oldest first (the server's, when it has them). */
  readonly history: readonly DayCost[];
}
export interface Entry {
  /** `pick:<recipe id>` or `player:<server id>`: what the saved list keeps. */
  readonly key: string;
  readonly source: Source;
  readonly title: string;
  /** The white base's in-game name, when known. */
  readonly base: string;
  readonly baseId: string;
  /** The base's category ("Body_Armours"): the item type the filter offers. */
  readonly type: string;
  /** One of SLOTS. */
  readonly slot: string;
  readonly level: number;
  readonly mods: readonly EntryMod[];
  /** The game's tags of its mods (life, fire, minion…), for the "Kind of mod" chips. */
  readonly tags?: readonly string[];
  readonly grades: readonly EntryGrade[];
  /** Opens in 30 days, counted once a player a day (craftIndex.mjs); 0 when the server has no count. */
  readonly opens: number;
  /** The day it was first seen ('' for a recipe). */
  readonly first: string;
  readonly recipe?: RecipeView;
  /** A player's craft: its link's craft code (share.ts). */
  readonly craft?: string;
  /** A player's craft on a kind of base, not one by name: what it defends with, and an ordinary base of the kind (the one
   *  the planner draws), for the card's picture. */
  readonly kind?: { readonly defences: readonly Defence[]; readonly like?: string };
  readonly options?: CraftOptions;
  /** The choices that set it apart from another card with the same base, level, mods and tiers (`apart`). */
  readonly differs?: readonly (keyof CraftOptions)[];
  /** Everything the search reads, lower case. */
  readonly haystack: string;
  /** What `haystack` was made of, as shown: the search reads them in the page's language too (`localHay`). */
  readonly parts?: readonly string[];
  /** A "Profit crafts" recipe: how many of the ladder's top characters wear it (recipes.ts `Worn`). */
  readonly worn?: Worn;
  /** The finished item's numbers (DPS, defences) by grade id, lowest and highest rolls (itemStatLines.ts); a grade
   *  is missing when its base has none to show (a ring, a base the data does not know). */
  readonly stats?: Readonly<Record<string, EntryStats>>;
}
export interface EntryStats { readonly low: ItemStats; readonly high: ItemStats }

/** The id of an entry's name on the page: what its card is called by, and what Back scrolls to (historyEntry.ts). */
export const cardId = (key: string): string => `lib-${key.replace(/[^A-Za-z0-9_-]/g, '-')}`;

/** The id of a player's craft's one grade. */
export const ASKED = 'asked';

const JEWELLERY = new Set(['Amulets', 'Rings', 'Belts']);
const ARMOUR = new Set(['Body_Armours', 'Boots', 'Gloves', 'Helmets', 'Shields', 'Bucklers', 'Foci']);
/** Which of the library's slots a base's category sits in. */
export function slotOf(category: string): string {
  const s = category === 'Jewels' ? 'Jewel' : JEWELLERY.has(category) ? 'Jewellery' : ARMOUR.has(category) ? 'Armour' : 'Weapon';
  return SLOTS.includes(s) ? s : SLOTS[0] ?? s;
}

export type Defence = 'str' | 'dex' | 'int';
/** What each part of a base row's id ("Boots_dex_int") says it defends with, in the game's words. */
const DEFENCE_WORDS: Readonly<Record<Defence, string>> = { str: 'Armour', dex: 'Evasion', int: 'Energy Shield' };
const isDefence = (s: string): s is Defence => s in DEFENCE_WORDS;

const modKey = (text: string): string => text.toLowerCase();

function modOf(data: PatchData, id: string, tier?: number): EntryMod {
  const m = data.mods.get(id);
  // The key stays the plain text's: a saved filter holds it.
  return { key: modKey(modWords(m?.text ?? id)), id, text: m?.text ? modName(m) : id, side: m?.type ?? 'prefix', desecrated: m?.source === 'desecrated', ...(tier !== undefined ? { tier } : {}) };
}

const hay = (parts: readonly string[]): string => parts.join(' ').toLowerCase().replace(/_/g, ' ');

/** A hand-picked recipe as an entry, with the server's opens and costs by grade ("recipe/grade"), when it sent them. */
export function pickEntry(data: PatchData, v: RecipeView, stats?: LibraryData['recipes']): Entry {
  const r = v.recipe;
  const type = data.bases.get(v.baseId)?.category ?? '';
  const mods = r.mods.map((id) => modOf(data, id));
  if (r.anyOf && r.anyOf.mods.length > 0) {
    const ids = r.anyOf.mods;
    const text = modWords(pooledLine(ids.map((id) => data.mods.get(id)?.text ?? id)));
    mods.push({ ...modOf(data, ids[0]!), key: modKey(text), text, anyOf: { need: r.anyOf.need, ids } });
  }
  const every = GRADES.map((g) => ({ id: g.id, cost: costOf(r.grades[g.id]), history: stats?.get(`${r.id}/${g.id}`)?.history ?? [] }));
  // Only the grades worked out ahead of time (tools/recipes/presolve.mjs), so every button on the card has a cost
  // (the maintainer's call, 2026-12-05); a recipe with none yet offers every grade, each worked out on opening.
  const priced = every.filter((g) => g.cost);
  const grades = priced.length > 0 ? priced : every;
  const opens = GRADES.reduce((n, g) => n + (stats?.get(`${r.id}/${g.id}`)?.opens ?? 0), 0);
  const parts = [r.title, r.base, r.slot, type, ...mods.map((m) => m.text)];
  return {
    key: `pick:${r.id}`, source: 'pick', title: r.title, base: r.base, baseId: v.baseId, type, slot: r.slot, level: r.level, mods, grades, opens,
    first: '', recipe: v, haystack: hay(parts), parts, ...(r.worn ? { worn: r.worn } : {}),
  };
}

/** A player's craft as an entry; null when its code is not a craft from a white base today's data reads whole. */
export function playerEntry(data: PatchData, c: PlayerCraft): Entry | null {
  const d = decodeCraft(c.craft, data);
  if (!d || d.dropped > 0 || d.craft.startMode !== 'white' || d.craft.targets.length === 0) return null;
  const raw = data.bases.get(d.craft.baseId);
  if (!raw) return null;
  const type = raw.category;
  const base = d.craft.baseName ?? '';
  const mods: EntryMod[] = [];
  for (const t of d.craft.targets) {
    const m = modOf(data, t.modId, t.tierDisplay);
    // A group of mods, any `need` of them: one line, where its first member stands. A total resistance (pseudo.ts) is
    // one too: any one of the mods that reach its number, each at the tiers that do. Where only one does, it is that mod.
    const members = t.slot === undefined ? [] : d.craft.targets.filter((x) => x.slot === t.slot).map((x) => modOf(data, x.modId, x.tierDisplay));
    if (members.length < 2) { mods.push(m); continue; }
    if (members[0]!.id !== t.modId) continue;
    const need = t.need ?? 1;
    const text = members.map((x) => x.text).join(', ');
    mods.push({ key: modKey(`any ${need} of ${members.map((x) => x.text).sort().join(', ')}`), id: m.id, text, side: m.side, desecrated: members.every((x) => x.desecrated),
      anyOf: { need, ids: members.map((x) => x.id), members } });
  }
  if (mods.length === 0) return null;
  const cost: RecipeCost = { exalts: c.cost.cost, bound: c.cost.bound, divine: c.cost.divine, div: c.cost.cost / c.cost.divine, pricesOf: c.cost.pricesOf };
  // A row with one base is that base; any other is named by its kind, and drawn as an ordinary base of it.
  const named = (raw.bases ?? []).filter(isPlainBase);
  const title = base || (named.length === 1 ? named[0]! : typeWords(type));
  const defences = raw.id.slice(type.length).split('_').filter(isDefence);
  const kind = base ? undefined : { defences: title === typeWords(type) ? defences : [], ...(named[0] ? { like: named[0] } : {}) };
  const { spare, split, fracture, whittle, runes, quality } = d.craft;
  const options: CraftOptions = { spare, split, fracture, whittle, runes: runes.length, ...(quality !== undefined ? { quality } : {}) };
  const parts = [title, base, slotOf(type), type, ...(kind?.defences ?? []).map((x) => DEFENCE_WORDS[x]), ...eachMod(mods).map((m) => m.text)];
  return {
    key: `player:${c.id}`, source: 'player', title, base, baseId: d.craft.baseId, type, slot: slotOf(type), level: d.craft.level, mods,
    grades: [{ id: ASKED, cost, history: c.history }], opens: c.opens, first: c.first, craft: c.craft, options, ...(kind ? { kind } : {}),
    haystack: hay(parts), parts,
  };
}

/** An item type as a player reads it: the data writes "TwoHand_Swords". */
export const typeWords = (type: string): string => type.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');

/**
 * Two players' crafts can ask for the same item, mods and tiers and still be two crafts: worked out with other choices
 * (which side first, what the other slots may hold, the Fracturing Orb or the Omen of Whittling left out), so at other
 * costs. The server lists a craft once per set of choices (craftIndex.mjs `craftId`), so cards that look alike are never
 * copies: each names the choices that set it apart.
 */
function apart(players: readonly Entry[]): Map<string, (keyof CraftOptions)[]> {
  const alike = new Map<string, Entry[]>();
  for (const e of players) {
    const mods = e.mods.map((m) => (m.anyOf?.members ? `${m.key}@${m.anyOf.members.map((x) => `${x.key}${x.tier}`).sort().join()}` : `${m.key}@${m.tier}`)).sort();
    const look = JSON.stringify([e.title, e.baseId, e.level, mods]);
    const at = alike.get(look);
    if (at) at.push(e); else alike.set(look, [e]);
  }
  const out = new Map<string, (keyof CraftOptions)[]>();
  for (const group of alike.values()) {
    if (group.length < 2) continue;
    const fields = (['split', 'spare', 'fracture', 'whittle', 'runes', 'quality'] as const).filter((k) => new Set(group.map((e) => e.options?.[k])).size > 1);
    for (const e of group) out.set(e.key, fields);
  }
  return out;
}

/** Every entry: the recipes, then the players' crafts that are not a recipe's grade (the server leaves those out). */
export function entriesOf(data: PatchData, views: readonly RecipeView[], lib: LibraryData | null): Entry[] {
  const picks = views.map((v) => pickEntry(data, v, lib?.recipes));
  const players = (lib?.crafts ?? []).map((c) => playerEntry(data, c)).filter((e): e is Entry => e !== null);
  const differs = apart(players);
  // Each entry's kinds of mod, from the game's own tags.
  const tagsOf = (e: Entry): string[] => [...new Set(eachMod(e.mods).flatMap((m) => data.mods.get(m.id)?.tags ?? []))];
  return [...picks, ...players].map((e) => ({ ...e, tags: tagsOf(e), stats: statsByGrade(data, e), ...(differs.has(e.key) ? { differs: differs.get(e.key)! } : {}) }));
}

/** Each mod's tier a grade asks for (display numbering, 1 = best): a recipe's from its grade, a player's craft's own. */
export function gradeTiers(data: PatchData, e: Entry, gradeId: string): Map<string, number> {
  const r = e.recipe?.recipe;
  return new Map<string, number>(r && gradeId !== ASKED
    ? gradeTargets(data, r, gradeId).targets.map((x) => [x.modId, x.tierDisplay])
    : eachMod(e.mods).flatMap((m) => (m.tier !== undefined ? [[m.id, m.tier] as [string, number]] : [])));
}

/** The finished item's numbers at each grade: every mod at its grade's tier "or better", so from that tier's lowest
 *  roll to the highest of the best tier the craft's item level rolls, as the planner's finished box reads them. */
function statsByGrade(data: PatchData, e: Entry): Record<string, EntryStats> {
  const out: Record<string, EntryStats> = {};
  for (const g of e.grades) {
    const tiers = gradeTiers(data, e, g.id);
    const s = statsFor(data, e.base || undefined, e.mods.flatMap((m) => {
      const tier = m.tier ?? tiers.get(m.id);
      // Which of a group's mods lands is not known: none of them moves the numbers.
      return tier === undefined || m.anyOf ? [] : [orBetter(data, m.id, tier, e.level)];
    }));
    if (s) out[g.id] = s;
  }
  return out;
}

// ── Search, filters and sort ─────────────────────────────────────────────────

/** Short words players type, and what they stand for in the game's words. */
export const ALIASES: Readonly<Record<string, string>> = {
  ms: 'movement speed', movespeed: 'movement speed', es: 'energy shield', crit: 'critical', res: 'resistance', resist: 'resistance',
  as: 'attack speed', cs: 'cast speed', hp: 'life', phys: 'physical', ele: 'elemental', dmg: 'damage', dex: 'dexterity',
  str: 'strength', int: 'intelligence', regen: 'regeneration', spd: 'speed', mana: 'mana', armor: 'armour',
};

/** Does one typed word match? At the start of a word, as its short form stands for, or without a plural's s. */
function wordMatches(haystack: string, w: string): boolean {
  const alias = ALIASES[w];
  if (alias && haystack.includes(alias)) return true;
  const at = (x: string): boolean => new RegExp(`(^|[^a-z0-9])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(haystack);
  if (at(w)) return true;
  return w.length > 3 && w.endsWith('s') && at(w.slice(0, -1));
}

/** Every word typed matches the entry (`wordMatches`); an empty search matches all. */
export function textMatches(e: Entry, text: string): boolean {
  const local = localHay(e);
  return text.toLowerCase().split(/\s+/).filter(Boolean).every((w) => wordMatches(e.haystack, w) || (local !== null && wordMatches(local, w)));
}

const LOCAL = new WeakMap<Entry, { tr: TextTranslator; hay: string }>();
/** An entry's words in the page's language (gameText: the game's names and mod lines, the site's sentences); null in English. */
function localHay(e: Entry): string | null {
  const tr = currentText();
  if (tr === SAME || !e.parts) return null;
  const kept = LOCAL.get(e);
  if (kept?.tr === tr) return kept.hay;
  const said = hay(e.parts.map((p) => tr.mod(p) ?? tr.name(p) ?? tr.say(p))).replace(/\u2060/g, '').replace(/\u2011/g, '-');
  LOCAL.set(e, { tr, hay: said });
  return said;
}

export type Sort = 'cheap' | 'dear' | 'profit' | 'return' | 'sells' | 'worn' | 'popular' | 'new' | 'dps' | 'defence' | 'az';
/** 'profit', 'return' and 'sells' need the shared price list (libraryProfit.ts `sortByProfit`, `sortByReturn`, `sortBySell`); without it they
 *  read as 'cheap'. 'worn': the "Profit crafts" ladder count, most worn first. */
export const SORTS: readonly Sort[] = ['cheap', 'dear', 'profit', 'return', 'sells', 'worn', 'popular', 'new', 'dps', 'defence', 'az'];
/** 'worn': the "Profit crafts" section, the recipes the ladder's top characters wear (Entry `worn`). */
export type SourceFilter = 'all' | Source | 'worn';
export const SOURCE_FILTERS: readonly SourceFilter[] = ['all', 'pick', 'player', 'worn'];
export interface Filters {
  readonly text: string;
  readonly source: SourceFilter;
  /** Base categories; none = every type. */
  readonly types: readonly string[];
  /** Modifier keys (`EntryMod.key`); none = any. */
  readonly mods: readonly string[];
  /** `all`: an entry has every picked modifier; `any`: at least one. */
  readonly mode: 'all' | 'any';
  /** Kinds of mod (game tags) an entry must all have among its mods; none = any. */
  readonly tags: readonly string[];
  readonly grade: string;
  readonly budget: string;
  readonly sort: Sort;
}
export const NO_FILTERS: Filters = { text: '', source: 'all', types: [], mods: [], mode: 'all', tags: [], grade: '', budget: '', sort: 'cheap' };

const asRecipeFilters = (f: Filters): RecipeFilters => ({ text: f.text, slot: '', grade: f.grade, budget: f.budget, sort: 'cheap' });
export const budgetIn = (f: Filters): number | undefined => budgetOf(asRecipeFilters(f));

/** A player's craft fits the grade picked when every mod it asks for does: "Tier 1 to 2" keeps one asking for tier 1 or
 *  2 of each. A recipe is offered at every grade, so it always fits. */
const fitsGrade = (e: Entry, f: Filters): boolean => {
  const floor = GRADES.find((g) => g.id === f.grade)?.floor;
  return e.source !== 'player' || floor === undefined || eachMod(e.mods).every((m) => m.tier === undefined || m.tier <= floor);
};

/** The grades a filter asks about: a player's craft has one (whether it fits the grade picked is `fitsGrade`'s to say). */
export function consideredGrades(e: Entry, f: Filters): EntryGrade[] {
  return e.source === 'player' || !f.grade ? [...e.grades] : e.grades.filter((g) => g.id === f.grade);
}

/** A grade against the budget (`budgetStatus`: a bound says only one side of it). */
export function statusOf(g: EntryGrade, budget: number | undefined): 'within' | 'over' | 'unknown' {
  return budgetStatus(g.cost, budget);
}

const hasMods = (e: Entry, f: Filters): boolean => {
  if (f.mods.length === 0) return true;
  const own = new Set(eachMod(e.mods).map((m) => m.key));
  return f.mode === 'all' ? f.mods.every((k) => own.has(k)) : f.mods.some((k) => own.has(k));
};
const hasType = (e: Entry, f: Filters): boolean => f.types.length === 0 || f.types.includes(e.type);
/** Every filter but the item types and the modifiers: what their counts are counted over. */
const sourceMatches = (e: Entry, f: Filters): boolean => (f.source === 'all' ? true : f.source === 'worn' ? e.worn !== undefined : e.source === f.source);
const baseFilter = (e: Entry, f: Filters, budget: number | undefined): boolean => sourceMatches(e, f)
  && fitsGrade(e, f)
  && textMatches(e, f.text)
  && f.tags.every((tag) => e.tags?.includes(tag))
  && (budget === undefined || consideredGrades(e, f).some((g) => statusOf(g, budget) !== 'over'));

/**
 * The entries the filters keep: the source; how good the mods must be (`fitsGrade`); every word of the search; under a budget, one with a considered grade
 * within it, or a bound that may fit it (shown as "cost unknown"); one of the item types picked; the modifiers picked.
 */
export function filterEntries(entries: readonly Entry[], f: Filters): Entry[] {
  const budget = budgetIn(f);
  return entries.filter((e) => baseFilter(e, f, budget) && hasType(e, f) && hasMods(e, f));
}

export interface Choice { readonly key: string; readonly count: number }
/** Each kind of mod offered (`offered`, in order) and how many entries the filters leave that have it; a kind no
 *  entry has is left out, unless it is picked. */
export function tagChoices(entries: readonly Entry[], f: Filters, offered: readonly string[]): Choice[] {
  const budget = budgetIn(f);
  const kept = entries.filter((e) => baseFilter(e, f, budget) && hasType(e, f) && hasMods(e, f));
  return offered.map((key) => ({ key, count: kept.filter((e) => e.tags?.includes(key)).length }))
    .filter((c) => c.count > 0 || f.tags.includes(c.key));
}

/** How hard a craft is, by how many mods it asks for (`modCount`): 1–2 easy, 3–4 medium, 5 hard, 6 or more expert. */
export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';
export const difficultyOf = (e: Pick<Entry, 'mods'>): Difficulty => {
  const n = modCount(e.mods);
  return n <= 2 ? 'easy' : n <= 4 ? 'medium' : n === 5 ? 'hard' : 'expert';
};
/** Each item type and how many entries the other filters leave of it, in the order of SLOTS then by name. */
export function typeChoices(entries: readonly Entry[], f: Filters): { slot: string; types: Choice[] }[] {
  const budget = budgetIn(f);
  const all = new Map<string, string>();
  for (const e of entries) if (e.type) all.set(e.type, e.slot);
  const counts = new Map<string, number>();
  for (const e of entries) if (baseFilter(e, f, budget) && hasMods(e, f)) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
  return SLOTS.map((slot) => ({
    slot,
    types: [...all].filter(([, s]) => s === slot).map(([key]) => ({ key, count: counts.get(key) ?? 0 })).sort((a, b) => a.key.localeCompare(b.key)),
  })).filter((g) => g.types.length > 0);
}

export interface ModChoice extends Choice { readonly text: string; readonly side: EntryMod['side']; readonly desecrated: boolean }
/**
 * The modifiers to pick from: those whose words match `find`, the most common under the other filters first, at
 * most `max`; a picked one is always listed.
 */
export function modChoices(entries: readonly Entry[], f: Filters, find: string, max = 14): ModChoice[] {
  const budget = budgetIn(f);
  const seen = new Map<string, EntryMod>();
  for (const e of entries) for (const m of eachMod(e.mods)) if (!seen.has(m.key)) seen.set(m.key, m);
  const counts = new Map<string, number>();
  for (const e of entries) {
    if (!baseFilter(e, f, budget) || !hasType(e, f)) continue;
    for (const k of new Set(eachMod(e.mods).map((m) => m.key))) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const all = [...seen.values()].map((m) => ({ key: m.key, text: m.text, side: m.side, desecrated: m.desecrated, count: counts.get(m.key) ?? 0 }));
  const hit = all.filter((m) => !f.mods.includes(m.key) && words.every((w) => wordMatches(m.key, w)))
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text));
  return [...all.filter((m) => f.mods.includes(m.key)), ...hit].slice(0, Math.max(max, f.mods.length));
}

/** The grade an entry sorts and trends by: its cheapest considered grade with a cost; undefined when none has one. */
export function leadGrade(e: Entry, f: Filters): EntryGrade | undefined {
  let best: EntryGrade | undefined;
  for (const g of consideredGrades(e, f)) if (g.cost && (!best || g.cost.div < best.cost!.div)) best = g;
  return best;
}

/** The grade a card prints its numbers for: the one the page's "How good the mods must be" switch picks, else the
 *  card's leading grade (the cheapest it knows), else its first. */
export function shownGrade(e: Entry, f: Filters): EntryGrade | undefined {
  return e.grades.find((g) => g.id === f.grade) ?? leadGrade(e, f) ?? e.grades[0];
}

/** The number a stat sort reads, halfway between the lowest and highest rolls: the total damage per second, or
 *  armour + evasion + energy shield + ward. Undefined when the item has none (a ring for DPS, a bow for defence). */
export function statSortValue(e: Entry, f: Filters, sort: 'dps' | 'defence'): number | undefined {
  const g = shownGrade(e, f);
  const s = g ? e.stats?.[g.id] : undefined;
  if (!s) return undefined;
  const of = (x: ItemStats): number | undefined => (sort === 'dps'
    ? x.totalDps
    : x.armour === undefined && x.evasion === undefined && x.es === undefined && x.ward === undefined
      ? undefined
      : (x.armour ?? 0) + (x.evasion ?? 0) + (x.es ?? 0) + (x.ward ?? 0));
  const lo = of(s.low);
  const hi = of(s.high);
  return lo === undefined || hi === undefined || hi <= 0 ? undefined : (lo + hi) / 2;
}

/** Cheapest or dearest first (no cost last, either way), most opened, newest seen, highest DPS or defence (none
 *  last), or A to Z. */
export function sortEntries(entries: readonly Entry[], f: Filters): Entry[] {
  const byTitle = (a: Entry, b: Entry): number => a.title.localeCompare(b.title) || a.key.localeCompare(b.key);
  if (f.sort === 'az') return [...entries].sort(byTitle);
  if (f.sort === 'dps' || f.sort === 'defence') {
    const sort = f.sort;
    const value = new Map(entries.map((e) => [e.key, statSortValue(e, f, sort)]));
    return [...entries].sort((a, b) => {
      const x = value.get(a.key);
      const y = value.get(b.key);
      if (x === undefined || y === undefined) return x === y ? byTitle(a, b) : x === undefined ? 1 : -1;
      return x === y ? byTitle(a, b) : y - x;
    });
  }
  if (f.sort === 'popular') return [...entries].sort((a, b) => b.opens - a.opens || byTitle(a, b));
  if (f.sort === 'worn') {
    const share = (e: Entry): number => (e.worn ? e.worn.by / e.worn.of : -1);
    return [...entries].sort((a, b) => share(b) - share(a) || byTitle(a, b));
  }
  if (f.sort === 'new') return [...entries].sort((a, b) => b.first.localeCompare(a.first) || byTitle(a, b));
  const sign = f.sort === 'dear' ? -1 : 1;
  return [...entries].sort((a, b) => {
    const x = leadGrade(a, f)?.cost?.div;
    const y = leadGrade(b, f)?.cost?.div;
    if (x === undefined || y === undefined) return x === y ? byTitle(a, b) : x === undefined ? 1 : -1;
    return x === y ? byTitle(a, b) : sign * (x - y);
  });
}

// ── The week's trend, and similar crafts ─────────────────────────────────────

const DAY = 86_400_000;
const dayNumber = (d: string): number => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY);

export interface Trend { readonly from: number; readonly to: number; readonly pct: number; readonly since: string }
/**
 * Today's cost against a week ago, in divine at each day's own rate: the last day kept against the latest one 7 or
 * more days before it. Null with no such day (a craft first priced less than a week ago).
 */
export function trendOf(history: readonly DayCost[]): Trend | null {
  const last = history.at(-1);
  if (!last) return null;
  const cut = dayNumber(last.date) - 7;
  const old = [...history].reverse().find((d) => dayNumber(d.date) <= cut);
  if (!old) return null;
  const from = old.cost / old.divine;
  const to = last.cost / last.divine;
  if (!(from > 0)) return null;
  return { from, to, pct: Math.round(((to - from) / from) * 100), since: old.date };
}

export interface Similar { readonly entry: Entry; readonly out: EntryMod; readonly in: EntryMod }
/** The entries on the same base with the same number of mods, one of them another mod: at most `max`, cheapest first. */
export function similarTo(e: Entry, entries: readonly Entry[], max = 4): Similar[] {
  const own = new Set(e.mods.map((m) => m.key));
  const out: Similar[] = [];
  for (const x of entries) {
    if (x.key === e.key || x.baseId !== e.baseId || x.mods.length !== e.mods.length) continue;
    const extra = x.mods.filter((m) => !own.has(m.key));
    if (extra.length !== 1) continue;
    const theirs = new Set(x.mods.map((m) => m.key));
    const gone = e.mods.filter((m) => !theirs.has(m.key));
    if (gone.length !== 1) continue;
    out.push({ entry: x, out: gone[0]!, in: extra[0]! });
  }
  const cost = (s: Similar): number => leadGrade(s.entry, NO_FILTERS)?.cost?.div ?? Infinity;
  return out.sort((a, b) => cost(a) - cost(b)).slice(0, max);
}

// ── Saved in this browser ────────────────────────────────────────────────────

export interface SavedCraft {
  readonly key: string;
  readonly title: string;
  readonly base: string;
  /** The game data's patch it was saved on. */
  readonly patch: string;
  /** A player's craft's link code, so it can be worked out again once the library no longer lists it. */
  readonly craft?: string;
  /** The saved plan it was opened from (sharePlan.ts), so My crafts opens that plan again instead of working it out. */
  readonly plan?: string;
  /** The day it was saved. */
  readonly at: string;
}
export const SAVED_KEY = `${PREFS_PREFIX}simple.saved.v1`;
const MAX_SAVED = 200;
// `mine:`: a craft the player worked out in the planner and saved there (its own section in My crafts).
const KEY = /^(pick|player|mine):[A-Za-z0-9_-]{1,64}$/;
const CODE = /^[A-Za-z0-9_-]{1,20000}$/;
const PLAN = /^[A-Za-z0-9_-]{22}$/;

/** The saved list, read strictly: a malformed row is left out, and blocked storage reads as none. Never throws. */
export function readSaved(): SavedCraft[] {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    if (!raw) return [];
    const x: unknown = JSON.parse(raw);
    if (!Array.isArray(x)) return [];
    const out: SavedCraft[] = [];
    for (const r of x.slice(0, MAX_SAVED)) {
      const o = (r ?? {}) as Record<string, unknown>;
      if (typeof o.key !== 'string' || !KEY.test(o.key) || out.some((s) => s.key === o.key)) continue;
      const text = (v: unknown, n: number): string => (typeof v === 'string' ? v.slice(0, n) : '');
      out.push({
        key: o.key, title: text(o.title, 200), base: text(o.base, 200), patch: text(o.patch, 40), at: text(o.at, 10),
        ...(typeof o.craft === 'string' && CODE.test(o.craft) ? { craft: o.craft } : {}),
        ...(typeof o.plan === 'string' && PLAN.test(o.plan) ? { plan: o.plan } : {}),
      });
    }
    return out;
  } catch { return []; }
}

/** Keeps the list; false when the browser would not (storage blocked or full). */
export function writeSaved(list: readonly SavedCraft[]): boolean {
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(list.slice(0, MAX_SAVED))); return true; } catch { return false; }
}

/** An entry as the saved list keeps it. */
export function savedOf(e: Entry, patch: string, today: string): SavedCraft {
  return { key: e.key, title: e.title, base: e.base, patch, at: today, ...(e.craft ? { craft: e.craft } : {}) };
}


/** The key a craft saved from the planner is kept under: one per craft (its link code). */
export function mineKey(craftCode: string): string {
  return `mine:${fingerprint(craftCode)}`;
}

/** Save or forget a craft from the planner; the list as it now is, and whether the browser kept it. `plan`: the saved plan on screen, where it was opened from one. */
export function toggleMine(c: { craft: string; plan?: string | undefined; title: string; base: string; patch: string; today: string }): { saved: boolean; kept: boolean } {
  const key = mineKey(c.craft);
  const list = readSaved();
  const had = list.some((s) => s.key === key);
  const next = had ? list.filter((s) => s.key !== key) : [{ key, title: c.title.slice(0, 200), base: c.base.slice(0, 200), patch: c.patch, at: c.today, craft: c.craft, ...(c.plan ? { plan: c.plan } : {}) }, ...list];
  return { saved: !had, kept: writeSaved(next) };
}
