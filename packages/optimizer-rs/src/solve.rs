//! The true-cost solve's sweeps (packages/optimizer/src/markovFromItem.ts, `solveBuilt`) in Rust: a move's value
//! against V (`valueRow`, `offerValue`, `keepWeights` with `offerTail` from markovOffer.ts and `exactKeep` in keeps.rs, the
//! Hinekora's Lock rows of `lockValueRow`, `fallbackOf`, `lockRow`), the value-iteration sweep (`iterate`), policy
//! iteration's improvement pass and the frozen chain `evaluateClosedForm` costs.
//!
//! The moves are the TypeScript's store itself (markovMoves.ts), which lives in this module's memory (moveMemory.ts):
//! one copy, read the same way by both. The one thing the solve writes into it is an offer's outcome order (`keepWeights`
//! sorts it by V and the next call starts from it), so there is one order, whichever side sorts it.
//!
//! Every value is worked out with the same operations in the same order as the TypeScript, so every number is the
//! same to the last bit (`a ** b` is the host's, as in space.rs).

use crate::evaluate::{refill, Scratch};
use crate::keeps::{Seen, STORE};
use crate::push::Push;

pub const MOVE_SHIFT: u32 = 15;
pub const MOVE_MASK: u32 = (1 << MOVE_SHIFT) - 1;
pub const MOVE_CHUNK: usize = 1 << MOVE_SHIFT;
/// A move's two numbers in `rows` (markovMoves.ts `R_HEAD`, `R_TO`): its head, and its destinations' address.
pub const R_STRIDE: usize = 2;
pub const HEAD_SHIFT: u32 = 12;
pub const HEAD_MASK: u32 = (1 << HEAD_SHIFT) - 1;
pub const HEAD_CHUNK: usize = 1 << HEAD_SHIFT;
pub const OUT_SHIFT: u32 = 20;
pub const OUT_MASK: u32 = (1 << OUT_SHIFT) - 1;
pub const F_STRIDE: usize = 8;
pub const I_STRIDE: usize = 16;
const F_COST: usize = 0;
const F_SELF: usize = 1;
const F_REROLL: usize = 2;
const I_LEN: usize = 6;
const I_PROB: usize = 9;
const I_PROB_CHUNK: usize = 10;
const I_OFFER: usize = 11;
const I_RESTART: usize = 12;
const I_POOL: usize = 13;
const I_ACTION: usize = 15;
pub const LOCK_OFFER: i32 = 0;
/// `improve`'s `rules` bits: a Lock's frozen rule, an offer's frozen keep rule (rustSolve.ts `RULE_LOCK`, `RULE_OFFER`).
pub const RULE_LOCK: u32 = 1;
pub const RULE_OFFER: u32 = 2;
/// `improve` runs phase A's pass instead (push.rs `push_part`), the other bits and `keep_ties` unread.
pub const RULE_PUSH: u32 = 4;
const WEIGHTED_POOL: i32 = -1;

/// `Math.round` for the numbers `offerTail` rounds (never negative): to nearest, halves up.
#[inline]
fn js_round(x: f64) -> f64 {
    let f = x.floor();
    if x - f >= 0.5 { f + 1.0 } else { f }
}

/// markovOffer.ts `offerTail`.
pub fn offer_tail(tail: f64, offer: i32, pool: i32) -> f64 {
    if tail <= 0.0 {
        return 0.0;
    }
    if pool <= 0 {
        return if offer == 3 { tail * tail * tail } else { crate::pow(tail, offer as f64) };
    }
    let m = offer.min(pool);
    let c = js_round(tail * pool as f64);
    if c < m as f64 {
        return 0.0;
    }
    let mut share = 1.0;
    for j in 0..m {
        share *= (c - j as f64) / (pool as f64 - j as f64);
    }
    share
}

/// A Lock move's row frozen at V (markovFromItem.ts `lockRow`).
pub struct LockRow {
    pub to: Vec<i32>,
    pub p: Vec<f64>,
    pub self_p: f64,
    pub cost: f64,
    pub spend: f64,
}

/// One solve's moves and values. The moves are the host's, in this module's memory for as long as the solve lives.
#[derive(Default)]
pub struct Solve {
    pub n: usize,
    pub rows: Vec<&'static [u32]>,
    /// The distinct heads, each 64 bytes: f64s and i32s of the same words.
    pub heads: Vec<&'static [f64]>,
    pub out: Vec<&'static [i32]>,
    pub odds: Vec<&'static [f64]>,
    pub firsts: Vec<i32>,
    pub counts: Vec<i32>,
    pub families: Vec<i32>,
    pub goal: Vec<u8>,
    pub reach: Vec<u8>,
    pub reach_pf: Vec<u8>,
    pub finish: Vec<f64>,
    pub v: Vec<f64>,
    pub pol: Vec<i32>,
    pub deltas: Vec<f64>,
    /// `best_two`: each action's kind (markovFromItem.ts `kindOf`) as a number, and what it found.
    pub kinds: Vec<i32>,
    pub best: Vec<i32>,
    pub next: Vec<i32>,
    pub next_val: Vec<f64>,
    // The frozen chain (`evaluateClosedForm`).
    pub w_start: Vec<i32>,
    pub w_to: Vec<i32>,
    pub w_pr: Vec<f64>,
    pub self_w: Vec<f64>,
    pub spend_of: Vec<f64>,
    pub pol_cost: Vec<f64>,
    pub is_term: Vec<u8>,
    pub c_of: Vec<f64>,
    pub q_of: Vec<f64>,
    /// `evaluate`'s own arrays (evaluate.rs).
    pub eval: Scratch,
    /// Phase A's exact solve (push.rs).
    pub push: Push,
    /// Each destination chunk's address: an offer's outcome order is written through it (`keep_weights`), by
    /// several threads at once in the threaded module, each only the order of its own states' moves.
    out_ptr: Vec<usize>,
    /// The widest offer, and the calling thread's own `Ctx` (a `Box` let go in `Drop`).
    pub widest: usize,
    ctx: usize,
}

/// What one thread keeps while it values one solve's moves: the TypeScript's `keptScratch` and `lastThrow`, and where
/// the thread's store of keep weights (keeps.rs) holds each move's.
#[derive(Default)]
pub struct Ctx {
    kept: Vec<f64>,
    /// `handScratch`: twice as wide, a hand of each side (`exactKeep`).
    hand: Vec<f64>,
    pub last_throw: f64,
    keeps: Seen,
}

impl Ctx {
    pub fn new(widest: usize) -> Ctx {
        Ctx { kept: vec![0.0; widest.max(1)], hand: vec![0.0; 2 * widest.max(1)], ..Default::default() }
    }
    /// The keep weights' buffer, out while its owner reads it beside this `Ctx`: `give_kept` puts it back.
    pub fn take_kept(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.kept)
    }
    pub fn give_kept(&mut self, w: Vec<f64>) {
        self.kept = w;
    }
}

// The threaded module shares one `Solve` between threads by address: each writes only its own states' entries.
unsafe impl Sync for Solve {}
unsafe impl Send for Solve {}

impl Drop for Solve {
    fn drop(&mut self) {
        if self.ctx != 0 {
            drop(unsafe { Box::from_raw(self.ctx as *mut Ctx) });
        }
    }
}

impl Solve {
    #[inline(always)]
    fn head(&self, m: u32) -> u32 {
        self.rows[(m >> MOVE_SHIFT) as usize][(m & MOVE_MASK) as usize * R_STRIDE]
    }
    /// Where move `m`'s destinations are: their chunk, and the first one's place in it.
    #[inline(always)]
    fn at(&self, m: u32) -> (usize, usize) {
        let a = self.rows[(m >> MOVE_SHIFT) as usize][(m & MOVE_MASK) as usize * R_STRIDE + 1];
        ((a >> OUT_SHIFT) as usize, (a & OUT_MASK) as usize)
    }
    #[inline(always)]
    fn i(&self, m: u32, field: usize) -> i32 {
        let h = self.head(m);
        let chunk = &self.heads[(h >> HEAD_SHIFT) as usize];
        let at = (h & HEAD_MASK) as usize * I_STRIDE + field;
        // SAFETY: a head's integers are the same 64 bytes seen as i32 (markovMoves.ts `mi`), and `at` is inside its chunk.
        unsafe { *(chunk.as_ptr() as *const i32).add(at) }
    }
    #[inline(always)]
    fn f(&self, m: u32, field: usize) -> f64 {
        let h = self.head(m);
        self.heads[(h >> HEAD_SHIFT) as usize][(h & HEAD_MASK) as usize * F_STRIDE + field]
    }
    #[inline(always)]
    fn to(&self, m: u32, j: usize) -> i32 {
        let (c, t0) = self.at(m);
        self.out[c][t0 + j]
    }
    #[inline(always)]
    fn prob(&self, m: u32, j: usize) -> f64 {
        self.odds[self.i(m, I_PROB_CHUNK) as usize][self.i(m, I_PROB) as usize + j]
    }
    #[inline(always)]
    fn family(&self, m: u32) -> i32 {
        self.families[self.i(m, I_ACTION) as usize]
    }

    /// State `i`'s moves, by number.
    #[inline(always)]
    pub fn moves_of(&self, i: usize) -> std::ops::Range<u32> {
        let f = self.firsts[i] as u32;
        f..f + self.counts[i] as u32
    }
    #[inline(always)]
    pub fn cost(&self, m: u32) -> f64 {
        self.f(m, F_COST)
    }
    #[inline(always)]
    pub fn self_prob(&self, m: u32) -> f64 {
        self.f(m, F_SELF)
    }
    #[inline(always)]
    pub fn reroll(&self, m: u32) -> f64 {
        self.f(m, F_REROLL)
    }
    #[inline(always)]
    pub fn offer(&self, m: u32) -> i32 {
        self.i(m, I_OFFER)
    }
    #[inline(always)]
    pub fn is_restart(&self, m: u32) -> bool {
        self.i(m, I_RESTART) == 1
    }
    /// Move `m`'s destinations, and their odds.
    #[inline(always)]
    pub fn dests(&self, m: u32) -> &[i32] {
        let (c, t0) = self.at(m);
        &self.out[c][t0..t0 + self.i(m, I_LEN) as usize]
    }
    /// The state a Lock move is played at (`fallback_of`'s): after its destinations.
    #[inline(always)]
    fn lock_state(&self, m: u32) -> usize {
        self.to(m, self.i(m, I_LEN) as usize) as usize
    }
    #[inline(always)]
    pub fn odds_of(&self, m: u32) -> &[f64] {
        let p0 = self.i(m, I_PROB) as usize;
        &self.odds[self.i(m, I_PROB_CHUNK) as usize][p0..p0 + self.i(m, I_LEN) as usize]
    }

    /// Room for the widest offer (`keptScratch`).
    pub fn prepare(&mut self) {
        let mut widest = 0usize;
        for i in 0..self.n {
            let f = self.firsts[i];
            if f < 0 {
                continue;
            }
            for m in f as u32..(f + self.counts[i]) as u32 {
                widest = widest.max(self.i(m, I_LEN) as usize);
            }
        }
        self.widest = widest;
        self.ctx = Box::into_raw(Box::new(Ctx::new(widest))) as usize;
        self.out_ptr = self.out.iter().map(|c| c.as_ptr() as usize).collect();
    }

    /// The calling thread's `Ctx`, for the single-thread passes. Not part of `self`, so it can be borrowed beside it.
    #[allow(clippy::mut_from_ref)]
    pub fn main_ctx(&self) -> &'static mut Ctx {
        unsafe { &mut *(self.ctx as *mut Ctx) }
    }

    /// Destination chunk `tc`, writable: only an offer's order part is written, by the thread valuing its state.
    #[allow(clippy::mut_from_ref)]
    #[inline(always)]
    fn out_mut(&self, tc: usize) -> &mut [i32] {
        unsafe { std::slice::from_raw_parts_mut(self.out_ptr[tc] as *mut i32, self.out[tc].len()) }
    }

    /// markovFromItem.ts `keepWeights`: fills `w[..K]`, returns Σ w·V; `last_throw` as the TypeScript's `lastThrow`.
    pub fn keep_weights(&self, c: &mut Ctx, m: u32, w: &mut [f64], from_start: bool) -> f64 {
        let k = self.i(m, I_LEN) as usize;
        let (tc, t0) = self.at(m);
        let pc = self.i(m, I_PROB_CHUNK);
        let p0 = self.i(m, I_PROB);
        let offer = self.i(m, I_OFFER);
        let pool = self.i(m, I_POOL);
        let reroll = self.f(m, F_REROLL);
        let o0 = t0 + k;
        {
            let v = &self.v;
            let t = self.out_mut(tc);
            if from_start {
                for j in 0..k {
                    t[o0 + j] = j as i32;
                }
            }
            for j in 1..k {
                let cur = t[o0 + j];
                let cv = v[t[t0 + cur as usize] as usize];
                let mut q = j as isize - 1;
                while q >= 0 && v[t[t0 + t[o0 + q as usize] as usize] as usize] > cv {
                    t[o0 + q as usize + 1] = t[o0 + q as usize];
                    q -= 1;
                }
                t[o0 + (q + 1) as usize] = cur;
            }
        }
        let mut hand = std::mem::take(&mut c.hand);
        let mut sides = 1;
        let p = &self.odds[pc as usize];
        let p0 = p0 as usize;
        if pool == WEIGHTED_POOL {
            let order = &self.out_mut(tc)[o0..o0 + k];
            sides = p[p0 + k + 1] as usize;
            STORE.with(|s| s.borrow_mut().weights(&mut c.keeps, m, p, pc, p0 + k, offer, order, &mut hand));
        } else {
            let t = &*self.out_mut(tc);
            let mut tail = 0.0;
            for j in 0..k {
                tail += p[p0 + j];
            }
            let mut tail_pow = offer_tail(tail, offer, pool);
            for j in 0..k {
                let idx = t[o0 + j] as usize;
                tail -= p[p0 + idx];
                let next_pow = offer_tail(tail, offer, pool);
                hand[idx] = tail_pow - next_pow;
                tail_pow = next_pow;
            }
        }
        let t = &self.out_mut(tc)[t0..t0 + k];
        let (value, thrown) = self.settle_offer(t, sides, &hand, reroll, w);
        c.hand = hand;
        c.last_throw = thrown;
        value
    }

    /// markovOffer.ts `settleOffer`: the value, and P(the offer was thrown back).
    fn settle_offer(&self, t: &[i32], sides: usize, kept: &[f64], reroll: f64, w: &mut [f64]) -> (f64, f64) {
        let k = t.len();
        let v = |j: usize| self.v[t[j] as usize];
        let chance = 1.0 / sides as f64;
        let (mut value, mut all_thrown) = (0.0, 0.0);
        w[..k].fill(0.0);
        for s in 0..sides {
            let kept = &kept[s * k..(s + 1) * k];
            let mut fresh = 0.0;
            for j in 0..k {
                if kept[j] > 0.0 {
                    fresh += v(j) * kept[j];
                }
            }
            let mut bar = f64::INFINITY;
            let mut thrown = 0.0;
            if reroll != f64::INFINITY {
                bar = fresh / chance + reroll;
                for j in 0..k {
                    if v(j) > bar {
                        thrown += kept[j];
                    }
                }
            }
            if thrown == 0.0 {
                value += fresh;
                for j in 0..k {
                    w[j] += kept[j];
                }
                continue;
            }
            all_thrown += thrown;
            for j in 0..k {
                let x = v(j);
                let q = (if x > bar { 0.0 } else { kept[j] }) + thrown / chance * kept[j];
                w[j] += q;
                if q > 0.0 {
                    value += q * x;
                }
            }
            value += thrown * reroll;
        }
        (value, all_thrown)
    }

    /// `offerValue`.
    fn offer_value(&self, c: &mut Ctx, m: u32) -> f64 {
        let mut w = std::mem::take(&mut c.kept);
        let x = self.keep_weights(c, m, &mut w, false);
        c.kept = w;
        self.f(m, F_COST) + x
    }

    /// `valueRow`.
    pub fn value_row(&self, c: &mut Ctx, m: u32) -> f64 {
        if self.i(m, I_OFFER) > 1 {
            return self.offer_value(c, m);
        }
        let self_prob = self.f(m, F_SELF);
        if self_prob >= 1.0 - 1e-12 {
            return f64::INFINITY;
        }
        let k = self.i(m, I_LEN) as usize;
        let (tc, t0) = self.at(m);
        let t = &self.out[tc];
        let p = &self.odds[self.i(m, I_PROB_CHUNK) as usize];
        let p0 = self.i(m, I_PROB) as usize;
        let mut s = 0.0;
        for j in 0..k {
            s += p[p0 + j] * self.v[t[t0 + j] as usize];
        }
        (self.f(m, F_COST) + s) / (1.0 - self_prob)
    }

    /// `value_row` of moves `m` and `m + 1`, neither an offer nor a Lock.
    pub fn value_pair(&self, m: u32) -> (f64, f64) {
        let (ta, tb, pa, pb) = (self.dests(m), self.dests(m + 1), self.odds_of(m), self.odds_of(m + 1));
        let v = &self.v[..];
        let both = ta.len().min(tb.len());
        let (mut a, mut b) = (0.0, 0.0);
        for j in 0..both {
            a += pa[j] * v[ta[j] as usize];
            b += pb[j] * v[tb[j] as usize];
        }
        for j in both..ta.len() {
            a += pa[j] * v[ta[j] as usize];
        }
        for j in both..tb.len() {
            b += pb[j] * v[tb[j] as usize];
        }
        let end = |s: f64, m: u32| {
            let own = self.self_prob(m);
            if own >= 1.0 - 1e-12 { f64::INFINITY } else { (self.cost(m) + s) / (1.0 - own) }
        };
        (end(a, m), end(b, m + 1))
    }

    /// `fallbackRow`: move `m` at state `i` as a Lock's fallback, a result back at `i` worth V[i].
    pub fn fallback_row(&self, c: &mut Ctx, m: u32, i: usize) -> f64 {
        if self.i(m, I_OFFER) > 1 {
            return self.offer_value(c, m);
        }
        let self_prob = self.f(m, F_SELF);
        if self_prob >= 1.0 - 1e-12 {
            return f64::INFINITY;
        }
        let k = self.i(m, I_LEN) as usize;
        let (tc, t0) = self.at(m);
        let t = &self.out[tc];
        let p = &self.odds[self.i(m, I_PROB_CHUNK) as usize];
        let p0 = self.i(m, I_PROB) as usize;
        let mut s = 0.0;
        for j in 0..k {
            s += p[p0 + j] * self.v[t[t0 + j] as usize];
        }
        (self.f(m, F_COST) + s) + self_prob * self.v[i]
    }

    /// `lockValueRow`: markovLock.ts `lockValueOf` with the fallback worth `fallback`.
    pub fn lock_value_row(&self, m: u32, fallback: f64) -> f64 {
        let lock = self.f(m, F_REROLL);
        let orb = self.f(m, F_COST);
        let self_prob = self.f(m, F_SELF);
        let self_value = self.v[self.lock_state(m)];
        let k = self.i(m, I_LEN) as usize;
        let (tc, t0) = self.at(m);
        let t = &self.out[tc];
        let p = &self.odds[self.i(m, I_PROB_CHUNK) as usize];
        let p0 = self.i(m, I_PROB) as usize;
        let mut s = lock;
        if self_prob > 0.0 {
            let u = orb + self_value;
            s += self_prob * (if u <= fallback { u } else { fallback });
        }
        for j in 0..k {
            let u = orb + self.v[t[t0 + j] as usize];
            s += p[p0 + j] * (if u <= fallback { u } else { fallback });
        }
        s
    }

    /// `fallbackOf`: the best move at `i` that is no Lock, no start over and spends no orb of family `fam`.
    pub fn fallback_of(&self, c: &mut Ctx, i: usize, fam: i32) -> (f64, i64) {
        let f = self.firsts[i] as u32;
        let mut v = f64::INFINITY;
        let mut best: i64 = -1;
        for m in f..f + self.counts[i] as u32 {
            if self.i(m, I_RESTART) == 1 || self.i(m, I_OFFER) == LOCK_OFFER || (fam >= 0 && self.family(m) == fam) {
                continue;
            }
            let x = self.fallback_row(c, m, i);
            if x < v {
                v = x;
                best = m as i64;
            }
        }
        (v, best)
    }

    /// `valueOf`.
    pub fn value_of(&self, c: &mut Ctx, m: u32) -> f64 {
        if self.i(m, I_OFFER) == LOCK_OFFER {
            let (w, _) = self.fallback_of(c, self.lock_state(m), self.family(m));
            return self.lock_value_row(m, w);
        }
        self.value_row(c, m)
    }

    /// `lockRow`.
    pub fn lock_row(&self, c: &mut Ctx, i: usize, m: u32) -> LockRow {
        let (fbv, fbm) = self.fallback_of(c, i, self.family(m));
        let orb = self.f(m, F_COST);
        let mut to = Vec::new();
        let mut p = Vec::new();
        let mut decline = 0.0;
        let mut used = 0.0;
        let mut self_p = 0.0;
        let sp = self.f(m, F_SELF);
        if sp > 0.0 && orb + self.v[i] <= fbv {
            self_p = sp;
            used = sp;
        } else {
            decline = sp;
        }
        for j in 0..self.i(m, I_LEN) as usize {
            let t = self.to(m, j);
            let q = self.prob(m, j);
            if orb + self.v[t as usize] <= fbv {
                to.push(t);
                p.push(q);
                used += q;
            } else {
                decline += q;
            }
        }
        let mut spend = 0.0;
        let mut cost = self.f(m, F_REROLL) + orb * used;
        if decline > 0.0 && fbm < 0 {
            cost = f64::INFINITY;
        } else if decline > 0.0 {
            let y = fbm as u32;
            cost += decline * self.f(y, F_COST);
            let k = self.i(y, I_LEN) as usize;
            if self.i(y, I_OFFER) <= 1 {
                self_p += decline * self.f(y, F_SELF);
                for j in 0..k {
                    to.push(self.to(y, j));
                    p.push(decline * self.prob(y, j));
                }
            } else {
                let mut w = vec![0.0; k];
                self.keep_weights(c, y, &mut w, true);
                if c.last_throw > 0.0 {
                    spend = decline * c.last_throw * self.f(y, F_REROLL);
                }
                for j in 0..k {
                    let t = self.to(y, j);
                    if t as usize == i {
                        self_p += decline * w[j];
                    } else {
                        to.push(t);
                        p.push(decline * w[j]);
                    }
                }
            }
        }
        LockRow { to, p, self_p, cost, spend }
    }

    /// `bestTwo` for every state, in order: its best move against V (−1: none), the cheapest move of another kind
    /// beside it (−1: none) and that one's value.
    pub fn best_two(&mut self) {
        let c = self.main_ctx();
        self.best.clear();
        self.next.clear();
        self.next_val.clear();
        let mut vals: Vec<f64> = Vec::new();
        for i in 0..self.n {
            let f = self.firsts[i] as u32;
            vals.clear();
            let mut best: i32 = -1;
            let mut best_val = f64::INFINITY;
            for m in f..f + self.counts[i] as u32 {
                let val = self.value_of(c, m);
                vals.push(val);
                if val < best_val {
                    best_val = val;
                    best = m as i32;
                }
            }
            let mut next: i32 = -1;
            let mut next_val = f64::INFINITY;
            if best >= 0 {
                let own = self.kinds[self.i(best as u32, I_ACTION) as usize];
                for (j, &val) in vals.iter().enumerate() {
                    let m = f + j as u32;
                    if m as i32 != best && val < next_val && crate::finite(val) && self.kinds[self.i(m, I_ACTION) as usize] != own {
                        next_val = val;
                        next = m as i32;
                    }
                }
            }
            self.best.push(best);
            self.next.push(next);
            self.next_val.push(next_val);
        }
    }

    /// Up to `max` of `iterate`'s sweeps, each one's largest change in `deltas`; stops after one under `tol`.
    pub fn sweeps(&mut self, with_restart: bool, max: usize, tol: f64, has_lock: bool) -> usize {
        let c = self.main_ctx();
        self.deltas.clear();
        for _ in 0..max {
            let mut delta = 0.0;
            for i in 0..self.n {
                if self.goal[i] == 1 {
                    continue;
                }
                if (if with_restart { self.reach[i] } else { self.reach_pf[i] }) != 1 {
                    continue;
                }
                let f = self.firsts[i] as u32;
                let cnt = self.counts[i] as u32;
                let mut best = f64::INFINITY;
                if cnt > 0 {
                    let mut b1 = f64::INFINITY;
                    let mut f1: i32 = -2;
                    let mut b2 = f64::INFINITY;
                    for m in f..f + cnt {
                        if !with_restart && self.i(m, I_RESTART) == 1 {
                            continue;
                        }
                        let v;
                        if !has_lock {
                            v = self.value_row(c, m);
                        } else if self.i(m, I_OFFER) == LOCK_OFFER {
                            v = self.lock_value_row(m, if self.family(m) == f1 { b2 } else { b1 });
                        } else {
                            v = self.value_row(c, m);
                            if self.i(m, I_RESTART) != 1 {
                                let fam = self.family(m);
                                // Its worth as a fallback (`fallbackRow`): the same as `v` for an offer.
                                let w = if self.i(m, I_OFFER) > 1 { v } else { self.fallback_row(c, m, i) };
                                if w < b1 {
                                    if fam != f1 || fam < 0 {
                                        b2 = b1;
                                    }
                                    b1 = w;
                                    f1 = fam;
                                } else if w < b2 && (fam != f1 || fam < 0) {
                                    b2 = w;
                                }
                            }
                        }
                        if v < best {
                            best = v;
                        }
                    }
                }
                if !best.is_finite() {
                    continue;
                }
                let prev = self.v[i];
                self.v[i] = best;
                let d = (best - prev).abs();
                if d > delta {
                    delta = d;
                }
            }
            self.deltas.push(delta);
            if delta <= tol {
                break;
            }
        }
        self.deltas.len()
    }

    /// Policy iteration's improvement pass on `pol`; how many states changed (`iteratePolicy`). `rules`: which frozen
    /// rules count as a change where reading them afresh is worth more, `RULE_LOCK | RULE_OFFER` (`staleRule`).
    pub fn improve(&mut self, keep_ties: bool, rules: u32) -> u32 {
        let c = self.main_ctx();
        self.improve_part(c, 0, self.n, keep_ties, rules)
    }

    /// `improve` over states `lo..hi`, with thread `c`'s memo: what a helper thread runs on its share. Writes only those
    /// states' policy entries and their moves' outcome order.
    pub fn improve_part(&self, c: &mut Ctx, lo: usize, hi: usize, keep_ties: bool, rules: u32) -> u32 {
        if rules & RULE_PUSH != 0 {
            return self.push_part(c, lo, hi);
        }
        let (has_lock, stale_offers) = (rules & RULE_LOCK != 0, rules & RULE_OFFER != 0);
        let pol = self.pol.as_ptr() as *mut i32;
        let mut changed = 0u32;
        for i in lo..hi {
            if self.goal[i] == 1 || self.reach[i] != 1 {
                continue;
            }
            let f = self.firsts[i] as u32;
            let mut best = f64::INFINITY;
            let mut best_k: i32 = -1;
            let count = self.counts[i];
            let mut k = 0;
            while k < count {
                let m = f + k as u32;
                // Two plain moves at a time: each sum in its own order, the processor adding to both at once.
                if k + 1 < count && self.i(m, I_OFFER) == 1 && self.i(m + 1, I_OFFER) == 1 {
                    let (a, b) = self.value_pair(m);
                    if a < best {
                        best = a;
                        best_k = k;
                    }
                    if b < best {
                        best = b;
                        best_k = k + 1;
                    }
                    k += 2;
                    continue;
                }
                let v = self.value_of(c, m);
                if v < best {
                    best = v;
                    best_k = k;
                }
                k += 1;
            }
            let held = unsafe { *pol.add(i) };
            if keep_ties && held >= 0 && best_k != held {
                let cur = self.value_of(c, f + held as u32);
                if cur <= best + 1e-12 * best.abs() {
                    best_k = held;
                }
            }
            if best_k != held {
                unsafe { *pol.add(i) = best_k };
                changed += 1;
            } else if best_k >= 0
                && {
                    // A move whose rule the costing freezes: a Lock's, or an offer's keep rule (`staleRule`).
                    let offer = self.i(f + best_k as u32, I_OFFER);
                    (stale_offers && offer > 1) || (has_lock && offer == LOCK_OFFER)
                }
                && best < self.v[i] - 1e-12 * self.v[i].abs()
            {
                changed += 1;
            }
        }
        changed
    }

    /// `evaluateClosedForm`'s chain for `pol`, its offers' keep rules frozen at V: fills the `w_*` columns, `self_w`,
    /// `spend_of`, `pol_cost`, `is_term` and the ends' `c_of`/`q_of`, as the TypeScript's first loop does.
    pub fn chain(&mut self) {
        let c = self.main_ctx();
        let n = self.n;
        refill(&mut self.w_start, n + 1, 0);
        self.w_to.clear();
        self.w_pr.clear();
        refill(&mut self.self_w, n, 0.0);
        refill(&mut self.spend_of, n, 0.0);
        refill(&mut self.pol_cost, n, 0.0);
        refill(&mut self.is_term, n, 0);
        refill(&mut self.c_of, n, 0.0);
        refill(&mut self.q_of, n, 0.0);
        for i in 0..n {
            self.w_start[i] = self.w_to.len() as i32;
            if self.goal[i] == 1 {
                self.is_term[i] = 1;
                self.c_of[i] = self.finish[i];
                continue;
            }
            if self.reach[i] != 1 {
                self.is_term[i] = 1;
                continue;
            }
            let k = self.pol[i];
            if k < 0 {
                self.is_term[i] = 1;
                self.c_of[i] = f64::INFINITY;
                continue;
            }
            let m = (self.firsts[i] + k) as u32;
            if self.i(m, I_RESTART) == 1 {
                self.is_term[i] = 1;
                self.c_of[i] = self.f(m, F_COST);
                self.q_of[i] = 1.0;
                continue;
            }
            if self.i(m, I_OFFER) == LOCK_OFFER {
                let r = self.lock_row(c, i, m);
                self.w_to.extend_from_slice(&r.to);
                self.w_pr.extend_from_slice(&r.p);
                self.self_w[i] = r.self_p;
                self.spend_of[i] = r.spend;
                self.pol_cost[i] = r.cost;
                continue;
            }
            self.pol_cost[i] = self.f(m, F_COST);
            let kk = self.i(m, I_LEN) as usize;
            if self.i(m, I_OFFER) <= 1 {
                let ((tc, t0), pc, p0) = (self.at(m), self.i(m, I_PROB_CHUNK) as usize, self.i(m, I_PROB) as usize);
                self.w_to.extend_from_slice(&self.out[tc][t0..t0 + kk]);
                self.w_pr.extend_from_slice(&self.odds[pc][p0..p0 + kk]);
                self.self_w[i] = self.f(m, F_SELF);
            } else {
                let mut w = std::mem::take(&mut c.kept);
                self.keep_weights(c, m, &mut w, true);
                if c.last_throw > 0.0 {
                    self.spend_of[i] = c.last_throw * self.f(m, F_REROLL);
                }
                let mut s = 0.0;
                for j in 0..kk {
                    let t = self.to(m, j);
                    if t as usize == i {
                        s += w[j];
                    }
                    self.w_to.push(t);
                    self.w_pr.push(w[j]);
                }
                c.kept = w;
                self.self_w[i] = s;
            }
        }
        self.w_start[n] = self.w_to.len() as i32;
    }

    /// markovFromItem.ts `heuristicPolicy` into `pol`: a proper starting guess, levelled by a backward search from the
    /// goal (restarts left out), each state taking the move most likely to go down a level, cost breaking ties.
    pub fn heuristic(&mut self, start: usize) {
        let n = self.n;
        let mut level = vec![-1i32; n];
        let mut queue: Vec<u32> = Vec::new();
        for i in 0..n {
            if self.goal[i] == 1 {
                level[i] = 0;
                queue.push(i as u32);
            }
        }
        // Predecessors, each target's in the order the TypeScript pushes them (state, move, outcome), compressed.
        let mut into = vec![0u32; n + 1];
        for i in 0..n {
            let f = self.firsts[i] as u32;
            for m in f..f + self.counts[i] as u32 {
                if self.i(m, I_RESTART) == 1 {
                    continue;
                }
                for j in 0..self.i(m, I_LEN) as usize {
                    into[self.to(m, j) as usize + 1] += 1;
                }
            }
        }
        for i in 0..n {
            into[i + 1] += into[i];
        }
        let mut from = vec![0u32; into[n] as usize];
        let mut fill: Vec<u32> = into[..n].to_vec();
        for i in 0..n {
            let f = self.firsts[i] as u32;
            for m in f..f + self.counts[i] as u32 {
                if self.i(m, I_RESTART) == 1 {
                    continue;
                }
                for j in 0..self.i(m, I_LEN) as usize {
                    let t = self.to(m, j) as usize;
                    from[fill[t] as usize] = i as u32;
                    fill[t] += 1;
                }
            }
        }
        let mut head = 0;
        while head < queue.len() {
            let t = queue[head] as usize;
            head += 1;
            for e in into[t]..into[t + 1] {
                let p = from[e as usize] as usize;
                if level[p] == -1 {
                    level[p] = level[t] + 1;
                    queue.push(p as u32);
                }
            }
        }
        let start_level = level[start];
        for i in 0..n {
            self.pol[i] = -1;
            if self.goal[i] == 1 || self.reach[i] != 1 {
                continue;
            }
            let f = self.firsts[i] as u32;
            let mut best_k: i32 = -1;
            let mut best_p = -1.0;
            let mut best_cost = f64::INFINITY;
            let mut restart_k: i32 = -1;
            for k in 0..self.counts[i] {
                let m = f + k as u32;
                if self.i(m, I_RESTART) == 1 {
                    restart_k = k;
                    continue;
                }
                let mine = level[i];
                let mut progress = 0.0;
                for j in 0..self.i(m, I_LEN) as usize {
                    let lt = level[self.to(m, j) as usize];
                    if lt != -1 && (mine == -1 || lt < mine) {
                        progress += self.prob(m, j);
                    }
                }
                let cost = self.f(m, F_COST);
                if progress > best_p || (progress == best_p && cost < best_cost) {
                    best_p = progress;
                    best_cost = cost;
                    best_k = k;
                }
            }
            let worth = best_p > 0.0 && level[i] != -1 && start_level != -1 && level[i] <= start_level;
            self.pol[i] = if worth { best_k } else if restart_k >= 0 { restart_k } else { best_k };
        }
    }

    /// Boundaries (`parts + 1` of them, into `out`) of `parts` runs of states of about equal improvement work.
    pub fn split(&self, parts: usize, out: &mut [u32]) {
        let mut work = vec![0u64; self.n];
        let mut total = 0u64;
        for i in 0..self.n {
            if self.goal[i] == 1 || self.reach[i] != 1 {
                continue;
            }
            let f = self.firsts[i] as u32;
            let mut w = 1u64;
            for m in f..f + self.counts[i] as u32 {
                let k = self.i(m, I_LEN) as u64;
                w += 1 + if self.i(m, I_OFFER) > 1 { 16 * k } else { k };
            }
            work[i] = w;
            total += w;
        }
        out[0] = 0;
        let mut acc = 0u64;
        let mut p = 1;
        for i in 0..self.n {
            acc += work[i];
            while p < parts && acc * parts as u64 >= total * p as u64 {
                out[p] = (i + 1) as u32;
                p += 1;
            }
        }
        while p <= parts {
            out[p] = self.n as u32;
            p += 1;
        }
    }
}
