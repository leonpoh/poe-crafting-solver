// "Or skip the start: buy one of these" (the maintainer's design, 2026-12-20): the half-made items on a plan's way that
// are worth buying instead of crafting, and what each is worth.
//
// The plan already knows what finishing costs from every item it passes through (`expectedCost`, the cards' "about X
// more from here"). An item is worth buying for anything under what crafting it saves:
//
//     worth = the whole craft's cost − what is left to pay from that item
//
// The same line holds when a miss means buying another (buyTries.ts): the total is lower then, not the most to pay.
//
// where the whole craft counts the first base and the finish, as the cost card does (`craftTotal`), and what is left
// counts the rest of its step, every later step and the finish. Buying it replaces the base and every move before it.
// Pure: no React, so it is tested without a DOM.

import type { EngineMarkovResult, EnginePolicyNode, PolicyMod } from '../lib/engineTypes.ts';
import type { PatchData } from '../../packages/engine/src/types.ts';
import { addedLines, gearSearch, inForm, readsLikeOthers, shareLine, type GearTrade } from '../lib/gearTrade.ts';
import { CRAFTED_COUNT, DESECRATED_COUNTS, emptySlots, FRACTURED_COUNT, type TradeSearch } from '../lib/tradeLink.ts';
import { magicLimits } from '../../packages/engine/src/item.ts';
import type { Caps } from './StateStrip.tsx';
import { comesFractured } from '../../packages/engine/src/comesFractured.ts';
import { modWords } from './words.ts';
import { alike } from '../lib/itemMoves.ts';
import { isBloodforged } from './positions.ts';
import { triesOf } from './buyTries.ts';
import { basesOf } from '../lib/qualityPlan.ts';

/** One stage of the plan as this reads it: its solve, and whether its items may be offered. */
export interface BuyStage {
  readonly markov: EngineMarkovResult;
  /**
   * Its items are not offered (their costs still count): a step drawn from several cases (carry), whose cards are
   * not this solve's; or one whose items hold a fractured mod the states do not mark (fracture first's steps).
   */
  readonly skip?: boolean;
}

/** How many other mods an item may hold on each side, fewest and most. */
export interface OtherMods { readonly prefixes: readonly [number, number]; readonly suffixes: readonly [number, number] }

export interface BuyOffer {
  /** The stage the item is on, and the card holding it (every state that draws as this item). */
  readonly stage: number;
  readonly key: string;
  readonly keys: readonly string[];
  readonly rarity: 'magic' | 'rare';
  /** The wanted mods it holds. */
  readonly mods: readonly PolicyMod[];
  /** The mods besides those it may hold, for the same plan at no greater cost: which ones does not matter. */
  readonly others: OtherMods;
  /** What having one saves: worth buying under this (exalts, an average). */
  readonly worth: number;
  /** Left to pay once you hold it: its quality, the rest of its step, the later steps and the finish (exalts, an average). */
  readonly rest: number;
  /** The part of `rest` after its own step. */
  readonly later: number;
  /** Its step can start over: how often one item finishes it, and what each try spends, its quality included. Absent where one is enough. */
  readonly tries?: { readonly chance: number; readonly spend: number };
  /** It holds more suffixes than an item can without the rune the plan sockets, so it was made with one (`AlsoPaid.rune`). */
  readonly runeIn?: true;
  /** The one move its step ends on, either way ("Bloodvial of Komaki (on a junk suffix)"); absent where it takes several. */
  readonly move?: string;
}

/** No offer worth less than this, in exalts: a few saved is no trip to trade. */
export const MIN_WORTH = 5;
/** The cost card's offers each save at least this share of the whole craft, over every copy bought. */
export const MIN_SHARE = 0.1;
/** The maintainer's call (2026-12-20): only the two biggest savings. */
export const MAX_OFFERS = 2;

/**
 * Can a seller list this item, and a trade search find it? A Magic or Rare item with a wanted mod at its tier. Other mods
 * are fine since 2026-12-28 (the maintainer's ask: "a rare with +5 and a junk suffix, then the Bloodvial"): the plan
 * counts them and never names them, so the search asks how many, not which. Nothing blocked, nothing desecrated,
 * fractured, crafted by a liquid emotion or marked by the Abyss (a listing would not say so the way the plan needs), nor
 * "any okay suffix", which is no one mod to search for, nor one mod held twice (an essence's beside a rolled one): a search
 * that asks for it twice finds items that hold it once. Not the finished item, and not the base or item the craft starts from.
 */
export function listable(n: EnginePolicyNode): boolean {
  return (n.rarity === 'magic' || n.rarity === 'rare') && !n.isGoal && n.isRestart !== true
    && n.present.length > 0 && n.blocked.length === 0 && !n.present.some((m, i) => n.present.some((y, j) => j < i && alike(m, y)))
    && (n.obstacles?.length ?? 0) === 0 && !n.present.some((m) => m.okay) && !n.abyssMark && !n.desecratedJunk && !n.desecratedTarget
    && !n.fracturedJunk && !n.fracturedTarget && (n.fracturedAlso?.length ?? 0) === 0
    && !n.allowedMod && !n.craftedJunk && !n.craftedTarget && Number.isFinite(n.expectedCost);
}

/** What the finish holds that buying an item changes (both are part of `finish`). */
export interface AlsoPaid {
  /**
   * What one start over's quality adds to its step's cost that nobody pays: less than nothing on a plan solved from 2026-12-30 to 2027-01-02
   * (solve.ts `perBase`), 0 on any other.
   */
  readonly quality: number;
  /**
   * The rune that allows one more suffix (Serle's Triumph): its price, and by stage the most suffixes an item holds
   * without it. An item past that was made with the rune in it, and an item keeps what the rune allowed
   * (packages/engine/src/runes.ts), so whoever buys it needs none. One bought with fewer is bought without it.
   * `in`: by stage, whether the item has it in yet (a rune socketed last is bought once, not for each item thrown away before it).
   */
  readonly rune?: { readonly cost: number; readonly suffixes: readonly number[]; readonly in?: readonly boolean[] };
  /** What the plan's other runes cost, one of each: every item bought needs its own (src/lib/newBase.ts). */
  readonly runes?: number;
}

/**
 * How many white bases (and items made again) each stage's start overs take, as `newBases` (qualityPlan.ts) counts them:
 * `made[t]` bases by the end of stage t from a white base, `over[t]` start overs of the stage in a craft, `redo[t]` bases
 * from one start over of the stage to its end.
 */
function basesBy(parts: readonly EngineMarkovResult[]): { readonly made: number[]; readonly over: number[]; readonly redo: number[] } {
  const made: number[] = [], over: number[] = [], redo: number[] = [];
  let bases = 1;
  for (const m of parts) {
    const { again, white } = basesOf(m);
    const n = again > 0 ? again : 0;
    redo.push((white ? 1 : bases) * (1 + n));
    bases = white ? bases + n : bases * (1 + n);
    made.push(bases);
    over.push(n);
  }
  return { made, over, redo };
}

/** An item's rarity and wanted mods at their tiers, whatever else is on it. */
const kindOf = (n: Pick<EnginePolicyNode, 'rarity' | 'present'>): string => `${n.rarity}|${n.present.map((m) => `${m.type}:${m.text}:${m.tier ?? ''}:${m.essence ? 'e' : ''}`).sort().join('|')}`;

/** What finishing a step costs from items of one kind, by how many other mods they hold. */
interface Cell { readonly node: EnginePolicyNode; readonly keys: string[]; /** Left to pay from it, all in. */ readonly rest: number }
const cellAt = (p: number, s: number): string => `${p}/${s}`;

/**
 * The widest range of other mods around `(p, s)` where every count is an item the plan passes through that costs no more
 * to finish. A count the plan never meets has no known cost, so the range stops there.
 */
function widen(cells: ReadonlyMap<string, Cell>, p: number, s: number): OtherMods {
  const most = cells.get(cellAt(p, s))!.rest * (1 + 1e-9);
  const ok = (a: number, b: number): boolean => { const c = cells.get(cellAt(a, b)); return c !== undefined && c.rest <= most; };
  let [p0, p1, s0, s1] = [p, p, s, s];
  const row = (a: number): boolean => { for (let b = s0; b <= s1; b++) if (!ok(a, b)) return false; return true; };
  const col = (b: number): boolean => { for (let a = p0; a <= p1; a++) if (!ok(a, b)) return false; return true; };
  for (let grew = true; grew;) {
    grew = false;
    if (row(p0 - 1)) { p0--; grew = true; }
    if (row(p1 + 1)) { p1++; grew = true; }
    if (col(s0 - 1)) { s0--; grew = true; }
    if (col(s1 + 1)) { s1++; grew = true; }
  }
  return { prefixes: [p0, p1], suffixes: [s0, s1] };
}

/**
 * Every item on the plan's way worth buying, in no order. None unless every stage is priced exactly: a bound is no price
 * to compare a listing with. `first` is the first base's price and `finish` what is paid once after the steps, as the
 * cost card adds them.
 *
 * `asked`: whether the craft asks for a mod. The plan also names a resistance it can turn into the one asked for with a
 * Flux (flux.ts), and an offer read "with Fire Resistance · Cold Resistance" on a craft that never asked for Cold, over a
 * search for Fire only (2026-12-29). An item holding one is not offered: finishing from it is cheaper than from the same
 * item with any other suffix, and the search can't ask for it without asking for a mod the player doesn't want.
 *
 * `also`: the parts of the finish that buying an item changes. Each item bought has its quality raised, as the white base
 * it stands for had; a white base only counts where the plan still goes back to one, after a miss when one item is bought,
 * or in a later step. Until 2026-12-29 the quality of every base the whole craft throws away stayed in the price: a ring of
 * free bases read "8 items and 340 div of crafting", 338 of it quality for bases nobody used.
 */
export function allOffers(stages: readonly BuyStage[], first: number, finish: number, asked: (m: PolicyMod) => boolean = () => true, also: AlsoPaid = { quality: 0 }): BuyOffer[] {
  const parts = stages.map((s) => s.markov);
  if (parts.length === 0 || parts.some((m) => m.bound !== 'exact' || !m.feasible || !Number.isFinite(m.expectedCost))) return [];
  const costs = parts.map((m) => m.expectedCost);
  const whole = first + costs.reduce((a, b) => a + b, 0) + finish;
  const { made, over, redo } = basesBy(parts);
  const rune = also.rune?.cost ?? 0;
  // Paid once whatever is bought: the finish without the bases' quality and the runes.
  // A start over's own runes are in the steps' costs (newBase.ts), so only the first item's are counted here.
  const fixed = finish - also.quality * made.at(-1)! - rune - (also.runes ?? 0);
  const out: BuyOffer[] = [];
  stages.forEach((s, stage) => {
    if (s.skip) return;
    // The later steps: their moves, and the white bases their start overs still use.
    const later = costs.slice(stage + 1).reduce((a, b) => a + b, 0) + fixed + also.quality * (made.at(-1)! - made[stage]!);
    const tries = s.markov.routes ? triesOf(s.markov.routes) : null;
    /** What is left to pay from an item, all in, and after its step. */
    const from = (n: EnginePolicyNode): { readonly rest: number; readonly later: number; readonly own: number; readonly runeIn: boolean; readonly chance: number | undefined } => {
      const chance = tries?.chance(n.key);
      // No table to walk: as often as the step starts over from its own start, which is never less.
      const miss = chance === undefined ? over[stage]! / (1 + over[stage]!) : 1 - chance;
      const runeIn = also.rune !== undefined && n.present.filter((m) => m.type === 'suffix').length + n.junkSuffixes > (also.rune.suffixes[stage] ?? Infinity);
      // The runes this item needs, and every other one bought after a miss; a rune a later step sockets is bought once.
      const last = also.rune?.in?.[stage] === false;
      const own = (also.runes ?? 0) + (runeIn || last ? 0 : rune);
      const after = later + (last && !runeIn ? rune : 0);
      return { later: after, own, runeIn, chance, rest: n.expectedCost + after + own + also.quality * (1 + miss * redo[stage]!) };
    };
    const kinds = new Map<string, Map<string, Cell>>();
    for (const n of s.markov.nodes) {
      // The craft's own start is what it starts from: the base, or the item the player holds. A later step's start is
      // the item the step before makes, and worth buying like any other.
      if ((stage === 0 && n.isStart) || !listable(n) || !n.present.every(asked)) continue;
      const { rest } = from(n);
      if (whole - rest < MIN_WORTH) continue;
      const kind = kindOf(n);
      let cells = kinds.get(kind);
      if (!cells) { cells = new Map<string, Cell>(); kinds.set(kind, cells); }
      const at = cellAt(n.junkPrefixes, n.junkSuffixes);
      const had = cells.get(at);
      // Two states that read as one item (a hidden difference, such as an omen's) are one listing: the dearer to
      // finish from sets its worth, so the offer never promises a saving one of them would not make.
      if (!had) cells.set(at, { node: n, keys: [n.key], rest });
      else { had.keys.push(n.key); if (rest > had.rest) cells.set(at, { node: n, keys: had.keys, rest }); }
    }
    for (const cells of kinds.values()) {
      for (const { node: n, keys } of cells.values()) {
        const { rest, later: after, own, runeIn, chance } = from(n);
        const again = chance !== undefined && chance > 0 && chance < 1 - 1e-6
          ? { chance, spend: Math.max(0, n.expectedCost - (1 - chance) * tries!.again) } : undefined;
        const one = again && n.action !== undefined && n.actionCost !== undefined && Math.abs(again.spend - n.actionCost) <= 1e-6 * Math.max(1, n.actionCost);
        const others = widen(cells, n.junkPrefixes, n.junkSuffixes);
        out.push({
          stage, key: n.key, keys, rarity: n.rarity as 'magic' | 'rare', mods: n.present, others,
          worth: whole - rest, rest, later: after, ...(again ? { tries: { chance: again.chance, spend: again.spend + also.quality + own } } : {}),
          ...(runeIn && n.junkSuffixes === others.suffixes[0] ? { runeIn: true as const } : {}), ...(one ? { move: n.action } : {}),
        });
      }
    }
  });
  return out;
}

/** The crafting an offer replaces, over every copy the player would buy: what it would save if they were free. */
const saves = (o: BuyOffer): number => o.worth + o.rest - verdict(o, 0).total;

/**
 * The cost card's offers: the biggest savings first, at most `MAX_OFFERS`, one for each set of wanted mods (the same item
 * with another junk mod is no second choice). `past`: an item that holds more than the craft asks for (`pastGroup`), never the
 * one to look for: the same item without the extra mod is offered instead. Its step card still offers it.
 */
export function bestOffers(offers: readonly BuyOffer[], past: (mods: readonly PolicyMod[]) => boolean = () => false): BuyOffer[] {
  const kinds = new Set<string>();
  return offers.map((o) => ({ o, saves: saves(o) }))
    .filter((x) => x.saves >= MIN_SHARE * (x.o.worth + x.o.rest) && !past(x.o.mods))
    .sort((a, b) => b.saves - a.saves || b.o.worth - a.o.worth)
    .filter(({ o }) => { const k = `${o.stage}|${kindOf({ rarity: o.rarity, present: o.mods })}`; if (kinds.has(k)) return false; kinds.add(k); return true; })
    .slice(0, MAX_OFFERS).map((x) => x.o);
}

/**
 * What a typed price says: buy (under the item's worth) or craft, the whole craft's cost with it bought, and how many
 * are bought on average: a new one on each miss (`again`), or one, then the plan's own start over, whichever is cheaper.
 */
export function verdict(offer: BuyOffer, price: number): { readonly buy: boolean; readonly total: number; readonly items: number; readonly again: boolean } {
  const once = price + offer.rest;
  const each = offer.tries ? (price + offer.tries.spend) / offer.tries.chance + offer.later : Infinity;
  const again = each < once;
  return { buy: price < offer.worth, total: again ? each : once, items: again ? 1 / offer.tries!.chance : 1, again };
}

/**
 * Does a mod the offered item holds answer a target's text? The same words; or, for a Perfect Essence's or an Alloy's
 * mod that prints like the rolled mod asked for with its number filled in ("+2 to Level of all Spell Skills" for "+# to
 * Level of all Spell Skills", essenceTwins.ts `perfectTwinsOf`), those words: a listing shows both as the one stat. A
 * state that can't tell which of a slot's mods landed names them all, joined with " or " (engineMap.ts): it answers
 * only when every one of them does, since a search for one stat would miss an item holding another. Until 2026-12-20
 * such an item's search left that mod out and called itself loose.
 */
function answers(target: string, held: string): boolean {
  const asked = modWords(target);
  const one = (text: string): boolean => modWords(text) === asked || modWords(text.replace(/\d+(?:\.\d+)?/g, '#')) === asked;
  return one(held) || held.split(' or ').every(one);
}

/** Whether the craft asks for a mod the plan names (`allOffers`): for one the state can't tell apart, each it may be. */
export function askedBy(data: PatchData, targets: readonly BuyTarget[]): (m: PolicyMod) => boolean {
  // An okay mod is any of a list: the one okay essence a plan uses names its own (okayMods.ts), and a craft that asked for
  // Life alone was told to buy "Life · Mana", over a search that left out every other okay mod (2026-12-29).
  const texts = targets.flatMap((t) => (t.okay ? [] : data.mods.get(t.modId)?.text ?? []));
  // A big plan passes through thousands of items that name the same few mods.
  const known = new Map<string, boolean>();
  return ({ text }) => {
    let is = known.get(text);
    if (is === undefined) known.set(text, is = text.split(' or ').every((part) => texts.some((x) => answers(x, part))) || texts.some((x) => answers(x, text)));
    return is;
  };
}

/** A target the craft asks for: its modifier and the tier it must be at. */
export interface BuyTarget {
  readonly modId: string; readonly tierDisplay: number;
  /** Not named by the player: one of the mods left okay in "Anything except mods I don't want" (avoidMods.ts). */
  readonly okay?: true;
  /** The "any N of" group it is in, and that N (engineTypes.ts `TargetInput`). */
  readonly slot?: number; readonly need?: number;
}

/**
 * Whether an item holds more mods of an "any N of" group than the craft asks for. Such an item saves the most (losing one of
 * the two costs nothing), so both boxes of a jewel that wants any 1 of 3 suffixes sent the player to search for two of them (2026-12-30).
 */
export function pastGroup(data: PatchData, targets: readonly BuyTarget[]): (mods: readonly PolicyMod[]) => boolean {
  const groups = new Map<number, { need: number; texts: string[] }>();
  for (const t of targets) {
    const text = data.mods.get(t.modId)?.text;
    if (t.slot === undefined || t.okay || !text) continue;
    const g = groups.get(t.slot) ?? { need: t.need ?? 1, texts: [] };
    g.texts.push(text);
    groups.set(t.slot, g);
  }
  return (mods) => [...groups.values()].some((g) => mods.filter((m) => g.texts.some((x) => answers(x, m.text)) || m.text.split(' or ').every((p) => g.texts.some((x) => answers(x, p)))).length > g.need);
}

/**
 * The offer's mods that every copy has fractured: one that comes so (comesFractured.ts: the Essence of the Breach's quality),
 * or a Bloodforged one, which only a Bloodvial makes, locked. A search for the plain mod finds none of them, and "skip any
 * with a fractured mod" would turn every one away (both until 2026-12-29, and on Bloodforged mods until 2026-12-30).
 */
export function alwaysLocked(data: PatchData, offer: Pick<BuyOffer, 'mods'>, targets: readonly BuyTarget[]): ReadonlySet<PolicyMod> {
  const words = targets.flatMap((t) => { const mod = data.mods.get(t.modId); return mod?.text && (comesFractured(mod) || isBloodforged(mod.id)) ? [mod.text] : []; });
  return new Set(offer.mods.filter((m) => words.some((w) => answers(w, m.text))));
}

/**
 * The slots a listing of the offered item has, `caps` being the plan's. A rune that allows one more suffix adds a slot only to
 * the item it is in, and an offer is bought without it unless it was made with one (`runeIn`). Until 2026-12-30 the search counted
 * the rune's slot on every listing: "one other suffix" asked for an item with none, and missed those with one.
 */
export function listedCaps(offer: Pick<BuyOffer, 'stage' | 'runeIn'>, caps: Caps, rune: AlsoPaid['rune']): { readonly prefixes: number; readonly suffixes: number } {
  const own = rune?.suffixes[offer.stage];
  return own === undefined ? caps : { ...caps, suffixes: own + (offer.runeIn ? 1 : 0) };
}

/**
 * The trade search for the offered item: its class (and the base the page shows), its rarity, item level at least the
 * craft's, never corrupted, each mod at the tier the craft asks or better, and as many other mods as the
 * plan prices it with (`others`), asked as empty prefixes and suffixes (the trade site's own "# Empty Prefix/Suffix
 * Modifiers" pseudo stats, which the tablet searches use too). Where it may hold other mods, `missing`, the step's wanted
 * mods it does not hold, are left out: one at a low tier would block the mod the plan adds, which this price does not count.
 * Left out too: any fractured mod but one that always is (`alwaysLocked`), any desecrated one, any crafted one past the
 * offer's own, and another mod adding to a wanted one's number (`addedLines`).
 * `loose` where a mod could not be searched for exactly (gearSearch); undefined where the item's class has no search.
 */
export function buySearch(
  trade: GearTrade, data: PatchData, baseId: string, offer: BuyOffer, targets: readonly BuyTarget[],
  caps: Caps, level: number, shown?: string, stepTargets: readonly BuyTarget[] = [],
): { readonly search: Omit<TradeSearch, 'league'>; readonly loose: boolean } | undefined {
  const textOf = (t: BuyTarget): string | undefined => data.mods.get(t.modId)?.text ?? undefined;
  const wanted = offer.mods.map((m) => targets.find((t) => { const text = textOf(t); return !!text && answers(text, m.text); }));
  const found = wanted.filter((t): t is BuyTarget => t !== undefined);
  const { search, loose, classless } = gearSearch(trade, data, baseId, found.map((t) => [{ modId: t.modId, tierDisplay: t.tierDisplay }]), [], shown, undefined, true);
  if (classless) return undefined;
  const always = alwaysLocked(data, offer, targets);
  // An Essence's mod may be bought rolled instead: it does the same for the plan and leaves the crafted slot free. But beside
  // other mods a rolled one adds to its number, so there its crafted form is asked for, which counts the Essence's alone.
  const more = offer.others.prefixes[1] + offer.others.suffixes[1] > 0;
  const idsOf = (ts: readonly BuyTarget[]): Set<string> => new Set(gearSearch(trade, data, baseId, ts.map((t) => [{ modId: t.modId, tierDisplay: t.tierDisplay }]), [], shown).search.stats.flatMap((s) => s.ids));
  const made = (_: unknown, i: number): boolean => offer.mods[i]!.essence === true && !always.has(offer.mods[i]!);
  const essence = idsOf(more ? wanted.filter(made).filter((t) => t !== undefined) : []);
  const rolled = idsOf(more ? wanted.filter((t, i) => !made(t, i)).filter((t) => t !== undefined) : []);
  const stats = search.stats.map((s) => (s.ids.some((id) => essence.has(id)) && !s.ids.some((id) => rolled.has(id))
    ? { ...s, ids: s.ids.map((id) => inForm(trade, id, 'crafted') ?? id) } : s));
  const cap = offer.rarity === 'magic' ? magicLimits(caps) : caps;
  const empty = (side: 'prefix' | 'suffix') => {
    const [fewest, most] = offer.others[`${side}es`];
    const free = Math.max(0, cap[`${side}es`] - offer.mods.filter((m) => m.type === side).length);
    return emptySlots(side, Math.max(0, free - most), fewest > 0 ? Math.max(0, free - fewest) : undefined);
  };
  const held = new Set(offer.mods.map((m) => modWords(m.text)));
  const missing = stepTargets.filter((t) => {
    const mod = data.mods.get(t.modId);
    return mod?.text && offer.others[`${mod.type}es`][1] > 0 && !held.has(modWords(mod.text)) && !offer.mods.some((m) => answers(mod.text!, m.text));
  });
  const asked = new Set(search.stats.flatMap((s) => s.ids));
  const missed = [...idsOf(missing)];
  const slots = [empty('prefix'), empty('suffix')];
  const lines = [...new Set([...missed, ...addedLines(trade, data, baseId, found.map((t) => t.modId))])].filter((id) => !asked.has(id));
  // The mods that always come fractured are the only ones that may be.
  const most = (id: string, n: number) => (n > 0 ? { id, value: { min: n + 1 } } : id);
  // Any other crafted mod, or a desecrated one, takes a slot the plan counts as open.
  const without = [most(FRACTURED_COUNT, always.size), most(CRAFTED_COUNT, offer.mods.filter((m) => m.essence).length), ...DESECRATED_COUNTS, ...slots.flatMap((s) => s.without), ...lines];
  const require = slots.flatMap((s) => s.require);
  return {
    search: { ...search, stats, rarity: offer.rarity, minItemLevel: level, craftable: true, ...(require.length ? { require } : {}), without },
    loose: loose || found.length < offer.mods.length
      || shareLine(trade, found.map((t) => t.modId)) || (more && readsLikeOthers(trade, data, baseId, found.map((t) => t.modId), wanted.flatMap((t, i) => (t && !made(t, i) ? [t.modId] : [])))),
  };
}
