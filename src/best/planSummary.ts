// A saved plan, read for the Best items pages: the steps of its cheapest way, what each one spends, and the figures
// over the whole craft (bad luck, steps, bases used, what to buy). Pure: the plan comes in decoded
// (server/json.mjs `decode`); scripts/best-plans.mts fetches the plans and writes data/best/plans.json from this.
//
// Every number is the plan's own, as its page shows it once opened: the way `cheapestShown` picks (fillCore.mjs, the
// rule the library card's cost follows), each step's walk (`walkthrough`, words.ts: the steps the page numbers),
// how often a finished craft plays each numbered move (`visitsOf`) times what the move costs, the played-out spread
// of each part's cost (`replay.costPercentiles`) added up as the page's budget does (budget.ts `craftCosts`), and the
// played-out bill (`shoppingList`). The white base is left out of every cost, as on the library card.
import { cheapestShown } from '../../tools/recipes/fillCore.mjs';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import { describeItem, START_OVER } from '../lib/stateWords.ts';
import { budgetFor, craftCosts } from '../simple/budget.ts';
import { isStartOver, itemsOf, shoppingList, visitsOf, walkthrough } from '../simple/words.ts';

/** Numbered steps a part may list: the route and its likeliest repairs, as the page's short walk (SimpleApp `BestPlan`). */
const STEPS_PER_PART = 10;
/** The other results a step lists, likeliest first (the page's card lists them all). */
const OTHERWISE = 3;

export interface SummaryStep {
  /** Numbered across the whole craft. */
  readonly n: number;
  /** The first thing the move uses, for its picture ("Exalted Orb", "Omen of Sinistral Exaltation", "New white base"). */
  readonly orb: string;
  readonly use: string;
  /** What the item looks like when you do this step. */
  readonly have: string;
  readonly hope: string;
  /** The chance a try gives the result the route follows, 0..1. */
  readonly chance: number;
  /** Where that result takes you, with the step numbers counted across the whole craft. */
  readonly next: string;
  /** The likeliest other results (at most OTHERWISE). */
  readonly otherwise: readonly { readonly chance: number; readonly what: string; readonly then: string }[];
  /** Spent on this step by a finished craft on average, restarts included (exalt-equivalents). */
  readonly spent: number;
}
export interface SummaryPart { readonly cost: number; readonly steps: readonly SummaryStep[] }
export interface PlanSummary {
  /** The parts and `finish`. */
  readonly cost: number;
  /** What the item takes besides its mods (finishItems.ts): the quality of every base used, runes, a Perfect Flux. */
  readonly finish?: number;
  readonly bound: 'exact' | 'lower' | 'upper';
  readonly parts: readonly SummaryPart[];
  /** Nine crafts in ten finish for this much or less (exalt-equivalents, base left out); absent without a played-out spread. */
  readonly nineInTen?: number;
  /** White bases a finished craft uses on average: the first one and one per start over, in any part. */
  readonly bases?: number;
  /** A step's odds rest on a weight the game data doesn't publish (the solver's estimate). */
  readonly estimate: boolean;
  /** What a finished craft buys on average, most first. */
  readonly buy: readonly { readonly name: string; readonly count: number }[];
}

interface Plan { readonly stages: readonly { readonly req: unknown; readonly result?: unknown }[] }

/**
 * A whole craft's walk, numbered across its parts. Throws when the plan has no way that finishes. `sheet`: the prices of what
 * no step holds (`finish`).
 */
export function summarize(plan: Plan, sheet?: Readonly<Record<string, number>>): PlanSummary {
  const { cost, bound, shown } = cheapestShown(plan.stages as never, undefined, undefined, sheet);
  const ms = shown.map((a) => (a as unknown as { markov: EngineMarkovResult }).markov);
  let offset = 0;
  if (!ms.every((m) => m?.nodes?.length)) throw new Error('A step of this plan has no graph to walk.');
  const walked = ms.map((m): { part: SummaryPart; restarts: number } => {
    const walk = walkthrough(m, (n) => describeItem(n, 'A plain white base').replace(/#/g, 'X'), STEPS_PER_PART);
    const start = m.nodes.find((n) => n.isStart)!;
    const byKey = new Map(m.nodes.map((n) => [n.key, n]));
    const out = new Map<string, EnginePolicyEdge[]>();
    for (const e of m.edges) (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
    const visits = visitsOf(m, start, byKey, out);
    const at = offset;
    // "Start over from step 1" stays the craft's step 1: a later part's start over buys the earlier parts' result
    // again (a step 2 able to start over, restartStep.ts), which is made from a new white base at the first step.
    const renumber = (t: string): string => t.replace(/(start over from )?step (\d+)/g,
      (all, over: string | undefined, k: string) => (over ? all : `step ${Number(k) + at}`));
    const steps = walk.map((st): SummaryStep => ({
      n: st.n + at, orb: itemsOf(st.label)[0] ?? st.label, use: st.use, have: st.have, hope: st.hope, chance: st.chance,
      next: renumber(st.next),
      otherwise: st.otherwise.slice(0, OTHERWISE).map((o) => ({ chance: o.chance, what: o.what, then: renumber(o.then) })),
      spent: (visits.get(st.node.key) ?? 0) * (st.node.actionCost ?? 0),
    }));
    offset += walk.length;
    // How often a finished craft starts over here: each one makes every earlier part again. A start over onto a
    // new white base for this part alone (`isRestart`, a held item's plan) makes nothing earlier again.
    const back = (n: EnginePolicyNode | undefined): boolean => !!n && (isStartOver(n) || n.action === START_OVER);
    let restarts = 0;
    if (!m.nodes.some((n) => n.isRestart === true)) {
      for (const e of m.edges) if (!back(byKey.get(e.from)) && back(byKey.get(e.to))) restarts += (visits.get(e.from) ?? 0) * e.prob;
    }
    // A part 2 that starts over does so from where part 1 really ends, not from the clean item drawn here (`cheapestShown`).
    return { part: { cost: m.expectedCost, steps }, restarts: (m as { bases?: { readonly again: number } }).bases?.again ?? restarts };
  });
  // A part is played once, and once more for every start over in a later part (`again[i]`, times per finished craft).
  const again = ms.map((_, i) => walked.slice(i + 1).reduce((x, w) => x * (1 + w.restarts), 1));
  const parts = walked.map((w) => w.part);
  const spreads = ms.map((m) => m.replay?.costPercentiles ?? []);
  const costs = craftCosts(spreads);
  const finish = sheet ? Math.max(0, cost - ms.reduce((a, m) => a + m.expectedCost, 0)) : 0;
  const nineInTen = costs ? budgetFor(costs, 0.9) + finish : undefined;
  const played = ms.every((m) => !!m.replay);
  // Its new bases are counted from there too: the played-out crafts started over to the clean item.
  const bill = (m: EngineMarkovResult) => {
    const real = (m as { bases?: { readonly again: number } }).bases?.again;
    return (m.replay?.spendByMove ?? []).map((x) => (real !== undefined && x.label === START_OVER ? { ...x, count: real } : x));
  };
  const buy = shoppingList(ms.flatMap((m, i) => bill(m).map((x) => ({ ...x, count: x.count * again[i]!, ...(x.rerolls !== undefined ? { rerolls: x.rerolls * again[i]! } : {}) }))));
  const bought = played ? buy.find((x) => x.name === 'New white base')?.count ?? 0 : undefined;
  return {
    cost, bound, parts, ...(finish > 0 ? { finish } : {}), estimate: ms.some((m) => m.assumedOdds === true),
    ...(nineInTen !== undefined && Number.isFinite(nineInTen) ? { nineInTen } : {}),
    ...(bought !== undefined ? { bases: 1 + bought } : {}),
    buy,
  };
}
