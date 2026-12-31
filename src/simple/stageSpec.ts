// One step of a plan as the simple page asks for it: its words, its solve, and what starting it over makes again.
import type { Msg } from '../lib/i18n.ts';
import type { SolveRequest } from '../lib/solve.ts';
import type { StepZero } from './fractureFirst.ts';

/** One solve the plan is made of: the whole craft, or one half of a prefixes-then-suffixes craft. */
export interface StageSpec {
  /** Its title and note as catalog keys, said in the page's language when drawn. */
  readonly title: Msg; readonly note?: readonly Msg[]; readonly req: SolveRequest;
  /** What is still said of it where the page says how the step before leaves the item, instead of its note. */
  readonly keep?: Msg;
  /** Step 0 of a fracture-first plan (fractureFirst.ts): the mod it locks, and what the whole step costs. */
  readonly zero?: StepZero & { readonly text: string; readonly side: 'prefix' | 'suffix' };
  /** A step that starts over without a white base (`rebuyable`): what starting over makes again (`REDO_WORDS`). */
  readonly redo?: Redo;
  /** Starts from a base the player bought (boughtPlans.ts), so its words never say a white base. */
  readonly bought?: true;
  /** Its cost is counted with dearer start overs than the plan has (stepZeroWays.ts): said as "at most", its cards drawn all the same. */
  readonly atMost?: true;
  /** Made on a new white base though the player pasted an item: the plan sets that item aside (newBasePlans.ts). */
  readonly aside?: true;
}
/** What a start over that is not a white base makes again: said in English on the step cards, `plan.redo.*` in the shopping list. */
export type Redo = 'step0' | 'step0step1' | 'step1' | 'step1step2' | 'bought' | 'boughtStep1';
export const REDO_WORDS: Record<Redo, string> = {
  step0: 'make a new part 0 item', step0step1: 'make a new part 0 item and redo part 1', step1: 'redo part 1 on a new base',
  step1step2: 'redo parts 1 and 2 on a new base',
  bought: 'buy another base', boughtStep1: 'buy another base and redo part 1',
};
/** The number a part's heading gives it ("Part 2 · Then the suffixes"), from its title's key; undefined for a craft made in one. */
export const partOf = (title: Msg): number | undefined => {
  const n = /^stage\.(?:f?step|rl)(\d)/.exec(title.k)?.[1];
  return n === undefined ? undefined : Number(n);
};
