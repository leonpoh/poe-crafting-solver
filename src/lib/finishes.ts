// What a craft lands as. A plan is asked for "this tier or better", and its cost is an average, but the item it was
// priced as was the lowest one asked for: most crafts land better. This plays the plan on screen out (nothing is
// solved: markovPlayRoute.ts), step by step, and reads which mod and tier each finished item really has.
//
// `playFinishes` runs on a worker (src/simple/useFinishes.ts) for one step; the rest is arithmetic on the page:
// - the steps are put together craft by craft (`joinSteps`), a mod an earlier step made kept as that step landed it;
// - each finished item gets a score, how rare its rolls are among what was asked for (`rarityOf`);
// - sorted by it, the middle third gives the one typical item the page draws (`finishesOf`); every kind of finished item
//   is kept with how often it came up, so the page can say how many crafts are at least as good as one (sellPicks.ts).
import type { ItemState, PatchData } from '../../packages/engine/src/types.ts';
import { checkItemMarkov, type Engine } from './engine.ts';
import { buildItemState } from './engineMap.ts';
import { rulesOf } from './solveRules.ts';
import type { MarkovOptions } from '../../packages/optimizer/src/markovFromItem.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import type { EngineMarkovResult, ExistingItem, TargetInput } from './engineTypes.ts';
import { voidTier } from '../../packages/optimizer/src/flux.ts';
import { mulberry32 } from '../../packages/optimizer/src/simulate.ts';
import { averaged, okayRolls } from './okayMods.ts';
import { startOverCost, type SolveRequest } from './solve.ts';

/** Crafts played a step, and how long one step may take; fewer than `MIN_FINISHES` finished tells nothing. */
export const FINISH_RUNS = 4000;
export const FINISH_MILLIS = 6000;
export const MIN_FINISHES = 150;

/** A wanted mod as it landed: its tier (1 = best), and `kept` when the step began with it. */
export interface Landed { readonly modId: string; readonly tier: number; readonly kept?: true }

/** One step to play: its request, and the parts of its answer the play-out reads. */
export interface PlayStep {
  readonly req: SolveRequest;
  readonly routes: RouteTable;
  readonly flux?: EngineMarkovResult['flux'];
  readonly freshFallback?: boolean;
  /** The held item is set aside before anything is played on it (heldInFresh.ts). */
  readonly setAside?: boolean;
}

/** The step of a solved result, or null when its plan can't be played: unfinished, or without its table. */
export function playStep(req: SolveRequest, m: EngineMarkovResult): PlayStep | null {
  if (!m.routes || !m.feasible || m.bound === 'lower') return null;
  return { req, routes: m.routes, ...(m.flux ? { flux: m.flux } : {}), ...(m.freshFallback ? { freshFallback: true } : {}), ...(m.setAside ? { setAside: true } : {}) };
}

/** Every finished craft of one step, in the order played. Null when the plan can't be played out. */
export function playFinishes(engine: Engine, step: PlayStep, runs = FINISH_RUNS, maxMillis = FINISH_MILLIS): Landed[][] | null {
  const { routes, flux } = step;
  // Played on the stand-ins the plan was solved on (okayMods.ts), each landed one then read as a real okay mod.
  const played = averaged(engine, step.req);
  const { eng, req } = played;
  const realOf = okayRolls(played, mulberry32(1));
  const runed = (i: ExistingItem): ExistingItem => (req.runes?.length ? { ...i, runes: req.runes } : i);
  const white = (b: { readonly baseId: string; readonly level: number }): ExistingItem => ({ baseId: b.baseId, level: b.level, rarity: 'normal', prefixes: [], suffixes: [] });
  const heldFrom = req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : undefined;
  // A held item set aside for a new base (`withFreshFallback`, solve.ts): the plan is the white base's, begun on the held one.
  const setAside = step.freshFallback === true && heldFrom !== undefined;
  const item = req.kind === 'item' ? req.item : !('item' in req.from) ? white(req.from) : setAside ? white(req.from.item) : req.from.item;
  const restarts = req.kind === 'lab' && (heldFrom === undefined || req.rebuyable === true || setAside);

  const begins = heldFrom && !step.setAside ? buildItemState(eng.data, runed(heldFrom)) : undefined;
  const wanted = new Set(req.targets.map((t) => t.modId));
  const out: Landed[][] = [];
  const onFinish = (it: ItemState, began: ItemState): void => {
    const had = [...began.prefixes, ...began.suffixes];
    const mods = [...it.prefixes, ...it.suffixes];
    const landed: Landed[] = [];
    // A sibling resistance the plan turns into the wanted one with a Flux (flux.ts). It turns one: the first, of two.
    const turned = flux && wanted.has(flux.wanted) && !mods.some((x) => x.modId === flux.wanted || flux.kept?.includes(x.modId)) ? mods.find((x) => flux.members.includes(x.modId)) : undefined;
    for (const p of mods) {
      const id = wanted.has(p.modId) ? p.modId : p === turned ? flux!.wanted : undefined;
      if (id === undefined) continue;
      const tiers = eng.data.mods.get(p.modId)?.tiers ?? [];
      const at = tiers.findIndex((t) => t.name === p.tierName);
      if (at < 0) continue;
      // The mod it began with: the very one, or its copy once a Fracturing Orb locked it.
      const tier = tiers.length - at;
      const kept = had.some((h) => h.modId === p.modId && h.tierName === p.tierName && (p === h || p.fractured === true));
      landed.push({ modId: id, tier: p === turned && flux!.key === 'flux:chaos' ? voidTier(tier) : tier, ...(kept ? { kept: true as const } : {}) });
    }
    out.push(realOf(landed));
  };
  const opts: MarkovOptions = {
    ...rulesOf(eng, req),
    ...(restarts ? { restartCost: startOverCost(req, eng.prices.currency) } : {}),
    playRoute: {
      runs, seed: 1, maxMillis, onFinish,
      // The plan can be spelt two ways (`checkRouteAxes`): a first try that failed part-way leaves nothing behind.
      onStart: () => { out.length = 0; },
      ...(setAside && begins ? { from: begins } : {}),
    },
  };
  const r = checkItemMarkov(eng, runed(item), req.targets, { ...opts, checkRoute: routes });
  return r.ok && out.length >= MIN_FINISHES ? out : null;
}

/**
 * The steps put together, craft by craft: what each whole craft lands as. A later step begins with stand-ins for what the
 * earlier ones made (each wanted mod at its asked tier): where it still has one at the end, the real one is put back; a
 * mod of a group ("any 1 of fire, cold") stands in for whichever of the group landed.
 */
export function joinSteps(steps: readonly (readonly (readonly Landed[])[])[], targets: readonly TargetInput[]): Landed[][] {
  if (steps.length === 0) return [];
  const slotOf = new Map(targets.map((t) => [t.modId, t.slot]));
  const n = Math.min(...steps.map((s) => s.length));
  const out: Landed[][] = [];
  for (let i = 0; i < n; i++) {
    let made: Landed[] = [];
    for (const s of steps) {
      const left = [...made];
      const take = (at: number): Landed | undefined => (at < 0 ? undefined : left.splice(at, 1)[0]);
      const now = s[i]!;
      // Exact names first, so a stand-in never takes a mod another one names.
      const real = now.map((l) => (l.kept ? take(left.findIndex((m) => m.modId === l.modId)) : undefined));
      made = now.map((l, k) => real[k] ?? (l.kept && slotOf.get(l.modId) !== undefined
        ? take(left.findIndex((m) => slotOf.get(m.modId) === slotOf.get(l.modId))) : undefined) ?? { modId: l.modId, tier: l.tier });
    }
    out.push(made);
  }
  return out;
}

/** A finished item: its wanted mods in the order they were asked for, each at the tier it landed. */
export type Finish = readonly Landed[];

export interface Finishes {
  /** Crafts played out. */
  readonly runs: number;
  /** The share that landed with at least one mod better than its asked tier. */
  readonly better: number;
  /** A typical item: from the middle third, the crafts sorted by how rare their rolls are. */
  readonly typical: Finish;
  /** Every kind of finished item, and how many of the crafts landed it. */
  readonly landed: readonly { readonly finish: Finish; readonly n: number }[];
  /** Each wanted mod that landed: how often it landed at all, and the share of those at each tier, asked tier first. */
  readonly odds: readonly { readonly modId: string; readonly share: number; readonly tiers: readonly { readonly tier: number; readonly share: number }[] }[];
}

const idOf = (f: Finish): string => f.map((l) => `${l.modId}:${l.tier}`).join('|');

/** How rare a finish is among what was asked: each mod's share of the asked tiers' weight at the tier it landed or better. */
function rarityOf(data: PatchData, level: number, targets: ReadonlyMap<string, TargetInput>): (f: Finish) => number {
  const known = new Map<string, number>();
  const one = (l: Landed): number => {
    const key = `${l.modId}:${l.tier}`;
    let v = known.get(key);
    if (v === undefined) {
      const tiers = data.mods.get(l.modId)?.tiers ?? [];
      const asked = targets.get(l.modId)?.tierDisplay ?? l.tier;
      const weigh = (to: number, of: (t: { readonly ilvl: number; readonly weight: number }) => number): number => {
        let w = 0;
        for (let d = 1; d <= Math.min(to, tiers.length); d++) { const t = tiers[tiers.length - d]!; if (t.ilvl <= level) w += of(t); }
        return w;
      };
      // A mod with no roll weights (only a bone or an essence makes it): each tier counts the same.
      const of = weigh(asked, (t) => t.weight) > 0 ? (t: { readonly weight: number }): number => t.weight : (): number => 1;
      const share = weigh(l.tier, of) / weigh(asked, of);
      v = share > 0 && share < 1 ? -Math.log(share) : 0;
      known.set(key, v);
    }
    return v;
  };
  return (f) => f.reduce((a, l) => a + one(l), 0);
}

/** The typical item, the odds and the share that beat the ask, from every craft played (`joinSteps`). */
export function finishesOf(data: PatchData, level: number, targets: readonly TargetInput[], crafts: readonly (readonly Landed[])[]): Finishes | null {
  if (crafts.length < MIN_FINISHES) return null;
  const order = new Map(targets.map((t, i) => [t.modId, i]));
  const asked = new Map(targets.map((t) => [t.modId, t]));
  const items: Finish[] = crafts.map((c) => c.filter((l) => order.has(l.modId)).sort((a, b) => order.get(a.modId)! - order.get(b.modId)!));
  // A finish with fewer mods than asked is one this can't read: say nothing rather than something wrong.
  const slots = new Map<number, number>();
  let need = 0;
  for (const t of targets) {
    if (t.slot === undefined) { need++; continue; }
    slots.set(t.slot, Math.max(slots.get(t.slot) ?? 0, t.need ?? 1));
  }
  for (const n of slots.values()) need += n;
  if (items.some((f) => f.length < need)) return null;

  const rarity = rarityOf(data, level, asked);
  const kinds = new Map<string, { f: Finish; n: number; score: number }>();
  for (const f of items) {
    const id = idOf(f);
    const k = kinds.get(id);
    if (k) k.n++; else kinds.set(id, { f, n: 1, score: rarity(f) });
  }
  const sorted = [...kinds.entries()].sort(([a, x], [b, y]) => x.score - y.score || (a < b ? -1 : 1)).map(([, k]) => k);
  // The middle third as how many of each kind of finish fall in it, and the common kind nearest that third's average.
  const total = items.length;
  const lo = Math.round(total / 3);
  const hi = Math.round((2 * total) / 3);
  let at = 0;
  const inside: { f: Finish; n: number; score: number }[] = [];
  for (const k of sorted) {
    const n = Math.min(hi, at + k.n) - Math.max(lo, at);
    if (n > 0) inside.push({ ...k, n });
    at += k.n;
  }
  const mean = inside.reduce((a, k) => a + k.n * k.score, 0) / (hi - lo);
  const off = (k: { score: number }): number => Math.round(Math.abs(k.score - mean) * 10);
  // Only a finish that comes up often in the third stands for it: a one-in-a-hundred roll can sit nearest the average.
  const common = Math.max(...inside.map((k) => k.n)) / 2;
  const typical = inside.filter((k) => k.n >= common).reduce((a, k) => (off(k) < off(a) || (off(k) === off(a) && k.n > a.n) ? k : a)).f;
  const odds = targets.flatMap((t) => {
    const got = items.flatMap((f) => f.filter((l) => l.modId === t.modId).map((l) => l.tier));
    const tiers = [...new Set(got)].sort((a, b) => b - a).map((tier) => ({ tier, share: got.filter((x) => x === tier).length / got.length }));
    return got.length > 0 ? [{ modId: t.modId, share: got.length / total, tiers }] : [];
  });
  return {
    runs: total,
    better: items.filter((f) => f.some((l) => l.tier < asked.get(l.modId)!.tierDisplay)).length / total,
    typical, landed: sorted.map((k) => ({ finish: k.f, n: k.n })), odds,
  };
}
