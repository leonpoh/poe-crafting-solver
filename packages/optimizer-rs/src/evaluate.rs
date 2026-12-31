//! Policy iteration's costing of a fixed plan, whole (packages/optimizer/src/markovFromItem.ts `evaluateClosedForm`,
//! where every loop is solved exactly): the frozen chain (solve.rs `chain`), the states it never ends from
//! (markovEndless.ts), the linear system and its two sides (`solveChainLoops`), and each state's value from them.
//!
//! The same operations in the same order as those four in turn, so the same bits. Kept in the module from start to end:
//! the chain was copied out to the host, filtered there and copied back in, every round of every solve.

use crate::finite;
use crate::loops::{solve_by_loops, LoopChain, LoopStats};
use crate::solve::Solve;

/// `evaluate`'s answers: V holds the plan's values; the plan has no finite value and V is as it was; the loops could
/// not be solved here (V as it was), so the host costs the plan its own way.
pub const NO_VALUE: u32 = 0;
pub const COSTED: u32 = 1;
pub const NOT_SOLVED: u32 = 2;

/// markovEndless.ts `MAX_PASSES`.
const MAX_PASSES: usize = 32;

/// The arrays a costing works in, kept from one round to the next.
#[derive(Default)]
pub struct Scratch {
    ends: Vec<u8>,
    left: Vec<u32>,
    row: Vec<i32>,
    states: Vec<u32>,
    start: Vec<i32>,
    diag: Vec<f64>,
    b: [Vec<f64>; 2],
    x: [Vec<f64>; 2],
}

/// `v` as `n` copies of `x`, its room kept.
pub fn refill<T: Clone>(v: &mut Vec<T>, n: usize, x: T) {
    v.clear();
    v.resize(n, x);
}

/// markovEndless.ts `endlessStates`, the other way round: `s.ends[i] == 1` for every state that can reach an end.
fn mark_ending(is_end: &[u8], start: &[i32], to: &[i32], pr: &[f64], s: &mut Scratch) {
    let n = is_end.len();
    let (ends, left) = (&mut s.ends, &mut s.left);
    ends.clear();
    ends.extend_from_slice(is_end);
    left.clear();
    left.extend((0..n as u32).filter(|&i| is_end[i as usize] != 1));
    let row = |i: usize| start[i] as usize..start[i + 1] as usize;
    for _ in 0..MAX_PASSES {
        let before = left.len();
        left.reverse();
        left.retain(|&i| {
            let i = i as usize;
            let out = row(i).any(|e| ends[to[e] as usize] == 1 && pr[e] > 0.0 && to[e] as usize != i);
            if out {
                ends[i] = 1;
            }
            !out
        });
        if left.is_empty() || left.len() == before {
            return;
        }
    }
    // A long way round is left: back from the ends in one go, along who leads into whom.
    let mut into = vec![0u32; n + 1];
    let leads = |i: usize, e: usize| pr[e] > 0.0 && to[e] as usize != i;
    for &i in left.iter() {
        for e in row(i as usize).filter(|&e| leads(i as usize, e)) {
            into[to[e] as usize + 1] += 1;
        }
    }
    for i in 0..n {
        into[i + 1] += into[i];
    }
    let mut from = vec![0u32; into[n] as usize];
    let mut fill = into.clone();
    for &i in left.iter() {
        for e in row(i as usize).filter(|&e| leads(i as usize, e)) {
            let t = to[e] as usize;
            from[fill[t] as usize] = i;
            fill[t] += 1;
        }
    }
    let mut stack: Vec<u32> = (0..n as u32).filter(|&i| ends[i as usize] == 1).collect();
    while let Some(t) = stack.pop() {
        for e in into[t as usize]..into[t as usize + 1] {
            let i = from[e as usize];
            if ends[i as usize] == 0 {
                ends[i as usize] = 1;
                stack.push(i);
            }
        }
    }
}

impl Solve {
    /// `evaluateClosedForm` of the policy in `pol` against `v`, written back on `COSTED`; `restart`: where a start over
    /// lands.
    pub fn evaluate(&mut self, restart: usize) -> u32 {
        self.chain();
        let mut s = std::mem::take(&mut self.eval);
        let answer = self.cost_chain(restart, &mut s);
        self.eval = s;
        answer
    }

    fn cost_chain(&mut self, restart: usize, s: &mut Scratch) -> u32 {
        let n = self.n;
        mark_ending(&self.is_term, &self.w_start, &self.w_to, &self.w_pr, s);
        for i in 0..n {
            if s.ends[i] != 1 {
                self.is_term[i] = 1;
                self.c_of[i] = f64::INFINITY;
                self.q_of[i] = 1.0;
            }
        }
        // `solveChainLoops`: one unknown per state that is no end and does more than loop back.
        refill(&mut s.row, n, -1);
        s.states.clear();
        for i in 0..n {
            if self.is_term[i] == 1 || 1.0 - self.self_w[i] <= 1e-12 {
                continue;
            }
            s.row[i] = s.states.len() as i32;
            s.states.push(i as u32);
        }
        let m = s.states.len();
        refill(&mut s.diag, m, 0.0);
        s.start.clear();
        s.start.push(0);
        for l in 0..2 {
            refill(&mut s.b[l], m, 0.0);
            refill(&mut s.x[l], m, 0.0);
        }
        // The rows between unknowns, written over the chain they are read from: never past where the reading is.
        let mut e = 0usize;
        for r in 0..m {
            let i = s.states[r] as usize;
            s.diag[r] = 1.0 - self.self_w[i];
            let mut bc = self.pol_cost[i] + self.spend_of[i];
            let mut bq = 0.0;
            for j in self.w_start[i] as usize..self.w_start[i + 1] as usize {
                let t = self.w_to[j] as usize;
                if t == i {
                    continue;
                }
                let p = self.w_pr[j];
                let at = s.row[t];
                if at >= 0 {
                    self.w_to[e] = at;
                    self.w_pr[e] = p;
                    e += 1;
                } else if self.is_term[t] == 1 {
                    bc += p * self.c_of[t];
                    bq += p * self.q_of[t];
                } else {
                    return NOT_SOLVED; // lands on a state that only loops back
                }
            }
            s.b[0][r] = bc;
            s.b[1][r] = bq;
            s.start.push(e as i32);
        }
        let chain = LoopChain { m, start: &s.start, to: &self.w_to[..e], p: &self.w_pr[..e], diag: &s.diag };
        let [x1, x2] = &mut s.x;
        if !solve_by_loops(&chain, [&s.b[0], &s.b[1]], [x1, x2], &mut LoopStats::default()) {
            return NOT_SOLVED;
        }
        for i in 0..n {
            if self.is_term[i] == 0 && s.row[i] < 0 {
                self.c_of[i] = f64::INFINITY;
                self.q_of[i] = 1.0;
            }
        }
        for (r, &i) in s.states.iter().enumerate() {
            self.c_of[i as usize] = s.x[0][r];
            self.q_of[i as usize] = s.x[1][r];
        }
        // Every cost is at least 0: a negative one is a chain solved wrong.
        if self.c_of.iter().any(|&c| c < -1e-6) {
            return NO_VALUE;
        }
        let qs = self.q_of[restart];
        if !(qs < 1.0) {
            return NO_VALUE; // never reaches the goal
        }
        let lambda = self.c_of[restart] / (1.0 - qs);
        if !finite(lambda) {
            return NO_VALUE;
        }
        for i in 0..n {
            if self.goal[i] == 1 {
                self.v[i] = self.finish[i];
            } else if self.reach[i] == 1 {
                self.v[i] = self.c_of[i] + self.q_of[i] * lambda;
            }
        }
        COSTED
    }
}
