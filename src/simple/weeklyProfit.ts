// The weekly Discord post of the library's most profitable crafts (the maintainer's call, 2026-12-18): once a week the
// solve server (server/weeklyPost.mjs) posts the five crafts that pay the most to the Discord server's #profit-crafts
// channel. Pure: the library, the shared price list and the time come in, the message goes out.
//
// A craft is posted only when its profit is real, as the library tells it (libraryProfit.ts):
// - its cost counts the base. A link with no base price costs every new base as free, and every "profit" found that way
//   on 2026-12-16 was a loss once the base was paid for (an amulet's 5.8 div was ~59 div). So a craft whose link has no
//   base price above 0 is left out, and the post says what base price each craft paid. The library's cost is its steps'
//   (fillCore.mjs `cheapestWay`, re-bought bases included) without the first base, which the page adds on top
//   (SimpleApp `craftTotal`): the post adds it too, so its cost and profit are the page's, less the finish (quality,
//   Perfect Flux, runes), which the library does not price either.
// - someone checked its sell price in the last week (`MAX_AGE_MS`): a price from before a market moved is not a find.
// - it surely pays (`surelyPays`): an exact profit above 0, or an "at least" one. Never an "at most".
import type { PatchData } from '../../packages/engine/src/types.ts';
import { formatIn, type CostUnit } from '../lib/currency.ts';
import { parsePrice } from '../lib/startingItem.ts';
import { entriesOf, type Entry, type EntryGrade } from './libraryBrowse.ts';
import type { LibraryData } from './libraryData.ts';
import { profitOf, surelyPays, type Profit, type Sells } from './libraryProfit.ts';
import { recipeProblems, recipeView, type Recipe } from './recipes.ts';
import { SHARE_PARAM, decodeCraft } from './share.ts';
import { modAtTierOrBetter } from './libraryRanges.ts';
import { modWords } from './words.ts';

/** How many crafts a post lists. */
export const TOP = 5;
/** A sell price older than this is not posted. */
export const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

/** One craft the post lists. */
export interface WeeklyRow {
  readonly entry: Entry;
  readonly grade: EntryGrade;
  readonly profit: Profit;
  /** What the craft's link pays for its white base, in divine orbs. */
  readonly baseDiv: number;
  /** The craft's cost with its first base, in exalted orbs (the library's `grade.cost` leaves the first base out). */
  readonly cost: number;
  /** The craft's code (share.ts), what the post links to. */
  readonly craft: string;
  /** What the finished item must hold, one line a wanted mod or group (`modLines`). */
  readonly mods: readonly string[];
}

/** The craft code a grade opens, as the library opens it: a player's craft's own, else a recipe grade's saved one. */
function craftOf(e: Entry, gradeId: string): string | undefined {
  if (e.craft) return e.craft;
  const rec = e.recipe?.recipe.grades[gradeId];
  return rec?.share ? rec.craft : undefined;
}

/** A craft's link read for the post: what it pays for its base in divine orbs (undefined when it has no base price,
 *  so the base counts as free) and what the finished item must hold. Null when today's data can't read it whole. */
export function readForPost(data: PatchData, code: string): { baseDiv: number | undefined; mods: string[] } | null {
  const d = decodeCraft(code, data);
  if (!d || d.dropped > 0) return null;
  const div = parsePrice(d.craft.baseDiv);
  return { baseDiv: div !== undefined && div > 0 ? div : undefined, mods: modLines(data, d.craft.targets, d.craft.level) };
}

/**
 * The wanted mods as the post lists them: a mod of its own at its tier or better with its numbers ("+(31-40) to
 * Spirit, tier 2 or better"), a group as "Any 2 of: …". The words are the library card's (`modAtTierOrBetter`).
 */
export function modLines(data: PatchData, targets: readonly { modId: string; tierDisplay: number; slot?: number; need?: number }[], level: number): string[] {
  const text = (id: string): string => modWords(data.mods.get(id)?.text ?? id);
  const tierWords = (t: number): string => (t === 1 ? 'tier 1' : `tier ${t} or better`);
  const out: string[] = [];
  const at = (id: string, tier: number): string => modAtTierOrBetter(data, id, tier, level) ?? text(id);
  const groups = new Map<number, { need: number; ids: string[] }>();
  for (const t of targets) {
    if (t.slot === undefined) {
      out.push(`${at(t.modId, t.tierDisplay)} (${tierWords(t.tierDisplay)})`);
      continue;
    }
    const g = groups.get(t.slot) ?? { need: t.need ?? 1, ids: [] };
    g.ids.push(at(t.modId, t.tierDisplay));
    groups.set(t.slot, g);
  }
  for (const g of groups.values()) out.push(`Any ${g.need} of: ${g.ids.join('; ')}`);
  return out;
}

/** Every entry of the library, as the page lists it: the hand-picked recipes (those today's data reads whole), then players' crafts. */
export function weeklyEntries(data: PatchData, recipes: readonly Recipe[], lib: LibraryData): Entry[] {
  return entriesOf(data, recipes.filter((r) => recipeProblems(data, r).length === 0).map((r) => recipeView(data, r)), lib);
}

/**
 * The crafts to post, most profit first: at most `TOP`, each surely paying once its first base is paid for (at the
 * link's base price, `divine` exalted orbs a divine), with a base price and a sell price from this week.
 */
export function weeklyTop(data: PatchData, entries: readonly Entry[], sells: Sells, now: number, divine: number): WeeklyRow[] {
  const rows: WeeklyRow[] = [];
  for (const e of entries) {
    let best: WeeklyRow | undefined;
    for (const g of e.grades) {
      const asListed = profitOf(e, g, sells);
      if (!asListed || !g.cost || now - asListed.sell.at > MAX_AGE_MS) continue;
      const craft = craftOf(e, g.id);
      const read = craft ? readForPost(data, craft) : null;
      if (!craft || !read || read.baseDiv === undefined) continue;
      const base = read.baseDiv * divine;
      const p: Profit = { ...asListed, profit: asListed.profit - base };
      if (!surelyPays(p)) continue;
      if (!best || p.profit > best.profit.profit) best = { entry: e, grade: g, profit: p, baseDiv: read.baseDiv, cost: g.cost.exalts + base, craft, mods: read.mods };
    }
    if (best) rows.push(best);
  }
  return rows.sort((a, b) => b.profit.profit - a.profit.profit).slice(0, TOP);
}

/** A Discord message (the webhook's JSON body): text and up to ten embeds. */
export interface DiscordMessage {
  readonly content: string;
  readonly embeds: readonly {
    readonly title: string;
    readonly url: string;
    readonly description: string;
    readonly color: number;
  }[];
  /** No @everyone or @role a mod text could hold. */
  readonly allowed_mentions: { readonly parse: readonly string[] };
}

const DAY = 24 * 3600 * 1000;
const ago = (ms: number): string => {
  const d = Math.floor(ms / DAY);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};
/** Discord's limits: an embed's title 256 characters, its description 4096. */
const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** The site's green, as the library colours a gain. */
const GAIN = 0x3ba55d;

/**
 * The post: one line on top, then one embed a craft (its item and mods, what it costs with the base, what it sells for,
 * the profit and who checked the price), each titled with a link that opens the craft on the site. A week with no
 * craft sure to pay posts a short note asking players to price-check crafts (`emptyNote`), or nothing (null).
 */
export function weeklyMessage(
  rows: readonly WeeklyRow[], { origin, divine, now, emptyNote = true }: { origin: string; divine: number; now: number; emptyNote?: boolean },
): DiscordMessage | null {
  if (rows.length === 0) {
    if (!emptyNote) return null;
    return {
      content: [
        '**No sure profit craft in the library this week.**',
        'A craft can show here once a player types what it sells for on trade into its plan\'s "Sell it?" card and the craft has a base price set. '
          + `Help find one: ${origin}/`,
      ].join('\n'),
      embeds: [],
      allowed_mentions: { parse: [] },
    };
  }
  const div: CostUnit = { key: 'divine', label: 'div', perExalt: divine };
  const money = (exalts: number): string => formatIn(div, exalts);
  const embeds = rows.map((r, i) => {
    const { profit: p, grade: g } = r;
    const costText = g.cost?.bound === 'upper' ? `at most ${money(r.cost)}` : money(r.cost);
    const gain = p.bound === 'lower' ? `at least +${money(p.profit)}` : `+${money(p.profit)}`;
    const mods = r.mods.map((m) => `• ${m}`).join('\n');
    const who = p.sell.players === 1 ? '1 player' : `${p.sell.players} players`;
    const lines = [
      mods,
      '',
      `**Profit: ${gain}**`,
      `Costs ${costText} to craft, the white base (${r.baseDiv} div) included`,
      `Sells for ${money(p.price)}: checked by ${who} on trade, ${ago(now - p.sell.at)}${p.sell.confirmed ? ', confirmed' : ''}`,
    ];
    return {
      title: clip(`${i + 1}. ${r.entry.title}`, 256),
      url: `${origin}/?${SHARE_PARAM}=${r.craft}`,
      description: clip(lines.join('\n'), 4096),
      color: GAIN,
    };
  });
  const content = [
    `**This week's top ${rows.length === 1 ? 'profit craft' : `${rows.length} profit crafts`}** from the craft library.`,
    'Costs are the expected cost of the craft\'s steps and its white base at today\'s prices; sell prices are what players found on trade this week. Click a craft to open its plan.',
  ].join('\n');
  return { content, embeds, allowed_mentions: { parse: [] } };
}
