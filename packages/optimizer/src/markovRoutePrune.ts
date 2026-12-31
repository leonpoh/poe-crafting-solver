// A solved route table cut down to the part a plan can use: the states reachable by following the plan from a
// few chosen roots, every outcome of every move included.
//
// A table holds every state the solve built — on a held Quarterstaff's step 2, 507,613 of them (2026-11-24) —
// but following the plan from its start reaches about half. The rest are states the solver costed and the plan
// never walks into. Cutting them changes no number: each kept state keeps its value, its move, its odds and
// where each outcome lands (all of which are kept too, since an outcome's state is reachable by definition). So
// a route drawn, a move looked up or a cost read at any kept state is exactly the full table's.
//
// The order of the states is kept, so a scan that takes the FIRST state matching something (src/simple/carry.ts
// `indexEndings`) still finds the same one, as long as every state it could match is a root.

import type { RouteTable } from './markovRoute.ts';

/** Every state reachable from `roots` by the plan's moves, in table order. */
export function reachableFrom(t: RouteTable, roots: readonly number[]): Int32Array {
  const n = t.keys.length;
  const seen = new Uint8Array(n);
  const stack: number[] = [];
  for (const r of roots) if (r >= 0 && r < n && seen[r] === 0) { seen[r] = 1; stack.push(r); }
  while (stack.length > 0) {
    const i = stack.pop()!;
    for (let e = t.outStart[i]!; e < t.outStart[i + 1]!; e++) {
      const j = t.outTo[e]!;
      if (seen[j] === 0) { seen[j] = 1; stack.push(j); }
    }
  }
  let count = 0;
  for (let i = 0; i < n; i++) count += seen[i]!;
  const kept = new Int32Array(count);
  for (let i = 0, k = 0; i < n; i++) if (seen[i] === 1) kept[k++] = i;
  return kept;
}

type PerState = Float64Array | Int32Array | Uint8Array;

/**
 * The table cut to the states reachable from `roots` (and its own start and goal), or the table itself when
 * that is all of them. Every per-state array is cut alike, and every index into the states is renumbered.
 */
export function pruneRoutes(t: RouteTable, roots: readonly number[]): RouteTable {
  const n = t.keys.length;
  const kept = reachableFrom(t, [...roots, t.restartIdx, t.goalIdx]);
  if (kept.length === n) return t;
  const at = new Int32Array(n).fill(-1);
  kept.forEach((i, k) => { at[i] = k; });
  const cut = <A extends PerState>(a: A): A => {
    const out = new (a.constructor as new (len: number) => A)(kept.length);
    for (let k = 0; k < kept.length; k++) out[k] = a[kept[k]!]!;
    return out;
  };
  let edges = 0;
  for (const i of kept) edges += t.outStart[i + 1]! - t.outStart[i]!;
  const outStart = new Int32Array(kept.length + 1);
  const outTo = new Int32Array(edges);
  const outProb = new Float64Array(edges);
  // Hinekora's Lock's per-outcome flags (`RouteTable.lockUsed`) run along the outcomes, so they are cut with them.
  const lockUsed = t.lockUsed ? new Uint8Array(edges) : undefined;
  let e = 0;
  kept.forEach((i, k) => {
    outStart[k] = e;
    for (let j = t.outStart[i]!; j < t.outStart[i + 1]!; j++, e++) {
      outTo[e] = at[t.outTo[j]!]!;
      outProb[e] = t.outProb[j]!;
      if (lockUsed) lockUsed[e] = t.lockUsed![j]!;
    }
  });
  outStart[kept.length] = e;
  // Any other array with one entry per state is cut the same way: a field added later is never left uncut,
  // which would shift every state after the first one cut out.
  const rest: Record<string, unknown> = {};
  for (const [name, v] of Object.entries(t)) {
    if (name === 'outStart' || name === 'outTo' || name === 'outProb' || name === 'lockUsed') continue;
    if (v instanceof Float64Array || v instanceof Int32Array || v instanceof Uint8Array) {
      if (v.length !== n) throw new Error(`pruneRoutes: ${name} is not one entry per state`);
      rest[name] = cut(v);
    }
  }
  return {
    ...t,
    ...rest,
    keys: Array.from(kept, (i) => t.keys[i]!),
    outStart, outTo, outProb, ...(lockUsed ? { lockUsed } : {}),
    goalIdx: at[t.goalIdx]!,
    restartIdx: at[t.restartIdx]!,
  };
}
