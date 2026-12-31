// An item's quality as a step of the craft: what raises it, how far, how many it takes and what that costs. The base is
// raised BEFORE its mods (the maintainer's call, 2026-12-27), so every new white base a plan starts over on is raised
// again. Pure, with the data passed in: the page and the server's library and shared-plan costs count it the same way.
//
//  - A weapon or an armour takes a Whetstone, a Scrap or an Etcher; a ring or an amulet takes catalysts, of the type
//    that raises the most wanted mods (a tie: the cheaper).
//  - Past the base's own limit, the Essence of the Breach's "+20% to Maximum Quality" is a mod of the finished item, so
//    that part waits for it; a Vaal Infuser goes last of all, since it can corrupt the item.
//  - An Omen of Catalysing Exaltation uses the quality up. Its plan counts the catalysts each such Exalt needs in the move
//    (markovCatalyst.ts), but the base is raised before its mods, so a base thrown away before its first such Exalt took them
//    for nothing: those are counted here (the maintainer's call, 2026-12-30), and filling the finished item.
//
// How much one currency adds at an item level is an ESTIMATE (quality.json `perUse`), said so wherever it is shown.
import {
  CATALYSTS, type Catalyst, DEFAULT_MAX_QUALITY, INFUSER_KEY, INFUSER_NAME, INFUSER_PLUS, catalystPriceKey, catalystsToReach, qualityCurrencyOf, takesCatalysts,
} from '../../packages/engine/src/quality.ts';

type Prices = Readonly<Record<string, number | undefined>>;

/** What raises this item's quality. */
export interface QualitySource {
  readonly name: string;
  readonly priceKey: string;
  /** A catalyst's id, the type of mods it raises ("Life") and their tag; absent on a weapon or an armour. */
  readonly catalyst?: { readonly id: string; readonly type: string; readonly tag: string };
  readonly infuser: { readonly name: string; readonly key: string };
}

/**
 * The currency for a base, and for a ring or an amulet the wanted mods' tags (one list per mod). Undefined where nothing
 * raises it, and on a ring or amulet none of whose wanted mods a catalyst raises.
 */
export function qualitySource(category: string, wanted: readonly (readonly string[])[], prices: Prices): QualitySource | undefined {
  if (!takesCatalysts({ category })) {
    const c = qualityCurrencyOf(category);
    return c && { name: c.name, priceKey: c.id, infuser: c.infuser };
  }
  const top = CATALYSTS.map((k) => ({ k, covers: wanted.filter((tags) => tags.includes(k.tag)).length }))
    .filter((x) => x.covers > 0)
    .sort((a, b) => b.covers - a.covers
      || (prices[catalystPriceKey(a.k.id)] ?? Infinity) - (prices[catalystPriceKey(b.k.id)] ?? Infinity))[0]?.k;
  return top && {
    name: top.name, priceKey: catalystPriceKey(top.id), catalyst: { id: top.id, type: top.type, tag: top.tag },
    infuser: { name: INFUSER_NAME, key: INFUSER_KEY },
  };
}

/** The quality a craft aims for when the player typed none: a ring's or amulet's limit, else the normal 20%. */
export const usualQuality = (s: QualitySource, limit: number): number => (s.catalyst ? limit : DEFAULT_MAX_QUALITY);

export interface QualityAsk {
  /** The quality wanted; held to what the item can reach (`limit`, and an infuser's 10% on top). */
  readonly want: number;
  /** The base's own limit, before any mod of the plan is on it. */
  readonly baseLimit: number;
  /** The finished item's limit: `baseLimit`, and the Essence of the Breach's 20% when the plan puts it on. */
  readonly limit: number;
  readonly level: number;
  /** The quality of that kind a held item already has. */
  readonly held?: number | undefined;
  /** New white bases a finished craft starts over on, on average (`newBases`). */
  readonly again: number;
  /** The plan uses the quality up with an Omen of Catalysing Exaltation (`omenRaise`); `true`: with which catalyst isn't known. */
  readonly omen: boolean | OmenRaise;
  /** The quality of the omen's kind a held item already has. */
  readonly heldForOmen?: number | undefined;
  /** What the steps' own costs already hold of it: the price of one new base's quality (newBase.ts `perBasePrice`), and how many start overs paid it. */
  readonly inSteps?: { readonly price: number; readonly times: number } | undefined;
}

/** What an Omen of Catalysing Exaltation's plan raises every base to, and how many of a craft's bases it gets to use it on. */
export interface OmenRaise { readonly catalyst: Catalyst; readonly quality: number; readonly used: number }

/** The omen's quality on every base, as counted. */
export interface OmenFill {
  readonly catalyst: Catalyst;
  readonly quality: number;
  /** What the first base takes, and each new one after it. */
  readonly first: number;
  readonly fresh: number;
  /** How many the bases take in all, and the part of them no move counts: on bases thrown away before the omen. */
  readonly all: number;
  readonly extra: number;
  /** `extra` per base the craft uses. */
  readonly perBase: number;
  readonly each?: number;
  readonly again: number;
}

export interface QualityFill { readonly from: number; readonly to: number; readonly uses: number }

export interface QualityPlan {
  readonly source: QualitySource;
  readonly want: number;
  /** One currency's price; undefined: the sheet has none. */
  readonly each?: number;
  /** Before the mods. Absent when an omen's plan raises the base itself, or a held item is there already. */
  readonly first?: QualityFill;
  /** What a new white base takes, each time the plan starts over (`again`); 0 where nothing is raised before the mods. */
  readonly fresh: number;
  readonly again: number;
  /** After the mods: the rest, once the essence's mod is on (`essence`) or the omen has used it all up (`omen`). */
  readonly rest?: QualityFill & { readonly why: 'essence' | 'omen' };
  /** The omen's quality, on every base before its mods; its `extra` is in `cost`, and in no other count here. */
  readonly omen?: OmenFill;
  /** Last of all, for quality past the item's limit. */
  readonly infuser?: { readonly name: string; readonly plus: number; readonly price?: number };
  /** How many the whole craft uses on average, the infuser and the omen's aside. */
  readonly uses: number;
  /** What it all costs on average; an unpriced currency adds nothing (its card says it has no price yet). */
  readonly cost: number;
  /** `cost` without what the steps' costs already hold: what a total adds to them. */
  readonly toAdd: number;
}

/** The most quality an item with this limit reaches: an infuser adds up to 10% past it. */
export const topQuality = (limit: number): number => limit + INFUSER_PLUS;

export function qualityPlan(source: QualitySource | undefined, a: QualityAsk, prices: Prices): QualityPlan | undefined {
  const want = source ? Math.max(0, Math.min(Math.floor(a.want), topQuality(a.limit))) : 0;
  const omen = typeof a.omen === 'object' ? omenFill(a.omen, a, prices) : undefined;
  if (!source || !(want > 0 || omen)) return undefined;
  const fill = (from: number, to: number): QualityFill | undefined =>
    (from >= to ? undefined : { from, to, uses: catalystsToReach(a.level, from, to) });
  const held = a.held ?? 0;
  const before = Math.min(want, a.baseLimit);
  const first = a.omen ? undefined : fill(held, before);
  const fresh = a.omen || before <= 0 ? 0 : catalystsToReach(a.level, 0, before);
  const again = a.omen ? 0 : a.again;
  const rest = fill(a.omen ? 0 : again > 0 ? before : Math.max(held, before), Math.min(want, a.limit));
  const uses = (first?.uses ?? 0) + again * fresh + (rest?.uses ?? 0);
  // A held item already past its limit had its infuser.
  const past = want > a.limit && held < want;
  if (uses === 0 && !past && !omen) return undefined;
  const each = prices[source.priceKey];
  const price = prices[source.infuser.key];
  const cost = uses * (each ?? 0) + (past ? price ?? 0 : 0) + (omen ? omen.extra * (omen.each ?? 0) : 0);
  return {
    source, want, fresh, again, uses,
    ...(each !== undefined ? { each } : {}),
    ...(first ? { first } : {}),
    ...(rest ? { rest: { ...rest, why: a.omen ? 'omen' as const : 'essence' as const } } : {}),
    ...(past ? { infuser: { name: source.infuser.name, plus: INFUSER_PLUS, ...(price !== undefined ? { price } : {}) } } : {}),
    ...(omen ? { omen } : {}),
    cost, toAdd: cost - (a.inSteps ? a.inSteps.price * a.inSteps.times : 0),
  };
}

/** The catalysts an omen's plan puts on its bases, and those no move's cost holds. */
function omenFill(o: OmenRaise, a: QualityAsk, prices: Prices): OmenFill {
  const held = a.heldForOmen ?? 0;
  const fresh = catalystsToReach(a.level, 0, o.quality);
  const first = held < o.quality ? catalystsToReach(a.level, held, o.quality) : 0;
  const all = first + a.again * fresh;
  const extra = Math.max(0, all - o.used * fresh);
  const each = prices[catalystPriceKey(o.catalyst.id)];
  return { catalyst: o.catalyst, quality: o.quality, first, fresh, all, extra, perBase: extra / (1 + a.again), again: a.again, ...(each !== undefined ? { each } : {}) };
}

/** A step's part in what quality costs, as the server's note of an answer keeps it (planNote.ts): the answer itself is too big to read. */
export interface BasesNote {
  /** Start overs a finished craft makes in this step. */
  readonly again: number;
  /** They go back to a white base, setting a held item aside. */
  readonly white: boolean;
  /** The step uses the quality up (`usesUpQuality`). */
  readonly omen: boolean;
  /** …and with what, on how many of its items (`replay.raised`). Absent in a note from before 2026-12-30. */
  readonly raised?: readonly Raised[] | undefined;
}

/** A catalyst and quality a step's Exalts with the omen use, and the share of its items that come as far as the first of them. */
export interface Raised { readonly name: string; readonly quality: number; readonly share: number }

/** What `newBases` reads off a solved step. `bases`: the same, noted, where the answer isn't at hand. */
export interface PlayedStep {
  readonly bases?: BasesNote | undefined;
  readonly replay?: { readonly movesPerCraft?: Readonly<Record<string, number>>; readonly spendByMove?: readonly { readonly label: string; readonly count?: number }[]; readonly raised?: readonly Raised[] } | undefined;
  readonly nodes?: readonly { readonly action?: string; readonly isRestart?: boolean; readonly rarity?: string }[];
}

/**
 * New white bases a finished craft starts over on, on average, from each step's played-out crafts. A start over in a later
 * step makes the steps before it again, so its bases multiply; a held item's plan that sets it aside for a white base
 * (an `isRestart` that is a white item) makes nothing before it again. A step 2 drawn from where step 1 really ends
 * (`carryOver`, SimpleApp) also has an `isRestart`, the Rare step 1 makes: that one makes step 1 again. `locked`: fracture
 * first's step 0 is among them, and is left out: its base is raised once its mod is locked in, so the ones it throws away
 * are never raised. A step with no played-out crafts counts none.
 */
export function newBases(steps: readonly PlayedStep[], locked = false): number {
  let bases = 1;
  for (const m of locked ? steps.slice(1) : steps) {
    const { again: n, white } = m.bases ?? basesOf(m);
    if (!(n > 0)) continue;
    bases = white ? bases + n : bases * (1 + n);
  }
  return bases - 1;
}

/** The plays of the Omen of Catalysing Exaltation per finished craft from which a step counts as using the quality up. */
const USES_UP_FROM = 0.5;

/**
 * Whether a step uses its quality up: it plays an Exalt under the Omen of Catalysing Exaltation (`catalystPart`,
 * stateWords.ts) in at least every other craft. A plan can hold that Exalt for one craft in two hundred, and then the
 * base's quality is the finished item's, like any other's: until 2026-12-29 a ring's page said to raise it "for the omen"
 * before the mods and again after them, and the cost held only the second.
 */
export const usesUpQuality = (m: PlayedStep): boolean => {
  if (m.bases) return m.bases.omen;
  const is = (label: string | undefined): boolean => label !== undefined && / Catalyst to \d+% \(about /.test(label);
  const played = m.replay?.spendByMove?.filter((x) => is(x.label));
  if (!played) return m.nodes?.some((n) => is(n.action)) ?? false;
  return played.reduce((a, x) => a + (x.count ?? 1), 0) >= USES_UP_FROM;
};

/**
 * What the plan raises every base to for its Omen of Catalysing Exaltation: the catalyst and quality most of its bases use
 * first, and how many bases do (their catalysts are in the moves' cost). A later step's start over makes a step again, so its
 * items multiply as `newBases` counts them. `true` where the plan was not played out; `false`: no step uses the quality up.
 */
export function omenRaise(steps: readonly PlayedStep[], locked = false): boolean | OmenRaise {
  if (!steps.some(usesUpQuality)) return false;
  let best: OmenRaise | undefined;
  let times = 1;
  for (const m of (locked ? steps.slice(1) : [...steps]).reverse()) {
    const { again, white, raised } = m.bases ?? basesOf(m);
    const items = times * (1 + Math.max(0, again));
    for (const r of usesUpQuality(m) ? raised ?? [] : []) {
      const catalyst = CATALYSTS.find((k) => k.name === r.name);
      if (catalyst && r.share * items > (best?.used ?? 0)) best = { catalyst, quality: r.quality, used: r.share * items };
    }
    if (!white) times = items;
  }
  return best ?? true;
}

/** A solved step's `BasesNote`, read off its played-out crafts and its plan. */
export function basesOf(m: PlayedStep): BasesNote {
  return {
    again: m.replay?.movesPerCraft?.restart ?? 0,
    white: m.nodes?.some((x) => x.isRestart === true && x.rarity === 'normal') ?? false,
    omen: usesUpQuality(m),
    ...(m.replay?.raised?.length ? { raised: m.replay.raised } : {}),
  };
}
