//! A state's moves (markovActions.ts `actionsOf`, its `pusher` fold and `withLock`), walked from the space's program
//! (packages/optimizer/src/rustProgram.ts `buildProgram`): every move the space could offer, in `actionsOf`'s order,
//! each with the test on the state that decides whether it is offered there. What a move costs and whether the player
//! may play it are fixed for the space and come with the program; the outcomes are worked out here (space.rs,
//! desecrate.rs, forgemark.rs), folded as the TypeScript folds them, and the Locks appended as `withLock` appends them.

use crate::desecrate::Offer;
use crate::encoder::Cur;
use crate::space::{Dist, Host, Space, ANY_SIDE};
use crate::state::{locked_targets, State, FLAG_NONE, FRAC_NONE, RARE};
use crate::fxhash::FastMap as HashMap;

pub const PATH_MARK: u32 = 0;
pub const PATH_NORMAL: u32 = 1;
pub const PATH_MAGIC: u32 = 2;
pub const PATH_RARE: u32 = 3;
pub const PATH_PEND: u32 = 4;

pub const G_NONE: u32 = 0;
pub const G_OPEN2: u32 = 1;
pub const G_WHITTLE: u32 = 2;
pub const G_ABYSS: u32 = 3;
pub const G_NO_EXTRA: u32 = 4;
pub const G_MARK_ON: u32 = 5;
/// rustProgram.ts `G_MARK_FIRST`: a Forgemark, only before any wanted mod is on the item.
pub const G_MARK_FIRST: u32 = 6;
/// rustProgram.ts `G_FULL`: a bone on a full item, or on its full side.
pub const G_FULL: u32 = 7;
/// rustProgram.ts `G_PEND`: that bone's second half.
pub const G_PEND: u32 = 8;
/// rustProgram.ts `G_UNMARKED`: a bone while the item bears no Mark it came with (position `gate_arg`).
pub const G_UNMARKED: u32 = 9;
/// rustProgram.ts `G_MARKED`: a bone replacing that Mark, played on the item without it.
pub const G_MARKED: u32 = 10;

pub const OP_RESTART: u32 = 17;
pub const OP_EMOTION: u32 = 18;
pub const OP_CATALYSTS: u32 = 19;
/// Several Forgemarks reforged at once (space_dist's op): `a` the spots (`marks_of`), `b` the floor.
pub const OP_MULTI_FORGEMARK: u32 = 20;
/// The program's entry for them, one per strength: every set of spots the state can mark (`forgemarkSpots`), each
/// played as its action in the program's `marks` table. `a` the floor, `b` the strength's number.
pub const OP_MARKS: u32 = 21;
/// A bone on a full item: a removal, `a` the side, each outcome halfway through bone number `b`.
pub const OP_OVER: u32 = 22;
/// rustProgram.ts `MAX_MARK_POSITIONS`.
pub const MAX_MARK_POSITIONS: u32 = 24;

pub const POOL_NONE: u32 = 0;
pub const POOL_WEIGHTED: u32 = 1;
pub const POOL_BOSS: u32 = 2;

/// markovOffer.ts `WEIGHTED_POOL`.
pub const WEIGHTED_POOL: i32 = -1;

/// The host's `worth` questions (`Host::worth`): the Omen of Whittling's, and Hinekora's Lock's.
pub const W_WHITTLE: u32 = 0;
pub const W_LOCK: u32 = 1;

/// One move the space may offer (rustProgram.ts `ProgramEntry`).
#[derive(Clone, Debug)]
pub struct Entry {
    pub path: u32,
    pub gate: u32,
    pub gate_arg: u32,
    pub op: u32,
    pub a: u32,
    pub b: u32,
    pub c: u32,
    pub action: u32,
    /// The action it is played as: a catalysing Exalt's, inside a catalyst's entries; else `action`.
    pub alias: u32,
    /// 0: none.
    pub offer: u32,
    /// NaN: none.
    pub reroll: f64,
    pub pool: u32,
}

#[derive(Clone, Copy, Debug)]
pub struct Act {
    pub cost: f64,
    pub available: bool,
    /// Its Lock move's action, if a Lock can go before it.
    pub lock_as: Option<u32>,
    pub restart: bool,
    /// A Fracturing Orb, Forgemark or Bloodvial: what `worthWeighing` passes over where it can land a dead lock.
    pub locks: bool,
}

/// A catalysing Exalt: the inner space (a space of its own, by number) and its Exalt entries.
#[derive(Clone, Debug)]
pub struct Catalyst {
    pub space: u32,
    pub entries: Vec<Entry>,
}

#[derive(Clone, Debug, Default)]
pub struct Program {
    pub entries: Vec<Entry>,
    pub actions: Vec<Act>,
    pub catalysts: Vec<Catalyst>,
    /// Hinekora's Lock's price, where the space offers it.
    pub lock_price: Option<f64>,
    pub restart: Dist,
    /// Several Forgemarks' actions, by (spots code, strength's number).
    pub marks: HashMap<(u32, u32), u32>,
}

/// One move as the solve reads it (`ActionDef`).
#[derive(Clone, Debug)]
pub struct Def {
    pub action: u32,
    pub cost: f64,
    pub dist: Dist,
    pub offer: Option<u32>,
    pub reroll: Option<f64>,
    pub pool: Option<i32>,
    pub atoms: Option<Offer>,
    pub lock: Option<f64>,
}

/// `pusher`: the moves of one state, each outcome distribution once at its cheapest (see markovActions.ts).
struct Pusher {
    acts: Vec<Def>,
    seen: HashMap<(bool, u32, bool, i32, usize, u32), Vec<usize>>,
    hashes: Vec<Option<String>>,
}

/// foldBucket's `oddsHash`.
fn odds_hash(p: f64) -> u32 {
    let v = if p == 0.0 { 0.0 } else if p.is_nan() { f64::NAN } else { p };
    let b = v.to_bits();
    let (lo, hi) = (b as u32, (b >> 32) as u32);
    let mut h = lo ^ hi.wrapping_mul(0x9e3779b1);
    h = (h ^ (h >> 16)).wrapping_mul(0x85ebca6b);
    h = (h ^ (h >> 13)).wrapping_mul(0xc2b2ae35);
    h ^ (h >> 16)
}

/// `sameOutcomes`.
fn same_outcomes(a: &Dist, b: &Dist) -> bool {
    if a.len() != b.len() {
        return false;
    }
    for (j, k) in a.keys.iter().enumerate() {
        let p = a.p[j];
        let q = match b.keys.iter().position(|x| x == k) {
            Some(t) => b.p[t],
            None => return false,
        };
        if q != p && !(q.is_nan() && p.is_nan()) {
            return false;
        }
    }
    true
}

/// JavaScript's `ToUint32` of a whole number (or of ±Infinity / NaN: 0).
fn js_u32(x: f64) -> u32 {
    if !x.is_finite() {
        return 0;
    }
    x.rem_euclid(4294967296.0) as u32
}

/// `n.toString(36)` for an unsigned 32-bit number.
fn base36(mut n: u32, out: &mut String) {
    if n == 0 {
        out.push('0');
        return;
    }
    let mut d = Vec::new();
    while n > 0 {
        d.push(b"0123456789abcdefghijklmnopqrstuvwxyz"[(n % 36) as usize]);
        n /= 36;
    }
    for c in d.iter().rev() {
        out.push(*c as char);
    }
}

/// `atomsHash`: two 32-bit FNV-1a hashes of an offer's mods and scenarios, spelt as the TypeScript spells them.
pub fn atoms_hash(x: &Offer) -> String {
    let mut h1: u32 = 0x811c9dc5;
    let mut h2: u32 = 0x01000193;
    let mut mix = |v: f64| {
        let a = js_u32((v * 4294967296.0).floor());
        let b = js_u32(v.floor());
        h1 = (h1 ^ a).wrapping_mul(16777619);
        h1 = (h1 ^ b).wrapping_mul(16777619);
        h2 = (h2 ^ (a ^ 0x9e3779b9)).wrapping_mul(2246822519);
        h2 = (h2 ^ b).wrapping_mul(3266489917);
    };
    let mut key = String::new();
    for (m, outs) in &x.atoms {
        mix(*m);
        mix(outs.len() as f64);
        for (k, f) in outs {
            key.clear();
            k.write_key(&mut key);
            for ch in key.bytes() {
                mix(ch as f64);
            }
            mix(*f);
        }
    }
    for (p, drop) in &x.scenarios {
        mix(*p);
        for d in drop {
            mix(*d as f64);
        }
    }
    let mut s = String::new();
    base36(h1, &mut s);
    base36(h2, &mut s);
    s
}

impl Pusher {
    fn new() -> Pusher {
        Pusher { acts: Vec::new(), seen: HashMap::default(), hashes: Vec::new() }
    }

    fn hash_at(&mut self, slot: usize) -> String {
        if let Some(Some(h)) = self.hashes.get(slot) {
            return h.clone();
        }
        let h = atoms_hash(self.acts[slot].atoms.as_ref().expect("atoms to hash"));
        if self.hashes.len() <= slot {
            self.hashes.resize(slot + 1, None);
        }
        self.hashes[slot] = Some(h.clone());
        h
    }

    /// `push`, after `want`, the outcomes and the availability: the move folds into an earlier one with its
    /// outcomes (kept at the cheaper price, in the earlier place) or joins the list.
    fn push(&mut self, def: Def, restart: bool) {
        let offer = def.offer.unwrap_or(1);
        let reroll = def.reroll.is_some();
        let pool = def.pool.unwrap_or(0);
        let mut h: u32 = 0;
        for &p in &def.dist.p {
            h = h.wrapping_add(odds_hash(p));
        }
        let bucket = (restart, offer, reroll, pool, def.dist.len(), h);
        let slots = match self.seen.get(&bucket) {
            None => {
                self.seen.insert(bucket, vec![self.acts.len()]);
                self.acts.push(def);
                return;
            }
            Some(s) => s.clone(),
        };
        let mut hash: Option<String> = None;
        let mut at = None;
        for &j in &slots {
            // `sameHead` holds within a bucket: restart, offer, reroll and pool are the bucket's.
            let d = &self.acts[j];
            if !same_outcomes(&d.dist, &def.dist) {
                continue;
            }
            if d.atoms.is_some() != def.atoms.is_some() {
                continue;
            }
            if def.atoms.is_some() {
                let mine = hash.get_or_insert_with(|| atoms_hash(def.atoms.as_ref().unwrap())).clone();
                if self.hash_at(j) != mine {
                    continue;
                }
            }
            at = Some(j);
            break;
        }
        if let Some(j) = at {
            if def.cost < self.acts[j].cost {
                self.acts[j] = def;
            }
            return;
        }
        let slot = self.acts.len();
        self.seen.get_mut(&bucket).unwrap().push(slot);
        if let Some(hh) = hash {
            if self.hashes.len() <= slot {
                self.hashes.resize(slot + 1, None);
            }
            self.hashes[slot] = Some(hh);
        }
        self.acts.push(def);
    }
}

/// The outcomes of one entry's move from `s` (space_dist's ops): the distribution, a weighted bone's offer, a boss
/// draw's pool.
pub fn outcomes(sp: &mut Space, h: &mut dyn Host, cur: Cur, s: &State, op: u32, a: u32, b: u32, c: u32) -> (Dist, Option<Offer>, u32) {
    match op {
        13 => {
            let (d, pool) = sp.desecrate_outcomes(h, cur, s, a, b);
            (d, None, pool)
        }
        14 => {
            let (d, offer) = sp.desecrate_any_outcomes(h, cur, s, a, b, c != 0);
            (d, offer, 0)
        }
        _ => (
            match op {
                0 => sp.add_outcomes(h, cur, s, a, b, c as u8),
                1 => sp.remove_outcomes(cur, s, a),
                2 => sp.light_outcomes(cur, s),
                3 => sp.chaos_outcomes(h, cur, s, a),
                4 => sp.two_adds(h, cur, s, a),
                5 => sp.alchemy_outcomes(h, cur, s),
                6 => sp.whittled_chaos_outcomes(h, cur, s, a),
                7 => sp.fracture_outcomes(s),
                8 => sp.perfect_essence_outcomes(cur, s, a, b),
                9 => sp.essence_outcomes(cur, s, a),
                10 => sp.contempt_outcomes(cur, s),
                11 => sp.pair_outcomes(cur, s, a as i32, b as i32),
                12 => sp.mark_outcomes(cur, s, a),
                OP_OVER => sp.over_outcomes(cur, s, a, b),
                15 => sp.forgemark_outcomes(h, cur, s, a, b),
                OP_MULTI_FORGEMARK => sp.multi_forgemark_outcomes(h, cur, s, a, b),
                16 => sp.bloodmark_outcomes(h, s, a, b),
                OP_EMOTION => {
                    // A liquid emotion: a Perfect Essence's outcomes, its mod marked as the crafted one (3 + i).
                    let mut d = Dist::default();
                    let pe = sp.perfect_essence_outcomes(cur, s, a, ANY_SIDE);
                    for (j, t) in pe.keys.iter().enumerate() {
                        let k = sp.encode(cur, t.present, t.blocked, t.jp, t.js, t.flagged, t.rarity, 3 + a as i32, t.lo);
                        d.add(k, pe.p[j]);
                    }
                    d
                }
                _ => panic!("no such move family {}", op),
            },
            None,
            0,
        ),
    }
}

impl Space {
    /// `openSlots`.
    fn open_slots(&self, s: &State) -> i64 {
        let (p, q) = self.open_by_side(s);
        p + q
    }

    /// The free prefix and suffix slots, never below 0.
    fn open_by_side(&self, s: &State) -> (i64, i64) {
        let cap = |rare: u32, magic: u32| -> i64 { i64::from(crate::space::per_side_cap(s.rarity, rare, magic)) };
        let p = (cap(self.spec.cap_prefix, self.spec.magic_prefix) + i64::from(s.extra == 2) - self.pref_used(s) as i64).max(0);
        let q = (cap(self.spec.cap_suffix, self.spec.magic_suffix) + i64::from(s.extra == 1) - self.suf_used(s) as i64).max(0);
        (p, q)
    }

    /// Whether `s` (`curFrac` its own) may be offered `e`, `worth` being the Whittling worth (asked once, here).
    fn gate(&self, h: &mut dyn Host, e: &Entry, s: &State, whittle_worth: &mut Option<f64>, cost: f64) -> bool {
        match e.gate {
            G_NONE => true,
            G_OPEN2 => self.open_slots(s) >= 2,
            G_WHITTLE => {
                if !(self.enc.blocked_k > 0 || s.blocked == 0) {
                    return false;
                }
                if self.enc.after_fracture && (s.frac == FRAC_NONE || s.unknown) {
                    return false;
                }
                let w = *whittle_worth.get_or_insert_with(|| h.worth(self.id, W_WHITTLE, &s.key()));
                w.is_nan() || cost < w
            }
            G_ABYSS => s.flagged == FLAG_NONE && s.extra == 0 && (s.present & self.spec.essence_mask) == 0,
            G_NO_EXTRA => s.extra == 0,
            G_FULL => {
                let (p, q) = self.open_by_side(s);
                let (side, mark) = (e.gate_arg & 3, e.gate_arg >> 2);
                s.flagged == FLAG_NONE && (side == 1 || p == 0) && (side == 0 || q == 0) && (mark == 0 || (s.present >> (mark - 1)) & 1 == 0)
            }
            G_UNMARKED => (s.present >> e.gate_arg) & 1 == 0,
            G_MARKED => (s.present >> e.gate_arg) & 1 == 1 && (locked_targets(s.frac) >> e.gate_arg) & 1 == 0,
            G_PEND => s.pend as u32 == e.gate_arg + 1,
            G_MARK_ON | G_MARK_FIRST => {
                (e.gate == G_MARK_ON || s.present == 0)
                    && s.frac == FRAC_NONE
                    && match e.gate_arg {
                        1000 => s.jp > 0,
                        1001 => s.js > 0,
                        i => (s.blocked >> i) & 1 == 1,
                    }
            }
            _ => panic!("no such gate {}", e.gate),
        }
    }

    /// An `OP_MARKS` entry: `forgemarkSpots(s, n, n - popcount(present))`, each set pushed as its action.
    fn walk_marks(&mut self, h: &mut dyn Host, prog: &Program, e: &Entry, s: &State, on: &State, push: &mut Pusher) {
        let n = self.spec.n;
        // `markedMid`'s refusals, read first: no set of marks is pushed where none could go.
        // Forgemarks only before any wanted mod is on the item (markovActions.ts, 2026-12-16).
        if s.present != 0 || s.frac != FRAC_NONE || n > MAX_MARK_POSITIONS || on.rarity != RARE || on.extra != 0 || on.flagged != FLAG_NONE || on.mark || self.spec.fractured.iter().any(|&f| f) {
            return;
        }
        let cur = Cur { frac: s.frac, unknown: s.unknown };
        let open = n - s.present.count_ones();
        let blocked: Vec<u32> = (0..n).filter(|&i| s.blocked & (1 << i) != 0).collect();
        for kp in 0..=s.jp {
            for ks in 0..=s.js {
                for set in 0u32..(1u32 << blocked.len()) {
                    let m = kp + ks + set.count_ones();
                    if m < 2 || m > open {
                        continue;
                    }
                    let mut mask = 0u32;
                    for (b, &i) in blocked.iter().enumerate() {
                        if set & (1 << b) != 0 {
                            mask |= 1 << i;
                        }
                    }
                    let code = (mask << 6) | (kp << 3) | ks;
                    let action = *prog.marks.get(&(code, e.b)).expect("every set of marks in the program");
                    let act = prog.actions[action as usize];
                    if !act.available {
                        continue;
                    }
                    // A craft that cannot start over passes over a reforge that can lock junk (`worthWeighing`): not built.
                    if prog.restart.is_empty() && self.multi_forgemark_ends_dead(h, cur, on, code, e.a) {
                        continue;
                    }
                    let dist = self.multi_forgemark_outcomes(h, cur, on, code, e.a);
                    if dist.is_empty() {
                        continue;
                    }
                    push.push(Def { action, cost: act.cost, dist, offer: None, reroll: None, pool: None, atoms: None, lock: None }, act.restart);
                }
            }
        }
    }

    /// The program's entries on `path`, pushed: `inner` holds the catalysts' spaces, by catalyst.
    fn walk(&mut self, h: &mut dyn Host, prog: &Program, entries: &[Entry], path: u32, s: &State, on: &State, push: &mut Pusher, inner: &mut [Space]) {
        let cur = Cur { frac: s.frac, unknown: s.unknown };
        let mut whittle_worth = None;
        for e in entries {
            if e.path != path {
                continue;
            }
            if e.op == OP_CATALYSTS {
                // The inner space's Exalts, folded there, each pushed here as that Exalt with the catalyst.
                let cat = &prog.catalysts[e.a as usize];
                let sp = &mut inner[e.a as usize];
                let mut fold = Pusher::new();
                sp.walk(h, prog, &cat.entries, PATH_RARE, s, on, &mut fold, &mut []);
                for mut d in fold.acts {
                    // Numbered in the inner space: a number here names another state.
                    d.dist.ids.clear();
                    let act = prog.actions[d.action as usize];
                    // The alias: the action the inner one is played as.
                    let alias = cat.entries.iter().find(|x| x.action == d.action).map(|x| x.alias).expect("an inner entry");
                    let outer = prog.actions[alias as usize];
                    let _ = act;
                    if d.dist.is_empty() || !outer.available {
                        continue;
                    }
                    push.push(Def { action: alias, cost: outer.cost, dist: d.dist, offer: None, reroll: None, pool: None, atoms: None, lock: None }, outer.restart);
                }
                continue;
            }
            if e.op == OP_MARKS {
                self.walk_marks(h, prog, e, s, on, push);
                continue;
            }
            let act = prog.actions[e.action as usize];
            if !act.available {
                continue;
            }
            if !self.gate(h, e, s, &mut whittle_worth, act.cost) {
                continue;
            }
            let bare;
            let on = if e.gate == G_MARKED {
                bare = State { present: on.present & !(1 << e.gate_arg), ..*on };
                &bare
            } else {
                on
            };
            let (dist, offer, boss_pool) = if e.op == OP_RESTART { (prog.restart.clone(), None, 0) } else { outcomes(self, h, cur, on, e.op, e.a, e.b, e.c) };
            if dist.is_empty() {
                continue;
            }
            let atoms = if e.pool == POOL_WEIGHTED && dist.len() > 1 { offer } else { None };
            let pool = match e.pool {
                POOL_NONE => None,
                POOL_WEIGHTED => atoms.as_ref().map(|_| WEIGHTED_POOL),
                _ => Some(boss_pool as i32),
            };
            let def = Def {
                action: e.action,
                cost: act.cost,
                dist,
                offer: if e.offer == 0 { None } else { Some(e.offer) },
                reroll: if e.reroll.is_nan() { None } else { Some(e.reroll) },
                pool,
                atoms,
                lock: None,
            };
            push.push(def, act.restart);
        }
    }

    /// `withLock(actionsOf(s))`: the state's moves, folded, then a Lock before each move a Lock can go before.
    pub fn defs(&mut self, h: &mut dyn Host, prog: &Program, s: &State, inner: &mut [Space]) -> Vec<Def> {
        let mut push = Pusher::new();
        if s.pend > 0 {
            let rest = State { mark: false, pend: 0, ..*s };
            self.walk(h, prog, &prog.entries, PATH_PEND, s, &rest, &mut push, inner);
            return push.acts;
        }
        if s.mark {
            let rest = State { mark: false, ..*s };
            self.walk(h, prog, &prog.entries, PATH_MARK, s, &rest, &mut push, inner);
            return push.acts;
        }
        let path = match s.rarity {
            RARE => PATH_RARE,
            crate::state::MAGIC => PATH_MAGIC,
            _ => PATH_NORMAL,
        };
        self.walk(h, prog, &prog.entries, path, s, s, &mut push, inner);
        let mut acts = push.acts;
        if let Some(price) = prog.lock_price {
            if s.rarity == RARE {
                let worth = h.worth(self.id, W_LOCK, &s.key());
                if worth.is_nan() || worth > price {
                    let n = acts.len();
                    for j in 0..n {
                        let d = &acts[j];
                        if d.offer.is_some() {
                            continue;
                        }
                        if let Some(l) = prog.actions[d.action as usize].lock_as {
                            let lock = Def { action: l, cost: d.cost, dist: d.dist.clone(), offer: None, reroll: None, pool: None, atoms: None, lock: Some(price) };
                            acts.push(lock);
                        }
                    }
                }
            }
        }
        acts
    }
}

/// The program from rustProgram.ts `programWords`.
pub fn read_program(w: &[f64], restart: Dist) -> Program {
    let mut at = 0;
    let mut next = || {
        let v = w[at];
        at += 1;
        v
    };
    let entries_of = |count: usize, next: &mut dyn FnMut() -> f64| -> Vec<Entry> {
        let mut v = Vec::with_capacity(count);
        for _ in 0..count {
            let path = next() as u32;
            let gate = next() as u32;
            let gate_arg = next() as u32;
            let op = next() as u32;
            let a = next() as u32;
            let b = next() as u32;
            let c = next() as u32;
            let action = next() as u32;
            let alias = next() as u32;
            let offer = next() as u32;
            let reroll = next();
            let pool = next() as u32;
            v.push(Entry { path, gate, gate_arg, op, a, b, c, action, alias, offer, reroll, pool });
        }
        v
    };
    let n = next() as usize;
    let entries = entries_of(n, &mut next);
    let mut catalysts = Vec::new();
    for _ in 0..next() as usize {
        let space = next() as u32;
        let m = next() as usize;
        catalysts.push(Catalyst { space, entries: entries_of(m, &mut next) });
    }
    let mut actions = Vec::new();
    for _ in 0..next() as usize {
        let cost = next();
        let available = next() != 0.0;
        let l = next();
        let restart = next() != 0.0;
        let locks = next() != 0.0;
        actions.push(Act { cost, available, lock_as: if l < 0.0 { None } else { Some(l as u32) }, restart, locks });
    }
    let mut marks = HashMap::default();
    for _ in 0..next() as usize {
        let code = next() as u32;
        let strength = next() as u32;
        let action = next() as u32;
        marks.insert((code, strength), action);
    }
    let lp = next();
    Program { entries, actions, catalysts, lock_price: if lp.is_nan() { None } else { Some(lp) }, restart, marks }
}

/// A state's moves as rustProgram.ts `describeDefs` spells them.
pub fn describe(defs: &[Def], out: &mut String) {
    use std::fmt::Write;
    for d in defs {
        let _ = write!(out, "{} c={:016x}", d.action, d.cost.to_bits());
        if let Some(o) = d.offer {
            let _ = write!(out, " offer={}", o);
        }
        if let Some(p) = d.pool {
            let _ = write!(out, " pool={}", p);
        }
        if let Some(r) = d.reroll {
            let _ = write!(out, " reroll={:016x}", r.to_bits());
        }
        if let Some(l) = d.lock {
            let _ = write!(out, " lock={:016x}", l.to_bits());
        }
        out.push_str(" dist=");
        for j in 0..d.dist.len() {
            if j > 0 {
                out.push(',');
            }
            d.dist.keys[j].write_key(out);
            let _ = write!(out, "@{:016x}", d.dist.p[j].to_bits());
        }
        if let Some(o) = &d.atoms {
            out.push_str(" atoms=");
            for (j, (m, outs)) in o.atoms.iter().enumerate() {
                if j > 0 {
                    out.push(';');
                }
                let _ = write!(out, "{:016x}[", m.to_bits());
                for (t, (k, p)) in outs.iter().enumerate() {
                    if t > 0 {
                        out.push(',');
                    }
                    k.write_key(out);
                    let _ = write!(out, "@{:016x}", p.to_bits());
                }
                out.push(']');
            }
            out.push_str(" scen=");
            for (j, (p, drop)) in o.scenarios.iter().enumerate() {
                if j > 0 {
                    out.push(';');
                }
                let _ = write!(out, "{:016x}/", p.to_bits());
                for (t, x) in drop.iter().enumerate() {
                    if t > 0 {
                        out.push('.');
                    }
                    let _ = write!(out, "{}", x);
                }
            }
        }
        out.push('\n');
    }
}
