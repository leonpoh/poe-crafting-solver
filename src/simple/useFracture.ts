// Runs the "Fracture here?" checks for one stage of a plan, in the solver's worker, after the plan itself is
// shown. Each candidate is five ordinary solves (the item as it is, and with each of its four mods locked).
import { useEffect, useState } from 'react';
import { solve, type SolveHandle } from '../lib/engineClient.ts';
import type { SolveRequest } from '../lib/solve.ts';
import type { EngineBaseMods, EngineMarkovResult, EnginePolicyNode } from '../lib/engineTypes.ts';
import { canStartOver, fractureAsked, fractureCandidates, lockCost, lockRequests, orbTakes, slotsOf, verdictOf, withoutOrb, type FractureVerdict } from './fracture.ts';
import { walkthrough } from './words.ts';
import { recall, remember } from './serverCache.ts';

/** One check at a time across the page: the worker runs one solve, and a new one would cancel the last. */
let queue: Promise<void> = Promise.resolve();

/**
 * Hold every check queued from now on until `until` settles. The page's own solve calls this: it shows a
 * plan as soon as one way round is done while it still solves the other here, and a check started from
 * that plan would take the tab's one solver from under it.
 */
export function holdFractureChecks(until: Promise<unknown>): void {
  const prev = queue;
  queue = Promise.all([prev.catch(() => undefined), until.catch(() => undefined)]).then(() => undefined);
}

export interface FractureContext {
  readonly mods: EngineBaseMods;
  readonly textOf: (modId: string) => string;
  /** The Fracturing Orb's price in exalt-equivalents; absent ⇒ no checks. */
  readonly orb?: number;
}

/** Checks per state key: a verdict, or 'checking' while its solves run. */
export type FractureChecks = ReadonlyMap<string, FractureVerdict | 'checking'>;

export function useFractureChecks(m: EngineMarkovResult, req: SolveRequest, ctx: FractureContext | undefined,
  describe: (n: EnginePolicyNode) => string): FractureChecks {
  const [checks, setChecks] = useState<FractureChecks>(new Map());
  useEffect(() => {
    const orb = ctx?.orb;
    // Only on a held item's step, not fractured yet, solved with the orb weighed (fracture.ts `fractureAsked`).
    if (!ctx || !orb || m.bound !== 'exact' || !fractureAsked(req)) return;
    const from = req.kind === 'item' ? req.item : 'item' in req.from ? req.from.item : { baseId: req.from.baseId, level: req.from.level };
    const baseId = from.baseId, level = from.level;
    const startsOver = canStartOver(m, req);
    const handles: SolveHandle[] = [];
    let live = true;
    const set = (key: string, v: FractureVerdict | 'checking' | null) => {
      if (!live) return;
      setChecks((old) => { const next = new Map(old); if (v === null) next.delete(key); else next.set(key, v); return next; });
    };
    queue = queue.then(async () => {
      for (const st of fractureCandidates(walkthrough(m, describe, 120))) {
        if (!live) return;
        // The plan's own move here is the orb: the card says what it does already.
        if (/^Fracturing Orb/.test(st.node.action ?? '')) continue;
        const slots = slotsOf(st.node, req.targets, ctx.mods, ctx.textOf);
        // Four mods, each one the orb can lock (1.0: never a desecrated one, `orbTakes`).
        if (!slots || slots.length !== 4 || !orbTakes(slots, ctx.mods)) continue;
        // The orb alone costs more than the plan pays from here: it can't save anything.
        if (st.node.expectedCost <= orb) continue;
        set(st.node.key, 'checking');
        const reqs = lockRequests(slots, req, baseId, level);
        // The same item, locked the same way, is the same solve: kept like every other. This browser's
        // answer, else solved here, one at a time (the tab has one solver). A held item's craft is never
        // cached on the server: it cannot be checked from a plan faster than it is solved (planSeed.ts).
        const costs: (number | undefined)[] = [];
        for (const one of reqs) {
          if (!live) return;
          let r = await recall(one);
          if (!r) {
            // A check that grows big is given up: it is a note beside a plan that weighed the orb already, and it would
            // run up to ~1.5 GB of moves beside that plan while the player reads it (2026-12-30).
            let big = false;
            const h = solve(one, undefined, undefined, () => { big = true; h.cancel(); });
            handles.push(h);
            try { r = await h.promise; } catch (e) {
              if (!big) throw e;
              set(st.node.key, null);
              return;
            }
            void remember(one, r);
          }
          // A lock that leaves the item unfinishable, on a step that can't make another, never finishes (`lockCost`).
          costs.push(lockCost(r.markov, startsOver));
        }
        if (!live) return;
        const [solved, ...locked] = costs;
        const asIs = withoutOrb(solved, st.node.expectedCost);
        if (asIs === undefined || locked.some((c) => c === undefined)) { set(st.node.key, null); continue; }
        set(st.node.key, verdictOf(asIs, slots, locked as number[], orb));
      }
    }).catch(() => { /* cancelled or failed: the plan stands without the check */ });
    return () => { live = false; for (const h of handles) h.cancel(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- one run per solved plan; the context is derived from it
  }, [m]);
  return checks;
}
