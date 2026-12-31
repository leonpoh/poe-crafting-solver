// The steps of a plan that starts from a base the player bought (boughtBases.ts says which ways there are), built from
// the page's own: the whole craft (`whole`) and fracture first (`fracture`), with the white base swapped for the bought
// one and every start over buying another at the same price.
import type { SideCounts } from '../../packages/engine/src/types.ts';
import type { ExistingItem } from '../lib/engineTypes.ts';
import type { SolveRequest } from '../lib/solve.ts';
import { withFields } from '../lib/leanPlan.ts';
import { OTHERS_ON_FRACTURED, shapesOf, type BoughtBase, type Shape, type WantedBase } from './boughtBases.ts';
import type { BasePlan, Step } from './compareBases.ts';
import { stepZeroCost, stepZeroPrices, type StepZero } from './fractureFirst.ts';
import { DESECRATIONS, withOrbOptions, type OrbOptions } from './orbOptions.ts';
import { redoCost, restartable } from './restartStep.ts';
import type { Redo, StageSpec } from './stageSpec.ts';

export interface BoughtDeps<T extends WantedBase> {
  readonly baseId: string;
  readonly level: number;
  readonly runes: readonly string[];
  /** What those runes cost together. */
  readonly runeCost: number;
  readonly sideOf: (modId: string) => 'prefix' | 'suffix' | undefined;
  /** What the base holds a side while Magic (`magicLimits`). */
  readonly onMagic?: SideCounts;
  /** The mod as the step's note names it, with its tier's numbers. */
  readonly textOf: (t: T) => string;
  readonly sheet: Readonly<Record<string, number | undefined>>;
  /** The craft's own options: Whittling follows them; the Fracturing Orb is always tried here. */
  readonly options: OrbOptions;
  /** The craft wants a Bloodforged mod (`wantsForged`): no base without it is fractured. */
  readonly forged?: boolean;
  /** The craft from a white base, all at once. */
  readonly whole: () => StageSpec;
  /** Fracture first's steps for a lock on `target`: step 0, then the rest (SimpleApp `fractureStages`). */
  readonly fracture: (target: T, zero: StepZero, roll: SolveRequest) => StageSpec[];
  /** Currencies step 0 leaves out besides the bones (a jewel's liquid emotions). */
  readonly rollOut: readonly string[];
}

/** The bought item as a solve starts from it: only the mod on it. */
export function boughtItem(want: WantedBase, side: 'prefix' | 'suffix', kind: BoughtBase['kind'], d: { readonly baseId: string; readonly level: number; readonly runes: readonly string[] }): ExistingItem {
  const mod = { modId: want.modId, tierDisplay: want.tierDisplay, ...(kind === 'fractured' ? { fractured: true } : {}) };
  return { baseId: d.baseId, level: d.level, rarity: kind === 'fractured' ? 'rare' : 'magic', prefixes: side === 'prefix' ? [mod] : [], suffixes: side === 'suffix' ? [mod] : [],
    ...(d.runes.length ? { runes: [...d.runes] } : {}) };
}

/** Every way of using `base`, or none where a price it needs is missing (never taken as free). */
export function plansFor<T extends WantedBase>(base: BoughtBase, target: T, d: BoughtDeps<T>): BasePlan<StageSpec>[] {
  const side = d.sideOf(base.modId);
  if (!side) return [];
  const orbs: OrbOptions = { ...d.options, fracture: true };
  const p = { mod: d.textOf(target) };
  /** Each base bought needs its own runes (newBase.ts); the first one's are in the finish, as a white base's are. */
  const each = base.price + d.runeCost;
  const prices = stepZeroPrices(d.sheet);
  /** A step from the item the ones before it made, able to start over by doing them again: never dearer than one that
   *  can't. The same step back where it starts over already. */
  const again = (spec: StageSpec, done: readonly Step<StageSpec>[], first: number, redo: Redo): StageSpec => {
    const req = restartable(spec.req, redoCost(done.map((s) => s.result), first));
    return req ? { ...spec, req, redo, note: [...(spec.note ?? []), { k: `stage.restarts.${redo}` }] } : spec;
  };
  /** Fracture first's steps after the lock. With nothing wanted on the other side, its step 1 has nothing to do. */
  const after = (specs: readonly StageSpec[]): StageSpec[] => {
    const [, one, two] = specs;
    if (one && one.req.targets.length > 1) return two ? [one, two] : [one];
    return two ? [{ ...two, title: { k: `stage.step1.${side === 'prefix' ? 'prefixes' : 'suffixes'}` } }] : [];
  };
  const own = (spec: StageSpec): StageSpec => ({ ...spec, bought: true, req: withOrbOptions(spec.req, orbs) });

  const make: Record<Shape, () => BasePlan<StageSpec> | null> = {
    whole: () => {
      const spec = d.whole();
      if (spec.req.kind !== 'lab') return null;
      const { orFresh: _held, ...asked } = spec.req;
      // One bought fractured has its other mods taken off first, at each buy.
      const clear = base.kind === 'fractured' ? prices && OTHERS_ON_FRACTURED * prices.annul : 0;
      if (clear === null) return null;
      const req: SolveRequest = { ...asked, from: { item: boughtItem(base, side, base.kind, d) }, rebuyable: true, baseCost: each + clear };
      const step = own({ ...spec, req, redo: 'bought', note: [{ k: base.kind === 'fractured' ? 'stage.boughtFractured' : 'stage.boughtWhole', p }] });
      return { base, shape: 'whole', first: base.price + clear, next: (done) => (done.length ? null : step) };
    },
    first: () => {
      if (!prices) return null;
      // The base already holds the mod, so this "roll" ends where it starts, for nothing: the cards still draw it.
      const roll = withOrbOptions({ kind: 'lab', from: { item: boughtItem(base, side, 'plain', d) }, targets: [{ modId: base.modId, tierDisplay: base.tierDisplay }], runes: [...d.runes],
        ...(d.whole().req.effort ? { effort: { ...d.whole().req.effort!, fractureOrb: false } } : {}), excluded: [...DESECRATIONS, ...d.rollOut], rebuyable: true, baseCost: each }, orbs);
      let specs: StageSpec[] = [];
      return {
        base, shape: 'first', first: base.price,
        next: (done) => {
          if (done.length === 0) return { title: { k: 'stage.step0', p }, req: roll };
          const spec = after(specs)[done.length - 1];
          return spec ? again(spec, done, each, done.length === 1 ? 'step0' : 'step0step1') : null;
        },
        priced: (step) => {
          if (step.spec.req !== roll) return step;
          const zero = stepZeroCost(step.result.markov, each, prices, d.onMagic);
          if (!zero) return null;
          specs = d.fracture(target, zero, roll).map(own);
          // The whole of step 0, the first base left to the total, as a white base's step 0 is counted.
          const markov = withFields(step.result.markov, { expectedCost: zero.cost - each }, ['replay']);
          return { spec: { ...specs[0]!, req: roll, redo: 'bought' }, result: { ...step.result, markov } };
        },
      };
    },
    already: () => {
      if (!prices) return null;
      const first = base.price + OTHERS_ON_FRACTURED * prices.annul;
      const zero: StepZero = { cost: first + d.runeCost, perAttempt: first + d.runeCost, success: 1, annuls: OTHERS_ON_FRACTURED, roll: 0, fill: { rarity: 'rare', mods: OTHERS_ON_FRACTURED + 1, orbs: [] } };
      const roll: SolveRequest = { kind: 'lab', from: { item: boughtItem(base, side, 'fractured', d) }, targets: [] };
      const steps = after(d.fracture(target, zero, roll).map(own));
      if (steps.length === 0) return null;
      return {
        base, shape: 'already', first,
        next: (done) => {
          const spec = steps[done.length];
          if (!spec) return null;
          if (done.length > 0) return again(spec, done, first + d.runeCost, 'boughtStep1');
          const step = again(spec, done, first + d.runeCost, 'bought');
          // Its first note names the "step 0 item" a bought one stands in for.
          return { ...step, redo: 'bought', note: [{ k: 'stage.boughtFractured', p }, ...(spec.req.kind === 'lab' ? (spec.note ?? []).slice(1) : [])] };
        },
      };
    },
  };
  return shapesOf(base.kind, d.forged).flatMap((s) => make[s]() ?? []);
}
