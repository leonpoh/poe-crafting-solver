// "Worth it under 62 div" on each start of "Which base should you start with?" (StartChoice.tsx): the price at which a base
// that holds a wanted mod makes the whole craft cost what it does from a white one. Worked out before the player types a price.
//
// A plan's cost goes up in a straight line with what each base costs: by the number of bases the plan buys. The cheapest plan
// at another price may be another one, never a dearer one. So from one solve at a trial price, the line says a price at which
// the craft surely costs no more than from a white base: true at every price found here, and closer with each solve.
//
// A Rare bought to be fractured and one bought already fractured go on from the same item, so one line answers both, and the
// Magic one's "fracture it" too (`locked` in `worthOf` is what that item may cost). "Don't fracture" is a line of its own, for the
// Magic one and the Rare one alike (`worthKept`).
import type { SolveResult } from '../lib/solve.ts';
import type { StepZeroPrices } from './fractureFirst.ts';
import { OTHERS_ON_FRACTURED } from './boughtBases.ts';
import type { StageSpec } from './stageSpec.ts';
import { worthUnder } from './stepZeroWays.ts';

/** What the whole craft costs with the base at one price, and how many such bases it buys on average. */
export interface PricePoint { readonly cost: number; readonly bases: number }

/** Solves a start may take: the answer gets closer with each, and is true after any. The whole craft at once takes the longest: fewer. */
const MAX_SOLVES = 3;
const MAX_WHOLE = 2;
/** Close enough: the next price is within this share of the last. */
const CLOSE = 0.03;

/**
 * The most a base is worth when the craft from a white one costs `white`, from `at`, the craft's cost at a price. 0: not worth it
 * at any price tried. Null: it could not be worked out. `guess`: the first price tried. `known`: it is worth this much already,
 * used another way; the answer where it is worth no more, which one solve there tells.
 */
export async function breakEven(white: number, guess: number, at: (price: number) => Promise<PricePoint | null>, solves = MAX_SOLVES, known = 0): Promise<number | null> {
  let best: number | null = null;
  let price = guess;
  for (let i = 0; i < solves; i++) {
    const p = await at(price);
    if (!p || !(p.bases > 0)) return best;
    if (price <= known && p.cost >= white) return known;
    const line = price + (white - p.cost) / p.bases;
    best = Math.max(best ?? 0, line, p.cost <= white ? price : 0);
    if (Math.abs(best - price) <= CLOSE * price) return best;
    // Dearer than a white base even for nothing, with this plan: one for a cheaper base may still not be.
    price = line > 0 ? best : price / 10;
  }
  return best;
}

/** How many bought bases a plan uses on average: a later part's start over makes the ones before it again. */
export function basesBought(stages: readonly { readonly spec: Pick<StageSpec, 'zero'>; readonly result: SolveResult }[]): number {
  let bases = 1;
  for (const { spec, result } of stages) {
    const again = 1 + Math.max(0, result.markov.replay?.movesPerCraft?.restart ?? 0);
    bases = spec.zero ? again / spec.zero.success : bases * again;
  }
  return bases;
}

/** What each start with one mod is worth; a start left out could not be worked out. */
export type Worth = Partial<Record<'plain' | 'rare' | 'fractured', number>>;

export interface WorthDeps {
  readonly white: number;
  /** The craft from a base bought already fractured at a price. */
  readonly fractured?: ((price: number) => Promise<PricePoint | null>) | undefined;
  /** Locking the mod in on a Magic base bought at a price: that step alone. */
  readonly lockIn?: ((price: number) => Promise<PricePoint | null>) | undefined;
  /** Null: the orbs have no price. */
  readonly orbs: StepZeroPrices | null;
  /** What each base's runes cost. */
  readonly runes: number;
  readonly update: (w: Worth) => void;
  readonly stopped: () => boolean;
}

/** One mod's starts, each said as soon as it is known. The Magic and the Rare one's are for a base to fracture: `worthKept` may find it is worth more,
 *  so one not worth fracturing is left unsaid. */
export async function worthOf(d: WorthDeps): Promise<void> {
  const out: { plain?: number; rare?: number; fractured?: number } = {};
  const say = (): void => { if (!d.stopped()) d.update({ ...out }); };
  let first: number | null = null;
  if (d.fractured && d.orbs) {
    const w = await breakEven(d.white, d.white / 2, d.fractured);
    if (d.stopped()) return;
    if (w !== null) {
      out.fractured = w;
      // What an item with only the mod, fractured, may cost in all: the base, its runes and the Annulments that clear it.
      const locked = w + d.runes + OTHERS_ON_FRACTURED * d.orbs.annul;
      if (w > 0) {
        const rare = worthUnder('buy', locked, d.orbs, d.runes);
        // Until 2027-01-01 it was called "Not worth buying" here, beside a whole craft kept as it is that cost far less than the white one.
        if (rare > 0) out.rare = rare;
        say();
        if (d.lockIn) first = await breakEven(locked, Math.max(rare, locked / 20), d.lockIn);
      } else { first = 0; say(); }
    }
  }
  // Not worth locking in, it may still be worth having as it is: nothing is said until that is known too.
  if (first) out.plain = first;
  say();
}

/** What a base is worth never fractured: the whole craft at once from it (`keep`), which a big craft takes a minute or more over. `known`: what
 *  fracturing it makes it worth. */
export const worthKept = (white: number, keep: (price: number) => Promise<PricePoint | null>, known = 0): Promise<number | null> =>
  breakEven(white, known > 0 ? known : white / 8, keep, MAX_WHOLE, known);
