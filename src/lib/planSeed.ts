// A solved plan, slimmed to what seeds another solve of the same craft (`PlanSeed`, markovSeed.ts), and read
// back from untrusted JSON. A player's browser that solved a craft sends its plan up this way; the server
// CHECKS it by solving the craft again STARTING from that plan (`MarkovOptions.seedFrom`).
// The server never stores what was sent, only its own answer: a seed picks among the solve's own legal
// moves, and policy iteration proves the plan optimal or improves it. A wrong or faked seed costs seconds.
import type { PlanSeed } from '../../packages/optimizer/src/markovSeed.ts';
import type { McAction } from '../../packages/optimizer/src/markovActions.ts';

export type { PlanSeed };

/** No real craft comes near this many states; anything bigger is refused before it is read. */
export const SEED_MAX_STATES = 3_000_000;

/** The four fields of a solved table a seed needs, as plain JSON (no typed arrays). */
export interface SeedWire {
  readonly keys: readonly string[];
  readonly act: readonly number[];
  readonly actions: readonly unknown[];
  readonly positions: readonly (readonly string[])[];
}

export function seedOf(t: PlanSeed): SeedWire {
  return { keys: t.keys, act: Array.from(t.act), actions: t.actions, positions: t.positions };
}

const strings = (v: unknown): v is readonly string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** A seed read from anyone: the shape checked field by field, null for anything else. Never throws. */
export function readSeed(v: unknown): PlanSeed | null {
  if (v === null || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const { keys, act, actions, positions } = o;
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > SEED_MAX_STATES || !strings(keys)) return null;
  if (!Array.isArray(actions) || !actions.every((a) => a !== null && typeof a === 'object' && !Array.isArray(a))) return null;
  if (!Array.isArray(positions) || !positions.every(strings)) return null;
  const moves = ArrayBuffer.isView(act) ? Array.from(act as Int32Array) : act;
  if (!Array.isArray(moves) || moves.length !== keys.length) return null;
  if (!moves.every((a) => Number.isInteger(a) && a >= -1 && a < actions.length)) return null;
  return { keys, act: Int32Array.from(moves as number[]), actions: actions as readonly McAction[], positions };
}

/**
 * Does the server check and keep this craft's plan? Every white-base craft, every rebuyable item, and every held
 * step (2026-11-24): a split craft's step 2 is the long one, and the server keeps it only if a browser sends its
 * plan. A held item's own solve ignores a plan (it finds one faster than it proves one, markovFromItem.ts
 * `seedPol`); the server's check (`checkOnly`) proves it all the same. Not a held item priced against starting
 * fresh (`orFresh`): its answer is the cheaper of two solves, which a check of one plan cannot prove.
 * server/solveServer.mjs `seedableReq` is the same rule (cache.test.mjs holds them equal).
 */
export function seedable(req: { readonly kind: string; readonly from?: unknown; readonly rebuyable?: boolean; readonly orFresh?: boolean }): boolean {
  if (req.kind === 'item') return true;
  if (req.kind !== 'lab') return false;
  const from = req.from;
  if (req.rebuyable === true || (from !== null && typeof from === 'object' && !('item' in from))) return true;
  return req.orFresh !== true;
}
