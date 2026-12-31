// A saved plan opened from the recipe library (sharePlan.ts `TODAY_PARAM`): each of its steps asked of this browser
// and the solve server first (`lookUp`), which never solves anything. When every step is answered so, the plan is
// shown with those answers, at today's prices; when any is not, it is shown exactly as saved, at its own date, with
// none of today's answers mixed in, so a total never adds steps priced on two sheets.
import type { SolveRequest, SolveResult } from '../lib/solve.ts';
import { lookUp } from './serverCache.ts';
import { stageKey, type SharedStage } from './sharePlan.ts';

export type Served = ReadonlyMap<string, { readonly result: SolveResult; readonly here: boolean }>;

/** Every step's answer at today's prices, by `stageKey`; null when any step has none. */
export async function servedToday(
  stages: readonly SharedStage[],
  look: (req: SolveRequest) => Promise<{ result: SolveResult; here: boolean } | null> = lookUp,
): Promise<Served | null> {
  const got = await Promise.all(stages.map(async (st) => [stageKey(st.req), await look(st.req).catch(() => null)] as const));
  if (got.some(([, f]) => !f)) return null;
  return new Map(got.map(([k, f]) => [k, f!]));
}
