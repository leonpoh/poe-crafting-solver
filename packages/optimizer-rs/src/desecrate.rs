//! Desecration (markovActions.ts `desecrateOutcomes`, `desecrateAnyOutcomes`) and the offer arithmetic it uses
//! (markovOffer.ts `choose`, `heldSets`, `heldFew`, `heldShares`), line for line.

use crate::encoder::Cur;
use crate::space::*;
use crate::state::*;

/// One member of a position: a mod in the host's table and its worst accepted tier.
pub struct Member {
    pub m: u32,
    pub min_index: u32,
}

/// One same-side sibling of a position (markovSiblings.ts): a mod, its tier count, whether only an Altered
/// Collarbone draws it.
pub struct Sibling {
    pub m: u32,
    pub tiers: u32,
    pub altered: bool,
}

/// What a bone's draw reads of one position.
pub struct Landing {
    /// Its representative comes from the normal or the desecrated pool (an essence-only mod is in neither).
    pub src_ok: bool,
    /// One of its members is an otherworldly mod (only an Altered Collarbone draws it).
    pub altered_member: bool,
    pub members: Vec<Member>,
    pub siblings: Vec<Sibling>,
}

/// A mod of a side's pool, for the junk a weighted draw can land.
pub struct JunkMod {
    /// The host's table index; u32::MAX for an id the data does not hold (skipped, as the TypeScript skips it).
    pub m: u32,
    /// The positions sharing a family with it (`excluded(mod, occupied(mask))` is `conflict & mask != 0`).
    pub conflict: u32,
    /// A member of some position (`listModIds`): never junk.
    pub in_list: bool,
    /// The positions it is a member or sibling of: wanted while one of them can land.
    pub wanted_by: u32,
    /// In the side's normal pool.
    pub normal: bool,
    /// Its family (`familyKey`), numbered over both sides (`Bones::shuts`).
    pub family: u32,
}

/// A mod of a boss's carved pool.
pub struct BossMod {
    pub m: u32,
    pub conflict: u32,
    /// `rollsAtItemLevel(mod, level)`.
    pub rolls: bool,
    /// The position it fills (-1: none).
    pub at: i32,
    /// The position it blocks as a sibling (-1: none).
    pub blocks: i32,
}

/// One space's desecration tables.
pub struct Bones {
    pub desecratable: bool,
    pub positions: Vec<Landing>,
    /// By side, then pool (normal, desecrated, otherworldly).
    pub junk: [[Vec<JunkMod>; 3]; 2],
    /// By family number, every one it shares a family with, itself too: a junk mod held takes the mods of all of them out.
    pub shuts: Vec<Vec<u32>>,
    /// By boss (blackblooded, liege, sovereign), then side.
    pub boss: [[Vec<BossMod>; 2]; 3],
}

/// A weighted offer's candidate mods (`OfferMods`): each atom's weight and where it lands (shares of it), and the
/// scenarios of held junk with the atoms each takes out.
#[derive(Clone, Debug)]
pub struct Offer {
    pub atoms: Vec<(f64, Vec<(State, f64)>)>,
    pub scenarios: Vec<(f64, Vec<u32>)>,
}

/// `choose(n, k)`.
pub fn choose(n: i64, k: i64) -> f64 {
    if k < 0 || k > n {
        return 0.0;
    }
    let mut c = 1.0f64;
    for i in 0..k {
        c = c * (n - i) as f64 / (i + 1) as f64;
    }
    // `Math.round` of a positive number: half rounds up, as `round` does away from zero.
    c.round()
}

/// `heldSets(ws, held)`.
pub fn held_sets(ws: &[f64], held: usize) -> Vec<(f64, Vec<u32>)> {
    let w: f64 = ws.iter().fold(0.0, |a, &b| a + b);
    fn orders(ws: &[f64], set: &[u32], left: f64, used: &mut Vec<u32>) -> f64 {
        if used.len() == set.len() {
            return 1.0;
        }
        let mut p = 0.0;
        for &j in set {
            if !used.contains(&j) {
                used.push(j);
                let o = orders(ws, set, left - ws[j as usize], used);
                used.pop();
                p += ws[j as usize] / left * o;
            }
        }
        p
    }
    fn pick(ws: &[f64], held: usize, w: f64, from: usize, set: &mut Vec<u32>, out: &mut Vec<(f64, Vec<u32>)>) {
        if set.len() == held {
            out.push((orders(ws, set, w, &mut Vec::new()), set.clone()));
            return;
        }
        for j in from..ws.len() {
            set.push(j as u32);
            pick(ws, held, w, j + 1, set, out);
            set.pop();
        }
    }
    let mut out = Vec::new();
    pick(ws, held, w, 0, &mut Vec::new(), &mut out);
    let total = out.iter().fold(0.0, |a, x| a + x.0);
    if total > 0.0 {
        for x in out.iter_mut() {
            x.0 /= total;
        }
    }
    out
}

/// `heldFew(sets, odds, count)`.
pub fn held_few(sets: &[(f64, Vec<u32>)], odds: &[f64], count: usize) -> Vec<(f64, Vec<u32>)> {
    let mut order: Vec<usize> = (0..sets.len()).collect();
    // Stable, so sets of the same odds stay in their own order.
    order.sort_by(|&a, &b| odds[a].partial_cmp(&odds[b]).expect("odds are numbers"));
    let mut mid = Vec::with_capacity(sets.len());
    let mut before = 0.0f64;
    for &i in &order {
        mid.push(before + sets[i].0 / 2.0);
        before += sets[i].0;
    }
    let mut kept = vec![order[0]];
    for q in 1..count {
        let mut at = order.len() - 1;
        if q < count - 1 {
            let aim = q as f64 / (count - 1) as f64;
            at = 0;
            for k in 1..mid.len() {
                if (mid[k] - aim).abs() < (mid[at] - aim).abs() {
                    at = k;
                }
            }
        }
        if odds[order[at]] > odds[kept[kept.len() - 1]] {
            kept.push(order[at]);
        }
    }
    let mut p = vec![0.0f64; kept.len()];
    for &i in &order {
        let mut k = 0;
        while k < kept.len() - 1 && odds[kept[k]] < odds[i] {
            k += 1;
        }
        let above = odds[kept[k]];
        if k == 0 || above <= odds[i] {
            p[k] += sets[i].0;
            continue;
        }
        let below = odds[kept[k - 1]];
        let share = (odds[i] - below) / (above - below);
        p[k] += sets[i].0 * share;
        p[k - 1] += sets[i].0 * (1.0 - share);
    }
    kept.iter().zip(p).filter(|x| x.1 > 0.0).map(|(&i, p)| (p, sets[i].1.clone())).collect()
}

/// `shownBeside(ws, rest)`.
pub fn shown_beside(ws: &[f64], rest: f64) -> f64 {
    let all = ws.iter().fold(rest, |a, &b| a + b);
    if !(all > 0.0) {
        return 0.0;
    }
    let mut odds = 1.0 / all;
    for &w in ws {
        if all - w > 0.0 {
            odds += w / all / (all - w);
        }
    }
    odds
}

/// `heldShares(ws, held)`. `x ** y` is the host's, as every operation the language leaves to the engine is.
pub fn held_shares(ws: &[f64], held: i64) -> Vec<f64> {
    let w: f64 = ws.iter().fold(0.0, |a, &b| a + b);
    if held <= 0 || w <= 0.0 {
        return vec![0.0; ws.len()];
    }
    if held >= ws.len() as i64 {
        return vec![1.0; ws.len()];
    }
    let mut q: Vec<f64> = ws.iter().map(|&x| 1.0 - crate::pow(1.0 - x / w, held as f64)).collect();
    for _ in 0..8 {
        let free = q.iter().fold(0.0, |a, &x| a + if x < 1.0 { x } else { 0.0 });
        let capped = q.iter().filter(|&&x| x >= 1.0).count();
        if free <= 0.0 {
            break;
        }
        let scale = (held - capped as i64) as f64 / free;
        let next: Vec<f64> = q.iter().map(|&x| if x >= 1.0 { 1.0 } else { js_min(1.0, x * scale) }).collect();
        if next.iter().zip(q.iter()).all(|(a, b)| (a - b).abs() < 1e-12) {
            q = next;
            break;
        }
        q = next;
    }
    q
}

const NONE: u32 = u32::MAX;

impl Space {
    /// `flaggedJunkLands`: bone-placed junk lands on `sd` with weight `p`, split by its level's bucket.
    fn flagged_junk_lands(&self, cur: Cur, out: &mut Dist, s: &State, sd: u32, p: f64, q: &[f64]) {
        let keys = self.junk_land_keys(cur, s, sd);
        junk_lands_at(self.spec.k, out, &keys, p, q);
    }

    /// `junkLandKeys`: where bone-placed junk on `sd` lands, bucket by bucket and the rest last.
    fn junk_land_keys(&self, cur: Cur, s: &State, sd: u32) -> Vec<State> {
        let jp = s.jp + u32::from(sd == PREFIX);
        let js = s.js + u32::from(sd == SUFFIX);
        let flag = if sd == PREFIX { FLAG_JUNK_PREFIX } else { FLAG_JUNK_SUFFIX };
        let k = self.spec.k;
        let mut keys = Vec::with_capacity(k as usize + 1);
        for b in 0..k {
            keys.push(self.encode(cur, s.present, s.blocked, jp, js, flag, s.rarity, s.extra, with_flag_low(s.lo, k, b as i32)));
        }
        keys.push(self.encode(cur, s.present, s.blocked, jp, js, flag, s.rarity, s.extra, s.lo));
        keys
    }

    fn bone_shares(&mut self, h: &mut dyn Host, sd: u32, floor: u32, only: u32, altered: bool) -> Vec<f64> {
        self.shares_of(h, S_BONE, sd | if altered { 2 } else { 0 }, floor, only)
    }

    /// `desecrateOutcomes(s, boss, constrainTo)`: a boss omen's count-uniform draw. Returns the outcomes and the pool's size.
    pub fn desecrate_outcomes(&mut self, h: &mut dyn Host, cur: Cur, s: &State, boss: u32, constrain: u32) -> (Dist, u32) {
        let b = self.bones.take().expect("desecration tables");
        let r = self.boss_draw(h, cur, s, &b, boss, constrain);
        self.bones = Some(b);
        r
    }

    fn boss_draw(&mut self, h: &mut dyn Host, cur: Cur, s: &State, b: &Bones, boss: u32, constrain: u32) -> (Dist, u32) {
        let mut out = Dist::default();
        if !b.desecratable || s.flagged != FLAG_NONE {
            return (out, 0);
        }
        let mask = s.present | s.blocked;
        let mut candidates: Vec<(&BossMod, u32)> = Vec::new();
        for sd in [PREFIX, SUFFIX] {
            if constrain != ANY_SIDE && sd != constrain {
                continue;
            }
            let open = if sd == PREFIX { self.prefix_open_in(s, s.rarity) } else { self.suffix_open_in(s, s.rarity) };
            if !open {
                continue;
            }
            for e in &b.boss[boss as usize][sd as usize] {
                if e.conflict & mask != 0 || !e.rolls {
                    continue;
                }
                candidates.push((e, sd));
            }
        }
        if candidates.is_empty() {
            return (out, 0);
        }
        let p = 1.0 / candidates.len() as f64;
        let lo = s.lo;
        for &(e, sd) in &candidates {
            if e.at >= 0 {
                let i = e.at as u32;
                out.add(self.encode(cur, s.present | (1 << i), s.blocked, s.jp, s.js, FLAG_TARGET + i, s.rarity, s.extra, lo), p);
            } else if e.blocks >= 0 && self.spec.conflict[e.blocks as usize] & mask == 0 {
                // (Beside a mod that keeps the position off already it is plain junk: the TypeScript says why.)
                let i = e.blocks as u32;
                let q = if self.enc.blocked_k > 0 { self.bone_shares(h, sd, 0, e.m, false) } else { Vec::new() };
                let key = |l: u64| self.encode(cur, s.present, s.blocked | (1 << i), s.jp, s.js, FLAG_TARGET + i, s.rarity, s.extra, l);
                self.blocked_lands(&mut out, &key, lo, i, p, &q);
            } else {
                let q = self.bone_shares(h, sd, 0, e.m, false);
                self.flagged_junk_lands(cur, &mut out, s, sd, p, &q);
            }
        }
        let n = candidates.len() as u32;
        (out, n)
    }

    /// `desecrateAnyOutcomes(s, constrainTo, floor, altered)`: a bone's weighted draw, and its candidate mods when
    /// every one of them lands inside the move's outcomes.
    pub fn desecrate_any_outcomes(&mut self, h: &mut dyn Host, cur: Cur, s: &State, constrain: u32, floor: u32, altered: bool) -> (Dist, Option<Offer>) {
        let b = self.bones.take().expect("desecration tables");
        let r = self.any_draw(h, cur, s, &b, constrain, floor, altered);
        self.bones = Some(b);
        r
    }

    #[allow(clippy::too_many_arguments)]
    fn any_draw(&mut self, h: &mut dyn Host, cur: Cur, s: &State, b: &Bones, constrain: u32, floor: u32, altered: bool) -> (Dist, Option<Offer>) {
        let mut out = Dist::default();
        if !b.desecratable || s.flagged != FLAG_NONE {
            return (out, None);
        }
        let prefix_open = constrain != SUFFIX && self.prefix_open_in(s, s.rarity);
        let suffix_open = constrain != PREFIX && self.suffix_open_in(s, s.rarity);
        let mask = s.present | s.blocked;
        let n = self.spec.n;
        let alt = if altered { 2 } else { 0 };
        let mut landing: Vec<u32> = Vec::new();
        let mut landing_mask = 0u32;
        let mut claimed = [0.0f64; 2];
        for i in 0..n {
            let iu = i as usize;
            if mask & (1 << i) != 0 {
                continue;
            }
            let l = &b.positions[iu];
            if !l.src_ok || (l.altered_member && !altered) || self.spec.conflict[iu] & mask != 0 {
                continue;
            }
            let sd = self.spec.side[iu];
            if !(if sd == PREFIX { prefix_open } else { suffix_open }) {
                continue;
            }
            landing.push(i);
            landing_mask |= 1 << i;
            let any = self.num(h, F_ANY, i, floor, 0);
            let sib = self.num(h, F_SIB, i, floor, 1 | alt);
            claimed[sd as usize] += any + sib;
        }
        let pref_total = self.bone_side(h, PREFIX, prefix_open, s.jp, floor, mask, altered, claimed[0], prefix_open && suffix_open);
        let suf_total = self.bone_side(h, SUFFIX, suffix_open, s.js, floor, mask, altered, claimed[1], prefix_open && suffix_open);
        let grand = pref_total + suf_total;
        if grand <= 0.0 {
            return (out, None);
        }
        let mut atoms: Vec<(f64, Dist)> = Vec::new();
        let mut atoms_ok = true;
        let lo = s.lo;
        for &i in &landing {
            let iu = i as usize;
            let succ = self.num(h, F_SUCC, i, floor, 0);
            let below = self.num(h, F_ANY, i, floor, 0) - succ + self.num(h, F_SIB, i, floor, 1 | alt);
            let hit = self.encode(cur, s.present | (1 << i), s.blocked, s.jp, s.js, FLAG_TARGET + i, s.rarity, s.extra, lo);
            let bkey = move |me: &Space, l: u64| me.encode(cur, s.present, s.blocked | (1 << i), s.jp, s.js, FLAG_TARGET + i, s.rarity, s.extra, l);
            if succ > 0.0 {
                out.add(hit, succ / grand);
            }
            if below > 0.0 {
                let q = self.shares_of(h, S_OFF, i, floor, 1 | 2 | if altered { 4 } else { 0 });
                self.blocked_lands(&mut out, &|l| bkey(self, l), lo, i, below / grand, &q);
            }
            for m in &b.positions[iu].members {
                let all = self.num(h, F_MOD_WEIGHT, m.m, floor, 0);
                let good = self.num(h, F_MOD_WEIGHT, m.m, floor, m.min_index);
                let mut d = Dist::default();
                if all > 0.0 {
                    if good > 0.0 {
                        d.add(hit, good);
                    }
                    if all - good > 0.0 {
                        let q = self.shares_of(h, S_MOD_OFF, m.m, m.min_index, floor);
                        self.blocked_lands(&mut d, &|l| bkey(self, l), lo, i, all - good, &q);
                    }
                }
                atoms.push((if all > 0.0 { all } else { 0.0 }, d));
            }
            for sib in &b.positions[iu].siblings {
                if sib.altered && !altered {
                    continue;
                }
                let all = self.num(h, F_MOD_WEIGHT, sib.m, floor, 0);
                let mut d = Dist::default();
                if all > 0.0 {
                    let q = self.shares_of(h, S_MOD_OFF, sib.m, sib.tiers, floor);
                    self.blocked_lands(&mut d, &|l| bkey(self, l), lo, i, all, &q);
                }
                atoms.push((if all > 0.0 { all } else { 0.0 }, d));
            }
        }
        // The junk each side can land.
        struct SideJunk {
            sd: u32,
            total: f64,
            ids: Vec<u32>,
            ws: Vec<f64>,
            /// Per family, what it is held by.
            prior: Vec<f64>,
            /// Per mod, its family's index in `prior`.
            family: Vec<usize>,
            held: i64,
            /// The number of each family in `prior` (`Bones::shuts`).
            seen: Vec<u32>,
            sets: f64,
            few: bool,
        }
        let junk_pref = js_max(0.0, pref_total - claimed[0]);
        let junk_suf = js_max(0.0, suf_total - claimed[1]);
        let mut sides: Vec<SideJunk> = Vec::new();
        for (sd, total, hh) in [(PREFIX, junk_pref, s.jp), (SUFFIX, junk_suf, s.js)] {
            if !(total > 0.0) {
                continue;
            }
            let mut ids = Vec::new();
            let mut ws = Vec::new();
            let mut prior: Vec<f64> = Vec::new();
            let mut family: Vec<usize> = Vec::new();
            let mut seen: Vec<u32> = Vec::new();
            let pools: &[usize] = if altered { &[0, 1, 2] } else { &[0, 1] };
            for &pool in pools {
                for e in &b.junk[sd as usize][pool] {
                    if e.m == NONE || e.wanted_by & landing_mask != 0 || e.in_list || e.conflict & mask != 0 {
                        continue;
                    }
                    let w = self.num(h, F_MOD_WEIGHT, e.m, floor, 0);
                    if w > 0.0 {
                        ids.push(e.m);
                        ws.push(w);
                        let f = seen.iter().position(|&x| x == e.family).unwrap_or_else(|| {
                            seen.push(e.family);
                            prior.push(0.0);
                            prior.len() - 1
                        });
                        family.push(f);
                        if e.normal {
                            prior[f] += self.num(h, F_MOD_WEIGHT, e.m, 0, 0);
                        }
                    }
                }
            }
            let could = prior.iter().filter(|&&x| x > 0.0).count() as i64;
            let held = 0.max(could.min(prior.len() as i64 - 1).min(hh as i64));
            let sets = if held > 0 { choose(could, held) } else { 1.0 };
            sides.push(SideJunk { sd, total, ids, ws, prior, family, held, seen, sets, few: false });
        }
        loop {
            let prod = sides.iter().fold(1.0, |x, y| x * y.sets);
            if prod <= crate::space::OFFER_SCENARIOS {
                break;
            }
            // The first of the largest (a stable sort, descending).
            let mut big: Option<usize> = None;
            for (j, x) in sides.iter().enumerate() {
                if !x.few && big.is_none_or(|bj| x.sets > sides[bj].sets) {
                    big = Some(j);
                }
            }
            let big = &mut sides[big.expect("a side not yet cut down")];
            big.few = true;
            big.sets = if self.spec.junk_families { js_min(big.sets, HELD_FEW as f64) } else { 1.0 };
        }
        let mut scenarios: Vec<(f64, Vec<u32>)> = vec![(1.0, Vec::new())];
        for side in &sides {
            let sd = side.sd;
            let q = self.bone_shares(h, sd, floor, NONE, altered);
            self.flagged_junk_lands(cur, &mut out, s, sd, side.total / grand, &q);
            if side.ws.is_empty() {
                atoms_ok = false;
                continue;
            }
            let lands = self.junk_land_keys(cur, s, sd);
            if side.few && !self.spec.junk_families {
                let q = held_shares(&side.prior, side.held);
                let kept: Vec<f64> = side.ws.iter().enumerate().map(|(j, &w)| w * (1.0 - q[side.family[j]])).collect();
                let sum = kept.iter().fold(0.0, |x, &y| x + y);
                if !(sum > 0.0) {
                    atoms_ok = false;
                    continue;
                }
                for j in 0..side.ids.len() {
                    let m = side.total * kept[j] / sum;
                    let mut d = Dist::default();
                    if m > 0.0 {
                        let q = self.bone_shares(h, sd, floor, side.ids[j], false);
                        junk_lands_at(self.spec.k, &mut d, &lands, m, &q);
                    }
                    atoms.push((if m > 0.0 { m } else { 0.0 }, d));
                }
                continue;
            }
            let mut at: Vec<u32> = Vec::new();
            for j in 0..side.ids.len() {
                let w = side.ws[j];
                let mut d = Dist::default();
                if w > 0.0 {
                    let q = self.bone_shares(h, sd, floor, side.ids[j], false);
                    junk_lands_at(self.spec.k, &mut d, &lands, w, &q);
                }
                atoms.push((if w > 0.0 { w } else { 0.0 }, d));
                at.push(atoms.len() as u32 - 1);
            }
            if side.held == 0 {
                continue;
            }
            let key = (sd | u32::from(side.few) << 1 | u32::from(altered) << 2 | (side.held as u32) << 3, floor, mask, landing_mask);
            let sets = match self.held_sets.get(&key) {
                Some(x) => x.clone(),
                None => {
                    let may: Vec<usize> = (0..side.prior.len()).filter(|&j| side.prior[j] > 0.0).collect();
                    let ws: Vec<f64> = may.iter().map(|&j| side.prior[j]).collect();
                    let shuts: Vec<Vec<u32>> = may.iter().map(|&j| {
                        let shut = &b.shuts[side.seen[j] as usize];
                        (0..side.ws.len()).filter(|&x| shut.contains(&side.seen[side.family[x]])).map(|x| x as u32).collect()
                    }).collect();
                    let mut all = held_sets(&ws, side.held as usize);
                    for set in all.iter_mut() {
                        let mut drop: Vec<u32> = set.1.iter().flat_map(|&j| shuts[j as usize].iter().copied()).collect();
                        drop.sort_unstable();
                        drop.dedup();
                        set.1 = drop;
                    }
                    if side.few {
                        let odds: Vec<f64> = all.iter().map(|x| {
                            let left: Vec<f64> = (0..side.ws.len()).filter(|&j| !x.1.contains(&(j as u32))).map(|j| side.ws[j]).collect();
                            shown_beside(&left, claimed[0] + claimed[1])
                        }).collect();
                        all = held_few(&all, &odds, HELD_FEW);
                    }
                    let made = std::rc::Rc::new(all);
                    self.held_sets.insert(key, made.clone());
                    made
                }
            };
            let mut next = Vec::new();
            for set in sets.iter() {
                for sc in &scenarios {
                    let mut drop = sc.1.clone();
                    drop.extend(set.1.iter().map(|&j| at[j as usize]));
                    next.push((sc.0 * set.0, drop));
                }
            }
            scenarios = next;
        }
        let mut read = Vec::with_capacity(atoms.len());
        for (m, outs) in &atoms {
            let mut sum = 0.0;
            for j in 0..outs.len() {
                if !out.keys.contains(&outs.keys[j]) {
                    atoms_ok = false;
                }
                sum += outs.p[j];
            }
            let shares = if sum > 0.0 { (0..outs.len()).map(|j| (outs.keys[j], outs.p[j] / sum)).collect() } else { Vec::new() };
            read.push((*m, shares));
        }
        let offer = if atoms_ok { Some(Offer { atoms: read, scenarios }) } else { None };
        (out, offer)
    }

    /// `desecrateAnyOutcomes`' `side`: what the draw weighs on `sd`.
    #[allow(clippy::too_many_arguments)]
    fn bone_side(&mut self, h: &mut dyn Host, sd: u32, open: bool, junk_held: u32, floor: u32, mask: u32, altered: bool, claimed: f64, both: bool) -> f64 {
        // Nothing lands on a full side: what its junk took out comes a hair off its pool, and that hair was a fourth mod.
        if !open {
            return 0.0;
        }
        let mut weigh = |me: &mut Space, pool: u32| me.num(h, F_POOL, sd + 2 * pool, floor, mask);
        let normal = weigh(self, 0);
        let des = weigh(self, 1) + if altered { weigh(self, 2) } else { 0.0 };
        if !self.spec.junk_families || junk_held == 0 {
            return normal + des;
        }
        let junk = js_max(0.0, normal + des - claimed);
        let how = if altered { ALTERED_POOL } else { BONE_POOL } | if both { OTHER_OPEN } else { 0 };
        normal + des - js_min(junk, self.num(h, F_JUNK_FAMILY, sd | how << 1, floor, junk_held | mask << 3))
    }
}

/// `junkLandsAt`: bone-placed junk with weight `p` over `keys` (from `junk_land_keys`), split by `q`.
fn junk_lands_at(k: u32, out: &mut Dist, keys: &[State], p: f64, q: &[f64]) {
    let mut rest = 1.0;
    for b in 0..k as usize {
        let qb = q[b];
        if !(qb > 0.0) {
            continue;
        }
        rest -= qb;
        out.add(keys[b], qb * p);
    }
    if rest > 1e-15 {
        out.add(keys[k as usize], rest * p);
    }
}
