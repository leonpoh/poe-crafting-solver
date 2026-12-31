// The Waystones guide's data and steps, kept out of the view so they can be tested. A fixed guide, not a
// solver (the maintainer's call, 2026-12-02): which modifier a waystone gets doesn't matter, only the loot it
// adds, so each tier and loot kind gets the same few steps. The waystones drawn before and after each step are
// EXAMPLES made from the tier's real modifiers (data/waystones/waystones.json, tools/refresh/apply_waystones.mjs).
import raw from '../../data/waystones/waystones.json';
import baseArt from '../../data/simple/base_art.json';

export type LootKind = 'rarity' | 'pack' | 'monsters' | 'effectiveness';

export interface WaystoneModInfo {
  readonly id: string;
  readonly type: string;
  readonly side: 'prefix' | 'suffix';
  readonly family: string;
  /** The game's wording: the first line is the modifier, the rest what it grants. */
  readonly lines: readonly string[];
  readonly loot: { readonly kind: LootKind; readonly value: number; readonly waystones: number };
}

interface WaystoneFile {
  readonly limits: { readonly prefixes: number; readonly suffixes: number };
  readonly art: Readonly<Record<string, string>>;
  readonly brackets: readonly { readonly id: string; readonly tiers: readonly number[]; readonly prefixes: readonly string[]; readonly suffixes: readonly string[] }[];
  readonly mods: Readonly<Record<string, WaystoneModInfo>>;
}

const DATA = raw as unknown as WaystoneFile;
export const TIERS: readonly number[] = DATA.brackets.flatMap((b) => b.tiers);

/** A waystone tier's picture (RePoE's art, hosted where the gear page's pictures are). */
export const tierArtUrl = (tier: number): string | undefined => {
  const path = DATA.art[String(tier)];
  return path ? `${baseArt.host}${path}` : undefined;
};

/** The modifiers a waystone of this tier rolls, prefixes first. */
export function modsForTier(tier: number): WaystoneModInfo[] {
  const b = DATA.brackets.find((x) => x.tiers.includes(tier));
  if (!b) return [];
  return [...b.prefixes, ...b.suffixes].map((id) => DATA.mods[id]!).filter(Boolean);
}

/** What a player farms: one loot kind, or more waystones. */
export type Goal = 'rarity' | 'pack' | 'monsters' | 'waystones';
export const GOALS: readonly Goal[] = ['rarity', 'pack', 'monsters', 'waystones'];

/** The Chaotic omen that keeps a loot kind OFF a Chaos Orb's new modifiers (their game texts, RePoE). */
export const CHAOTIC_OMEN: Readonly<Record<LootKind, string>> = {
  rarity: 'Omen of Chaotic Rarity',
  pack: 'Omen of Chaotic Quantity',
  monsters: 'Omen of Chaotic Monsters',
  effectiveness: 'Omen of Chaotic Effectiveness',
};
/** Each omen's key on the price sheet (prices.mjs `OMEN_KEYS`). */
export const omenKey = (name: string): string => name.replace(/ /g, '');

/** The loot kind a goal's omen reroll lands: the goal itself, or for Waystones found the kind whose
 *  modifiers add the most Waystones found on this tier (Pack Size on every tier, 2026-12-03). */
export function rerollKind(tier: number, goal: Goal): LootKind {
  if (goal !== 'waystones') return goal;
  const kinds: LootKind[] = ['rarity', 'pack', 'monsters', 'effectiveness'];
  const avg = (k: LootKind) => {
    const ms = modsForTier(tier).filter((m) => m.loot.kind === k);
    return ms.length ? ms.reduce((s, m) => s + m.loot.waystones, 0) / ms.length : 0;
  };
  return kinds.reduce((best, k) => (avg(k) > avg(best) ? k : best));
}

/** The omens a reroll into `kind` uses: every Chaotic omen except the one that would keep `kind` off. */
export function omensFor(kind: LootKind): string[] {
  return (Object.keys(CHAOTIC_OMEN) as LootKind[]).filter((k) => k !== kind).map((k) => CHAOTIC_OMEN[k]);
}

/** How many of a tier's modifiers add a loot kind. */
export function countKind(tier: number, kind: LootKind): number {
  return modsForTier(tier).filter((m) => m.loot.kind === kind).length;
}

export interface ExampleWaystone {
  readonly rarity: 'normal' | 'rare';
  readonly mods: readonly WaystoneModInfo[];
}

/** What a waystone shows: each loot kind added up, and its Waystones found. */
export function lootTotals(w: ExampleWaystone): { kind: LootKind | 'waystones'; value: number }[] {
  const sums = new Map<LootKind | 'waystones', number>();
  for (const m of w.mods) {
    sums.set(m.loot.kind, (sums.get(m.loot.kind) ?? 0) + m.loot.value);
    sums.set('waystones', (sums.get('waystones') ?? 0) + m.loot.waystones);
  }
  const order: (LootKind | 'waystones')[] = ['rarity', 'pack', 'monsters', 'effectiveness', 'waystones'];
  return order.filter((k) => sums.has(k)).map((kind) => ({ kind, value: sums.get(kind)! }));
}

/** Add modifiers to `held` from `from`, in order, while the side has room and the family is free. */
function fill(held: readonly WaystoneModInfo[], from: readonly WaystoneModInfo[], count: number): WaystoneModInfo[] {
  const out = [...held];
  for (const m of from) {
    if (out.length >= held.length + count) break;
    const side = out.filter((x) => x.side === m.side).length;
    const cap = m.side === 'prefix' ? DATA.limits.prefixes : DATA.limits.suffixes;
    if (side >= cap || out.some((x) => x.family === m.family)) continue;
    out.push(m);
  }
  return out;
}

/** The pool's modifiers of the kinds in `kinds`, taken in turn (one of each, then a second of each…), so an
 *  example shows a mix. */
function mixed(pool: readonly WaystoneModInfo[], kinds: readonly LootKind[]): WaystoneModInfo[] {
  const byKind = kinds.map((k) => pool.filter((m) => m.loot.kind === k));
  const longest = Math.max(0, ...byKind.map((l) => l.length));
  const out: WaystoneModInfo[] = [];
  for (let i = 0; i < longest; i++) for (const l of byKind) if (l[i]) out.push(l[i]!);
  return out;
}

export type StepKind = 'alchemy' | 'exalt' | 'chaos-omens';

export interface GuideStep {
  readonly kind: StepKind;
  /** Items used, each once per count: "Exalted Orb" ×2. */
  readonly uses: readonly { readonly name: string; readonly count: number }[];
  readonly before: ExampleWaystone;
  readonly after: ExampleWaystone;
  /** Indexes into `before.mods` that the step removes, and into `after.mods` that it added. */
  readonly removed: readonly number[];
  readonly added: readonly number[];
  /** The omen reroll's loot kind (its step only). */
  readonly into?: LootKind;
}

/**
 * The fixed steps for a tier and goal, each with an example waystone before and after. One order for every
 * goal (the maintainer's call, 2026-12-03; played in the emulator, waystoneGuide.sim.test.ts): Alchemy, two
 * Exalts to six modifiers, then a Chaos Orb with the three Chaotic omens that keep every other kind off, so all
 * six come back as one kind. Where the tier has fewer than six of that kind (Magic and Rare Monsters: 3 prefixes,
 * 2 suffixes), the reroll can give back at most as many as exist, and one more Exalt fills the waystone.
 */
export function guideFor(tier: number, goal: Goal, prices?: GuidePrices): GuideStep[] {
  const pool = modsForTier(tier);
  if (!pool.length) return [];
  const into = rerollKind(tier, goal);
  // 1.0 (patch notes 1.0.0): the four Chaotic omens "are no longer obtainable". While the sheet still prices
  // the three a reroll needs, the guide keeps the reroll; once any is unpriced (none for sale), it stops at six
  // modifiers (`omensGone`).
  const omensGone = prices !== undefined && omensFor(into).some((name) => itemPrice(name, prices) === undefined);
  const white: ExampleWaystone = { rarity: 'normal', mods: [] };
  const others: LootKind[] = (['rarity', 'pack', 'monsters', 'effectiveness'] as LootKind[]).filter((k) => k !== into);
  // The example Alchemy and Exalts land a mix, the reroll's kind among it, as random rolls would.
  const alchemyMods = fill([], mixed(pool, [into, ...others]), 4);
  const rare4: ExampleWaystone = { rarity: 'rare', mods: alchemyMods };
  const six = fill(alchemyMods, mixed(pool, others), 2);
  const rare6: ExampleWaystone = { rarity: 'rare', mods: six };
  const onlyKind = pool.filter((m) => m.loot.kind === into);
  const rerolled: ExampleWaystone = { rarity: 'rare', mods: fill([], onlyKind, six.length) };
  const steps: GuideStep[] = [
    { kind: 'alchemy', uses: [{ name: 'Orb of Alchemy', count: 1 }], before: white, after: rare4, removed: [], added: alchemyMods.map((_, i) => i) },
    { kind: 'exalt', uses: [{ name: 'Exalted Orb', count: 2 }], before: rare4, after: rare6, removed: [], added: [4, 5] },
    ...(omensGone ? [] : [{
      kind: 'chaos-omens' as const, into,
      uses: [{ name: 'Chaos Orb', count: 1 }, ...omensFor(into).map((name) => ({ name, count: 1 }))],
      before: rare6, after: rerolled, removed: six.map((_, i) => i), added: rerolled.mods.map((_, i) => i),
    }]),
  ];
  if (!omensGone && rerolled.mods.length < 6) {
    const filled = fill(rerolled.mods, mixed(pool, others), 6 - rerolled.mods.length);
    steps.push({
      kind: 'exalt', uses: [{ name: 'Exalted Orb', count: filled.length - rerolled.mods.length }], before: rerolled,
      after: { rarity: 'rare', mods: filled }, removed: [], added: filled.map((_, i) => i).slice(rerolled.mods.length),
    });
  }
  return steps;
}

/** A step's price: each item's price × its count, or undefined when any item has no price on the sheet. */
/** One item's price off today's sheet, or undefined when the sheet has none. */
function itemPrice(name: string, prices: GuidePrices): number | undefined {
  return name.startsWith('Omen of') ? prices.omens[omenKey(name)] : prices.currency[CURRENCY_KEY[name] ?? ''];
}
export type GuidePrices = { currency: Readonly<Record<string, number>>; omens: Readonly<Record<string, number>> };

export function stepPrice(step: GuideStep, prices: GuidePrices): number | undefined {
  let sum = 0;
  for (const u of step.uses) {
    const p = itemPrice(u.name, prices);
    if (p === undefined) return undefined;
    sum += p * u.count;
  }
  return sum;
}

/**
 * The guide's total: what is priced today, and the items with no price, each named with how many ("3 × Omen of
 * Chaotic Rarity"). An unpriced omen used to hide the whole total (2026-12-05 review): now the rest still adds up.
 */
export function guideTotal(steps: readonly GuideStep[], prices: GuidePrices): { cost: number; missing: string[] } {
  let cost = 0;
  const missing = new Map<string, number>();
  for (const st of steps) {
    for (const u of st.uses) {
      const p = itemPrice(u.name, prices);
      if (p === undefined) missing.set(u.name, (missing.get(u.name) ?? 0) + u.count);
      else cost += p * u.count;
    }
  }
  return { cost, missing: [...missing].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name)) };
}
const CURRENCY_KEY: Readonly<Record<string, string>> = { 'Orb of Alchemy': 'alchemy', 'Exalted Orb': 'exalt', 'Chaos Orb': 'chaos' };
