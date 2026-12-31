// Where one move of a finished plan lands, by state number, as the plan is read out (markovFromItem.ts `landingsOf`).
//
// It used to be a `Map` from the state's KEY to its odds, whose keys were then looked up again for their numbers: two
// hashes of a string per outcome of every state's move, in every solve (3.5 s of a white Sceptre's 110 s step 2,
// 2026-12-25). This keeps that map's rules on the numbers themselves: a state's place is where it was first given,
// `set` replaces its odds and `add` sums onto them, in the order called, so the same rows come out to the last bit.

export class Landings {
  /** The states landed on, and the odds of each: `n` of them. */
  to: Int32Array;
  odds: Float64Array;
  n = 0;
  /** A state's place in this move's list + `base`; below `base`, a place in an earlier move's. */
  private readonly placeOf: Float64Array;
  private base = 1;

  constructor(states: number, room = 64) {
    this.placeOf = new Float64Array(states);
    this.to = new Int32Array(room);
    this.odds = new Float64Array(room);
  }

  /** Empty, for the next move. */
  clear(): void { this.base += this.n; this.n = 0; }

  private place(i: number): number {
    const at = this.placeOf[i]! - this.base;
    if (at >= 0) return at;
    if (this.n === this.to.length) {
      const t = new Int32Array(this.n * 2); t.set(this.to); this.to = t;
      const o = new Float64Array(this.n * 2); o.set(this.odds); this.odds = o;
    }
    this.placeOf[i] = this.base + this.n;
    this.to[this.n] = i;
    this.odds[this.n] = 0;
    return this.n++;
  }

  /** State `i` at odds `p`, whatever it had. */
  set(i: number, p: number): void { const at = this.place(i); this.odds[at] = p; }
  /** `p` more onto state `i`. */
  add(i: number, p: number): void { const at = this.place(i); this.odds[at] = this.odds[at]! + p; }
}
