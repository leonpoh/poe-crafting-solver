// What the plan on screen lands as (src/lib/finishes.ts), worked out after it is shown: each step is played out on a
// worker of its own, kept for as long as the page holds that step, and put together here. A plan that can't be played (still
// a floor, too big to hand over, a craft too long to play) gives null, and the page shows what it showed before.
import { useEffect, useMemo, useState } from 'react';
import type { PatchData } from '../../packages/engine/src/types.ts';
import type { EngineMarkovResult, EngineMod, TargetInput } from '../lib/engineTypes.ts';
import type { SolveRequest } from '../lib/solve.ts';
import type { WorkerRequest, WorkerResponse } from '../lib/engine.worker.ts';
import { finishesOf, joinSteps, playStep, type Finishes, type Landed, type PlayStep } from '../lib/finishes.ts';
import { landedAs, twinsOf } from './essenceTwins.ts';

/** The biggest plan played, in states: past it, handing the plan to the worker holds the page still too long. */
export const PLAY_MAX_STATES = 400_000;

type Played = readonly (readonly Landed[])[] | null;
/** Each step's play-out, by its plan's table: switching between two orders and back plays nothing twice. */
const played = new WeakMap<object, Promise<Played>>();

function playInWorker(step: PlayStep): Promise<Played> {
  const known = played.get(step.routes);
  if (known) return known;
  const run = new Promise<Played>((resolve) => {
    let w: Worker;
    try { w = new Worker(new URL('../lib/engine.worker.ts', import.meta.url), { type: 'module' }); } catch { resolve(null); return; }
    const end = (r: Played): void => { w.terminate(); resolve(r); };
    w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      if (e.data.type === 'played') end(e.data.played);
      else if (e.data.type === 'error') end(null);
    };
    // Its script can be gone after a redeploy: nothing is shown, and the next solve says the page is out of date.
    w.onerror = () => end(null);
    w.postMessage({ id: 1, play: step } satisfies WorkerRequest);
  });
  played.set(step.routes, run);
  return run;
}

/** A landed Essence copy read as the mod the player asked for, which it prints like. */
export function asAsked(landed: Played, targets: readonly TargetInput[], mods: ReadonlyMap<string, EngineMod>): Played {
  if (!landed) return null;
  const all = [...mods.values()];
  const names = new Map<string, EngineMod>();
  for (const t of targets) {
    const m = mods.get(t.modId);
    if (m) for (const twin of twinsOf(m, all)) if (!targets.some((x) => x.modId === twin.id)) names.set(twin.id, m);
  }
  if (names.size === 0) return landed;
  return landed.map((c) => {
    const read = c.map((l) => {
      const want = names.get(l.modId);
      const tier = want ? landedAs(mods.get(l.modId)!, l.tier, want) : undefined;
      return want && tier !== undefined ? { ...l, modId: want.id, tier } : l;
    });
    // Rolled and from an Essence, both on the item: the mod asked for once, the better of the two, and one nobody asked for.
    return read.filter((l, i) => !read.some((x, j) => j !== i && x.modId === l.modId && (x.tier < l.tier || (x.tier === l.tier && j < i))));
  });
}

export interface PlanToPlay {
  readonly steps: readonly { readonly req: SolveRequest; readonly markov: EngineMarkovResult }[];
  readonly targets: readonly TargetInput[];
  readonly level: number;
  /** The base's mods as the page lists them. */
  readonly mods: ReadonlyMap<string, EngineMod>;
}

/** What `plan` lands as; null while it is worked out, and when it can't be. `plan` null: nothing to play yet. */
export function useFinishes(data: PatchData, plan: PlanToPlay | null): Finishes | null {
  const [got, setGot] = useState<{ plan: PlanToPlay; finishes: Finishes | null } | null>(null);
  const steps = useMemo(() => {
    const all = plan?.steps.map((s) => playStep(s.req, s.markov)) ?? [];
    return all.length > 0 && all.every((s) => s !== null && s.routes.keys.length <= PLAY_MAX_STATES) ? all as PlayStep[] : null;
  }, [plan]);
  useEffect(() => {
    if (!plan || !steps) return;
    let live = true;
    void (async () => {
      const done: NonNullable<Played>[] = [];
      // One after another: a play-out is short, and the page may still be drawing the plan.
      for (const s of steps) {
        const r = asAsked(await playInWorker(s), plan.targets, plan.mods);
        if (!live) return;
        if (!r) { setGot({ plan, finishes: null }); return; }
        done.push(r);
      }
      setGot({ plan, finishes: finishesOf(data, plan.level, plan.targets, joinSteps(done, plan.targets)) });
    })();
    return () => { live = false; };
  }, [plan, steps, data]);
  return got && got.plan === plan ? got.finishes : null;
}
