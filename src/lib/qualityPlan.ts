// An item's quality as a step of the craft: what raises it, how far, how many it takes and what that costs. The finished item
// is raised, once, AFTER its mods (the maintainer's call, 2027-01-02: an Omen of Catalysing Exaltation would use it up; from
// 2026-12-27 it came before them), so a base the plan throws away takes none. Pure, with the data passed in: the page and the
// server's library and shared-plan costs count it the same way.
//
//  - A weapon or an armour takes a Whetstone, a Scrap or an Etcher; a ring or an amulet takes catalysts, of the type
//    that raises the most wanted mods (a tie: the cheaper).
//  - Past the base's own limit it takes the Essence of the Breach's "+20% to Maximum Quality", a mod of the finished item;
//    a Vaal Infuser goes last of all, since it can corrupt the item.
//  - An Omen of Catalysing Exaltation uses the quality up, and its plan counts the catalysts each such Exalt needs in the move
//    itself (markovCatalyst.ts), whose card says to use them right before the Exalt, often of another type. So its finished
//    item is filled from 0%, whatever a held one had.
//
// How much one currency adds at an item level is an ESTIMATE (quality.json `perUse`), said so wherever it is shown.
import {
  CATALYSTS, DEFAULT_MAX_QUALITY, INFUSER_KEY, INFUSER_NAME, INFUSER_PLUS, catalystPriceKey, catalystsToReach, qualityCurrencyOf, takesCatalysts,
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
  /** The base's own limit, without any mod of the plan. */
  readonly baseLimit: number;
  /** The finished item's limit: `baseLimit`, and the Essence of the Breach's 20% when the plan puts it on. */
  readonly limit: number;
  readonly level: number;
  /** The quality of that kind a held item already has. */
  readonly held?: number | undefined;
  /** The plan uses the quality up with an Omen of Catalysing Exaltation (`omenUsesUp`). */
  readonly omen: boolean;
  /**
   * The quality of thrown-away bases that the steps' own costs hold: one new base's (newBase.ts `perBasePrice`), and how many start overs
   * paid it. Only a plan solved from 2026-12-30 to 2027-01-02 has any, and nobody pays it now.
   */
  readonly inSteps?: { readonly price: number; readonly times: number } | undefined;
}

export interface QualityFill { readonly from: number; readonly to: number; readonly uses: number }

export interface QualityPlan {
  readonly source: QualitySource;
  readonly want: number;
  /** One currency's price; undefined: the sheet has none. */
  readonly each?: number;
  /**
   * On the finished item, after its mods; absent when a held one is there already. `why`: the essence's mod had to be on first
   * (`essence`), the omen has used up what there was (`omen`), or neither (`end`).
   */
  readonly fill?: QualityFill & { readonly why: 'end' | 'essence' | 'omen' };
  /** Last of all, for quality past the item's limit. */
  readonly infuser?: { readonly name: string; readonly plus: number; readonly price?: number };
  /** How many the finished item takes, the infuser aside. */
  readonly uses: number;
  /** What it all costs; an unpriced currency adds nothing (its card says it has no price yet). */
  readonly cost: number;
  /** `cost` without what the steps' costs already hold: what a total adds to them. */
  readonly toAdd: number;
}

/** The most quality an item with this limit reaches: an infuser adds up to 10% past it. */
export const topQuality = (limit: number): number => limit + INFUSER_PLUS;

export function qualityPlan(source: QualitySource | undefined, a: QualityAsk, prices: Prices): QualityPlan | undefined {
  const want = source ? Math.max(0, Math.min(Math.floor(a.want), topQuality(a.limit))) : 0;
  if (!source || want <= 0) return undefined;
  const from = a.omen ? 0 : a.held ?? 0;
  const to = Math.min(want, a.limit);
  const uses = from >= to ? 0 : catalystsToReach(a.level, from, to);
  // A held item already past its limit had its infuser.
  const past = want > a.limit && (a.held ?? 0) < want;
  if (uses === 0 && !past) return undefined;
  const each = prices[source.priceKey];
  const price = prices[source.infuser.key];
  const cost = uses * (each ?? 0) + (past ? price ?? 0 : 0);
  return {
    source, want, uses,
    ...(each !== undefined ? { each } : {}),
    ...(uses > 0 ? { fill: { from, to, uses, why: a.omen ? 'omen' as const : to > a.baseLimit ? 'essence' as const : 'end' as const } } : {}),
    ...(past ? { infuser: { name: source.infuser.name, plus: INFUSER_PLUS, ...(price !== undefined ? { price } : {}) } } : {}),
    cost, toAdd: cost - (a.inSteps ? a.inSteps.price * a.inSteps.times : 0),
  };
}

/** A step's part in what quality costs, as the server's note of an answer keeps it (planNote.ts): the answer itself is too big to read. */
export interface BasesNote {
  /** Start overs a finished craft makes in this step. */
  readonly again: number;
  /** They go back to a white base, setting a held item aside. */
  readonly white: boolean;
  /** The step uses the quality up (`usesUpQuality`). */
  readonly omen: boolean;
}

/** What `newBases` reads off a solved step. `bases`: the same, noted, where the answer isn't at hand. */
export interface PlayedStep {
  readonly bases?: BasesNote | undefined;
  readonly replay?: { readonly movesPerCraft?: Readonly<Record<string, number>>; readonly spendByMove?: readonly { readonly label: string; readonly count?: number }[] } | undefined;
  readonly nodes?: readonly { readonly action?: string; readonly isRestart?: boolean; readonly rarity?: string }[];
}

/**
 * New white bases a finished craft starts over on, on average, from each step's played-out crafts. A start over in a later
 * step makes the steps before it again, so its bases multiply; a held item's plan that sets it aside for a white base
 * (an `isRestart` that is a white item) makes nothing before it again. A step 2 drawn from where step 1 really ends
 * (`carryOver`, SimpleApp) also has an `isRestart`, the Rare step 1 makes: that one makes step 1 again. `locked`: fracture
 * first's step 0 is among them, and is left out: its start overs paid for no quality. A step with no played-out crafts counts none.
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
 * stateWords.ts) in at least every other craft. A plan can hold that Exalt for one craft in two hundred, and then a held
 * item's quality is still there at the end.
 */
export const usesUpQuality = (m: PlayedStep): boolean => {
  if (m.bases) return m.bases.omen;
  const is = (label: string | undefined): boolean => label !== undefined && / Catalyst to \d+% \(about /.test(label);
  const played = m.replay?.spendByMove?.filter((x) => is(x.label));
  if (!played) return m.nodes?.some((n) => is(n.action)) ?? false;
  return played.reduce((a, x) => a + (x.count ?? 1), 0) >= USES_UP_FROM;
};

/** Whether a plan uses the quality up, in any of its steps. */
export const omenUsesUp = (steps: readonly PlayedStep[]): boolean => steps.some(usesUpQuality);

/** A solved step's `BasesNote`, read off its played-out crafts and its plan. */
export function basesOf(m: PlayedStep): BasesNote {
  return {
    again: m.replay?.movesPerCraft?.restart ?? 0,
    white: m.nodes?.some((x) => x.isRestart === true && x.rarity === 'normal') ?? false,
    omen: usesUpQuality(m),
  };
}
