// What a speed-up must leave unchanged beyond the total cost (the maintainer's rule, 2026-12-03: no speed-up may
// change what any currency costs in a plan). Read off a solve's route table (markovRoute.ts):
//
//   - `planHash`: a hash of the whole table, every state's key, value, move, move cost and outcomes with their
//     odds, to the last bit. Equal hashes mean the same plan at every item it can reach, so every currency it
//     spends, how often and at what price, is the same.
//   - `spend`: the expected spend from the start on each move kind (orb, strength and omen together), read off
//     the table. Readable, and compared bit for bit too; with the start over move's share it sums to the cost.
//
// The spend is each item's expected visits from the start times its move's cost, summed by move kind; the visits
// are worked out by sweeps until no value moves (or a cap, said in `spendSettled`). Both runs read them the same
// way, so equal tables give equal numbers bit for bit; the hash is what proves the plan the same.
import { createHash } from 'node:crypto';
import type { RouteTable } from '../packages/optimizer/src/markovRoute.ts';

export interface PlanPrint {
  readonly planHash: string;
  /** Expected exalt-equivalents spent on each move kind, from the start (JSON of the move without its numbers). */
  readonly spend: Record<string, number>;
  readonly spendBits: Record<string, string>;
  /** The sweeps settled before the cap: false means `spend` is a partial sum (still the same on equal tables). */
  readonly spendSettled: boolean;
}

const MAX_SWEEPS = 5000;
const MAX_MILLIS = 60_000;

const bits = (x: number): string => { const b = Buffer.alloc(8); b.writeDoubleBE(x); return b.toString('hex'); };
const bytes = (a: ArrayLike<number> & { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }): Buffer =>
  Buffer.from(a.buffer, a.byteOffset, a.byteLength);

/** The move kind a spend is filed under: the action without the numbers it carries (its cost). */
const kindOf = (a: unknown): string => JSON.stringify(a, (k, v: unknown) => (k === 'cost' ? undefined : v));

export function planPrint(t: RouteTable, startIdx: number): PlanPrint {
  const h = createHash('sha1');
  h.update(t.keys.join('\n'));
  h.update(JSON.stringify(t.actions));
  for (const a of [t.value, t.act, t.actCost, t.outStart, t.outTo, t.outProb, t.goal, t.rerollAbove, ...(t.rerollSuffix ? [t.rerollSuffix] : [])]) h.update(bytes(a));
  h.update(`${t.goalIdx}|${t.restartIdx}|${t.canRestart}|${startIdx}`);

  const kinds = [...new Set(t.actions.map(kindOf))];
  const kindOfAct = Int32Array.from(t.actions.map((a) => kinds.indexOf(kindOf(a))));
  // Expected visits to each item from the start: x = e_start + Pᵀx, by sweeps from 0 (each a partial sum of the
  // series, so it only rises), until no value moves or the cap. Spend on a kind is Σ visits × that item's move cost.
  const N = t.keys.length;
  let x = new Float64Array(N), y = new Float64Array(N);
  const t0 = Date.now();
  let settled = false;
  for (let sweep = 0; sweep < MAX_SWEEPS && Date.now() - t0 < MAX_MILLIS; sweep++) {
    y.fill(0);
    if (startIdx >= 0) y[startIdx] = 1;
    for (let s = 0; s < N; s++) {
      const v = x[s]!;
      if (v === 0 || t.act[s]! < 0 || t.goal[s]) continue;
      for (let e = t.outStart[s]!; e < t.outStart[s + 1]!; e++) y[t.outTo[e]!] = y[t.outTo[e]!]! + v * t.outProb[e]!;
    }
    let moved = false;
    for (let s = 0; s < N && !moved; s++) if (y[s] !== x[s]) moved = true;
    [x, y] = [y, x];
    if (!moved) { settled = true; break; }
  }
  const S = new Float64Array(kinds.length);
  for (let s = 0; s < N; s++) {
    const a = t.act[s]!;
    if (a >= 0 && !t.goal[s] && x[s]! > 0) S[kindOfAct[a]!] = S[kindOfAct[a]!]! + x[s]! * t.actCost[s]!;
  }
  const spend: Record<string, number> = {}, spendBits: Record<string, string> = {};
  kinds.forEach((name, k) => { const v = S[k]!; spend[name] = v; spendBits[name] = bits(v); });
  return { planHash: h.digest('hex').slice(0, 16), spend, spendBits, spendSettled: settled };
}
