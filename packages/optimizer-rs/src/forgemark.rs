//! Forgemarks and Bloodvials (packages/optimizer/src/markovForgemark.ts), line for line: the mark takes a mod off and
//! a new one rolls in its place, fractured.

use crate::encoder::Cur;
use crate::space::*;
use crate::state::*;

/// `on` for a side's junk: `ON_SIDE + side`; anything less is a blocked position.
pub const ON_SIDE: u32 = 1000;

/// Several marks' spots as one number (rustProgram.ts `marksCode`): the blocked positions' mask, then how many junk
/// prefixes and junk suffixes, three bits each.
pub fn marks_of(code: u32) -> (u32, u32, u32) {
    ((code >> 3) & 7, code & 7, code >> 6)
}

impl Space {
    /// `markedMid`: the item with the marked mod gone, or none where the mark cannot go.
    fn marked_mid(&self, s: &State, on: u32) -> Option<State> {
        if s.rarity != RARE || s.frac != 0 || s.extra != 0 || s.flagged != FLAG_NONE || s.mark || self.spec.fractured.iter().any(|&f| f) {
            return None;
        }
        let k = self.spec.k;
        let lo = s.lo;
        if on < ON_SIDE {
            if on >= self.spec.n || s.blocked & (1 << on) == 0 {
                return None;
            }
            return Some(State { blocked: s.blocked & !(1 << on), lo: with_blocked_low(lo, self.enc.blocked_k, on, -1), ..*s });
        }
        let side = on - ON_SIDE;
        let count = if side == PREFIX { s.jp } else { s.js } as i64;
        if count <= 0 {
            return None;
        }
        let low = low_on(lo, k, side) as i64;
        let mut next_lo = lo;
        if count - low <= 0 {
            let mut b = k as i64 - 1;
            while b >= 0 && low_at(lo, k, side, b as u32) == 0 {
                b -= 1;
            }
            if b < 0 {
                return None;
            }
            next_lo = bump_low(lo, k, side, b as u32, false);
        }
        Some(State { jp: s.jp - u32::from(side == PREFIX), js: s.js - u32::from(side == SUFFIX), lo: next_lo, ..*s })
    }

    /// The fractured successor: `withFrac(encodeBase(...), code, afterFracture && holdsUntracked(...))`.
    fn fractured_key(&self, present: u32, blocked: u32, jp: u32, js: u32, flagged: u32, rarity: u8, lo: u64, code: u32) -> State {
        let mut t = self.enc.canonical.encode(present, blocked, jp, js, flagged, rarity, 0, lo);
        t.extra = State::extra_kept(t.present, t.flagged, t.extra);
        let unknown = self.enc.after_fracture && holds_untracked(t.jp, t.js, t.blocked, t.flagged, code);
        t.frac = code;
        t.unknown = code != 0 && unknown;
        t
    }

    /// `forgemarkOutcomes(space, s, on, floor)`.
    pub fn forgemark_outcomes(&mut self, h: &mut dyn Host, cur: Cur, s: &State, on: u32, floor: u32) -> Dist {
        let mut out = Dist::default();
        let Some(mid) = self.marked_mid(s, on) else { return out };
        let k = self.spec.k;
        let bk = self.enc.blocked_k;
        let adds = self.add_outcomes(h, cur, &mid, floor, ANY_SIDE, mid.rarity);
        for j in 0..adds.len() {
            let t = adds.keys[j];
            let p = adds.p[j];
            let tlo = t.lo;
            let mut land = tlo;
            let new_present = t.present & !mid.present;
            let new_blocked = t.blocked & !mid.blocked;
            let code;
            if new_present != 0 {
                code = FRAC_TARGET + new_present.trailing_zeros();
            } else if new_blocked != 0 {
                let i = new_blocked.trailing_zeros();
                code = FRAC_TARGET + i;
                land = with_blocked_low(tlo, bk, i, -1);
            } else if t.jp > mid.jp || t.js > mid.js {
                let sd = if t.jp > mid.jp { PREFIX } else { SUFFIX };
                code = if sd == PREFIX { FRAC_JUNK_PREFIX } else { FRAC_JUNK_SUFFIX };
                for b in 0..k {
                    if low_at(tlo, k, sd, b) > low_at(mid.lo, k, sd, b) {
                        land = bump_low(tlo, k, sd, b, false);
                        break;
                    }
                }
            } else {
                continue;
            }
            out.add(self.fractured_key(t.present, t.blocked, t.jp, t.js, t.flagged, t.rarity, land, code), p);
        }
        let total = out.p.iter().fold(0.0, |a, &x| a + x);
        if total <= 0.0 {
            return Dist::default();
        }
        if (total - 1.0).abs() > 1e-12 {
            for x in out.p.iter_mut() {
                *x /= total;
            }
        }
        out
    }

    /// `multiForgemarkEndsDead(space, s, spots, floor)`: whether some way the rolls go, every mark making a mod, ends
    /// on a new mod that is not a wanted one at its tier. Walked one way at a time, stopping at the first such end.
    pub fn multi_forgemark_ends_dead(&mut self, h: &mut dyn Host, cur: Cur, s: &State, code: u32, floor: u32) -> bool {
        let (kp, ks, mask) = marks_of(code);
        let mut mid = *s;
        let mut spots: Vec<u32> = Vec::new();
        for _ in 0..kp {
            spots.push(ON_SIDE + PREFIX);
        }
        for _ in 0..ks {
            spots.push(ON_SIDE + SUFFIX);
        }
        for i in 0..self.spec.n {
            if mask & (1 << i) != 0 {
                spots.push(i);
            }
        }
        for &on in &spots {
            match self.marked_mid(&mid, on) {
                Some(t) => mid = t,
                None => return false,
            }
        }
        let m = spots.len() as u32;
        self.ends_dead(h, cur, &mid, mid.present, 0, m, floor)
    }

    fn ends_dead(&mut self, h: &mut dyn Host, cur: Cur, t: &State, base: u32, j: u32, m: u32, floor: u32) -> bool {
        let before = t.jp + t.js + t.present.count_ones() + t.blocked.count_ones();
        let adds = self.add_outcomes(h, cur, t, floor, ANY_SIDE, t.rarity);
        for x in 0..adds.len() {
            let u = adds.keys[x];
            if u.jp + u.js + u.present.count_ones() + u.blocked.count_ones() == before {
                continue;
            }
            let dead = if j + 1 == m { (u.present & !base).count_ones() != m } else { self.ends_dead(h, cur, &u, base, j + 1, m, floor) };
            if dead {
                return true;
            }
        }
        false
    }

    /// `multiForgemarkOutcomes(space, s, spots, floor)`: `code` names the spots (`marks_code`: junk prefixes, junk
    /// suffixes, then the blocked positions ascending).
    pub fn multi_forgemark_outcomes(&mut self, h: &mut dyn Host, cur: Cur, s: &State, code: u32, floor: u32) -> Dist {
        let mut out = Dist::default();
        let (kp, ks, mask) = marks_of(code);
        let mut mid = *s;
        let mut m = 0u32;
        let mut spots: Vec<u32> = Vec::new();
        for _ in 0..kp {
            spots.push(ON_SIDE + PREFIX);
        }
        for _ in 0..ks {
            spots.push(ON_SIDE + SUFFIX);
        }
        for i in 0..self.spec.n {
            if mask & (1 << i) != 0 {
                spots.push(i);
            }
        }
        for &on in &spots {
            match self.marked_mid(&mid, on) {
                Some(t) => mid = t,
                None => return out,
            }
            m += 1;
        }
        let mut rolled = Dist::default();
        rolled.add(mid, 1.0);
        for step in 0..m {
            let mut next = Dist::default();
            for j in 0..rolled.len() {
                let t = rolled.keys[j];
                let p = rolled.p[j];
                let before = t.jp + t.js + t.present.count_ones() + t.blocked.count_ones();
                let adds = self.add_outcomes(h, cur, &t, floor, ANY_SIDE, t.rarity);
                for x in 0..adds.len() {
                    let u = adds.keys[x];
                    if u.jp + u.js + u.present.count_ones() + u.blocked.count_ones() == before {
                        continue;
                    }
                    // A branch already bound for the dead lock: its levels dropped now, as the TypeScript does.
                    if (u.present & !mid.present).count_ones() < (step + 1) as u32 {
                        next.add(State { lo: 0, extra: 0, ..u }, p * adds.p[x]);
                        continue;
                    }
                    next.add(u, p * adds.p[x]);
                }
            }
            rolled = next;
        }
        for j in 0..rolled.len() {
            let t = rolled.keys[j];
            let p = rolled.p[j];
            let made = t.present & !mid.present;
            if made.count_ones() == m {
                out.add(self.fractured_key(t.present, t.blocked, t.jp, t.js, t.flagged, t.rarity, t.lo, FRAC_MULTI + made), p);
            } else {
                let mut k = self.fractured_key(t.present, t.blocked, t.jp, t.js, t.flagged, t.rarity, 0, FRAC_MULTI_DEAD);
                k.unknown = false;
                out.add(k, p);
            }
        }
        let total = out.p.iter().fold(0.0, |a, &x| a + x);
        if total <= 0.0 {
            return Dist::default();
        }
        if (total - 1.0).abs() > 1e-12 {
            for x in out.p.iter_mut() {
                *x /= total;
            }
        }
        out
    }

    /// `bloodmarkOutcomes(space, s, on, drawOf)`: the faction's even draw (host `S_BLOOD`: count, then position and
    /// share each, then the junk share; nothing where the draw is empty).
    pub fn bloodmark_outcomes(&mut self, h: &mut dyn Host, s: &State, on: u32, faction: u32) -> Dist {
        let mut out = Dist::default();
        let Some(mid) = self.marked_mid(s, on) else { return out };
        let draw = self.shares_of(h, S_BLOOD, faction, mid.present | mid.blocked, 0);
        if draw.is_empty() {
            return out;
        }
        let lo = mid.lo;
        let mut land = |me: &Space, present: u32, js: u32, code: u32, p: f64| {
            if p <= 0.0 {
                return;
            }
            out.add(me.fractured_key(present, mid.blocked, mid.jp, js, mid.flagged, mid.rarity, lo, code), p);
        };
        let hits = draw[0] as usize;
        for j in 0..hits {
            let i = draw[1 + 2 * j] as u32;
            land(self, mid.present | (1 << i), mid.js, FRAC_TARGET + i, draw[2 + 2 * j]);
        }
        land(self, mid.present, mid.js + 1, FRAC_JUNK_SUFFIX, draw[1 + 2 * hits]);
        out
    }
}
