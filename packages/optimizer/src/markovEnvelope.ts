// A GREEDY search for a craft too big to weigh the Omen of Whittling and the Fracturing Orb together.
//
// Start from the cheapest plan weighing each move alone (markovGate.ts, `oneAtATime`): exact, and a plan
// the player can follow from any state its lattice holds. Solve the lattice with both moves, but open (build
// the moves of) only the states that plan visits from the start, the ENVELOPE; every other state reached is
// a FRINGE state whose value is what that plan pays from there (`upper`), a cost it really achieves. The
// answer is then the exact cost of a real plan: play the new plan inside the envelope, the old one past it.
// So it is never dearer than the old plan. Each round opens the fringe states the new plan reaches, and the
// search stops when the plan reaches none (closed: a plan wholly inside the envelope, priced exactly) or
// the budget runs out. It finds the cheapest plan among those it opened, not necessarily the cheapest of
// all: the answer says a cheaper plan may exist (`gatedTooBig`).
//
// A state of the full lattice maps onto the old plan's lattice by dropping its Whittling levels (`~N`):
// the levels change no move but a Whittled Chaos, so the old plan plays the same from both spellings.

import type { StateKey } from './markovState.ts';
import type { McAction } from './markovActions.ts';
import type { MarkovOptions, MarkovResult } from './markovFromItem.ts';

/** What a solve with an envelope opens, and what it reads past it. */
export interface Envelope {
  /** States opened by earlier rounds: their moves are built. */
  readonly members: ReadonlySet<StateKey>;
  /** What the old plan pays from a state (undefined: no plan from there, so it is a dead end here). */
  readonly upper: (key: StateKey) => number | undefined;
  /** The old plan's move at a state: the states it reaches are opened too. */
  readonly follow: (key: StateKey) => McAction | undefined;
  /** How many moves other than the old plan's a path may play: their outcomes are opened up to it. */
  readonly depth: number;
  /** Open exactly the states this accepts (and no others), instead of following the old plan. */
  readonly only?: (key: StateKey) => boolean;
  /** States to add to the lattice before building, for a piece nothing else reaches (markovSplit.ts). */
  readonly seeds?: readonly StateKey[];
}

const bare = (k: StateKey): StateKey => k.replace(/~\d+/, '') as StateKey;

/** The envelope over `baselines`: each state's cheapest of their values, and the cheapest one's moves. */
export function envelopeOf(baselines: readonly MarkovResult[], members: ReadonlySet<StateKey>, depth: number): Envelope {
  const tables = baselines.flatMap((b) => {
    const pv = b.plainValues;
    if (!pv) return [];
    const at = new Map<StateKey, number>();
    pv.keys.forEach((k, i) => { const v = pv.V[i]!; if (Number.isFinite(v)) at.set(k, v); });
    // This lattice's key for a state of the searched one: its own spelling (symmetry, no levels) when the
    // solve says how, else the levels dropped.
    const key = (k: StateKey): StateKey | undefined => (pv.canon ? pv.canon(k) : bare(k));
    return [{ at, policy: b.policy, key }];
  });
  type Table = (typeof tables)[number];
  /** The state's key in a baseline's table: its own spelling if the table has it, else the baseline's. */
  const keyIn = (t: Table, k: StateKey): StateKey | undefined => (t.at.has(k) ? k : t.key(k));
  const look = (t: Table, k: StateKey): number | undefined => { const c = keyIn(t, k); return c === undefined ? undefined : t.at.get(c); };
  const best = (k: StateKey): Table | undefined => {
    let pick: Table | undefined;
    let v = Infinity;
    for (const t of tables) {
      const x = look(t, k);
      if (x !== undefined && x < v) { v = x; pick = t; }
    }
    return pick;
  };
  return {
    members, depth,
    upper: (k) => { const t = best(k); return t ? look(t, k) : undefined; },
    follow: (k) => { const t = best(k); const c = t ? keyIn(t, k) : undefined; return t && c !== undefined ? t.policy.get(c) : undefined; },
  };
}

/**
 * Rounds of the envelope search: returns the cheapest CLOSED plan found, or undefined when none closed in
 * time or none beat `beat`. `solve` runs the lattice with every paying move on, under the envelope given.
 */
export function searchEnvelope(
  solve: (opts: MarkovOptions) => MarkovResult,
  baselines: readonly MarkovResult[],
  beat: number,
  opts: MarkovOptions,
  deadline: number | undefined,
  maxRounds = 12,
): MarkovResult | undefined {
  const members = new Set<StateKey>();
  // A play-out is for the plan that is shown, so only the chosen round's solve runs it.
  const { replay: _replay, ...lean } = opts;
  let best: { r: MarkovResult; env: Envelope } | undefined;
  let depth = 1;
  for (let round = 0; round < maxRounds; round++) {
    const left = deadline === undefined ? undefined : deadline - Date.now();
    if (left !== undefined && left <= 0) break;
    const env = envelopeOf(baselines, members, depth);
    const r = solve({ ...lean, envelope: env, ...(left === undefined ? {} : { maxMillis: left }) });
    if (r.tooBig || !r.feasible || r.bound !== 'exact') break;
    const fringe = r.envelopeFringe ?? [];
    // A plan that leaves the envelope is priced by the old plan past it: open where it goes, and solve again.
    if (fringe.length > 0) { for (const k of fringe) members.add(k); continue; }
    // Closed. Allow one more departure from the old plan while that keeps lowering the cost.
    const better = best === undefined ? r.expectedCost < beat : r.expectedCost < best.r.expectedCost;
    if (better) best = { r, env: { ...env, members: new Set(members) } };
    else if (best !== undefined) break;
    depth++;
  }
  if (best === undefined) return undefined;
  if (opts.replay === undefined) return best.r;
  const left = deadline === undefined ? undefined : deadline - Date.now();
  if (left !== undefined && left <= 0) return best.r;
  const shown = solve({ ...opts, envelope: best.env, ...(left === undefined ? {} : { maxMillis: left }) });
  return shown.feasible && shown.bound === 'exact' && (shown.envelopeFringe ?? []).length === 0 ? shown : best.r;
}
