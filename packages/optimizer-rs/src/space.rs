//! The action space (packages/optimizer/src/markovActions.ts `createActionSpace`): every move a state can play and
//! where each lands, ported move family by move family.
//!
//! What is the state's combinatorics (which slot is open, which position a roll fills or blocks, where junk lands,
//! how a successor is spelt) is worked out here. What is the game's data (a position's tier weights, a pool's
//! weight with some families taken, the level shares of junk) is asked of the TypeScript that computes it today,
//! through the host, once per question: the very function the TypeScript move building calls, so the same number.
//! Every sum here is the TypeScript's, in its order, so every probability is the same to the last bit.

use crate::fxhash::FastMap as HashMap;

use std::sync::atomic::Ordering;

use crate::adds::{Names, Rolls, ROLLS_ROOM};
use crate::encoder::{Cur, Encoder};
use crate::state::*;

pub const PREFIX: u32 = 0;
pub const SUFFIX: u32 = 1;
/// No side omen.
pub const ANY_SIDE: u32 = 2;
/// `OFFER_SCENARIOS` (markovOffer.ts).
pub const OFFER_SCENARIOS: f64 = 32.0;
/// `HELD_FEW` (markovOffer.ts).
pub const HELD_FEW: usize = 4;

// The host's functions (rustKernel.ts `spaceHost`), by number.
/// `succWeight(list[i], floor)`.
pub const F_SUCC: u32 = 0;
/// `anyWeight(list[i], floor)`.
pub const F_ANY: u32 = 1;
/// `siblingWeight(i, floor, withDesecrated = c & 1, withAltered = c & 2)`.
pub const F_SIB: u32 = 2;
/// `poolMemo.poolWeight(pool, floor, mask, 0)`, `a` = side + 2 × pool (0 normal, 1 desecrated, 2 otherworldly).
pub const F_POOL: u32 = 3;
/// `junkFamilyWeight(side = a & 1, floor = b, held = c & 7, mask = c >> 3, how = a >> 1)`.
pub const F_JUNK_FAMILY: u32 = 4;
// `how`, as markovActions.ts numbers it.
pub const BONE_POOL: u32 = 1;
pub const ALTERED_POOL: u32 = 2;
pub const OTHER_OPEN: u32 = 4;
pub const BONE_JUNK: u32 = 8;
/// `modTierWeight(mods[a], floor = b, level, minIndex = c)`, over the host's table of mods.
pub const F_MOD_WEIGHT: u32 = 5;
/// `lowShares(side, floor)`: K numbers (none with no Whittling axis).
pub const S_LOW: u32 = 10;
/// `offShares(i, floor, members = c & 1, withDesecrated = c & 2, withAltered = c & 4)`: K numbers, none when blocked
/// positions carry no bucket.
pub const S_OFF: u32 = 11;
/// `boneShares(side = a & 1, floor = b, only = mods[c] (u32::MAX: none), altered = a & 2)`.
pub const S_BONE: u32 = 12;
/// `modOffShares(mods[a], 0, to = b, floor = c)`.
pub const S_MOD_OFF: u32 = 13;
/// The Bloodvial of faction `a`'s draw from an item whose positions `b` are taken (forgemark.rs).
pub const S_BLOOD: u32 = 14;
/// The most numbers a host's shares can be.
pub const SHARES_ROOM: usize = 128;

/// What the host answers with.
pub trait Host {
    fn num(&mut self, space: u32, f: u32, a: u32, b: u32, c: u32) -> f64;
    /// Writes up to `out.len()` numbers and returns how many.
    fn shares(&mut self, space: u32, f: u32, a: u32, b: u32, c: u32, out: &mut [f64]) -> usize;
    /// What a state is worth to a move's gate (actions.rs `W_*`), the state by its key; NaN for no answer.
    fn worth(&mut self, space: u32, kind: u32, key: &str) -> f64;
    /// A state's number in the lattice being built (markovFromItem.ts `indexOf`), by its key; -1 outside it.
    fn index(&mut self, space: u32, key: &str) -> i32;
}

/// `Math.max(a, b)`: NaN if either is, and +0 above -0.
#[inline]
pub fn js_max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a == b {
        if a == 0.0 && (a.is_sign_negative() != b.is_sign_negative()) { 0.0 } else { a }
    } else if a > b {
        a
    } else {
        b
    }
}

/// `Math.min(a, b)`: NaN if either is, and -0 below +0.
#[inline]
pub fn js_min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a == b {
        if a == 0.0 && (a.is_sign_negative() != b.is_sign_negative()) { -0.0 } else { a }
    } else if a < b {
        a
    } else {
        b
    }
}

/// `Dist`: successors in the order they were first named (a `Map`'s), a repeat summed into its first place (`addTo`).
///
/// A long one also keeps where each key sits (`at`), so a repeat is found without reading every key before it: the
/// same places and the same sums in the same order, only found faster (several Forgemarks' rolls run to 10,000 keys,
/// 2026-12-16). Built the first time the list passes `INDEX_FROM` keys, from the keys already there.
#[derive(Default, Clone, Debug)]
pub struct Dist {
    pub keys: Vec<State>,
    pub p: Vec<f64>,
    /// Each key's number in its space (`Names`), where it was summed by number (adds.rs); else empty.
    pub ids: Vec<u32>,
    at: Option<HashMap<State, u32>>,
}

/// Past this many keys a `Dist` finds a repeat by its index (`at`), not by reading the list.
const INDEX_FROM: usize = 32;

impl Dist {
    #[inline]
    pub fn add(&mut self, k: State, p: f64) {
        self.ids.clear();
        if self.at.is_none() && self.keys.len() < INDEX_FROM {
            match self.keys.iter().position(|x| *x == k) {
                Some(j) => self.p[j] += p,
                None => {
                    self.keys.push(k);
                    self.p.push(0.0 + p);
                }
            }
            return;
        }
        let keys = &self.keys;
        let at = self.at.get_or_insert_with(|| {
            let mut m = HashMap::default();
            for (j, x) in keys.iter().enumerate() {
                m.entry(*x).or_insert(j as u32);
            }
            m
        });
        match at.get(&k) {
            Some(&j) => self.p[j as usize] += p,
            None => {
                at.insert(k, self.keys.len() as u32);
                self.keys.push(k);
                self.p.push(0.0 + p);
            }
        }
    }
    pub fn len(&self) -> usize {
        self.keys.len()
    }
    pub fn is_empty(&self) -> bool {
        self.keys.is_empty()
    }
}

/// One solve's fixed facts (`ActionSpaceParams` as the moves read them).
pub struct Spec {
    pub n: u32,
    /// Each position's side, PREFIX or SUFFIX.
    pub side: Vec<u32>,
    /// `rollable(list[i])`: its representative is a normal-pool mod.
    pub rollable: Vec<bool>,
    /// The positions sharing a family with position i: `excluded(representative(list[i]), occupied(mask))` is
    /// `conflict[i] & mask != 0`.
    pub conflict: Vec<u32>,
    /// `list[i].fractured`: the item came with that position's mod fractured.
    pub fractured: Vec<bool>,
    /// The base's Rare caps (`limits`).
    pub cap_prefix: u32,
    pub cap_suffix: u32,
    /// What each side holds while the item is Magic (`magicLimits`).
    pub magic_prefix: u32,
    pub magic_suffix: u32,
    /// `params.junkFamilies`.
    pub junk_families: bool,
    /// The Whittling lines' count (`K`), 0 with no Whittling axis.
    pub k: u32,
    /// The Whittling level lines, ascending (`lines`).
    pub line_levels: Vec<f64>,
    /// Each position's accepted level (`whittle.levels[i]`, infinite where none).
    pub levels: Vec<f64>,
    /// `ALCHEMY_MOD_COUNT`.
    pub alchemy_mods: u32,
    /// Per position, its members' desecrated-pool kind: 0 none, 1 all of them, 2 some (`fractureOutcomes`).
    pub desecrated: Vec<u8>,
    /// Per position, whether its Perfect Essence's one tier rolls at the item's level.
    pub perfect_ok: Vec<bool>,
    /// Per position, whether its regular Essence's chosen level (`essenceTargets`) rolls at the item's level.
    pub essence_ok: Vec<bool>,
    /// Per position, the other attributes its essence can give (`essenceLands`), as a mask.
    pub essence_rivals: Vec<u32>,
    /// The positions an essence places (`essencePositions`), as a mask.
    pub essence_mask: u32,
    /// `params.craftedCap`, or u32::MAX for none.
    pub crafted_cap: u32,
    /// `params.fracture`.
    pub fracture: bool,
}

pub struct Space {
    pub id: u32,
    pub spec: Spec,
    pub enc: Encoder,
    /// The desecration tables (desecrate.rs), when the space can desecrate.
    pub bones: Option<crate::desecrate::Bones>,
    /// `heldMemo` (markovActions.ts): the sets a side's held junk can be, by all they depend on.
    pub held_sets: HashMap<(u32, u32, u32, u32), std::rc::Rc<Vec<(f64, Vec<u32>)>>>,
    /// The moves it offers (actions.rs), once the host has laid them out.
    pub program: Option<crate::actions::Program>,
    /// The states it has named (adds.rs), each with the lattice number this build has met it at (build.rs).
    pub names: Names,
    /// The rolls kept for `then_add` (adds.rs), and how many outcomes they may hold.
    pub(crate) rolls: Rolls,
    pub(crate) rolls_room: usize,
    prefix_mask: u32,
    suffix_mask: u32,
    nums: HashMap<(u32, u32, u32, u32), f64>,
    shares: HashMap<(u32, u32, u32, u32), Vec<f64>>,
}

/// `perSideCap`.
#[inline]
pub(crate) fn per_side_cap(rarity: u8, rare_cap: u32, magic_cap: u32) -> u32 {
    match rarity {
        RARE => rare_cap,
        MAGIC => magic_cap,
        _ => 0,
    }
}

/// `fracJunkSide`: the side whose junk holds the locked mod, if any.
#[inline]
pub(crate) fn frac_junk_side(s: &State) -> u32 {
    match s.frac {
        FRAC_JUNK_PREFIX => PREFIX,
        FRAC_JUNK_SUFFIX => SUFFIX,
        FRAC_FLAGGED_JUNK => match s.flagged {
            FLAG_JUNK_PREFIX => PREFIX,
            FLAG_JUNK_SUFFIX => SUFFIX,
            _ => ANY_SIDE,
        },
        _ => ANY_SIDE,
    }
}

/// `flaggedTarget`.
#[inline]
pub(crate) fn flagged_target(f: u32) -> i32 {
    if f >= FLAG_TARGET { (f - FLAG_TARGET) as i32 } else { -1 }
}

/// `craftedTargetOf`.
#[inline]
fn crafted_target_of(s: &State) -> i32 {
    if s.extra >= 3 { s.extra - 3 } else { -1 }
}

/// `extraOn`: the side a state's own unwanted crafted mod sits on.
#[inline]
fn extra_on(s: &State) -> u32 {
    match s.extra {
        1 | -1 => PREFIX,
        2 | -2 => SUFFIX,
        _ => ANY_SIDE,
    }
}

impl Space {
    pub fn new(id: u32, spec: Spec, enc: Encoder) -> Space {
        let mut prefix_mask = 0;
        let mut suffix_mask = 0;
        for i in 0..spec.n {
            if spec.side[i as usize] == PREFIX {
                prefix_mask |= 1 << i;
            } else {
                suffix_mask |= 1 << i;
            }
        }
        Space { id, spec, enc, bones: None, held_sets: HashMap::default(), program: None, names: Names::default(), rolls: Rolls::default(), rolls_room: ROLLS_ROOM.load(Ordering::Relaxed), prefix_mask, suffix_mask, nums: HashMap::default(), shares: HashMap::default() }
    }

    #[inline]
    pub(crate) fn num(&mut self, h: &mut dyn Host, f: u32, a: u32, b: u32, c: u32) -> f64 {
        if let Some(&v) = self.nums.get(&(f, a, b, c)) {
            return v;
        }
        let v = h.num(self.id, f, a, b, c);
        self.nums.insert((f, a, b, c), v);
        v
    }

    pub(crate) fn shares_of(&mut self, h: &mut dyn Host, f: u32, a: u32, b: u32, c: u32) -> Vec<f64> {
        if let Some(v) = self.shares.get(&(f, a, b, c)) {
            return v.clone();
        }
        let mut buf = vec![0.0; SHARES_ROOM];
        let len = h.shares(self.id, f, a, b, c, &mut buf);
        buf.truncate(len);
        self.shares.insert((f, a, b, c), buf.clone());
        buf
    }

    #[inline]
    pub(crate) fn encode(&self, cur: Cur, present: u32, blocked: u32, jp: u32, js: u32, flagged: u32, rarity: u8, extra: i32, lo: u64) -> State {
        self.enc.encode(cur, present, blocked, jp, js, flagged, rarity, extra, lo)
    }

    /// `prefUsed`.
    pub(crate) fn pref_used(&self, s: &State) -> u32 {
        (s.present & self.prefix_mask).count_ones() + (s.blocked & self.prefix_mask).count_ones() + s.jp + u32::from(extra_on(s) == PREFIX)
    }
    /// `sufUsed`.
    pub(crate) fn suf_used(&self, s: &State) -> u32 {
        (s.present & self.suffix_mask).count_ones() + (s.blocked & self.suffix_mask).count_ones() + s.js + u32::from(extra_on(s) == SUFFIX)
    }
    /// `prefixOpenIn(s, into)`: `capBonus` is a prefix for the "+1 suffix allowed" mod (`extra` 2).
    pub(crate) fn prefix_open_in(&self, s: &State, into: u8) -> bool {
        self.pref_used(s) < per_side_cap(into, self.spec.cap_prefix, self.spec.magic_prefix) + u32::from(s.extra == 2)
    }
    pub(crate) fn suffix_open_in(&self, s: &State, into: u8) -> bool {
        self.suf_used(s) < per_side_cap(into, self.spec.cap_suffix, self.spec.magic_suffix) + u32::from(s.extra == 1)
    }

    /// `blockedLands`: position `i` turns blocked with weight `p`, split by the bucket its mod's level falls in.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn blocked_lands(&self, out: &mut Dist, key: &dyn Fn(u64) -> State, lo: u64, i: u32, p: f64, q: &[f64]) {
        let mut rest = 1.0;
        for (b, &qb) in q.iter().enumerate() {
            if !(qb > 0.0) {
                continue;
            }
            rest -= qb;
            out.add(key(with_blocked_low(lo, self.enc.blocked_k, i, b as i32)), qb * p);
        }
        if rest > 1e-15 {
            out.add(key(lo), rest * p);
        }
    }

    /// `addOutcomes(s, floor, constrainTo, into)`: one roll of an Exalt-like add. `constrain` is PREFIX, SUFFIX or
    /// ANY_SIDE; `into` the rarity the item ends at.
    pub fn add_outcomes(&mut self, h: &mut dyn Host, cur: Cur, s: &State, floor: u32, constrain: u32, into: u8) -> Dist {
        let prefix_open = constrain != SUFFIX && self.prefix_open_in(s, into);
        let suffix_open = constrain != PREFIX && self.suffix_open_in(s, into);
        let mask = s.present | s.blocked;
        let n = self.spec.n;
        let mut position_weight = [0.0f64; 2];
        for i in 0..n {
            let iu = i as usize;
            if mask & (1 << i) != 0 || self.spec.conflict[iu] & mask != 0 {
                continue;
            }
            let any = if self.spec.rollable[iu] { self.num(h, F_ANY, i, floor, 0) } else { 0.0 };
            let sib = self.num(h, F_SIB, i, floor, 0);
            position_weight[self.spec.side[iu] as usize] += any + sib;
        }
        let both = if prefix_open && suffix_open { OTHER_OPEN } else { 0 };
        let how_pref = both | if s.flagged == FLAG_JUNK_PREFIX { BONE_JUNK } else { 0 };
        let how_suf = both | if s.flagged == FLAG_JUNK_SUFFIX { BONE_JUNK } else { 0 };
        let pref_total = self.side_total(h, PREFIX, prefix_open, s.jp, floor, mask, position_weight[0], how_pref);
        let suf_total = self.side_total(h, SUFFIX, suffix_open, s.js, floor, mask, position_weight[1], how_suf);
        let grand = pref_total + suf_total;
        let mut out = Dist::default();
        if grand <= 0.0 {
            return out;
        }
        let mut any_pref = 0.0;
        let mut any_suf = 0.0;
        let lo = s.lo;
        for i in 0..n {
            let iu = i as usize;
            if mask & (1 << i) != 0 || self.spec.conflict[iu] & mask != 0 {
                continue;
            }
            let prefix = self.spec.side[iu] == PREFIX;
            if !(if prefix { prefix_open } else { suffix_open }) {
                continue;
            }
            let roll = self.spec.rollable[iu];
            let succ = if roll { self.num(h, F_SUCC, i, floor, 0) } else { 0.0 };
            let any = if roll { self.num(h, F_ANY, i, floor, 0) } else { 0.0 };
            let sib = self.num(h, F_SIB, i, floor, 0);
            if succ > 0.0 {
                out.add(self.encode(cur, s.present | (1 << i), s.blocked, s.jp, s.js, s.flagged, into, s.extra, lo), succ / grand);
            }
            let below = any - succ + sib;
            if below > 0.0 {
                let q = self.shares_of(h, S_OFF, i, floor, u32::from(roll));
                let key = |l: u64| self.encode(cur, s.present, s.blocked | (1 << i), s.jp, s.js, s.flagged, into, s.extra, l);
                self.blocked_lands(&mut out, &key, lo, i, below / grand, &q);
            }
            if prefix {
                any_pref += any + sib;
            } else {
                any_suf += any + sib;
            }
        }
        let junk_pref = js_max(0.0, pref_total - any_pref);
        let junk_suf = js_max(0.0, suf_total - any_suf);
        self.junk_lands(h, cur, &mut out, s, PREFIX, junk_pref, floor, into, grand);
        self.junk_lands(h, cur, &mut out, s, SUFFIX, junk_suf, floor, into, grand);
        out
    }

    #[allow(clippy::too_many_arguments)]
    fn side_total(&mut self, h: &mut dyn Host, sd: u32, open: bool, junk_held: u32, floor: u32, mask: u32, position_weight: f64, how: u32) -> f64 {
        if !open {
            return 0.0;
        }
        let total = self.num(h, F_POOL, sd, floor, mask);
        if !self.spec.junk_families || junk_held == 0 {
            return total;
        }
        let junk = js_max(0.0, total - position_weight);
        total - js_min(junk, self.num(h, F_JUNK_FAMILY, sd | how << 1, floor, junk_held | mask << 3))
    }

    /// `addOutcomes`' `junkLands`: junk landing on `sd` with weight `w`, split by its level's bucket.
    #[allow(clippy::too_many_arguments)]
    fn junk_lands(&mut self, h: &mut dyn Host, cur: Cur, out: &mut Dist, s: &State, sd: u32, w: f64, floor: u32, into: u8, grand: f64) {
        if w <= 0.0 {
            return;
        }
        let jp = s.jp + u32::from(sd == PREFIX);
        let js = s.js + u32::from(sd == SUFFIX);
        let q = self.shares_of(h, S_LOW, sd, floor, 0);
        let lo = s.lo;
        let k = self.spec.k;
        let mut rest = 1.0;
        for b in 0..k {
            let qb = q[b as usize];
            if !(qb > 0.0) {
                continue;
            }
            rest -= qb;
            out.add(self.encode(cur, s.present, s.blocked, jp, js, s.flagged, into, s.extra, bump_low(lo, k, sd, b, true)), qb * w / grand);
        }
        if rest > 1e-15 {
            out.add(self.encode(cur, s.present, s.blocked, jp, js, s.flagged, into, s.extra, lo), rest * w / grand);
        }
    }

    /// `removeOutcomes(s, constrainTo)`: an Annulment (or a Chaos Orb's removal), one removable mod at uniform odds.
    pub fn remove_outcomes(&mut self, cur: Cur, s: &State, constrain: u32) -> Dist {
        let n = self.spec.n;
        let mut present_rem: Vec<u32> = Vec::new();
        let mut blocked_rem: Vec<u32> = Vec::new();
        let locked = locked_targets(s.frac);
        let locked_junk = frac_junk_side(s);
        for i in 0..n {
            let iu = i as usize;
            if constrain != ANY_SIDE && self.spec.side[iu] != constrain {
                continue;
            }
            if locked & (1 << i) != 0 {
                continue;
            }
            if s.present & (1 << i) != 0 && !self.spec.fractured[iu] {
                present_rem.push(i);
            }
            if s.blocked & (1 << i) != 0 {
                blocked_rem.push(i);
            }
        }
        let jp_rem: i64 = if constrain == SUFFIX { 0 } else { s.jp as i64 - i64::from(locked_junk == PREFIX) };
        let js_rem: i64 = if constrain == PREFIX { 0 } else { s.js as i64 - i64::from(locked_junk == SUFFIX) };
        // Contempt's "+1 allowed" mod (`extra` 1, 2) comes fractured: nothing takes it off.
        let own = if s.extra == 1 || s.extra == 2 { ANY_SIDE } else { extra_on(s) };
        let opposite = match constrain {
            PREFIX => SUFFIX,
            SUFFIX => PREFIX,
            _ => ANY_SIDE,
        };
        let extra_rem: i64 = i64::from(own != ANY_SIDE && own != opposite);
        let total = present_rem.len() as i64 + blocked_rem.len() as i64 + jp_rem + js_rem + extra_rem;
        let mut out = Dist::default();
        if total <= 0 {
            return out;
        }
        let tf = total as f64;
        let flagged_idx = flagged_target(s.flagged);
        let after = |i: u32| if flagged_idx == i as i32 { FLAG_NONE } else { s.flagged };
        let lo = s.lo;
        for &i in &present_rem {
            let extra = if crafted_target_of(s) == i as i32 { 0 } else { s.extra };
            out.add(self.encode(cur, s.present & !(1 << i), s.blocked, s.jp, s.js, after(i), s.rarity, extra, lo), 1.0 / tf);
        }
        for &i in &blocked_rem {
            out.add(self.encode(cur, s.present, s.blocked & !(1 << i), s.jp, s.js, after(i), s.rarity, s.extra, lo), 1.0 / tf);
        }
        let k = self.spec.k;
        let junk = |out: &mut Dist, count: i64, side: u32| {
            if count <= 0 {
                return;
            }
            let jp = if side == PREFIX { s.jp - 1 } else { s.jp };
            let js = if side == SUFFIX { s.js - 1 } else { s.js };
            for b in 0..k {
                let c = low_at(lo, k, side, b);
                if c > 0 {
                    out.add(self.encode(cur, s.present, s.blocked, jp, js, s.flagged, s.rarity, s.extra, bump_low(lo, k, side, b, false)), c as f64 / tf);
                }
            }
            let low = low_on(lo, k, side) as i64;
            let rest = count - low;
            if rest <= 0 {
                return;
            }
            let rf = rest as f64;
            let share = rf / tf;
            let flag_side = if side == PREFIX { FLAG_JUNK_PREFIX } else { FLAG_JUNK_SUFFIX };
            if s.flagged == flag_side && s.frac != FRAC_FLAGGED_JUNK {
                out.add(self.encode(cur, s.present, s.blocked, jp, js, FLAG_NONE, s.rarity, s.extra, lo), share / rf);
                if rest > 1 {
                    out.add(self.encode(cur, s.present, s.blocked, jp, js, s.flagged, s.rarity, s.extra, lo), share * (rf - 1.0) / rf);
                }
                return;
            }
            out.add(self.encode(cur, s.present, s.blocked, jp, js, s.flagged, s.rarity, s.extra, lo), share);
        };
        junk(&mut out, jp_rem, PREFIX);
        junk(&mut out, js_rem, SUFFIX);
        if extra_rem != 0 {
            out.add(self.encode(cur, s.present, s.blocked, s.jp, s.js, s.flagged, s.rarity, 0, lo), 1.0 / tf);
        }
        out
    }

    /// `lightOutcomes(s)`: the Omen of Light takes the flagged mod off, for certain.
    pub fn light_outcomes(&mut self, cur: Cur, s: &State) -> Dist {
        let mut out = Dist::default();
        if s.flagged == FLAG_NONE {
            return out;
        }
        let ft = flagged_target(s.flagged);
        if s.frac == FRAC_FLAGGED_JUNK || (ft >= 0 && locked_targets(s.frac) & (1u32 << ft as u32) != 0) {
            return out;
        }
        let lo = s.lo;
        if s.flagged == FLAG_JUNK_PREFIX {
            out.add(self.encode(cur, s.present, s.blocked, s.jp - 1, s.js, FLAG_NONE, s.rarity, s.extra, lo), 1.0);
            return out;
        }
        if s.flagged == FLAG_JUNK_SUFFIX {
            out.add(self.encode(cur, s.present, s.blocked, s.jp, s.js - 1, FLAG_NONE, s.rarity, s.extra, lo), 1.0);
            return out;
        }
        let i = flagged_target(s.flagged);
        if i < 0 || i >= self.spec.n as i32 {
            return out;
        }
        let i = i as u32;
        if self.spec.fractured[i as usize] {
            return out;
        }
        if s.present & (1 << i) != 0 {
            out.add(self.encode(cur, s.present & !(1 << i), s.blocked, s.jp, s.js, FLAG_NONE, s.rarity, s.extra, lo), 1.0);
        } else if s.blocked & (1 << i) != 0 {
            out.add(self.encode(cur, s.present, s.blocked & !(1 << i), s.jp, s.js, FLAG_NONE, s.rarity, s.extra, lo), 1.0);
        }
        out
    }

    /// `chaosOutcomes(s, constrainTo)`: a removal, then one base add on what it left.
    pub fn chaos_outcomes(&mut self, h: &mut dyn Host, cur: Cur, s: &State, constrain: u32) -> Dist {
        let removals = self.remove_outcomes(cur, s, constrain);
        self.then_add(h, cur, &removals, 0)
    }

    /// `twoAdds(s, floor)`: an Omen of Greater Exaltation's two adds.
    pub fn two_adds(&mut self, h: &mut dyn Host, cur: Cur, s: &State, floor: u32) -> Dist {
        let first = self.add_outcomes(h, cur, s, floor, ANY_SIDE, s.rarity);
        self.then_add(h, cur, &first, floor)
    }

    /// `alchemyOutcomes(s)`: a Normal or Magic item made Rare by `alchemy_mods` adds, what it held gone first.
    pub fn alchemy_outcomes(&mut self, h: &mut dyn Host, cur: Cur, s: &State) -> Dist {
        let bare = State { present: 0, blocked: 0, jp: 0, js: 0, flagged: FLAG_NONE, extra: 0, lo: 0, ..*s };
        let mut at = self.add_outcomes(h, cur, &bare, 0, ANY_SIDE, RARE);
        for _ in 1..self.spec.alchemy_mods {
            at = self.then_add(h, cur, &at, 0);
        }
        at
    }

    /// `whittleRemoval(s)`: what an Omen of Whittling makes a Chaos Orb take.
    pub fn whittle_removal(&mut self, cur: Cur, s: &State) -> Dist {
        let mut out = Dist::default();
        let n = self.spec.n;
        let k = self.spec.k;
        let locked = locked_targets(s.frac);
        let mut min = f64::INFINITY;
        let mut lowest: Vec<u32> = Vec::new();
        for i in 0..n {
            let iu = i as usize;
            let lvl = self.spec.levels.get(iu).copied().unwrap_or(f64::INFINITY);
            if s.present & (1 << i) == 0 || self.spec.fractured[iu] || locked & (1 << i) != 0 || !lvl.is_finite() {
                continue;
            }
            if lvl < min {
                min = lvl;
                lowest.clear();
            }
            if lvl == min {
                lowest.push(i);
            }
        }
        let flag_side = if s.frac == FRAC_FLAGGED_JUNK {
            ANY_SIDE
        } else if s.flagged == FLAG_JUNK_PREFIX {
            PREFIX
        } else if s.flagged == FLAG_JUNK_SUFFIX {
            SUFFIX
        } else {
            ANY_SIDE
        };
        let flag_at = if flag_side != ANY_SIDE { flag_low_of(s.lo, k) } else { -1 };
        let lo = s.lo;
        let mut b = 0;
        while b < k && self.spec.line_levels[b as usize] <= min {
            let lp = low_at(lo, k, PREFIX, b);
            let ls = low_at(lo, k, SUFFIX, b);
            let lf: u64 = u64::from(flag_at == b as i32);
            let mut off: Vec<u32> = Vec::new();
            if self.enc.blocked_k > 0 {
                for i in 0..n {
                    if s.blocked & (1 << i) != 0 && locked & (1 << i) == 0 && blocked_low_of(lo, k, i) == b as i32 {
                        off.push(i);
                    }
                }
            }
            if lp + ls + lf + off.len() as u64 == 0 {
                b += 1;
                continue;
            }
            let all = (lp + ls + lf + off.len() as u64) as f64;
            for (sd, count) in [(PREFIX, lp), (SUFFIX, ls)] {
                if count == 0 {
                    continue;
                }
                out.add(
                    self.encode(cur, s.present, s.blocked, s.jp - u32::from(sd == PREFIX), s.js - u32::from(sd == SUFFIX), s.flagged, s.rarity, s.extra, bump_low(lo, k, sd, b, false)),
                    count as f64 / all,
                );
            }
            if lf > 0 && flag_side != ANY_SIDE {
                out.add(
                    self.encode(cur, s.present, s.blocked, s.jp - u32::from(flag_side == PREFIX), s.js - u32::from(flag_side == SUFFIX), FLAG_NONE, s.rarity, s.extra, lo),
                    1.0 / all,
                );
            }
            for &i in &off {
                let f = if flagged_target(s.flagged) == i as i32 { FLAG_NONE } else { s.flagged };
                out.add(self.encode(cur, s.present, s.blocked & !(1 << i), s.jp, s.js, f, s.rarity, s.extra, lo), 1.0 / all);
            }
            return out;
        }
        if lowest.is_empty() {
            return self.remove_outcomes(cur, s, ANY_SIDE);
        }
        let flagged_idx = flagged_target(s.flagged);
        let len = lowest.len() as f64;
        for &i in &lowest {
            let extra = if crafted_target_of(s) == i as i32 { 0 } else { s.extra };
            let f = if flagged_idx == i as i32 { FLAG_NONE } else { s.flagged };
            out.add(self.encode(cur, s.present & !(1 << i), s.blocked, s.jp, s.js, f, s.rarity, extra, lo), 1.0 / len);
        }
        out
    }

    /// `whittledChaosOutcomes(s, floor)`.
    pub fn whittled_chaos_outcomes(&mut self, h: &mut dyn Host, cur: Cur, s: &State, floor: u32) -> Dist {
        let removal = self.whittle_removal(cur, s);
        self.then_add(h, cur, &removal, floor)
    }

    /// `craftedFull(s)`.
    fn crafted_full(&self, s: &State) -> bool {
        if self.spec.crafted_cap == u32::MAX {
            return false;
        }
        let held = u32::from(s.extra != 0 && s.extra < 3) + (s.present & self.spec.essence_mask).count_ones();
        held >= self.spec.crafted_cap
    }

    /// `fractureOutcomes(s)`: each fracturable mod on the item locked with the same chance.
    pub fn fracture_outcomes(&mut self, s: &State) -> Dist {
        let mut out = Dist::default();
        if !self.spec.fracture || s.rarity != RARE || s.frac != 0 || s.extra != 0 {
            return out;
        }
        if self.spec.fractured.iter().any(|&f| f) {
            return out;
        }
        let n = self.spec.n;
        let on_item = s.present | s.blocked;
        let mut sealed = 0u32;
        let flagged_at = flagged_target(s.flagged);
        for i in 0..n {
            if on_item & (1 << i) == 0 {
                continue;
            }
            if i as i32 == flagged_at {
                sealed |= 1 << i;
                continue;
            }
            match self.spec.desecrated[i as usize] {
                0 => continue,
                1 => sealed |= 1 << i,
                _ => return out,
            }
        }
        let sealed_junk = u32::from(s.flagged == FLAG_JUNK_PREFIX || s.flagged == FLAG_JUNK_SUFFIX);
        let mods = ((on_item & !sealed).count_ones() + s.jp + s.js) as i64 - sealed_junk as i64;
        if mods < 4 {
            return out;
        }
        let mf = mods as f64;
        let base = |lo: u64| -> State {
            let mut t = self.enc.canonical.encode(s.present, s.blocked, s.jp, s.js, s.flagged, s.rarity, 0, lo);
            t.extra = State::extra_kept(t.present, t.flagged, t.extra);
            t
        };
        let after = self.enc.after_fracture;
        let land = |out: &mut Dist, code: u32, p: f64, mut key: State| {
            key.frac = code;
            key.unknown = code != 0 && after && holds_untracked(s.jp, s.js, s.blocked, s.flagged, code);
            out.add(key, p);
        };
        let here = base(s.lo);
        let bk = self.enc.blocked_k;
        for i in 0..n {
            if on_item & (1 << i) == 0 || sealed & (1 << i) != 0 {
                continue;
            }
            let key = if bk > 0 && s.blocked & (1 << i) != 0 { base(with_blocked_low(s.lo, bk, i, -1)) } else { here };
            land(&mut out, FRAC_TARGET + i, 1.0 / mf, key);
        }
        let k = self.spec.k;
        for (count, side) in [(s.jp, PREFIX), (s.js, SUFFIX)] {
            if count == 0 {
                continue;
            }
            let count = count as i64;
            let plain = if side == PREFIX { FRAC_JUNK_PREFIX } else { FRAC_JUNK_SUFFIX };
            for b in 0..k {
                let c = low_at(s.lo, k, side, b);
                if c > 0 {
                    land(&mut out, plain, c as f64 / mf, base(bump_low(s.lo, k, side, b, false)));
                }
            }
            let low = low_on(s.lo, k, side) as i64;
            let flag_side = if side == PREFIX { FLAG_JUNK_PREFIX } else { FLAG_JUNK_SUFFIX };
            if s.flagged == flag_side {
                if count - 1 - low > 0 {
                    land(&mut out, plain, (count - 1 - low) as f64 / mf, here);
                }
                continue;
            }
            if count - low > 0 {
                land(&mut out, plain, (count - low) as f64 / mf, here);
            }
        }
        out
    }

    /// `essenceLands(i, mask)`: where position `i`'s essence can land on an item holding `mask`.
    fn essence_lands(&self, i: u32, mask: u32) -> Vec<u32> {
        let mut out = vec![i];
        let rivals = self.spec.essence_rivals[i as usize];
        if rivals == 0 {
            return out;
        }
        for j in 0..self.spec.n {
            if rivals & (1 << j) != 0 && mask & ((1 << j) | self.spec.conflict[j as usize]) == 0 {
                out.push(j);
            }
        }
        out
    }

    /// `perfectEssenceOutcomes(s, i, constrainTo)`: a Perfect Essence's removal, then its own mod.
    pub fn perfect_essence_outcomes(&mut self, cur: Cur, s: &State, i: u32, constrain: u32) -> Dist {
        let mut out = Dist::default();
        let iu = i as usize;
        if (s.present | s.blocked) & ((1 << i) | self.spec.conflict[iu]) != 0 || !self.spec.perfect_ok[iu] {
            return out;
        }
        let side = self.spec.side[iu];
        let side_open = if side == PREFIX { self.prefix_open_in(s, s.rarity) } else { self.suffix_open_in(s, s.rarity) };
        let removals = self.remove_outcomes(cur, s, constrain);
        if removals.is_empty() {
            if s.present == 0 && s.blocked == 0 && s.jp == 0 && s.js == 0 && s.flagged == FLAG_NONE {
                let gives = self.essence_lands(i, 0);
                let len = gives.len() as f64;
                for j in gives {
                    out.add(self.encode(cur, 1 << j, 0, 0, 0, FLAG_NONE, s.rarity, 0, 0), 1.0 / len);
                }
            }
            return out;
        }
        for j in 0..removals.len() {
            let mid = removals.keys[j];
            // This removal leaves the add no room: not offered (the TypeScript says why).
            if !side_open && !(if side == PREFIX { self.prefix_open_in(&mid, mid.rarity) } else { self.suffix_open_in(&mid, mid.rarity) }) {
                return Dist::default();
            }
            // One crafted modifier an item: every removal has to leave the place free.
            if self.crafted_full(&mid) {
                return Dist::default();
            }
            let gives = self.essence_lands(i, mid.present | mid.blocked);
            let len = gives.len() as f64;
            for g in gives {
                out.add(self.encode(cur, mid.present | (1 << g), mid.blocked, mid.jp, mid.js, mid.flagged, s.rarity, mid.extra, mid.lo), removals.p[j] / len);
            }
        }
        out
    }

    /// `essenceOutcomes(s, i, tierIndex)`: a regular Essence forces its mod and makes the item Rare.
    pub fn essence_outcomes(&mut self, cur: Cur, s: &State, i: u32) -> Dist {
        let mut out = Dist::default();
        let iu = i as usize;
        let mask = s.present | s.blocked;
        if s.rarity != MAGIC || self.crafted_full(s) || mask & (1 << i) != 0 || self.spec.conflict[iu] & mask != 0 {
            return out;
        }
        let open = if self.spec.side[iu] == PREFIX { self.prefix_open_in(s, RARE) } else { self.suffix_open_in(s, RARE) };
        if !open || !self.spec.essence_ok[iu] {
            return out;
        }
        let gives = self.essence_lands(i, mask);
        let len = gives.len() as f64;
        for j in gives {
            out.add(self.encode(cur, s.present | (1 << j), s.blocked, s.jp, s.js, s.flagged, RARE, s.extra, s.lo), 1.0 / len);
        }
        out
    }

    /// `contemptOutcomes(s)`: a removal, then one of the two "+1 allowed" crafted mods.
    pub fn contempt_outcomes(&mut self, cur: Cur, s: &State) -> Dist {
        let mut out = Dist::default();
        if s.extra != 0 || s.rarity != RARE {
            return out;
        }
        let removals = self.remove_outcomes(cur, s, ANY_SIDE);
        for j in 0..removals.len() {
            let mid = removals.keys[j];
            let p = removals.p[j];
            let mut fits: Vec<i32> = Vec::new();
            if self.prefix_open_in(&mid, mid.rarity) {
                fits.push(1);
            }
            if self.suffix_open_in(&mid, mid.rarity) {
                fits.push(2);
            }
            if fits.is_empty() {
                out.add(mid, p);
                continue;
            }
            let len = fits.len() as f64;
            for e in fits {
                out.add(self.encode(cur, mid.present, mid.blocked, mid.jp, mid.js, mid.flagged, mid.rarity, e, mid.lo), p / len);
            }
        }
        out
    }

    /// `pairOutcomes(s, ip, is)`: a removal, then a paired emotion's prefix or suffix (positions, or -1 for none).
    pub fn pair_outcomes(&mut self, cur: Cur, s: &State, ip: i32, is: i32) -> Dist {
        let mut out = Dist::default();
        if s.extra != 0 || s.rarity != RARE {
            return out;
        }
        let removals = self.remove_outcomes(cur, s, ANY_SIDE);
        for j in 0..removals.len() {
            let mid = removals.keys[j];
            let p = removals.p[j];
            let held = mid.present | mid.blocked;
            let taken = (ip >= 0 && held & (1 << ip) != 0) || (is >= 0 && held & (1 << is) != 0);
            let mut fits: Vec<u32> = Vec::new();
            if !taken && self.prefix_open_in(&mid, mid.rarity) {
                fits.push(PREFIX);
            }
            if !taken && self.suffix_open_in(&mid, mid.rarity) {
                fits.push(SUFFIX);
            }
            if fits.is_empty() {
                out.add(mid, p);
                continue;
            }
            let len = fits.len() as f64;
            for sd in fits {
                let i = if sd == PREFIX { ip } else { is };
                let key = if i >= 0 {
                    self.encode(cur, mid.present | (1 << i), mid.blocked, mid.jp, mid.js, mid.flagged, mid.rarity, 3 + i, mid.lo)
                } else {
                    self.encode(cur, mid.present, mid.blocked, mid.jp, mid.js, mid.flagged, mid.rarity, if sd == PREFIX { -1 } else { -2 }, mid.lo)
                };
                out.add(key, p / len);
            }
        }
        out
    }

    /// A bone on a full item (`over`, markovActions.ts): a removal, and each outcome halfway through bone `bone`.
    pub fn over_outcomes(&mut self, cur: Cur, s: &State, constrain: u32, bone: u32) -> Dist {
        let removals = self.remove_outcomes(cur, s, constrain);
        let mut out = Dist::default();
        for j in 0..removals.len() {
            let mut k = removals.keys[j];
            k.mark = true;
            k.pend = bone as u8 + 1;
            out.add(k, removals.p[j]);
        }
        out
    }

    /// `markOutcomes(s, constrainTo)`: Essence of the Abyss, a removal and then the Mark.
    pub fn mark_outcomes(&mut self, cur: Cur, s: &State, constrain: u32) -> Dist {
        let mut out = Dist::default();
        let removals = self.remove_outcomes(cur, s, constrain);
        if removals.is_empty() {
            if s.present == 0 && s.blocked == 0 && s.jp == 0 && s.js == 0 && s.flagged == FLAG_NONE {
                let mut k = self.encode(cur, 0, 0, 0, 0, FLAG_NONE, s.rarity, s.extra, s.lo);
                k.mark = true;
                out.add(k, 1.0);
            }
            return out;
        }
        // Left with a desecrated modifier no bone could follow; left with a crafted one there is no room for the Mark.
        if removals.keys.iter().any(|k| k.flagged != FLAG_NONE || k.extra != 0 || (k.present & self.spec.essence_mask) != 0) {
            return out;
        }
        for j in 0..removals.len() {
            let mut k = removals.keys[j];
            k.mark = true;
            out.add(k, removals.p[j]);
        }
        out
    }
}
