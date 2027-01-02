// The steps of a plan that starts from a base the player bought (boughtBases.ts says which ways there are), built from
// the page's own: the whole craft (`whole`) and fracture first (`fracture`), with the white base swapped for the bought
// one and every start over buying another at the same price.
import type { SideCounts } from '../../packages/engine/src/types.ts';
import type { ExistingItem, ItemModInput } from '../lib/engineTypes.ts';
import type { SolveRequest } from '../lib/solve.ts';
import { withFields } from '../lib/leanPlan.ts';
import { boughtRare, boughtZero } from './stepZeroWays.ts';
import { OTHERS_ON_FRACTURED, shapesOf, type BaseKind, type BoughtBase, type Shape, type WantedBase } from './boughtBases.ts';
import type { BasePlan, Step } from './compareBases.ts';
import { fractureRoll, stepZeroCost, stepZeroPrices, type StepZero } from './fractureFirst.ts';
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
  /** What it holds a side while Rare. */
  readonly limits: SideCounts;
  /** The mod as the step's note names it, with its tier's numbers. */
  readonly textOf: (t: T) => string;
  readonly sheet: Readonly<Record<string, number | undefined>>;
  /** The craft's own options: Whittling follows them; the Fracturing Orb is always tried here, but by `keep`. */
  readonly options: OrbOptions;
  /** The craft wants a Bloodforged mod (`wantsForged`): no base without it is fractured. */
  readonly forged?: boolean;
  /** The three mods a Rare bought to be fractured holds beside the wanted one: any the player doesn't want stand for them. */
  readonly others: (target: T) => { readonly prefixes: readonly ItemModInput[]; readonly suffixes: readonly ItemModInput[] };
  /** The craft from a white base, all at once. */
  readonly whole: () => StageSpec;
  /** Fracture first's steps for a lock on `target`: step 0, then the rest (SimpleApp `fractureStages`). */
  readonly fracture: (target: T, zero: StepZero, roll: SolveRequest) => StageSpec[];
  /** Currencies step 0 leaves out besides the bones (a jewel's liquid emotions). */
  readonly rollOut: readonly string[];
}

/** The bought item as a solve starts from it: only the mod on it, and on a Rare bought for its four mods, the `others`. */
export function boughtItem(want: WantedBase, side: 'prefix' | 'suffix', kind: BaseKind, d: { readonly baseId: string; readonly level: number; readonly runes: readonly string[] },
  others?: { readonly prefixes: readonly ItemModInput[]; readonly suffixes: readonly ItemModInput[] }): ExistingItem {
  const mod = { modId: want.modId, tierDisplay: want.tierDisplay, ...(kind === 'fractured' ? { fractured: true } : {}) };
  return { baseId: d.baseId, level: d.level, rarity: kind === 'plain' ? 'magic' : 'rare',
    prefixes: [...(side === 'prefix' ? [mod] : []), ...(others?.prefixes ?? [])], suffixes: [...(side === 'suffix' ? [mod] : []), ...(others?.suffixes ?? [])],
    ...(d.runes.length ? { runes: [...d.runes] } : {}) };
}

/** Every way of using `base`, or none where a price it needs is missing (never taken as free). */
export function plansFor<T extends WantedBase>(base: BoughtBase, target: T, d: BoughtDeps<T>, shapes: readonly Shape[] = shapesOf(base.kind, d.forged)): BasePlan<StageSpec>[] {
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

  /** Part 0 (`roll`, then the orb), and the parts `then` makes of it once it is priced: part 0 as the page counts it, and the rest. */
  const fromPartZero = (shape: Shape, roll: SolveRequest, then: (zero: StepZero, roll: SolveRequest) => StageSpec[]): BasePlan<StageSpec> | null => {
    if (!prices) return null;
    let specs: StageSpec[] = [];
    return {
      base, shape, first: base.price,
      next: (done) => {
        if (done.length === 0) return { title: { k: 'stage.step0', p }, req: roll };
        const spec = (shape === 'firstWhole' ? specs.slice(1) : after(specs))[done.length - 1];
        return spec ? again(spec, done, each, done.length === 1 ? 'step0' : 'step0step1') : null;
      },
      priced: (step) => {
        if (step.spec.req !== roll) return step;
        // A Rare holds its four mods already: only the orb, 1 in 4, and another Rare each time it misses.
        const zero = base.kind === 'rare' ? boughtZero(base.price, prices, d.runeCost) : stepZeroCost(step.result.markov, each, prices, d.onMagic);
        if (!zero) return null;
        specs = then(zero, roll).map(own);
        if (specs.length === 0) return null;
        // The whole of step 0, the first base left to the total, as a white base's step 0 is counted.
        const markov = base.kind === 'rare' ? boughtRare(step.result.markov, zero.cost - each, side, d.limits) : withFields(step.result.markov, { expectedCost: zero.cost - each }, ['replay']);
        return markov && { spec: { ...specs[0]!, req: roll, redo: 'bought' as const }, result: { ...step.result, markov } };
      },
    };
  };
  /** What part 0 starts from and ends on. A Magic base holds the mod already, but a finished roll is a Rare. Like a white base's
   *  (`fractureRoll`), it may end on any three other mods, which the orb needs anyway: asked for the mod alone, it took off with an
   *  Annulment the one its Regal Orb had just added (2026-12-31). A Rare is there already, its other mods left to `boughtZero`. */
  const partZero = (): SolveRequest => {
    // The base's own quality cap too (a Breach Ring's 40%), as on every other step: left out until 2027-01-01.
    const { effort, maxQuality } = d.whole().req;
    const alone = withOrbOptions({ kind: 'lab', from: { item: boughtItem(base, side, base.kind === 'rare' ? 'rare' : 'plain', d) }, targets: [{ modId: base.modId, tierDisplay: base.tierDisplay }], runes: [...d.runes],
      ...(maxQuality === undefined ? {} : { maxQuality }), ...(effort ? { effort: { ...effort, fractureOrb: false } } : {}), excluded: [...DESECRATIONS, ...d.rollOut], rebuyable: true, baseCost: each }, orbs);
    return fractureRoll(alone, side === 'prefix' ? 'prefixes' : 'suffixes', d.limits) ?? alone;
  };
  /** The whole craft at once from `item`, another one at `baseCost` each time it starts over. Null for a pasted item's own plan. */
  const wholeFrom = (item: ExistingItem, baseCost: number, o: OrbOptions): StageSpec | null => {
    const spec = d.whole();
    if (spec.req.kind !== 'lab') return null;
    const { orFresh: _held, ...asked } = spec.req;
    return { ...spec, req: withOrbOptions({ ...asked, from: { item }, rebuyable: true, baseCost }, o) };
  };
  /** One bought fractured has its other mods taken off first, at each buy. */
  const clear = base.kind === 'fractured' ? prices && OTHERS_ON_FRACTURED * prices.annul : 0;
  const atOnce = (shape: 'keep' | 'whole', note: string, item: ExistingItem, o: OrbOptions): BasePlan<StageSpec> | null => {
    const spec = clear === null ? null : wholeFrom(item, each + clear, o);
    if (!spec || clear === null) return null;
    const step: StageSpec = { ...spec, bought: true, redo: 'bought', note: [{ k: note, p }] };
    return { base, shape, first: base.price + clear, next: (done) => (done.length ? null : step) };
  };

  // Never fractured, by a Forgemark neither: weighing those too took an amulet's solve from 45 seconds to 140, for 75 div against 77 (2027-01-01).
  const unlocked: OrbOptions = { ...d.options, fracture: false };
  const make: Record<Shape, () => BasePlan<StageSpec> | null> = {
    keep: () => (base.kind === 'rare' ? atOnce('keep', 'stage.boughtRare', boughtItem(base, side, 'rare', d, d.others(target)), unlocked)
      : atOnce('keep', 'stage.boughtWhole', boughtItem(base, side, base.kind, d), unlocked)),
    whole: () => atOnce('whole', base.kind === 'fractured' ? 'stage.boughtFractured' : 'stage.boughtWhole', boughtItem(base, side, base.kind, d), orbs),
    first: () => fromPartZero('first', partZero(), (zero, r) => d.fracture(target, zero, r)),
    firstWhole: () => fromPartZero('firstWhole', partZero(), (zero, roll) => {
      const step0 = d.fracture(target, zero, roll)[0];
      const rest = wholeFrom(boughtItem(base, side, 'fractured', d), zero.cost, orbs);
      return step0 && rest ? [step0, { ...rest, title: { k: 'stage.fstep1All' }, redo: 'step0', note: [{ k: 'stage.fstep1NoteLast', p }] }] : [];
    }),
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
  return shapes.flatMap((s) => make[s]() ?? []);
}
