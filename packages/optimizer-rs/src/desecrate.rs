//! Desecration (markovActions.ts `desecrateOutcomes`, `desecrateAnyOutcomes`) and the offer arithmetic it uses
//! (markovOffer.ts `choose`, `heldSets`, `heldFew`, `heldFewBy`; bone.ts `carvedCounts`), line for line.

use crate::encoder::Cur;
use crate::space::*;
use crate::state::*;

/// One member of a position: a mod in the host's table and its worst accepted tier.
pub struct Member {
    pub m: u32,
    pub min_index: u32,
    /// A desecrated mod.
    pub carved: bool,
}

/// One same-side sibling of a position (markovSiblings.ts): a mod, its tier count, whether only an Altered
/// Collarbone draws it.
pub struct Sibling {
    pub m: u32,
    pub tiers: u32,
    pub altered: bool,
    pub carved: bool,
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
    pub carved: bool,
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

/// A bone's candidate mods (`OfferMods`), and the scenarios: a side and a set of held junk, with the atoms it takes out.
#[derive(Clone, Debug)]
pub struct Offer {
    pub atoms: Vec<OfferAtom>,
    pub scenarios: Vec<OfferScenario>,
}

/// markovOffer.ts `OfferAtom`: its weight (1 for a desecrated mod), its side, and where it lands (shares of it).
#[derive(Clone, Debug)]
pub struct OfferAtom {
    pub m: f64,
    pub side: u32,
    pub carved: bool,
    pub outs: Vec<(State, f64)>,
}

/// markovOffer.ts `OfferScenario`.
#[derive(Clone, Debug)]
pub struct OfferScenario {
    pub p: f64,
    pub side: u32,
    pub drop: Vec<u32>,
}

/// bone.ts `BONE_CARVED_CHANCE`.
const BONE_CARVED_CHANCE: f64 = 0.08;

/// bone.ts `carvedCounts`.
pub fn carved_counts(carved: usize, ordinary: usize) -> [f64; 4] {
    let most = carved.min(3);
    let mut all = [0.0; 4];
    if most == 0 {
        return [1.0, 0.0, 0.0, 0.0];
    }
    if ordinary == 0 {
        all[most] = 1.0;
        return all;
    }
    if most == 1 {
        return [0.0, 1.0, 0.0, 0.0];
    }
    let c = BONE_CARVED_CHANCE;
    let none = (1.0 - c) * (1.0 - c);
    if most == 2 { [0.0, none, 1.0 - none, 0.0] } else { [0.0, none, 2.0 * c * (1.0 - c), c * c] }
}

/// An offer's mods, `mid`, then its scenarios, as text (rustSpace.ts `offerText`, rustProgram.ts `describeDefs`).
pub fn write_offer(out: &mut String, o: &Offer, mid: &str) {
    use std::fmt::Write;
    for (j, a) in o.atoms.iter().enumerate() {
        if j > 0 {
            out.push(';');
        }
        let _ = write!(out, "{:016x}/{}[", a.m.to_bits(), a.side + if a.carved { 2 } else { 0 });
        for (t, (k, p)) in a.outs.iter().enumerate() {
            if t > 0 {
                out.push(',');
            }
            k.write_key(out);
            let _ = write!(out, "@{:016x}", p.to_bits());
        }
        out.push(']');
    }
    out.push_str(mid);
    for (j, x) in o.scenarios.iter().enumerate() {
        if j > 0 {
            out.push(';');
        }
        let _ = write!(out, "{:016x}/{}/", x.p.to_bits(), x.side);
        for (t, d) in x.drop.iter().enumerate() {
            if t > 0 {
                out.push('.');
            }
            let _ = write!(out, "{}", d);
        }
    }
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

/// `heldFewBy(sets, gone, odds, count)`.
fn held_few_by(sets: &[(f64, Vec<u32>)], gone: &[usize], odds: &[f64], count: usize) -> Vec<(f64, Vec<u32>)> {
    let mut out = Vec::new();
    let mut left = sets.len();
    let mut g = 0;
    while left > 0 {
        let at: Vec<usize> = (0..sets.len()).filter(|&i| gone[i] == g).collect();
        left -= at.len();
        if !at.is_empty() {
            let own: Vec<(f64, Vec<u32>)> = at.iter().map(|&i| sets[i].clone()).collect();
            let of: Vec<f64> = at.iter().map(|&i| odds[i]).collect();
            out.extend(held_few(&own, &of, count));
        }
        g += 1;
    }
    out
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

    /// `desecrateOutcomes(s, boss, constrainTo)`: a boss omen's draw. Returns the outcomes, the pool's size (0 where
    /// the offer can be of either side) and then its candidate mods.
    pub fn desecrate_outcomes(&mut self, h: &mut dyn Host, cur: Cur, s: &State, boss: u32, constrain: u32) -> (Dist, u32, Option<Offer>) {
        let b = self.bones.take().expect("desecration tables");
        let r = self.boss_draw(h, cur, s, &b, boss, constrain);
        self.bones = Some(b);
        r
    }

    fn boss_draw(&mut self, h: &mut dyn Host, cur: Cur, s: &State, b: &Bones, boss: u32, constrain: u32) -> (Dist, u32, Option<Offer>) {
        let mut out = Dist::default();
        if !b.desecratable || s.flagged != FLAG_NONE {
            return (out, 0, None);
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
            return (out, 0, None);
        }
        let both = candidates.iter().any(|c| c.1 != candidates[0].1);
        let mut count = [0usize; 2];
        for c in &candidates {
            count[c.1 as usize] += 1;
        }
        let mut atoms: Vec<OfferAtom> = Vec::new();
        for &(e, sd) in &candidates {
            let p = if both { 0.5 / count[sd as usize] as f64 } else { 1.0 / candidates.len() as f64 };
            self.boss_lands(h, cur, s, e, sd, p, &mut out);
            if both {
                let mut outs = Dist::default();
                self.boss_lands(h, cur, s, e, sd, 1.0, &mut outs);
                atoms.push(OfferAtom { m: 1.0, side: sd, carved: true, outs: outs.keys.iter().copied().zip(outs.p.iter().copied()).collect() });
            }
        }
        if !both {
            let n = candidates.len() as u32;
            return (out, n, None);
        }
        let scenarios = [PREFIX, SUFFIX].iter().map(|&side| OfferScenario { p: 0.5, side, drop: Vec::new() }).collect();
        (out, 0, Some(Offer { atoms, scenarios }))
    }

    /// `desecrateOutcomes`' `lands`: where one of a boss's mods lands, with chance `p`.
    #[allow(clippy::too_many_arguments)]
    fn boss_lands(&mut self, h: &mut dyn Host, cur: Cur, s: &State, e: &BossMod, sd: u32, p: f64, out: &mut Dist) {
        let mask = s.present | s.blocked;
        let lo = s.lo;
        if e.at >= 0 {
            let i = e.at as u32;
            out.add(self.encode(cur, s.present | (1 << i), s.blocked, s.jp, s.js, FLAG_TARGET + i, s.rarity, s.extra, lo), p);
        } else if e.blocks >= 0 && self.spec.conflict[e.blocks as usize] & mask == 0 {
            // (Beside a mod that keeps the position off already it is plain junk: the TypeScript says why.)
            let i = e.blocks as u32;
            let q = if self.enc.blocked_k > 0 { self.bone_shares(h, sd, 0, e.m, false) } else { Vec::new() };
            let key = |l: u64| self.encode(cur, s.present, s.blocked | (1 << i), s.jp, s.js, FLAG_TARGET + i, s.rarity, s.extra, l);
            self.blocked_lands(out, &key, lo, i, p, &q);
        } else {
            let q = self.bone_shares(h, sd, 0, e.m, false);
            self.flagged_junk_lands(cur, out, s, sd, p, &q);
        }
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
        let mask = s.present | s.blocked;
        let lo = s.lo;
        let mut atoms: Vec<OfferAtom> = Vec::new();
        // The TypeScript's `atom`: a mod with no weight here is none, its place kept.
        fn atom(atoms: &mut Vec<OfferAtom>, carved: bool, side: u32, w: f64, d: Dist) {
            let m = if !(w > 0.0) { 0.0 } else if carved { 1.0 } else { w };
            atoms.push(OfferAtom { m, side, carved, outs: d.keys.iter().copied().zip(d.p.iter().copied()).collect() });
        }
        // By side that has something to offer: the sets its held junk can be.
        let mut offering: Vec<(u32, Vec<(f64, Vec<u32>)>)> = Vec::new();
        for sd in [PREFIX, SUFFIX] {
            let open = if sd == PREFIX { self.prefix_open_in(s, s.rarity) } else { self.suffix_open_in(s, s.rarity) };
            if (constrain != ANY_SIDE && constrain != sd) || !open {
                continue;
            }
            let first = atoms.len();
            let mut landing_mask = 0u32;
            for i in 0..self.spec.n {
                let iu = i as usize;
                let l = &b.positions[iu];
                if mask & (1 << i) != 0 || self.spec.side[iu] != sd || !l.src_ok || (l.altered_member && !altered) || self.spec.conflict[iu] & mask != 0 {
                    continue;
                }
                landing_mask |= 1 << i;
                let hit = self.encode(cur, s.present | (1 << i), s.blocked, s.jp, s.js, FLAG_TARGET + i, s.rarity, s.extra, lo);
                let bkey = move |me: &Space, l: u64| me.encode(cur, s.present, s.blocked | (1 << i), s.jp, s.js, FLAG_TARGET + i, s.rarity, s.extra, l);
                for m in &l.members {
                    let good = self.num(h, F_MOD_WEIGHT, m.m, floor, m.min_index);
                    let all = self.num(h, F_MOD_WEIGHT, m.m, floor, 0);
                    let mut d = Dist::default();
                    if all > 0.0 {
                        if good > 0.0 {
                            d.add(hit, good / all);
                        }
                        if all - good > 0.0 {
                            let q = self.shares_of(h, S_MOD_OFF, m.m, m.min_index, floor);
                            self.blocked_lands(&mut d, &|l| bkey(self, l), lo, i, (all - good) / all, &q);
                        }
                    }
                    atom(&mut atoms, m.carved, sd, all, d);
                }
                for sib in &l.siblings {
                    if sib.altered && !altered {
                        continue;
                    }
                    let all = self.num(h, F_MOD_WEIGHT, sib.m, floor, 0);
                    let mut d = Dist::default();
                    if all > 0.0 {
                        let q = self.shares_of(h, S_MOD_OFF, sib.m, sib.tiers, floor);
                        self.blocked_lands(&mut d, &|l| bkey(self, l), lo, i, 1.0, &q);
                    }
                    atom(&mut atoms, sib.carved, sd, all, d);
                }
            }
            let claimed = atoms[first..].iter().fold(0.0, |x, a| x + if a.carved { 0.0 } else { a.m });
            let first_junk = atoms.len();
            // Per family, what it is held by and its number (`Bones::shuts`); per junk mod, its family's index in them.
            let mut prior: Vec<f64> = Vec::new();
            let mut seen: Vec<u32> = Vec::new();
            let mut family: Vec<usize> = Vec::new();
            let lands = self.junk_land_keys(cur, s, sd);
            let pools: &[usize] = if altered { &[0, 1, 2] } else { &[0, 1] };
            for &pool in pools {
                for e in &b.junk[sd as usize][pool] {
                    if e.m == NONE || e.wanted_by & landing_mask != 0 || e.in_list || e.conflict & mask != 0 {
                        continue;
                    }
                    let w = self.num(h, F_MOD_WEIGHT, e.m, floor, 0);
                    if !(w > 0.0) {
                        continue;
                    }
                    let f = seen.iter().position(|&x| x == e.family).unwrap_or_else(|| {
                        seen.push(e.family);
                        prior.push(0.0);
                        prior.len() - 1
                    });
                    let q = self.bone_shares(h, sd, floor, e.m, false);
                    let mut d = Dist::default();
                    junk_lands_at(self.spec.k, &mut d, &lands, 1.0, &q);
                    atom(&mut atoms, e.carved, sd, w, d);
                    family.push(f);
                    if e.normal {
                        prior[f] += self.num(h, F_MOD_WEIGHT, e.m, 0, 0);
                    }
                }
            }
            if !atoms[first..].iter().any(|a| a.m > 0.0) {
                continue;
            }
            let could = prior.iter().filter(|&&x| x > 0.0).count() as i64;
            let held = 0.max(could.min(prior.len() as i64 - 1).min(if sd == PREFIX { s.jp } else { s.js } as i64));
            let mut sets: Vec<(f64, Vec<u32>)> = vec![(1.0, Vec::new())];
            if held > 0 {
                let key = (sd | u32::from(altered) << 1 | (held as u32) << 2, floor, mask, landing_mask);
                let known = self.held_sets.get(&key).cloned();
                let of = known.unwrap_or_else(|| {
                    let may: Vec<usize> = (0..prior.len()).filter(|&j| prior[j] > 0.0).collect();
                    let ws: Vec<f64> = may.iter().map(|&j| prior[j]).collect();
                    let shuts: Vec<Vec<u32>> = may.iter().map(|&j| {
                        let shut = &b.shuts[seen[j] as usize];
                        (0..family.len()).filter(|&x| shut.contains(&seen[family[x]])).map(|x| x as u32).collect()
                    }).collect();
                    let mut all = held_sets(&ws, held as usize);
                    for set in all.iter_mut() {
                        let mut drop: Vec<u32> = set.1.iter().flat_map(|&j| shuts[j as usize].iter().copied()).collect();
                        drop.sort_unstable();
                        drop.dedup();
                        set.1 = drop;
                    }
                    if choose(could, held) > OFFER_SCENARIOS {
                        let junk = &atoms[first_junk..];
                        let gone: Vec<usize> = all.iter().map(|x| x.1.iter().filter(|&&j| junk[j as usize].carved).count()).collect();
                        let odds: Vec<f64> = all.iter().map(|x| {
                            let left: Vec<f64> = (0..junk.len()).filter(|&j| !junk[j].carved && !x.1.contains(&(j as u32))).map(|j| junk[j].m).collect();
                            shown_beside(&left, claimed)
                        }).collect();
                        all = held_few_by(&all, &gone, &odds, HELD_FEW);
                    }
                    let made = std::rc::Rc::new(all);
                    self.held_sets.insert(key, made.clone());
                    made
                });
                sets = of.iter().map(|x| (x.0, x.1.iter().map(|&j| first_junk as u32 + j).collect())).collect();
            }
            offering.push((sd, sets));
        }
        // Where one of the three taken at random lands.
        let mut scenarios: Vec<OfferScenario> = Vec::new();
        let mut share = vec![0.0f64; atoms.len()];
        let sides = offering.len() as f64;
        for (side, sets) in offering {
            let mut left = 0.0;
            let live: Vec<Option<Vec<bool>>> = sets.iter().map(|x| {
                let on: Vec<bool> = atoms.iter().enumerate().map(|(j, a)| a.side == side && a.m > 0.0 && !x.1.contains(&(j as u32))).collect();
                let any = on.contains(&true);
                if any {
                    left += x.0;
                }
                any.then_some(on)
            }).collect();
            for (x, on) in sets.into_iter().zip(live) {
                let Some(on) = on else { continue };
                let p = x.0 / left / sides;
                scenarios.push(OfferScenario { p, side, drop: x.1 });
                let (mut mass, mut carved, mut plain) = (0.0, 0usize, 0usize);
                for (j, a) in atoms.iter().enumerate() {
                    if on[j] {
                        if a.carved {
                            carved += 1;
                        } else {
                            plain += 1;
                            mass += a.m;
                        }
                    }
                }
                let c = carved_counts(carved, plain);
                let hand = (carved + plain).min(3) as f64;
                let bone = (c[1] + 2.0 * c[2] + 3.0 * c[3]) / hand;
                for (j, a) in atoms.iter().enumerate() {
                    if on[j] {
                        share[j] += p * if a.carved { bone / carved as f64 } else { (1.0 - bone) * a.m / mass };
                    }
                }
            }
        }
        for (j, a) in atoms.iter_mut().enumerate() {
            if share[j] > 0.0 {
                for &(k, f) in &a.outs {
                    out.add(k, share[j] * f);
                }
            } else {
                a.m = 0.0;
                a.outs.clear();
            }
        }
        let offer = if out.is_empty() { None } else { Some(Offer { atoms, scenarios }) };
        (out, offer)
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
