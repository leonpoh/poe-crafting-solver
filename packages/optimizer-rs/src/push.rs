//! Phase A solved exactly by policy iteration (packages/optimizer/src/markovExactPhaseA.ts `solvePushForwardExactly`),
//! on the solve's own copy of the moves. The host runs the rounds (its clock, its progress bar): `push_start`, then
//! `push_cost` and `push_improve` in turn until neither a move nor a keep rule changes (rustSolve.ts `pushForward`).
//!
//! The same operations in the same order as the TypeScript, so the same bits. The improvement pass values each state's
//! moves against one V and touches only that state's entries, so it can be cut into runs (`push_part`, on helper threads
//! too); what the TypeScript checks for the FIRST state whose keep rule looks outdated is left marked for `push_stale`,
//! which walks the marks in state order.

use crate::evaluate::refill;
use crate::finite;
use crate::loops::{solve_by_loops, LoopChain, LoopStats};
use crate::solve::{Ctx, LockRow, Solve, LOCK_OFFER};

/// `push_cost`'s answers: the plan could not be costed; costed, its values in V; the plan handed in was not a proper one
/// and has been swapped for the layered one, to be costed next.
pub const FAILED: u32 = 0;
pub const COSTED: u32 = 1;
pub const DROPPED: u32 = 2;

/// What the rounds keep between them.
#[derive(Default)]
pub struct Push {
    row: Vec<i32>,
    states: Vec<u32>,
    /// The proper plan built layer by layer, while a plan handed in stands in its place.
    layered: Vec<i32>,
    warm: bool,
    start: Vec<i32>,
    to: Vec<i32>,
    p: Vec<f64>,
    diag: Vec<f64>,
    b: Vec<f64>,
    x: Vec<f64>,
    /// States whose offer is worth less read afresh than it was costed at, by the last improvement pass.
    marked: Vec<u8>,
}

impl Solve {
    /// Everything before the first round; `warm`: `pol` holds a plan to start from (−1: no idea). False where the method
    /// does not apply (nothing to solve, a free move, no proper plan).
    pub fn push_start(&mut self, warm: bool) -> bool {
        let n = self.n;
        let mut s = std::mem::take(&mut self.push);
        refill(&mut s.row, n, -1);
        s.states.clear();
        for i in 0..n {
            if self.goal[i] == 1 || self.reach_pf[i] != 1 {
                continue;
            }
            s.row[i] = s.states.len() as i32;
            s.states.push(i as u32);
        }
        let m = s.states.len();
        refill(&mut s.x, m, 0.0);
        refill(&mut s.marked, n, 0);
        s.warm = false;
        let ok = m > 0 && self.push_plan(&mut s, warm);
        self.push = s;
        ok
    }

    /// Whether no free move can loop for nothing: each lands only on states whose every move is paid.
    fn free_moves_pass(&self, states: &[u32]) -> bool {
        let is_free = |m: u32| !self.is_restart(m) && !(self.cost(m) > 0.0);
        let mut free = vec![0u8; self.n];
        for &i in states {
            free[i as usize] = self.moves_of(i as usize).any(is_free) as u8;
        }
        states.iter().filter(|&&i| free[i as usize] == 1).all(|&i| {
            self.moves_of(i as usize).filter(|&m| is_free(m)).all(|m| {
                (self.offer(m) > 1 || !(self.self_prob(m) > 0.0)) && self.dests(m).iter().all(|&t| free[t as usize] == 0)
            })
        })
    }

    fn push_plan(&mut self, s: &mut Push, warm: bool) -> bool {
        let n = self.n;
        if !self.free_moves_pass(&s.states) {
            return false;
        }
        // The proper starting plan, layer by layer back from the goal.
        let mut layered = vec![-1i32; n];
        let mut done: Vec<u8> = (0..n).map(|i| (self.goal[i] == 1 && self.reach_pf[i] == 1) as u8).collect();
        let mut left = s.states.clone();
        let mut layer: Vec<u32> = Vec::new();
        loop {
            layer.clear();
            left.retain(|&i| {
                let f = self.firsts[i as usize] as u32;
                for m in self.moves_of(i as usize) {
                    if self.is_restart(m) || (self.offer(m) <= 1 && self.self_prob(m) >= 1.0 - 1e-12) {
                        continue;
                    }
                    let mut touches = false;
                    let escapes = self.dests(m).iter().any(|&t| {
                        touches |= done[t as usize] == 1;
                        self.reach_pf[t as usize] != 1
                    });
                    if !escapes && touches {
                        layered[i as usize] = (m - f) as i32;
                        layer.push(i);
                        return false;
                    }
                }
                true
            });
            if layer.is_empty() {
                break;
            }
            for &i in &layer {
                done[i as usize] = 1;
            }
        }
        if !left.is_empty() {
            return false;
        }
        if warm {
            let mut pol = layered.clone();
            for &i in &s.states {
                let i = i as usize;
                let k = self.pol[i];
                if k >= 0 && k < self.counts[i] && !self.is_restart((self.firsts[i] + k) as u32) {
                    pol[i] = k;
                    s.warm = true;
                }
            }
            // Only a PROPER start (the TypeScript says why).
            if s.warm && self.finishes_under(&s.states, &pol) {
                self.pol = pol;
                s.layered = layered;
                return true;
            }
            s.warm = false;
        }
        self.pol = layered;
        true
    }

    /// Whether every state reaches a goal under `p`, walking the plan's edges back from the goals.
    fn finishes_under(&self, states: &[u32], p: &[i32]) -> bool {
        let n = self.n;
        let mut edges: Vec<(u32, u32)> = Vec::new();
        let mut into = vec![0u32; n + 1];
        for &i in states {
            let m = (self.firsts[i as usize] + p[i as usize]) as u32;
            let offer = self.offer(m) > 1;
            for (&t, &q) in self.dests(m).iter().zip(self.odds_of(m)) {
                if q > 0.0 || offer {
                    if self.reach_pf[t as usize] != 1 {
                        return false; // a dead end the plan can walk into
                    }
                    into[t as usize + 1] += 1;
                    edges.push((t as u32, i));
                }
            }
        }
        for i in 0..n {
            into[i + 1] += into[i];
        }
        let mut from = vec![0u32; edges.len()];
        let mut fill = into.clone();
        for &(t, i) in &edges {
            from[fill[t as usize] as usize] = i;
            fill[t as usize] += 1;
        }
        let mut ok: Vec<u8> = self.goal.clone();
        let mut stack: Vec<u32> = (0..n as u32).filter(|&i| ok[i as usize] == 1).collect();
        while let Some(t) = stack.pop() {
            for &i in &from[into[t as usize] as usize..into[t as usize + 1] as usize] {
                if ok[i as usize] == 0 {
                    ok[i as usize] = 1;
                    stack.push(i);
                }
            }
        }
        states.iter().all(|&i| ok[i as usize] == 1)
    }

    /// The plan in `pol` costed at V's keep rules, its values written to V (`COSTED`).
    pub fn push_cost(&mut self) -> u32 {
        let mut s = std::mem::take(&mut self.push);
        let answer = if self.push_rows(&mut s) {
            let m = s.states.len();
            let chain = LoopChain { m, start: &s.start, to: &s.to, p: &s.p, diag: &s.diag };
            solve_by_loops(&chain, [&s.b], [&mut s.x], &mut LoopStats::default())
        } else {
            false
        };
        let result = if !answer {
            if s.warm {
                self.pol.copy_from_slice(&s.layered);
                s.warm = false;
                DROPPED
            } else {
                FAILED
            }
        } else {
            s.warm = false;
            if s.x.iter().any(|&x| !(x >= 0.0) || !finite(x)) {
                FAILED // a solve gone wrong: no state costs less than nothing
            } else {
                for (&i, &x) in s.states.iter().zip(&s.x) {
                    self.v[i as usize] = x;
                }
                for i in 0..self.n {
                    if self.goal[i] == 1 {
                        self.v[i] = self.finish[i];
                    }
                }
                COSTED
            }
        };
        self.push = s;
        result
    }

    /// The plan's rows, its offers' keep rules and its Locks frozen at V; false where it can reach a dead end.
    fn push_rows(&self, s: &mut Push) -> bool {
        let c = self.main_ctx();
        let m = s.states.len();
        s.start.clear();
        s.start.push(0);
        s.to.clear();
        s.p.clear();
        refill(&mut s.diag, m, 0.0);
        refill(&mut s.b, m, 0.0);
        let move_of = |i: usize| (self.firsts[i] + self.pol[i]) as u32;
        // A Lock's row reads its state's other moves: all worked out before the rows are laid.
        let locks: Vec<LockRow> = s.states.iter().map(|&i| (i as usize, move_of(i as usize)))
            .filter(|&(_, mv)| self.offer(mv) == LOCK_OFFER)
            .map(|(i, mv)| self.lock_row(c, i, mv))
            .collect();
        let mut locks = locks.iter();
        let mut w = c.take_kept();
        let mut ok = true;
        'rows: for r in 0..m {
            let i = s.states[r] as usize;
            let mv = move_of(i);
            let offer = self.offer(mv);
            let (to, p): (&[i32], &[f64]) = if offer == LOCK_OFFER {
                let l = locks.next().unwrap();
                s.diag[r] = 1.0 - l.self_p;
                s.b[r] = l.cost + l.spend;
                (&l.to, &l.p)
            } else if offer > 1 {
                s.diag[r] = 1.0;
                s.b[r] = self.cost(mv) + self.freeze(c, mv, &mut w);
                (self.dests(mv), &w)
            } else {
                s.diag[r] = 1.0 - self.self_prob(mv);
                s.b[r] = self.cost(mv) + 0.0;
                (self.dests(mv), self.odds_of(mv))
            };
            for (&t, &q) in to.iter().zip(p) {
                let t = t as usize;
                if q == 0.0 {
                    continue;
                }
                if self.goal[t] == 1 {
                    s.b[r] += q * self.finish[t];
                } else if s.row[t] >= 0 {
                    s.to.push(s.row[t]);
                    s.p.push(q);
                } else {
                    ok = false; // the plan can reach a dead end: not proper
                    break 'rows;
                }
            }
            s.start.push(s.to.len() as i32);
        }
        c.give_kept(w);
        ok
    }

    /// An offer's keep weights at V, ties by index; the expected spend on throwing it back.
    fn freeze(&self, c: &mut Ctx, m: u32, w: &mut [f64]) -> f64 {
        self.keep_weights(c, m, w, true);
        if c.last_throw > 0.0 { c.last_throw * self.reroll(m) } else { 0.0 }
    }

    /// The improvement pass over states `lo..hi`, writing only those states' `pol` and marks; how many changed, a Lock
    /// worth more read afresh counted as one.
    pub fn push_part(&self, c: &mut Ctx, lo: usize, hi: usize) -> u32 {
        let pol = self.pol.as_ptr() as *mut i32;
        let marked = self.push.marked.as_ptr() as *mut u8;
        let mut switched = 0;
        for i in lo..hi {
            if self.goal[i] == 1 || self.reach_pf[i] != 1 {
                continue;
            }
            let f = self.firsts[i] as u32;
            // Safety: entry `i` of both is this thread's alone (`lo..hi`), and nothing else reads them during the pass.
            let held = unsafe { *pol.add(i) };
            let mut best = self.value_of(c, f + held as u32);
            let mut best_k = held;
            for k in 0..self.counts[i] {
                let m = f + k as u32;
                if k == best_k || self.is_restart(m) {
                    continue;
                }
                let v = self.value_of(c, m);
                // Only a strict gain beyond rounding, so the rounds end.
                if v < best - 1e-12 * best.abs() {
                    best = v;
                    best_k = k;
                }
            }
            let mut stale = 0;
            if best_k != held {
                unsafe { *pol.add(i) = best_k };
                switched += 1;
            } else if best < self.v[i] - 1e-12 * self.v[i].abs() {
                let offer = self.offer(f + held as u32);
                if offer == LOCK_OFFER {
                    switched += 1;
                } else if offer > 1 {
                    stale = 1;
                }
            }
            unsafe { *marked.add(i) = stale };
        }
        switched
    }

    /// Whether some state marked by the last pass would keep otherwise read afresh than the row it was costed with
    /// (`keepsOtherwise`). Stops at the first, as the TypeScript does: reading one puts its outcome order back to the start.
    pub fn push_stale(&self) -> bool {
        let c = self.main_ctx();
        let s = &self.push;
        let mut w = c.take_kept();
        let stale = s.states.iter().enumerate().any(|(r, &i)| {
            let i = i as usize;
            if s.marked[i] != 1 {
                return false;
            }
            let m = (self.firsts[i] + self.pol[i]) as u32;
            self.freeze(c, m, &mut w);
            let (mut e, end) = (s.start[r] as usize, s.start[r + 1] as usize);
            for (&t, &q) in self.dests(m).iter().zip(&w) {
                if q == 0.0 || self.goal[t as usize] == 1 {
                    continue;
                }
                if e >= end || s.to[e] != s.row[t as usize] || s.p[e] != q {
                    return true;
                }
                e += 1;
            }
            e != end
        });
        c.give_kept(w);
        stale
    }
}
