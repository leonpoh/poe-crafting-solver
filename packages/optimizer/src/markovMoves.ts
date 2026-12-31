// The true-cost solve's compiled moves, column by column (markovFromItem.ts builds and reads them; see the
// MDP section of docs/engineering-notes.md).
//
// A move was an object with five typed-array views of its own, and on a big Whittling craft there are
// millions of them: each object and each view is a JS object of ~100 bytes, so the moves' own weight
// (240 bytes, measured) outgrew their outcomes (4–8 bytes each), and a held Quarterstaff with the
// Fracturing Orb and the Omen of Whittling ran a browser tab's heap to ~4 GB. Here a move is a ROW
// NUMBER: its fields sit in a few large typed arrays (chunks), its outcomes in packed pools, its action
// in a table of distinct actions. Nothing per move is a JS object (2026-11-19).
//
// Most moves are another move's twin but for where they land: a Greatsword's held step 2 has 2.5M moves of 145,000
// distinct kinds (cost, odds, action). So a move is two numbers, its HEAD (everything but its destinations, each
// distinct head stored once) and where its destinations are: 8 bytes, where a row of its own was 64 (2026-12-29).
//
// The values are read in the same order as before, so every sum is the same to the last bit.

import type { McAction } from './markovActions.ts';
import type { OddsMark } from './markovIntern.ts';
import { ODDS_MASK, ODDS_SHIFT, oddsPool } from './markovIntern.ts';
import { lockFamily } from './markovLock.ts';
import { moveMemory } from './moveMemory.ts';
import type { KernelExports } from './rustKernel.ts';

/** Moves per chunk of `rows`: move `m` is entry `m & MOVE_MASK` of chunk `m >>> MOVE_SHIFT`. */
export const MOVE_SHIFT = 15;
export const MOVE_MASK = (1 << MOVE_SHIFT) - 1;
const MOVE_CHUNK = 1 << MOVE_SHIFT;
/** A move's two numbers in `rows`, `R_STRIDE` to a move: its head, and the address of its destinations. */
export const R_HEAD = 0;
/**
 * Its destinations: from entry `a & OUT_MASK` of chunk `a >>> OUT_SHIFT` of `out`. An OFFER's outcome order (kept sorted
 * by V between calls) follows them, `I_LEN` more entries; a Lock move's own state follows them, one entry.
 */
export const R_TO = 1;
export const R_STRIDE = 2;
/** Heads per chunk of `mf`/`mi`: head `h` is row `h & HEAD_MASK` of chunk `h >>> HEAD_SHIFT`. */
export const HEAD_SHIFT = 12;
export const HEAD_MASK = (1 << HEAD_SHIFT) - 1;
const HEAD_CHUNK = 1 << HEAD_SHIFT;
// A head is 64 bytes of one buffer, seen as f64 (`mf`, `F_STRIDE` to a head) and as i32 (`mi`, `I_STRIDE` to a
// head): its three f64 fields, then its integers (entries 7 and 8 unused, always 0).
export const F_COST = 0;
/** P(the move leaves the state unchanged) — divided out rather than iterated. 0 for an offer. */
export const F_SELF = 1;
/** What throwing a whole offer back once costs (an Omen of Abyssal Echoes); Infinity for no reroll. */
export const F_REROLL = 2;
export const F_STRIDE = 8;
/** Its outcome count, self-loop excluded. */
export const I_LEN = 6;
/** Its odds (markovIntern.ts): from entry `I_PROB` of chunk `I_PROB_CHUNK` of `odds`, indexed like `to`. */
export const I_PROB = 9;
export const I_PROB_CHUNK = 10;
/** Draws shown to the player, of which they keep the best; 1 for an ordinary move, `LOCK_OFFER` for a Lock move. */
export const I_OFFER = 11;
/**
 * `I_OFFER` of a Hinekora's Lock move (markovLock.ts): one draw the player SEES before choosing whether to use the
 * orb. Its `F_COST` is the orb's, spent only when used, `F_REROLL` the Lock's, and its state's index follows its destinations.
 */
export const LOCK_OFFER = 0;
/** 1 for "bin it and buy another base", the one move phase A leaves out. */
export const I_RESTART = 12;
/** A boss draw's count of distinct candidates, `WEIGHTED_POOL` for a weighted draw (`offerTail`, markovOffer.ts); 0 otherwise. */
export const I_POOL = 13;
/** Where the self-loop sat in the move's outcome map (-1: none), so `realizedDist` rebuilds it in order. */
export const I_SELF_AT = 14;
/** Its action, in the store's table of distinct actions. */
export const I_ACTION = 15;
export const I_STRIDE = 16;
export const OUT_SHIFT = 20;
export const OUT_MASK = (1 << OUT_SHIFT) - 1;
const OUT_CHUNK = 1 << OUT_SHIFT;

/**
 * What the solve counts a state's held moves at, against `MOVE_BYTE_BUDGET` (markovFromItem.ts): a move's
 * row, 4 per destination and per offer slot, 8 per odds entry stored, `TABLE_BYTES` per distinct odds
 * table, `STATE_BYTES` per state. Measured 2026-11-19, heap plus array buffers after a forced GC once the
 * moves are built, less the same before: held Boots (50,953 states, 668,230 moves) count 77.7 MB and
 * measured ~78 MB; the held 5 of 6 T1 Wand with off-tier levels (136,608 states, 1.71M moves) counts 246 MB
 * and measured ~280 MB, the rest the state tables beside the moves. As objects with views the move alone
 * was 240. Since 2026-12-29 a move takes 8 bytes and its head is shared (above), so this counts ~1.8x what is held; the
 * count is kept as it was, so no craft is solved another way than before for being smaller.
 */
export const STATE_BYTES = 8;
/** What a move counts at: the 64 bytes its row took before heads were shared. */
export const MOVE_BYTES = 64;
/** A distinct odds table's entry in the interner: id, length, hash and two slots at half load. */
export const TABLE_BYTES = 20;

/** One move to store: its outcomes are `[from, end)` of the arrays handed to `addState`. */
export interface MoveIn {
  readonly action: McAction;
  readonly cost: number;
  readonly selfProb: number;
  readonly selfAt: number;
  readonly offer: number;
  readonly rerollCost: number;
  readonly pool: number;
  readonly from: number;
  readonly end: number;
  /** Floats past `end` the move keeps with its odds: a weighted offer's candidate mods (`atomBlock`, markovOffer.ts). */
  readonly extra: number;
  /** `JSON.stringify(action)`, where the caller has it already (the Rust build's moves). */
  readonly key?: string;
  /**
   * A move copied off another build (markovPriorMoves.ts): where that build's table of odds went in this store, by its
   * place there (`at[slot]`: the address + 1, 0 until it is first stored here). Known, the odds are not read again.
   */
  readonly odds?: { readonly at: Int32Array; readonly slot: number };
}

/** A state's moves to copy off another store (markovPriorMoves.ts `copyMoves`), for `addCopied`. */
export interface CopyIn {
  readonly from: MoveStore;
  /** Its moves there: rows `first` on, `count` of them. */
  readonly first: number;
  readonly count: number;
  /** Their destinations as this store numbers them, each move's after the last's. */
  readonly to: Int32Array;
  /**
   * What each head of `from` became here: that head's number + 1, 0 until it is first stored. A head is everything about
   * a move but where it lands, so once it is known a copied move is its destinations alone.
   */
  readonly heads: Int32Array;
  /** The number of the state in this store: a Lock move's own state. */
  readonly self: number;
  /** Move `m` of `from` whole, for a head met the first time; its outcomes at `at` of `to`, its odds at `at` of `prob()`. */
  readonly read: (m: number, at: number) => MoveIn;
  readonly prob: () => Float64Array;
}

/** Where the store's write cursors stood, to go back to. */
interface StoreMark { readonly moves: number; readonly heads: number; readonly chunk: number; readonly pos: number; readonly odds: OddsMark }

/** A chunk's address in the module and its length, in entries of its column. */
export interface Block { readonly at: number; readonly length: number }

export interface MoveStore {
  readonly rows: readonly Uint32Array[];
  /** The distinct heads, as f64 and as i32. */
  readonly mf: readonly Float64Array[];
  readonly mi: readonly Int32Array[];
  readonly out: readonly Int32Array[];
  readonly odds: readonly Float64Array[];
  /** Moves stored, rebuilt ones included. */
  readonly size: () => number;
  /** The first row of the state `addState` stored last (rows may skip to a fresh chunk first). */
  readonly firstAdded: () => number;
  /**
   * Stores one state's moves as rows `size()` on and returns what they count (`MOVE_BYTES` above). `share`
   * interns their odds; a rebuilt state's are not shared, or the interner would grow outside the budget.
   */
  readonly addState: (moves: readonly MoveIn[], to: Int32Array, prob: Float64Array, share: boolean) => number;
  /** Stores a state's moves off another store, as `addState` would those of a fresh build, and returns the same count. */
  readonly addCopied: (c: CopyIn) => number;
  readonly mark: () => StoreMark;
  /** Drops the rows and destinations stored past `m`, keeping the odds and heads (interned ones stay shared). */
  readonly dropTo: (m: StoreMark) => void;
  /** State `i`'s moves are rows `first` on, `count` of them. */
  readonly hold: (i: number, first: number, count: number) => void;
  /** State `i`'s `count` moves are not held: `firstOf` builds them again (`rebuild`) each time it is asked. */
  readonly skip: (i: number, count: number) => void;
  /** Building is over; from here a skipped state is rebuilt into the rows past this point, one at a time. */
  readonly seal: (rebuild: (i: number) => void) => void;
  /** State `i`'s first row. A skipped state's rows hold until the next skipped state is asked for. */
  readonly firstOf: (i: number) => number;
  readonly countOf: (i: number) => number;
  /**
   * For hot loops, once sealed: each state's first row (−1 for one not held: ask `firstOf`) and its move
   * count, as the arrays themselves, read with no call per state.
   */
  readonly firsts: () => Int32Array;
  readonly counts: () => Int32Array;
  readonly cost: (m: number) => number;
  readonly selfProb: (m: number) => number;
  readonly rerollCost: (m: number) => number;
  readonly len: (m: number) => number;
  readonly offer: (m: number) => number;
  /** `I_POOL`: a boss draw's candidate count, `WEIGHTED_POOL`, a Lock move's own state, or 0. */
  readonly pool: (m: number) => number;
  readonly selfAt: (m: number) => number;
  /** The address of its destinations (`R_TO`). */
  readonly toAt: (m: number) => number;
  readonly isRestart: (m: number) => boolean;
  readonly to: (m: number, j: number) => number;
  readonly prob: (m: number, j: number) => number;
  readonly action: (m: number) => McAction;
  /** `JSON.stringify` of the move's action. */
  readonly actionKey: (m: number) => string;
  /** The place, among the moves `first` on (`count` of them), of the one whose action is spelt `key` (`actionKey`); -1 for none. */
  readonly placeOf: (first: number, count: number, key: string) => number;
  /** Which orb the move spends as a Lock's preview tells them apart (`lockFamily`), as a number; -1 for none. */
  readonly family: (m: number) => number;
  /** The same by action table index (`I_ACTION`), for hot loops: the array itself, grown as actions are added. */
  readonly families: () => readonly number[];
  /** Every distinct action, by its number. */
  readonly actions: () => readonly McAction[];
  /** The Rust module the store lives in, and where its chunks are there; undefined for a store not all in one. */
  readonly kernel: KernelExports | undefined;
  readonly blocks: { readonly [column in 'rows' | 'heads' | 'out' | 'odds']: readonly Block[] };
  /** One more holder: the store stays until each has let it go. The solve that made it is the first. */
  readonly keep: () => void;
  /** A holder lets go; the last one frees it, and nothing may read it after. */
  readonly release: () => void;
}

/** 32-bit words in a head. */
const HEAD_WORDS = I_STRIDE;

/** A store, `inRust` in the Rust module's memory for its sweeps to read (rustSolve.ts), else in plain buffers. */
export function moveStore(inRust = false): MoveStore {
  const memory = moveMemory(inRust);
  const blocks = { rows: [] as Block[], heads: [] as Block[], out: [] as Block[], odds: [] as Block[] };
  let holders = 1;
  const rows: Uint32Array[] = [];
  const mf: Float64Array[] = [];
  const mi: Int32Array[] = [];
  // The first chunks are small and each twice the last, up to OUT_CHUNK, as in markovIntern.ts.
  const out: Int32Array[] = [];
  const outRoom = (c: number, n: number): void => {
    blocks.out[c] = { at: memory.block(n * 4, (buf, at) => { out[c] = new Int32Array(buf, at, n); }), length: n };
  };
  outRoom(0, 1 << 14);
  const pool = oddsPool(memory, (c, at, length) => { blocks.odds[c] = { at, length }; });
  const actions: McAction[] = [];
  const actionKeys: string[] = [];
  const actionIdx = new Map<string, number>();
  const familyOf: number[] = [];
  const familyIdx = new Map<string, number>();
  // The distinct heads: an open-addressed hash set (slot → head + 1, 0 empty), as markovIntern.ts's of the odds.
  let heads = 0;
  let headSlots = new Int32Array(1 << 12);
  let headHash = new Int32Array(1 << 11);
  /** Head `h`'s chunk, made on demand. */
  const headRoom = (h: number): void => {
    const c = h >>> HEAD_SHIFT;
    if (c < mi.length) return;
    const n = HEAD_CHUNK * F_STRIDE;
    blocks.heads[c] = { at: memory.block(n * 8, (buf, at) => { mf[c] = new Float64Array(buf, at, n); mi[c] = new Int32Array(buf, at, n * 2); }), length: n };
  };
  /** The head just written past the last one: that head, or the one stored before with the same bits. */
  const internHead = (): number => {
    const I = mi[heads >>> HEAD_SHIFT]!, b = (heads & HEAD_MASK) * I_STRIDE;
    let h = 2166136261;
    for (let j = 0; j < HEAD_WORDS; j++) h = Math.imul(h ^ I[b + j]!, 16777619);
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 13; // (a product only carries upwards; the slot is the low bits)
    const mask = headSlots.length - 1;
    let s = h & mask;
    for (; headSlots[s] !== 0; s = (s + 1) & mask) {
      const id = headSlots[s]! - 1;
      if (headHash[id] !== h) continue;
      const O = mi[id >>> HEAD_SHIFT]!, o = (id & HEAD_MASK) * I_STRIDE;
      let same = true;
      for (let j = 0; j < HEAD_WORDS; j++) if (O[o + j] !== I[b + j]) { same = false; break; }
      if (same) return id;
    }
    const id = heads++;
    headSlots[s] = id + 1;
    if (id >= headHash.length) { const t = new Int32Array(headHash.length * 2); t.set(headHash); headHash = t; }
    headHash[id] = h;
    if (heads * 2 > headSlots.length) { // keep the load under a half
      headSlots = new Int32Array(headSlots.length * 2);
      const wide = headSlots.length - 1;
      for (let k = 0; k < heads; k++) {
        let q = headHash[k]! & wide;
        while (headSlots[q] !== 0) q = (q + 1) & wide;
        headSlots[q] = k + 1;
      }
    }
    return id;
  };
  let moves = 0;
  let added = 0;
  let chunk = 0;
  let pos = 0;
  let first = new Int32Array(1 << 12);
  let count = new Int32Array(1 << 12);
  let sealed: StoreMark | undefined;
  let rebuildOf: ((i: number) => void) | undefined;
  /** Room for `n` destinations in one chunk: a move's never straddle two. */
  const place = (n: number): number => {
    if (n === 0) return 0; // (nothing to read: an address any chunk's end cannot push past the last chunk)
    const c = out[chunk]!;
    // Past OUT_CHUNK only at the start of an oversized chunk, so `pos` always packs into the address.
    if (!(pos + n <= c.length && (pos + n <= OUT_CHUNK || pos === 0))) {
      chunk++;
      pos = 0;
      if (chunk >= out.length || out[chunk]!.length < n) outRoom(chunk, Math.max(Math.min(OUT_CHUNK, 2 ** (14 + chunk)), n));
    }
    const at = chunk * OUT_CHUNK + pos;
    pos += n;
    return at;
  };
  const room = (i: number): void => {
    if (i < first.length) return;
    const n = Math.max(i + 1, first.length * 2);
    const f = new Int32Array(n); f.set(first); first = f;
    const c = new Int32Array(n); c.set(count); count = c;
  };
  const mark = (): StoreMark => ({ moves, heads, chunk, pos, odds: pool.mark() });
  const headOf = (m: number): number => rows[m >>> MOVE_SHIFT]![(m & MOVE_MASK) * R_STRIDE + R_HEAD]!;
  const toAt = (m: number): number => rows[m >>> MOVE_SHIFT]![(m & MOVE_MASK) * R_STRIDE + R_TO]!;
  const int = (m: number, field: number): number => { const h = headOf(m); return mi[h >>> HEAD_SHIFT]![(h & HEAD_MASK) * I_STRIDE + field]!; };
  const num = (m: number, field: number): number => { const h = headOf(m); return mf[h >>> HEAD_SHIFT]![(h & HEAD_MASK) * F_STRIDE + field]!; };
  const dest = (m: number, j: number): number => { const a = toAt(m); return out[a >>> OUT_SHIFT]![(a & OUT_MASK) + j]!; };
  /** Chunk `c` of the rows, made on demand. */
  const rowRoom = (c: number): void => {
    const n = MOVE_CHUNK * R_STRIDE;
    if (c >= rows.length) blocks.rows[c] = { at: memory.block(n * 4, (buf, at) => { rows[c] = new Uint32Array(buf, at, n); }), length: n };
  };
  /**
   * Where a state of `n` moves starts: its rows never straddle two chunks (the few rows skipped stay unused), so a sweep
   * finds the chunk once per state.
   */
  const startState = (n: number): void => {
    if ((moves & MOVE_MASK) + n > MOVE_CHUNK && n <= MOVE_CHUNK) moves = ((moves >>> MOVE_SHIFT) + 1) << MOVE_SHIFT;
    added = moves;
  };
  /** Stores one move as the next row; its head's number. */
  const put = (mv: MoveIn, to: Int32Array, prob: Float64Array, share: boolean): number => {
    const K = mv.end - mv.from;
    const c = moves >>> MOVE_SHIFT;
    // Everything that may ask for memory first: it can move every view (moveMemory.ts), so they are read after.
    rowRoom(c);
    headRoom(heads);
    // Each move's destinations are placed on their own, so the address of their first always fits its chunk.
    const base = place(K * (mv.offer > 1 ? 2 : 1) + (mv.offer === LOCK_OFFER ? 1 : 0));
    // A weighted offer's candidate mods follow its odds in the same table (`MoveIn.extra`).
    const span = K + mv.extra;
    const known = share && mv.odds ? mv.odds.at[mv.odds.slot]! : 0;
    const pa = K === 0 ? 0 : known > 0 ? known - 1
      : share ? pool.intern(prob, mv.from, mv.from + span) : pool.append(prob, mv.from, mv.from + span);
    if (share && mv.odds && known === 0 && K > 0) mv.odds.at[mv.odds.slot] = pa + 1;
    const I = mi[heads >>> HEAD_SHIFT]!, F = mf[heads >>> HEAD_SHIFT]!;
    const ri = (heads & HEAD_MASK) * I_STRIDE, rf = (heads & HEAD_MASK) * F_STRIDE;
    const R = rows[c]!, r = (moves & MOVE_MASK) * R_STRIDE;
    const T = out[base >>> OUT_SHIFT]!;
    let at = base & OUT_MASK;
    R[r + R_TO] = base;
    I[ri + I_LEN] = K; I[ri + 7] = 0; I[ri + 8] = 0; // (the module's memory comes as it was left)
    for (let j = mv.from; j < mv.end; j++) T[at++] = to[j]!;
    if (mv.offer > 1) for (let j = 0; j < K; j++) T[at++] = j;
    else if (mv.offer === LOCK_OFFER) T[at] = mv.pool;
    I[ri + I_PROB] = pa & ODDS_MASK;
    I[ri + I_PROB_CHUNK] = pa >>> ODDS_SHIFT;
    I[ri + I_OFFER] = mv.offer;
    I[ri + I_RESTART] = mv.action.currency === 'restart' ? 1 : 0;
    I[ri + I_POOL] = mv.offer === LOCK_OFFER ? 0 : mv.pool;
    I[ri + I_SELF_AT] = mv.selfAt;
    const key = mv.key ?? JSON.stringify(mv.action);
    let id = actionIdx.get(key);
    if (id === undefined) {
      id = actions.length; actions.push(mv.action); actionKeys.push(key); actionIdx.set(key, id);
      const fam = mv.action.currency === 'restart' ? undefined : lockFamily(mv.action);
      let f = fam === undefined ? -1 : familyIdx.get(fam);
      if (f === undefined) { f = familyIdx.size; familyIdx.set(fam!, f); }
      familyOf.push(f);
    }
    I[ri + I_ACTION] = id;
    F[rf + F_COST] = mv.cost;
    F[rf + F_SELF] = mv.selfProb;
    F[rf + F_REROLL] = mv.rerollCost;
    const head = share ? internHead() : heads++;
    R[r + R_HEAD] = head;
    moves++;
    return head;
  };
  /** What a state's moves count (`MOVE_BYTES`): `outN` destinations and offer slots, and the odds stored for them. */
  const counted = (n: number, outN: number, storedBefore: number, tablesBefore: number): number =>
    STATE_BYTES + MOVE_BYTES * n + 4 * outN + 8 * (pool.stored() - storedBefore) + TABLE_BYTES * (pool.tables() - tablesBefore);
  return {
    rows, mf, mi, out, odds: pool.chunks,
    size: () => moves,
    firstAdded: () => added,
    addState(list, to, prob, share) {
      let outN = 0;
      for (const mv of list) outN += (mv.end - mv.from) * (mv.offer > 1 ? 2 : 1);
      const storedBefore = pool.stored();
      const tablesBefore = pool.tables();
      startState(list.length);
      for (const mv of list) put(mv, to, prob, share);
      return counted(list.length, outN, storedBefore, tablesBefore);
    },
    addCopied({ from, first: f, count: n, to, heads: known, self, read, prob }) {
      const storedBefore = pool.stored();
      const tablesBefore = pool.tables();
      let outN = 0;
      let at = 0;
      startState(n);
      for (let m = f; m < f + n; m++) {
        const theirs = from.rows[m >>> MOVE_SHIFT]![(m & MOVE_MASK) * R_STRIDE + R_HEAD]!;
        let head = known[theirs]! - 1;
        let K: number;
        let offer: number;
        if (head < 0) {
          const mv = read(m, at);
          head = put(mv, to, prob(), true);
          known[theirs] = head + 1;
          K = mv.end - mv.from;
          offer = mv.offer;
        } else {
          const I = mi[head >>> HEAD_SHIFT]!, b = (head & HEAD_MASK) * I_STRIDE;
          K = I[b + I_LEN]!;
          offer = I[b + I_OFFER]!;
          // (Both may ask for memory, which can move every view: they are read after, as in `put`.)
          rowRoom(moves >>> MOVE_SHIFT);
          const base = place(K * (offer > 1 ? 2 : 1) + (offer === LOCK_OFFER ? 1 : 0));
          const R = rows[moves >>> MOVE_SHIFT]!, r = (moves & MOVE_MASK) * R_STRIDE;
          R[r + R_HEAD] = head;
          R[r + R_TO] = base;
          const T = out[base >>> OUT_SHIFT]!;
          let o = base & OUT_MASK;
          for (let j = at, end = at + K; j < end; j++) T[o++] = to[j]!;
          if (offer > 1) for (let j = 0; j < K; j++) T[o++] = j;
          else if (offer === LOCK_OFFER) T[o] = self;
          moves++;
        }
        at += K;
        outN += K * (offer > 1 ? 2 : 1);
      }
      return counted(n, outN, storedBefore, tablesBefore);
    },
    mark,
    dropTo(m) { moves = m.moves; chunk = m.chunk; pos = m.pos; },
    hold(i, f, n) { room(i); first[i] = f; count[i] = n; },
    skip(i, n) { room(i); first[i] = -1; count[i] = n; },
    seal(rebuild) { sealed = mark(); rebuildOf = rebuild; },
    firstOf(i) {
      const f = first[i]!;
      if (f >= 0) return f;
      const m = sealed!;
      moves = m.moves; heads = m.heads; chunk = m.chunk; pos = m.pos; pool.reset(m.odds);
      rebuildOf!(i);
      return added;
    },
    countOf: (i) => count[i]!,
    firsts: () => first,
    counts: () => count,
    cost: (m) => num(m, F_COST),
    selfProb: (m) => num(m, F_SELF),
    rerollCost: (m) => num(m, F_REROLL),
    len: (m) => int(m, I_LEN),
    offer: (m) => int(m, I_OFFER),
    pool: (m) => (int(m, I_OFFER) === LOCK_OFFER ? dest(m, int(m, I_LEN)) : int(m, I_POOL)),
    selfAt: (m) => int(m, I_SELF_AT),
    toAt,
    isRestart: (m) => int(m, I_RESTART) === 1,
    to: dest,
    prob: (m, j) => { const h = headOf(m), I = mi[h >>> HEAD_SHIFT]!, b = (h & HEAD_MASK) * I_STRIDE; return pool.chunks[I[b + I_PROB_CHUNK]!]![I[b + I_PROB]! + j]!; },
    action: (m) => actions[int(m, I_ACTION)]!,
    actionKey: (m) => actionKeys[int(m, I_ACTION)]!,
    placeOf(f, n, key) {
      const id = actionIdx.get(key);
      if (id !== undefined) for (let k = 0; k < n; k++) if (int(f + k, I_ACTION) === id) return k;
      return -1;
    },
    family: (m) => familyOf[int(m, I_ACTION)]!,
    families: () => familyOf,
    actions: () => actions,
    get kernel() { return memory.kernel; },
    blocks,
    keep() { holders++; },
    release() {
      if (--holders !== 0) return;
      memory.free();
      // Empty, so a read after this fails at once rather than read what the memory holds next.
      for (const c of [rows, mf, mi, out, pool.chunks as Float64Array[]]) c.length = 0;
    },
  };
}
