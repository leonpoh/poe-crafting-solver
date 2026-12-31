// A state's moves read off another build of the same craft (markovSplit.ts's step 5), rather than built again.
//
// A state's moves are a function of its key and the craft's action space alone (`createActionSpace`'s inputs):
// `moves.firstOf` already builds a state's moves again on read and gets the same ones (markovFromItem.ts,
// `rebuild`). So where another build of the same craft, with the same action space, holds a state's moves, they
// are copied here as `compileMoves` would have made them: the same rows, the same odds to the last bit, and their
// destinations looked up in the same order (each move's outcomes in turn), so the new lattice numbers its states
// exactly as a fresh build does. Only the destinations' numbers differ between two lattices, and they are looked
// up again by key; a Lock move's pool (its own state's number) is set again too.
//
// What it saves: the whole plan's solve in a split (step 5) built the unlocked part's ~377,000 states' moves again,
// once per round, after the passes had built them already: ~40 s of each ~85 s round on a 4-mod Boots' step 2 able
// to start over (2026-12-08).

import type { CopyIn, MoveIn, MoveStore } from './markovMoves.ts';
import { HEAD_MASK, HEAD_SHIFT, I_LEN, I_PROB, I_PROB_CHUNK, I_STRIDE, LOCK_OFFER, MOVE_MASK, MOVE_SHIFT, OUT_MASK, OUT_SHIFT, R_HEAD, R_STRIDE, R_TO } from './markovMoves.ts';
import { WEIGHTED_POOL } from './markovOffer.ts';
import type { StateKey } from './markovState.ts';

/** A finished build's moves, by state: what another build of the same craft may copy (`copyMoves`). */
export interface PriorMoves {
  /** The build's states, by number. */
  readonly keys: readonly StateKey[];
  /** Each state's number. */
  readonly idx: ReadonlyMap<StateKey, number>;
  readonly moves: MoveStore;
  /** 1 for a state the build left unopened (an envelope's fringe): held with no moves, which are not its own. */
  readonly unopened: Uint8Array;
  /**
   * Which of the craft's lattices the build is on (markovFromItem.ts `lattice`): where the new build is on the same one,
   * every state held here is one of it, and is not asked about again. Absent: unknown, each is asked about.
   */
  readonly lattice?: string;
}

/**
 * The prior builds one solve may copy from (`MarkovOptions.priorMoves`). The solve lets them go once its own moves
 * are built (`release`), before it solves: they are held beside its build only while it is built. Each is held once here
 * (`MoveStore.keep`, by whoever hands it over).
 */
export class PriorBuilds {
  private list: readonly PriorMoves[];
  constructor(list: readonly PriorMoves[]) { this.list = list; }
  get builds(): readonly PriorMoves[] { return this.list; }
  release(): void { const { list } = this; this.list = []; for (const p of list) p.moves.release(); }
}

/**
 * A state's moves to copy off a prior build, ready for `MoveStore.addCopied`, and what `compileMoves` notes of them:
 * only of the kinds of move (heads) not copied before, whose notes this build has already.
 */
export interface CopiedMoves extends CopyIn {
  /** How many destinations `to` holds. */
  readonly landings: number;
  /** The widest offer's outcome count (`widestOffer`), 0 without one. */
  readonly widest: number;
  /** The cheapest move's cost, restarts and free moves left out (`cheapestAction`); Infinity for none. */
  readonly cheapest: number;
}

/** How many floats a weighted offer's candidate block holds (`atomBlock`, markovOffer.ts), read from the block. */
function blockLength(prob: Float64Array, at: number): number {
  let j = at;
  const atoms = prob[j++]!;
  for (let a = 0; a < atoms; a++) { j++; const outs = prob[j++]!; j += 2 * outs; }
  const scenarios = prob[j++]!;
  for (let s = 0; s < scenarios; s++) { j++; const drops = prob[j++]!; j += drops + 3; }
  return j - at;
}

/**
 * A build's scratch for `copyMoves`: its outcome buffers, and each prior's states' numbers in this build as
 * looked up so far (`seen`: the number + 1, 0 where not yet looked up). A state's number never changes once
 * it has one (`lookup` hands back what it handed the first time), so a destination looked up once is read
 * here after, rather than looked up by key again: the same numbers, every new state numbered by the same
 * first lookup, in the same order (2026-12-11: the key lookups were two thirds of copying a 4-mod Boots'
 * whole plan). Its tables of odds likewise: each is stored once in the prior, so it is hashed and compared once here,
 * and every later move that reads it takes the place it was given (2026-12-25). And each move's head, everything but
 * where it lands: 2.5M moves of a Greatsword's step 2 have 145,000, so nearly every copied move is a head's number and
 * its destinations (2026-12-29).
 */
export interface CopyScratch {
  to: Int32Array;
  prob: Float64Array;
  seen?: Map<PriorMoves, SeenPrior>;
}

/** What one prior's parts became in this build: its states' numbers, its odds tables' places by chunk (`MoveIn.odds`), its heads' (`CopyIn.heads`). */
interface SeenPrior { readonly states: Int32Array; readonly odds: Int32Array[]; readonly heads: Int32Array }

/** Move `m` of `s` whole, as `compileMoves` would hand it to the store: its odds put in `scratch` at `at`, where its outcomes are. */
function readMove(s: MoveStore, m: number, odds: Int32Array[], at: number, self: number, scratch: CopyScratch): MoveIn {
  const h = s.rows[m >>> MOVE_SHIFT]![(m & MOVE_MASK) * R_STRIDE + R_HEAD]!;
  const I = s.mi[h >>> HEAD_SHIFT]!;
  const row = (h & HEAD_MASK) * I_STRIDE;
  const K = I[row + I_LEN]!;
  const offer = s.offer(m);
  const pool = s.pool(m);
  const oddsChunk = I[row + I_PROB_CHUNK]!;
  const slot = I[row + I_PROB]!;
  const P = s.odds[oddsChunk]!;
  const placed = (odds[oddsChunk] ??= new Int32Array(P.length));
  // Odds this build has stored already are taken from there: neither they nor their block are read again.
  const known = placed[slot]! > 0;
  const extra = !known && pool === WEIGHTED_POOL && offer > 1 ? blockLength(P, slot + K) : 0;
  if (!known) {
    if (at + K + extra > scratch.prob.length) scratch.prob = new Float64Array((at + K + extra) * 2);
    for (let j = 0; j < K + extra; j++) scratch.prob[at + j] = P[slot + j]!;
  }
  return {
    action: s.action(m), cost: s.cost(m), selfProb: s.selfProb(m), selfAt: s.selfAt(m), offer, rerollCost: s.rerollCost(m),
    pool: offer === LOCK_OFFER ? self : pool, from: at, end: at + K, extra, key: s.actionKey(m), odds: { at: placed, slot },
  };
}

/**
 * The moves of `key` as some build in `from` holds them (the first that does), with each destination numbered by
 * `lookup` (called in the order a fresh compile calls it) and a Lock move's pool set to `self`. Undefined where no
 * build holds them (not built there, or not held: past its move budget), or where a destination is not in the new
 * lattice: the caller builds them afresh then.
 */
export function copyMoves(from: readonly PriorMoves[], key: StateKey, lookup: (k: StateKey, from: PriorMoves) => number | undefined, self: number,
  scratch: CopyScratch): CopiedMoves | undefined {
  for (const p of from) {
    const i = p.idx.get(key);
    let prior = scratch.seen?.get(p);
    if (!prior) { prior = { states: new Int32Array(p.keys.length), odds: [], heads: new Int32Array(p.moves.mi.length << HEAD_SHIFT) }; (scratch.seen ??= new Map()).set(p, prior); }
    if (i === undefined || p.unopened[i] === 1) continue;
    const first = p.moves.firsts()[i];
    if (first === undefined || first < 0) continue;
    const s = p.moves;
    const seen = prior.states;
    const { heads, odds } = prior;
    const count = s.countOf(i);
    let n = 0;
    let widest = 0;
    let cheapest = Infinity;
    for (let m = first; m < first + count; m++) {
      const R = s.rows[m >>> MOVE_SHIFT]!, r = (m & MOVE_MASK) * R_STRIDE;
      const h = R[r + R_HEAD]!;
      const K = s.mi[h >>> HEAD_SHIFT]![(h & HEAD_MASK) * I_STRIDE + I_LEN]!;
      if (n + K > scratch.to.length) { const t = new Int32Array((n + K) * 2); t.set(scratch.to); scratch.to = t; }
      const into = scratch.to;
      const T = s.out[R[r + R_TO]! >>> OUT_SHIFT]!;
      const toAt = R[r + R_TO]! & OUT_MASK;
      for (let j = 0; j < K; j++) {
        const from = T[toAt + j]!;
        let to = seen[from]! - 1;
        if (to < 0) {
          const got = lookup(p.keys[from]!, p);
          if (got === undefined) return undefined;
          seen[from] = got + 1;
          to = got;
        }
        into[n + j] = to;
      }
      n += K;
      if (heads[h] !== 0) continue;
      const cost = s.cost(m);
      if (K > widest && s.offer(m) > 1) widest = K;
      if (!s.isRestart(m) && cost > 0 && cost < cheapest) cheapest = cost;
    }
    return {
      from: s, first, count, to: scratch.to, heads, self, landings: n, widest, cheapest,
      read: (m, at) => readMove(s, m, odds, at, self, scratch), prob: () => scratch.prob,
    };
  }
  return undefined;
}
