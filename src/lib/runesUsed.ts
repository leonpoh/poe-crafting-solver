// How many of each rune a whole plan uses, for its total and its "What to buy" (newBase.ts prices them in the steps).
import { newBases, type PlayedStep } from './qualityPlan.ts';

/**
 * How many of a rune a plan uses on average: one for each item that reaches the first step that has it in. `held`: the
 * plan starts from the player's own item, which has its rune already. `first`: how many white bases step 1 uses, where
 * the caller knows better than the steps (fracture first's step 0, which is not played out).
 */
export function runesUsed(id: string, steps: readonly { readonly runes?: readonly string[] | undefined; readonly markov: PlayedStep }[], held: boolean, first?: number): number {
  const at = steps.findIndex((s) => s.runes?.includes(id));
  if (at < 0) return 0;
  if (at === 0 && first !== undefined && !held) return first;
  return newBases(steps.slice(at).map((s) => s.markov)) + (held ? 0 : 1);
}
