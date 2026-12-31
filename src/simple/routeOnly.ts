// The answer the solve server hands a player: the solved plan with its route table cut down to the plan's own
// route (markovRoutePrune.ts) — every state the plan can reach from the item it starts from, every outcome of
// every move, and every state the page reads besides: where step 1 may leave the item (`carryRoots`, which
// step 2's cost is averaged over) and the Lab's starting items (`holdings`). Nothing costed, drawn or looked up
// on the page changes; only states the plan never walks into are left out. The server keeps the whole table as
// well (server/library.mjs), to re-price the plan from when the prices change.
import type { SolveResult } from '../lib/solve.ts';
import { pruneRoutes } from '../../packages/optimizer/src/markovRoutePrune.ts';
import { carryRoots } from './carry.ts';
import { withFields } from '../lib/leanPlan.ts';

export function routeOnly(r: SolveResult): SolveResult {
  const t = r.markov.routes;
  if (!t) return r;
  const index = new Map<string, number>();
  const holdings = r.markov.holdings ?? [];
  if (holdings.length > 0) t.keys.forEach((k, i) => index.set(k, i));
  const roots = [...carryRoots(t), ...holdings.map((h) => index.get(h.key) ?? -1)];
  const cut = pruneRoutes(t, roots);
  return cut === t ? r : { ...r, markov: withFields(r.markov, { routes: cut }) };
}
