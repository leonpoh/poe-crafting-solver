//! A Desecration offer's keep weights (packages/optimizer/src/markovOffer.ts `exactKeep`), each worked out once per
//! thread: by what the offer's table of odds says and the order its outcomes are sorted in.
//!
//! A craft that can start over is solved many times over the same moves, and each solve asked for the same weights
//! again. A store lives as long as the thread's module, not one solve. It is pure: `exactKeep` reads nothing but the
//! table, the outcome count, the offer and the order, and all four are compared in full, so which solve or thread put
//! an answer there never changes one.
//!
//! What `exactKeep` works out from the table alone (which atoms each outcome takes, each scenario's shares, and the
//! factor of every pair of atoms, a division each) is kept with the table: a big craft has under a thousand of them
//! and asks for about a million weights.

use crate::fxhash::{FastMap, FxHasher};
use std::hash::{BuildHasherDefault, Hasher};

/// Words (8 bytes) in one block of kept answers, and an answer's place: block number above, word below.
const BLOCK_SHIFT: u32 = 17;
const BLOCK: usize = 1 << BLOCK_SHIFT;
/// Words of kept answers a thread holds (24 MB, about 200,000 of them) before it lets them go. Where the solve asking
/// still uses half of them it takes more room instead: letting go of what every sweep asks for again worked the same
/// answers out over and over, and a four-prefix Dusk Amulet never finished (2026-12-27).
pub const ANSWER_ROOM: usize = 3 << 20;
/// Words of tables' parts a thread holds (32 MB) before it lets them go. The answers stay: only a new one needs parts.
pub const PART_ROOM: usize = 4 << 20;
/// Words of the tables themselves (16 MB), by the same rule as the answers.
pub const TABLE_ROOM: usize = 2 << 20;
const HEADS: usize = 1 << 17;

/// Scenarios of three offers worked out side by side. Each keeps its own sums in its own order, so its bits; they only
/// share the steps, which are the same in every scenario, and the processor adds to several sums at once.
const LANES: usize = 4;
type Lanes = [f64; LANES];

/// Up to `LANES` scenarios (what the two other offers leave of the pool) of three offers, shares already normalised.
struct Batch {
    /// Which scenario each lane is; the lanes past them hold zeros.
    of: Vec<u32>,
    gg: Lanes,
    q: Lanes,
    r: Lanes,
    m: Vec<Lanes>,
    /// `m·f0`, and the atoms where any lane's is above 0.
    g: Vec<Lanes>,
    alive: Vec<u32>,
    /// `(id[x] + id[j]) / (1 − m[x] − m[j])` at `x·atoms + j`, 0 where `exactKeep` skips the pair.
    pair: Vec<Lanes>,
}

/// A scenario that draws two ordinary mods at most: of a side with desecrated ones, or with fewer than three left.
struct Few {
    of: u32,
    l: f64,
    /// The odds of one, two and three desecrated offers over the ordered picks of that many (0, 0, 0: none), which atoms are
    /// desecrated, and the sums of their shares, the shares' squares and their cubes.
    c: [f64; 3],
    carved: Vec<bool>,
    s: [f64; 3],
    gg: f64,
    q: f64,
    r: f64,
    m: Vec<f64>,
    id: Vec<f64>,
}

/// One table of odds, for `k` outcomes and one offer.
struct Table {
    k: usize,
    offer: i32,
    /// The table's own numbers, to compare against.
    block: Vec<f64>,
    /// Let go when they take too much room, and worked out again from `block`.
    parts: Option<Parts>,
}

/// A table as `exactKeep` reads it.
struct Parts {
    k: usize,
    f0: Vec<f64>,
    out_start: Vec<u32>,
    atom_of: Vec<u32>,
    share: Vec<f64>,
    /// Each scenario's own chance, and where its side's answers start: the suffixes' after the prefixes' where the offer can be of either.
    pr: Vec<(f64, usize)>,
    sides: usize,
    batches: Vec<Batch>,
    few: Vec<Few>,
}

/// `snap`.
#[inline]
fn snap(x: f64) -> f64 {
    if x < 1e-12 { 0.0 } else if x > 1.0 - 1e-12 { 1.0 } else { x }
}

#[inline]
fn share_now(l: f64, g: f64, q: f64, r: f64) -> f64 {
    snap(if l >= 2.0 { g * q - r } else if l == 1.0 { g } else { 1.0 })
}

/// `handShare`.
#[inline]
fn hand_share(l: f64, g: f64, q: f64, r: f64, c: &[f64; 3], s: &[f64; 3]) -> f64 {
    let mut x = 0.0;
    if c[0] > 0.0 {
        x += c[0] * s[0] * if l >= 2.0 { g * q - r } else if l == 1.0 { g } else { 1.0 };
    }
    if c[1] > 0.0 {
        x += c[1] * (s[0] * s[0] - s[1]) * if l >= 1.0 { g } else { 1.0 };
    }
    if c[2] > 0.0 {
        x += c[2] * (s[0] * s[0] * s[0] - 3.0 * s[0] * s[1] + 2.0 * s[2]);
    }
    snap(x)
}

/// `Math.max(0, x)`.
#[inline]
fn max0(x: f64) -> f64 {
    if x.is_nan() { x } else if x > 0.0 { x } else { 0.0 }
}

/// `blockLength`: how many numbers the table at the start of `p` takes.
fn length_of(p: &[f64]) -> usize {
    let mut at = 2;
    for _ in 0..p[0] as usize {
        at += 3 + 2 * p[at + 2] as usize;
    }
    let scenarios = p[at] as usize;
    at += 1;
    for _ in 0..scenarios {
        at += 9 + p[at + 5] as usize;
    }
    at
}

impl Table {
    fn is(&self, block: &[f64], k: usize, offer: i32) -> bool {
        self.k == k && self.offer == offer && self.block.len() == block.len() && self.block.iter().zip(block).all(|(a, b)| a.to_bits() == b.to_bits())
    }
}

impl Parts {
    /// The first half of `exactKeep`, and the parts of its loops that never read the order.
    fn new(block: &[f64], k: usize, offer: i32) -> Parts {
        if offer != 3 {
            panic!("exactKeep: an offer of {offer} (the sums are for three)");
        }
        let atoms = block[0] as usize;
        let sides = block[1] as usize;
        let (mut m0, mut f0, mut kind) = (vec![0.0; atoms], vec![0.0; atoms], vec![0u32; atoms]);
        let mut out_start = vec![0u32; k + 2];
        let mut at = 2;
        for a in 0..atoms {
            let c = block[at + 2] as usize;
            m0[a] = block[at];
            kind[a] = block[at + 1] as u32;
            for e in 0..c {
                out_start[block[at + 3 + 2 * e] as usize + 2] += 1;
                f0[a] += block[at + 4 + 2 * e];
            }
            at += 3 + 2 * c;
        }
        for j in 0..k {
            out_start[j + 2] += out_start[j + 1];
        }
        let entries = out_start[k + 1] as usize;
        let (mut atom_of, mut share) = (vec![0u32; entries], vec![0.0; entries]);
        let mut at = 2;
        for a in 0..atoms {
            let c = block[at + 2] as usize;
            for e in 0..c {
                let j = block[at + 3 + 2 * e] as usize;
                let slot = out_start[j + 1] as usize;
                out_start[j + 1] += 1;
                atom_of[slot] = a as u32;
                share[slot] = block[at + 4 + 2 * e];
            }
            at += 3 + 2 * c;
        }
        let mut pr = Vec::new();
        let mut batches: Vec<Batch> = Vec::new();
        let mut few = Vec::new();
        let count = block[at] as usize;
        at += 1;
        for _ in 0..count {
            let chance = block[at];
            let side = block[at + 1] as u32;
            let c = [block[at + 2], block[at + 3], block[at + 4]];
            let d = block[at + 5] as usize;
            let mut m: Vec<f64> = (0..atoms).map(|a| if kind[a] & 1 == side { m0[a] } else { 0.0 }).collect();
            for e in 0..d {
                m[block[at + 6 + e] as usize] = 0.0;
            }
            let (gg, mut q, mut r) = (block[at + 6 + d], block[at + 7 + d], block[at + 8 + d]);
            at += 9 + d;
            let mut live = 0usize;
            let mut mass = 0.0;
            let mut carved = vec![false; atoms];
            let mut sums = [0.0f64; 3];
            for a in 0..atoms {
                if !(m[a] > 0.0) {
                    continue;
                }
                if kind[a] < 2 {
                    mass += m[a];
                    live += 1;
                    continue;
                }
                let f = f0[a];
                m[a] = 0.0;
                carved[a] = true;
                sums[0] += f;
                sums[1] += f * f;
                sums[2] += f * f * f;
            }
            let hand = c.iter().any(|&x| x > 0.0);
            if (!hand && !(mass > 0.0)) || !(chance > 0.0) {
                continue;
            }
            let mut id = vec![0.0; atoms];
            if mass > 0.0 {
                for a in 0..atoms {
                    m[a] /= mass;
                    id[a] = if m[a] < 1.0 { 1.0 / (1.0 - m[a]) } else { 0.0 };
                }
            }
            let l = live.min(if hand { 2 } else { 3 }) as f64;
            let of = pr.len() as u32;
            pr.push((chance, if sides == 2 && side == 1 { k } else { 0 }));
            if l < 3.0 {
                if l == 2.0 {
                    q = 0.0;
                    r = 0.0;
                    for a in 0..atoms {
                        let gv = m[a] * f0[a];
                        q += gv * id[a];
                        r += gv * gv * id[a];
                    }
                }
                few.push(Few { of, l, c, carved, s: sums, gg, q, r, m, id });
                continue;
            }
            if batches.last().is_none_or(|b| b.of.len() == LANES) {
                let zeros = vec![[0.0; LANES]; atoms];
                batches.push(Batch {
                    of: Vec::new(), gg: [0.0; LANES], q: [0.0; LANES], r: [0.0; LANES], m: zeros.clone(), g: zeros, alive: Vec::new(),
                    pair: vec![[0.0; LANES]; atoms * atoms],
                });
            }
            let b = batches.last_mut().unwrap();
            let i = b.of.len();
            b.of.push(of);
            (b.gg[i], b.q[i], b.r[i]) = (gg, q, r);
            for x in 0..atoms {
                b.m[x][i] = m[x];
                b.g[x][i] = m[x] * f0[x];
                let dx = 1.0 - m[x];
                for j in 0..atoms {
                    let dxj = dx - m[j];
                    if j != x && dxj > 1e-15 {
                        b.pair[x * atoms + j][i] = (id[x] + id[j]) / dxj;
                    }
                }
            }
        }
        for b in &mut batches {
            b.alive = (0..atoms as u32).filter(|&a| b.g[a as usize].iter().any(|&g| g > 0.0)).collect();
        }
        Parts { k, f0, out_start, atom_of, share, pr, sides, batches, few }
    }

    fn words(&self) -> usize {
        let atoms = self.f0.len();
        2 * self.share.len() + self.k + atoms
            + self.batches.len() * (LANES * (atoms * atoms + 2 * atoms + 3) + atoms) + self.few.len() * (2 * atoms + 16)
    }

    /// The second half of `exactKeep`: `order[r]` is the r-th cheapest outcome; fills `w[0..k]`, for each side.
    fn weigh(&self, order: &[i32], w: &mut [f64], s: &mut Work) {
        let k = self.k;
        if k == 0 {
            return;
        }
        // What each outcome in turn takes from its atoms: the same in every scenario.
        s.f.clear();
        s.f.extend_from_slice(&self.f0);
        s.steps.clear();
        s.ends.clear();
        for &idx in &order[..k - 1] {
            for e in self.out_start[idx as usize] as usize..self.out_start[idx as usize + 1] as usize {
                let x = self.atom_of[e];
                let from = s.f[x as usize];
                let mut to = from - self.share[e];
                if to < 1e-12 {
                    to = 0.0;
                }
                if to != from {
                    s.f[x as usize] = to;
                    s.steps.push(Step { x, from, to });
                }
            }
            s.ends.push(s.steps.len() as u32);
        }
        s.ws.resize((k * self.pr.len()).max(s.ws.len()), 0.0);
        for b in &self.batches {
            self.weigh_batch(b, order, s);
        }
        for f in &self.few {
            self.weigh_few(f, order, s);
        }
        w[..k * self.sides].fill(0.0);
        for (i, &(pr, from)) in self.pr.iter().enumerate() {
            for (x, &y) in w[from..from + k].iter_mut().zip(&s.ws[i * k..(i + 1) * k]) {
                *x += pr * y;
            }
        }
    }

    fn weigh_batch(&self, b: &Batch, order: &[i32], s: &mut Work) {
        let (k, atoms) = (self.k, self.f0.len());
        s.g.clear();
        s.g.extend_from_slice(&b.g);
        s.alive.clear();
        s.alive.extend_from_slice(&b.alive);
        let (mut gg, mut q, mut r) = (b.gg, b.q, b.r);
        let now = |gg: &Lanes, q: &Lanes, r: &Lanes| -> Lanes { std::array::from_fn(|i| share_now(3.0, gg[i], q[i], r[i])) };
        let mut prev = now(&gg, &q, &r);
        let mut at = 0usize;
        for (rank, &end) in s.ends.iter().enumerate() {
            for step in &s.steps[at..end as usize] {
                let x = step.x as usize;
                let go: Lanes = std::array::from_fn(|i| b.m[x][i] * step.from);
                let gn: Lanes = std::array::from_fn(|i| b.m[x][i] * step.to);
                s.g[x] = gn;
                let pair = &b.pair[x * atoms..(x + 1) * atoms];
                let g = &s.g[..atoms];
                let (mut dq, mut dr) = ([0.0; LANES], [0.0; LANES]);
                // A pair `exactKeep` skips, and an atom with nothing left, add +0 to sums never below 0: no bit moves.
                for &j in &s.alive {
                    // SAFETY: every index in `alive` is an atom (< atoms), the length of both slices.
                    let (gj, c) = unsafe { (g.get_unchecked(j as usize), pair.get_unchecked(j as usize)) };
                    for i in 0..LANES {
                        let t = gj[i] * c[i];
                        dq[i] += t;
                        dr[i] += t * (gj[i] + gn[i] + go[i]);
                    }
                }
                if step.to == 0.0 {
                    s.alive.retain(|&j| j as usize != x);
                }
                for i in 0..LANES {
                    let d = gn[i] - go[i];
                    gg[i] += d;
                    q[i] += d * dq[i];
                    r[i] += d * dr[i];
                }
            }
            at = end as usize;
            let next = now(&gg, &q, &r);
            for (i, &of) in b.of.iter().enumerate() {
                s.ws[of as usize * k + order[rank] as usize] = max0(prev[i] - next[i]);
            }
            prev = next;
        }
        for (i, &of) in b.of.iter().enumerate() {
            s.ws[of as usize * k + order[k - 1] as usize] = prev[i];
        }
    }

    fn weigh_few(&self, b: &Few, order: &[i32], s: &mut Work) {
        let ws = &mut s.ws[b.of as usize * self.k..(b.of as usize + 1) * self.k];
        let (mut gg, mut q, mut r) = (b.gg, b.q, b.r);
        let mut s123 = b.s;
        let hand = b.c.iter().any(|&x| x > 0.0);
        let now = |gg: f64, q: f64, r: f64, s: &[f64; 3]| if hand { hand_share(b.l, gg, q, r, &b.c, s) } else { share_now(b.l, gg, q, r) };
        let mut prev = now(gg, q, r, &s123);
        let mut at = 0usize;
        for (rank, &end) in s.ends.iter().enumerate() {
            for step in &s.steps[at..end as usize] {
                let x = step.x as usize;
                if b.carved[x] {
                    let (f0, f) = (step.from, step.to);
                    s123[0] += f - f0;
                    s123[1] += f * f - f0 * f0;
                    s123[2] += f * f * f - f0 * f0 * f0;
                    continue;
                }
                let go = b.m[x] * step.from;
                let gn = b.m[x] * step.to;
                gg += gn - go;
                if b.l == 2.0 {
                    q += (gn - go) * b.id[x];
                    r += (gn * gn - go * go) * b.id[x];
                }
            }
            at = end as usize;
            let next = now(gg, q, r, &s123);
            ws[order[rank] as usize] = max0(prev - next);
            prev = next;
        }
        ws[order[self.k - 1] as usize] = prev;
    }
}

/// One outcome taking its share of atom `x`: what the atom had left before and after.
struct Step {
    x: u32,
    from: f64,
    to: f64,
}

/// `weigh`'s own arrays, kept between calls.
struct Work {
    f: Vec<f64>,
    steps: Vec<Step>,
    /// Where each outcome's steps end, the last outcome left out.
    ends: Vec<u32>,
    g: Vec<Lanes>,
    alive: Vec<u32>,
    ws: Vec<f64>,
}

/// One thread's tables and answers. An answer is `next | table << 32`, its order, two to a word, then its `k` weights for each side.
pub struct Store {
    /// Changes whenever answers or tables are let go: a place or a table number is good for one epoch.
    epoch: u32,
    tables: Vec<Table>,
    by_hash: FastMap<u64, Vec<u32>>,
    table_words: usize,
    part_words: usize,
    heads: Vec<u32>,
    blocks: Vec<Vec<u64>>,
    at_block: usize,
    at_word: usize,
    work: Work,
    /// `ANSWER_ROOM` (more once a solve needed it), `PART_ROOM` and `TABLE_ROOM`; a test lowers them (lib.rs `keeps_room`), to see a
    /// store fill up on a small craft.
    pub answer_room: usize,
    pub part_room: usize,
    pub table_room: usize,
    /// Answers worked out, not found (the tests read it).
    pub worked: u32,
}

/// What one solve knows of the store: each move's table, by where its odds lie, and each move's last answer.
#[derive(Default)]
pub struct Seen {
    epoch: u32,
    tables: FastMap<u64, u32>,
    last: FastMap<u32, u32>,
}
/// Moves a solve remembers the last answer of.
const LAST: usize = 200_000;

impl Seen {
    fn follow(&mut self, epoch: u32) {
        if self.epoch != epoch {
            self.epoch = epoch;
            self.tables.clear();
            self.last.clear();
        }
    }
}

const fn hasher() -> BuildHasherDefault<FxHasher> {
    BuildHasherDefault::new()
}

/// The order of the answer in `e`, as the `k` numbers it is.
#[inline(always)]
fn order_in(e: &[u64], k: usize) -> &[i32] {
    let words = &e[1..1 + k.div_ceil(2)];
    // SAFETY: `words` holds at least 4·k bytes, aligned to 8, written as i32s by `keep`.
    unsafe { std::slice::from_raw_parts(words.as_ptr() as *const i32, k) }
}
#[inline(always)]
fn weights_in(e: &[u64], k: usize, all: usize) -> &[f64] {
    let from = 1 + k.div_ceil(2);
    let words = &e[from..from + all];
    // SAFETY: the same words, read as the f64s `keep` wrote.
    unsafe { std::slice::from_raw_parts(words.as_ptr() as *const f64, all) }
}

fn head_of(table: u32, order: &[i32]) -> usize {
    let mut h = FxHasher::default();
    h.write_u32(table);
    let mut two = order.chunks_exact(2);
    for p in &mut two {
        h.write_u64(p[0] as u32 as u64 | (p[1] as u32 as u64) << 32);
    }
    for &x in two.remainder() {
        h.write_u32(x as u32);
    }
    (h.finish() >> 40) as usize & (HEADS - 1)
}

impl Store {
    pub const fn new() -> Store {
        Store {
            epoch: 1,
            tables: Vec::new(),
            by_hash: FastMap::with_hasher(hasher()),
            table_words: 0,
            part_words: 0,
            heads: Vec::new(),
            blocks: Vec::new(),
            at_block: 0,
            at_word: 1,
            work: Work { f: Vec::new(), steps: Vec::new(), ends: Vec::new(), g: Vec::new(), alive: Vec::new(), ws: Vec::new() },
            answer_room: ANSWER_ROOM,
            part_room: PART_ROOM,
            table_room: TABLE_ROOM,
            worked: 0,
        }
    }

    #[inline(always)]
    fn entry(&self, at: u32) -> &[u64] {
        &self.blocks[(at >> BLOCK_SHIFT) as usize][at as usize & (BLOCK - 1)..]
    }

    /// Every answer let go, the blocks kept to write over.
    fn drop_answers(&mut self) {
        self.epoch = self.epoch.wrapping_add(1);
        self.heads.fill(0);
        self.at_block = 0;
        // Place 0 means none.
        self.at_word = 1;
    }

    /// Every table let go, and so every answer.
    pub fn start_over(&mut self) {
        self.tables.clear();
        self.by_hash.clear();
        self.table_words = 0;
        self.part_words = 0;
        self.drop_answers();
    }

    fn table_of(&mut self, seen: &Seen, block: &[f64], k: usize, offer: i32) -> u32 {
        let block = &block[..length_of(block)];
        let mut h = FxHasher::default();
        h.write_usize(k);
        h.write_u32(offer as u32);
        for x in block {
            h.write_u64(x.to_bits());
        }
        let h = h.finish();
        if let Some(&t) = self.by_hash.get(&h).and_then(|b| b.iter().find(|&&t| self.tables[t as usize].is(block, k, offer))) {
            return t;
        }
        if self.table_words + block.len() > self.table_room && seen.tables.len() * 2 < self.tables.len() {
            self.start_over();
        }
        self.table_words += block.len();
        self.tables.push(Table { k, offer, block: block.to_vec(), parts: None });
        let t = (self.tables.len() - 1) as u32;
        self.by_hash.entry(h).or_default().push(t);
        t
    }

    /// `exactKeep` of `table` and `order`, worked out.
    fn work_out(&mut self, table: usize, order: &[i32], w: &mut [f64]) {
        if self.tables[table].parts.is_none() {
            let t = &self.tables[table];
            let parts = Parts::new(&t.block, t.k, t.offer);
            let words = parts.words();
            if self.part_words + words > self.part_room {
                for t in &mut self.tables {
                    t.parts = None;
                }
                self.part_words = 0;
            }
            self.part_words += words;
            self.tables[table].parts = Some(parts);
        }
        self.tables[table].parts.as_ref().unwrap().weigh(order, w, &mut self.work);
        self.worked = self.worked.wrapping_add(1);
    }

    /// Whether the solve asking still uses half the answers kept: the last one of each of its moves.
    fn in_use(&self, seen: &Seen) -> bool {
        let words = |at: u32| {
            let t = &self.tables[(self.entry(at)[0] >> 32) as usize];
            1 + t.k * t.block[1] as usize + t.k.div_ceil(2)
        };
        seen.last.values().map(|&at| words(at)).sum::<usize>() * 2 > self.answer_room
    }

    /// Keeps `w` for `table` and `order`; its place, or 0 where it is too long to keep.
    fn keep(&mut self, seen: &Seen, head: usize, table: u32, order: &[i32], w: &[f64]) -> u32 {
        let k = order.len();
        let from = 1 + k.div_ceil(2);
        let len = from + w.len();
        if len >= BLOCK {
            return 0;
        }
        if self.at_word + len > BLOCK {
            self.at_block += 1;
            self.at_word = 0;
        }
        if (self.at_block << BLOCK_SHIFT) + self.at_word + len > self.answer_room {
            if self.in_use(seen) {
                self.answer_room *= 2;
            } else {
                self.drop_answers();
            }
        }
        if self.at_block == self.blocks.len() {
            self.blocks.push(vec![0; BLOCK]);
        }
        let at = (self.at_block << BLOCK_SHIFT | self.at_word) as u32;
        let e = &mut self.blocks[self.at_block][self.at_word..self.at_word + len];
        e[0] = self.heads[head] as u64 | (table as u64) << 32;
        for (x, y) in e[from..].iter_mut().zip(w) {
            *x = y.to_bits();
        }
        // SAFETY: the `k.div_ceil(2)` words of `e` from its second hold 4·k bytes and more.
        unsafe { std::slice::from_raw_parts_mut(e[1..from].as_mut_ptr() as *mut i32, k) }.copy_from_slice(order);
        self.heads[head] = at;
        self.at_word += len;
        at
    }

    /// `exactKeep` of move `m`, whose table starts at `odds[block]`, for the outcomes in `order`: into `w[..k]`, or `w[..2·k]`
    /// where the offer can be of either side (`exactKeep`).
    /// `chunk` and `block` say where the table lies; within one solve that is always the same table.
    #[allow(clippy::too_many_arguments)]
    pub fn weights(&mut self, seen: &mut Seen, m: u32, odds: &[f64], chunk: i32, block: usize, offer: i32, order: &[i32], w: &mut [f64]) {
        let k = order.len();
        let all = k * odds[block + 1] as usize;
        seen.follow(self.epoch);
        if let Some(&at) = seen.last.get(&m) {
            let e = self.entry(at);
            if order_in(e, k) == order {
                w[..all].copy_from_slice(weights_in(e, k, all));
                return;
            }
        }
        if self.heads.is_empty() {
            self.heads = vec![0; HEADS];
        }
        let place = (chunk as u64) << 32 | block as u64;
        let table = match seen.tables.get(&place) {
            Some(&t) if self.tables[t as usize].k == k && self.tables[t as usize].offer == offer => t,
            _ => {
                let t = self.table_of(seen, &odds[block..], k, offer);
                seen.follow(self.epoch);
                seen.tables.insert(place, t);
                t
            }
        };
        let head = head_of(table, order);
        let mut at = self.heads[head];
        while at != 0 {
            let e = self.entry(at);
            if (e[0] >> 32) as u32 == table && order_in(e, k) == order {
                w[..all].copy_from_slice(weights_in(e, k, all));
                break;
            }
            at = e[0] as u32;
        }
        if at == 0 {
            self.work_out(table as usize, order, w);
            at = self.keep(seen, head, table, order, &w[..all]);
            // Letting the answers go keeps the tables, so what this solve knows of them would still be right: it is found again.
            seen.follow(self.epoch);
        }
        if at != 0 && (seen.last.len() < LAST || seen.last.contains_key(&m)) {
            seen.last.insert(m, at);
        }
    }
}

thread_local! {
    pub static STORE: std::cell::RefCell<Store> = const { std::cell::RefCell::new(Store::new()) };
}
