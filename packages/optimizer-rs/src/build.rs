//! A state's moves compiled for the solve (markovFromItem.ts `worthWeighing` and `compileMoves`): the moves worth
//! weighing, each outcome by its state's number in the lattice (asked of the host the first time a state is met, so
//! the lattice numbers states in the order the TypeScript build does), the self-loop hoisted out, and a weighted
//! offer's candidate mods (markovOffer.ts `atomBlock`) after its odds.

use crate::actions::{Def, Program, WEIGHTED_POOL};
use crate::desecrate::{carved_counts, Offer};
use crate::space::{Host, Space, ANY_SIDE};
use crate::state::{locked_targets, State, FRAC_MULTI_DEAD};

/// markovMoves.ts `LOCK_OFFER`.
pub const LOCK_OFFER: u32 = 0;
/// Numbers per compiled move (`MoveIn`): action, cost, selfProb, selfAt, offer, rerollCost, pool, from, end, extra.
pub const MOVE_WORDS: usize = 10;

/// One state's compiled moves, as `moves.addState` takes them.
#[derive(Default)]
pub struct Built {
    pub moves: Vec<f64>,
    pub to: Vec<i32>,
    pub prob: Vec<f64>,
}

/// `sums`: G, Q and R of one scenario (see markovOffer.ts).
fn sums(m: &[f64], f: &[f64]) -> (f64, f64, f64) {
    let a = m.len();
    let mut g = 0.0;
    let mut q = 0.0;
    let mut r = 0.0;
    for i in 0..a {
        g += m[i] * f[i];
    }
    for i in 0..a {
        let gi = m[i] * f[i];
        if !(gi > 0.0) {
            continue;
        }
        let di = 1.0 - m[i];
        for j in 0..a {
            if j == i {
                continue;
            }
            let gj = m[j] * f[j];
            let dij = di - m[j];
            if !(gj > 0.0) || !(dij > 1e-15) {
                continue;
            }
            let c = 1.0 / (di * dij);
            q += gi * gj * c;
            r += gi * gj * (gi + gj) * c;
        }
    }
    (g, q, r)
}

/// `atomBlock`: atoms (outcomes by their place in the move's outcomes, -1 for none), then each scenario with its sums.
fn atom_block(o: &Offer, place: &dyn Fn(&State) -> f64, b: &mut Vec<f64>) {
    let (atoms, scenarios) = (&o.atoms, &o.scenarios);
    b.push(atoms.len() as f64);
    b.push(if scenarios.iter().any(|s| s.side != scenarios[0].side) { 2.0 } else { 1.0 });
    for a in atoms {
        b.push(a.m);
        b.push(f64::from(a.side + if a.carved { 2 } else { 0 }));
        b.push(a.outs.len() as f64);
        for (k, f) in &a.outs {
            b.push(place(k));
            b.push(*f);
        }
    }
    b.push(scenarios.len() as f64);
    let n = atoms.len();
    let mut m = vec![0.0; n];
    let ff: Vec<f64> = atoms.iter().map(|a| a.outs.iter().fold(0.0, |x, (_, f)| x + f)).collect();
    for sc in scenarios {
        let (mut mass, mut carved, mut plain) = (0.0, 0usize, 0usize);
        for (a, x) in atoms.iter().enumerate() {
            let live = x.side == sc.side && x.m > 0.0 && !sc.drop.contains(&(a as u32));
            m[a] = if live && !x.carved { x.m } else { 0.0 };
            if live {
                if x.carved { carved += 1 } else { plain += 1 }
            }
            mass += m[a];
        }
        if mass > 0.0 {
            for v in m.iter_mut() {
                *v /= mass;
            }
        }
        let c = carved_counts(carved, plain);
        let n = carved as f64;
        let (g, q, r) = if carved == 0 { sums(&m, &ff) } else { (m.iter().zip(&ff).fold(0.0, |x, (y, f)| x + y * f), 0.0, 0.0) };
        b.push(sc.p);
        b.push(f64::from(sc.side));
        b.push(if c[1] > 0.0 { c[1] / n } else { 0.0 });
        b.push(if c[2] > 0.0 { c[2] / (n * (n - 1.0)) } else { 0.0 });
        b.push(if c[3] > 0.0 { c[3] / (n * (n - 1.0) * (n - 2.0)) } else { 0.0 });
        b.push(sc.drop.len() as f64);
        for d in &sc.drop {
            b.push(*d as f64);
        }
        b.push(g);
        b.push(q);
        b.push(r);
    }
}

/// `fracJunkSide`'s question: whether the locked mod is junk.
fn frac_junk(s: &State) -> bool {
    crate::space::frac_junk_side(s) != ANY_SIDE
}

/// `lockedDead`: a lock that can never finish.
fn locked_dead(s: &State) -> bool {
    if s.frac == 0 {
        return false;
    }
    if s.frac == FRAC_MULTI_DEAD {
        return true;
    }
    let locked = locked_targets(s.frac);
    if locked != 0 {
        return s.blocked & locked != 0;
    }
    frac_junk(s)
}

impl Space {
    /// The lattice number of the state named `id`: met before in this build, else the host's (which adds it to the
    /// lattice); -1 when it is not in the lattice.
    fn index_of(&mut self, h: &mut dyn Host, id: u32) -> i32 {
        let at = id as usize;
        if self.names.lattice[at] >= 0 {
            return self.names.lattice[at];
        }
        let j = h.index(self.id, &self.names.states[at].key());
        if j >= 0 {
            self.names.lattice[at] = j;
        }
        j
    }

    /// `compileMoves(key, worthWeighing(s, actionsOf(s)), indexOf)` into `out`. `restartable`: the solve can start
    /// over; `own`: the state's lattice number. Err: a move leads outside the lattice (the TypeScript build says where).
    pub fn build(&mut self, h: &mut dyn Host, prog: &Program, s: &State, inner: &mut [Space], restartable: bool, own: i32, out: &mut Built) -> Result<(), ()> {
        out.moves.clear();
        out.to.clear();
        out.prob.clear();
        let all = self.defs(h, prog, s, inner);
        // `worthWeighing`.
        let dead = locked_dead(s);
        let defs: Vec<Def> = if dead {
            all.into_iter().filter(|d| prog.actions[d.action as usize].restart).collect()
        } else if restartable || s.frac != 0 {
            all
        } else {
            all.into_iter().filter(|d| !prog.actions[d.action as usize].locks || !d.dist.keys.iter().any(locked_dead)).collect()
        };
        for d in &defs {
            let is_lock = d.lock.is_some();
            let offer = if is_lock { LOCK_OFFER } else { d.offer.unwrap_or(1) };
            let from = out.to.len();
            let mut self_prob = 0.0;
            let mut self_at: i64 = -1;
            for j in 0..d.dist.len() {
                let k = &d.dist.keys[j];
                let p = d.dist.p[j];
                if k == s && offer <= 1 {
                    self_prob += p;
                    self_at = (out.to.len() - from) as i64;
                    continue;
                }
                let id = if d.dist.ids.is_empty() { self.names.id(k) } else { d.dist.ids[j] };
                let idx = self.index_of(h, id);
                if idx < 0 {
                    return Err(());
                }
                out.to.push(idx);
                out.prob.push(p);
            }
            let end = out.to.len();
            let weighted = d.pool == Some(WEIGHTED_POOL) && offer > 1 && offer <= 3 && d.atoms.is_some();
            if weighted {
                let o = d.atoms.as_ref().unwrap();
                let place = |k: &State| -> f64 { d.dist.keys.iter().position(|x| x == k).map_or(-1.0, |j| j as f64) };
                let mut block = Vec::new();
                atom_block(o, &place, &mut block);
                if block.iter().any(|&v| v == -1.0) {
                    return Err(());
                }
                for v in block {
                    out.to.push(-1);
                    out.prob.push(v);
                }
            }
            let pool = if is_lock {
                own as f64
            } else if weighted || d.pool != Some(WEIGHTED_POOL) {
                d.pool.unwrap_or(0) as f64
            } else {
                0.0
            };
            let reroll = if is_lock { d.lock.unwrap() } else { d.reroll.unwrap_or(f64::INFINITY) };
            out.moves.extend_from_slice(&[
                d.action as f64,
                d.cost,
                self_prob,
                self_at as f64,
                offer as f64,
                reroll,
                pool,
                from as f64,
                end as f64,
                (out.to.len() - end) as f64,
            ]);
        }
        Ok(())
    }
}
