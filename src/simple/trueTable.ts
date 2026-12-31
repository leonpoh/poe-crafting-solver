// A part 2 drawn on its true costs (trueRestart.ts). In a file of its own: the solve server and the recipe tools read trueRestart.ts
// through carry.ts in plain Node, which cannot load what leanPlan.ts imports.
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import { withGraph } from '../lib/leanPlan.ts';

/** A part 2 drawn again on `t`, the table `withTrueRestart` made of its own: the same plan, its costs that table's. */
export function onTrueTable(m: EngineMarkovResult, t: RouteTable): EngineMarkovResult {
  const at = new Map(t.keys.map((k, i) => [k as string, i]));
  const nodes = m.nodes.map((n) => {
    const i = at.get(n.key);
    if (i === undefined) return n;
    const { nextBest, rerollAbove, rerollSuffix, ...rest } = n;
    const next = t.nextValue?.[i] ?? NaN;
    return { ...rest, expectedCost: t.value[i]!, ...(rerollAbove === undefined ? {} : { rerollAbove: t.rerollAbove[i]! }), ...(rerollSuffix === undefined ? {} : { rerollSuffix: t.rerollSuffix![i]! }),
      ...(nextBest && Number.isFinite(next) ? { nextBest: { ...nextBest, expectedCost: next } } : {}) };
  });
  return withGraph(m, { nodes, edges: m.edges, ...(m.fluxIdle ? { fluxIdle: true as const } : {}) }, { routes: t, expectedCost: t.value[t.restartIdx]! });
}
