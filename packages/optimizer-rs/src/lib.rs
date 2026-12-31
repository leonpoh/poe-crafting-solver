//! The true-cost solver's linear solves (packages/optimizer/src/chainByLoops.ts, denseSolve.ts, sparseSolve.ts)
//! in Rust, built to WebAssembly and loaded by packages/optimizer/src/rustKernel.ts.
//!
//! Every function here is a line-for-line port of its TypeScript original: the same operations on the same
//! numbers in the same order, so every answer is the same to the last bit (IEEE-754 f64 arithmetic is exact
//! to the standard in both, and neither fuses a multiply and an add). The one function whose result the
//! standard leaves to the engine, `Math.hypot`, is not reimplemented: it is imported from the host, so the
//! Rust solve calls the very function the TypeScript solve calls. The A/B test
//! (packages/optimizer/src/rustKernel.test.ts) checks the two bit for bit.

pub mod dense;
pub mod loops;
pub mod sparse;
pub mod state;
pub mod encoder;
pub mod space;
pub mod desecrate;
pub mod forgemark;
pub mod actions;
pub mod adds;
pub mod build;
pub mod keeps;
pub mod solve;
pub mod evaluate;
pub mod push;
pub mod fxhash;

#[cfg(target_arch = "wasm32")]
mod host {
    #[link(wasm_import_module = "host")]
    extern "C" {
        /// The host's `Math.hypot`: its result is the engine's to choose (ECMA-262 says "implementation-approximated").
        pub fn hypot(a: f64, b: f64) -> f64;
        /// The host's `a ** b`, also engine-defined.
        pub fn pow(a: f64, b: f64) -> f64;
        /// An action space's question (rustKernel.ts `spaceHost`): see space.rs `F_*`.
        pub fn space_num(space: u32, f: u32, a: u32, b: u32, c: u32) -> f64;
        /// An action space's shares (`S_*`), written to `out` (room for `cap`); returns how many.
        pub fn space_shares(space: u32, f: u32, a: u32, b: u32, c: u32, out: *mut f64, cap: u32) -> u32;
        /// A state's worth to a move's gate (actions.rs `W_*`), the state by its key's UTF-8 bytes.
        pub fn space_worth(space: u32, kind: u32, key: *const u8, len: u32) -> f64;
        /// A state's number in the lattice being built, by its key's UTF-8 bytes; -1 outside it.
        pub fn space_index(space: u32, key: *const u8, len: u32) -> i32;
    }
}

/// `Math.hypot(a, b)` as the host computes it.
#[inline]
pub fn hypot(a: f64, b: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    {
        unsafe { host::hypot(a, b) }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        a.hypot(b)
    }
}

/// `a ** b` as the host computes it.
#[inline]
pub fn pow(a: f64, b: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    {
        unsafe { host::pow(a, b) }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        a.powf(b)
    }
}

/// `Number.isFinite`.
#[inline(always)]
pub fn finite(x: f64) -> bool {
    x.is_finite()
}

// ── The WebAssembly interface: raw pointers into this module's memory, filled and read by rustKernel.ts. ──

/// `bytes` of memory, 8-aligned, for the host to fill. Never null for a size under the memory's limit.
#[no_mangle]
pub extern "C" fn kernel_alloc(bytes: usize) -> *mut u8 {
    let n = bytes.div_ceil(8).max(1);
    let mut v: Vec<u64> = Vec::new();
    if v.try_reserve_exact(n).is_err() || v.capacity() != n {
        return std::ptr::null_mut();
    }
    let p = v.as_mut_ptr() as *mut u8;
    std::mem::forget(v);
    p
}

/// Gives back what `kernel_alloc(bytes)` returned.
///
/// # Safety
/// `ptr` must come from `kernel_alloc` with the same `bytes`.
#[no_mangle]
pub unsafe extern "C" fn kernel_free(ptr: *mut u8, bytes: usize) {
    let n = bytes.div_ceil(8).max(1);
    drop(Vec::from_raw_parts(ptr as *mut u64, 0, n));
}

/// `solveByLoops` (chainByLoops.ts) on a chain of `m` unknowns whose transitions are `start[m]` long. `x` is read
/// (a sparse loop's first guess) and written; `stats` gets loops, largest, sparse. 1 for true, 0 for false.
///
/// # Safety
/// The pointers must hold `m + 1`, `start[m]`, `start[m]`, `m`, `m`, `m` and 3 elements.
#[no_mangle]
pub unsafe extern "C" fn kernel_solve_by_loops(
    m: usize,
    start: *const i32,
    to: *const i32,
    p: *const f64,
    diag: *const f64,
    b: *const f64,
    x: *mut f64,
    stats: *mut u32,
) -> u32 {
    let start = std::slice::from_raw_parts(start, m + 1);
    let nnz = start[m].max(0) as usize;
    let chain = loops::LoopChain {
        m,
        start,
        to: std::slice::from_raw_parts(to, nnz),
        p: std::slice::from_raw_parts(p, nnz),
        diag: std::slice::from_raw_parts(diag, m),
    };
    let mut st = loops::LoopStats::default();
    let ok = loops::solve_by_loops(&chain, [std::slice::from_raw_parts(b, m)], [std::slice::from_raw_parts_mut(x, m)], &mut st);
    let out = std::slice::from_raw_parts_mut(stats, 3);
    out[0] = st.loops as u32;
    out[1] = st.largest as u32;
    out[2] = st.sparse as u32;
    ok as u32
}

/// `kernel_solve_by_loops` for two constant sides at once, `b` and `x` each holding one after the other: the answers of
/// two calls, to the last bit, with the chain's loops, matrices and factors worked out once.
///
/// # Safety
/// The pointers must hold `m + 1`, `start[m]`, `start[m]`, `m`, `2m` and `2m` elements.
#[no_mangle]
pub unsafe extern "C" fn kernel_solve_by_loops_pair(
    m: usize,
    start: *const i32,
    to: *const i32,
    p: *const f64,
    diag: *const f64,
    b: *const f64,
    x: *mut f64,
) -> u32 {
    let start = std::slice::from_raw_parts(start, m + 1);
    let nnz = start[m].max(0) as usize;
    let chain = loops::LoopChain {
        m,
        start,
        to: std::slice::from_raw_parts(to, nnz),
        p: std::slice::from_raw_parts(p, nnz),
        diag: std::slice::from_raw_parts(diag, m),
    };
    let (b1, b2) = std::slice::from_raw_parts(b, 2 * m).split_at(m);
    let (x1, x2) = std::slice::from_raw_parts_mut(x, 2 * m).split_at_mut(m);
    loops::solve_by_loops(&chain, [b1, b2], [x1, x2], &mut loops::LoopStats::default()) as u32
}

/// `solveDenseInPlace` (denseSolve.ts): `a` is `m × m` row-major, `rhs` holds `nrhs` right-hand sides of `m`, one
/// after another. 1 for true, 0 for false.
///
/// # Safety
/// `a` must hold `m * m` elements and `rhs` `m * nrhs`.
#[no_mangle]
pub unsafe extern "C" fn kernel_solve_dense(a: *mut f64, m: usize, rhs: *mut f64, nrhs: usize) -> u32 {
    let a = std::slice::from_raw_parts_mut(a, m * m);
    let rhs = std::slice::from_raw_parts_mut(rhs, m * nrhs);
    dense::solve_dense_in_place(a, m, rhs, nrhs) as u32
}

/// `solveSparse` (sparseSolve.ts) on an `n × n` matrix with `row_start[n]` entries; with `deflated_only` set, the
/// deflated solve alone (`solveDeflated` after `ilu0`), which GMRES rarely hands over to, so the A/B test can reach
/// it. `x` is the first guess and gets the answer. 1 for true, 0 for false.
///
/// # Safety
/// The pointers must hold `n + 1`, `row_start[n]`, `row_start[n]`, `n` and `n` elements.
#[no_mangle]
pub unsafe extern "C" fn kernel_solve_sparse(
    n: usize,
    row_start: *const i32,
    col: *const i32,
    val: *const f64,
    b: *const f64,
    x: *mut f64,
    deflated_only: u32,
) -> u32 {
    let row_start = std::slice::from_raw_parts(row_start, n + 1);
    let nnz = row_start[n].max(0) as usize;
    let a = sparse::SparseMatrix {
        n,
        row_start,
        col: std::slice::from_raw_parts(col, nnz),
        val: std::slice::from_raw_parts(val, nnz),
    };
    let b = std::slice::from_raw_parts(b, n);
    let x = std::slice::from_raw_parts_mut(x, n);
    if deflated_only == 0 {
        return sparse::solve_sparse(&a, b, x) as u32;
    }
    match sparse::ilu0_checked(&a) {
        Some(f) => sparse::solve_deflated(&a, &f, b, x) as u32,
        None => 2,
    }
}

/// For the A/B test of state keys: reads `count` states of 11 u64 fields each (present, blocked, jp, js, flagged,
/// rarity, extra, lo, frac, unknown, mark) and writes their keys, one per line, into `out` (`cap` bytes). Returns the
/// bytes written, or `cap + 1` when they do not fit. Every key is also parsed back and must give the same state.
///
/// # Safety
/// `fields` must hold `11 * count` elements and `out` `cap` bytes.
#[no_mangle]
pub unsafe extern "C" fn kernel_state_keys(fields: *const u64, count: usize, out: *mut u8, cap: usize) -> usize {
    let f = std::slice::from_raw_parts(fields, 11 * count);
    let mut text = String::new();
    for c in 0..count {
        let g = &f[11 * c..11 * c + 11];
        let s = state::State {
            present: g[0] as u32,
            blocked: g[1] as u32,
            jp: g[2] as u32,
            js: g[3] as u32,
            flagged: g[4] as u32,
            rarity: g[5] as u8,
            extra: g[6] as i64 as i32,
            lo: g[7],
            frac: g[8] as u32,
            unknown: g[9] != 0,
            mark: g[10] != 0,
            pend: g[10].saturating_sub(1) as u8,
        };
        let start = text.len();
        s.write_key(&mut text);
        let back = state::State::parse(&text[start..]).expect("a key parses");
        let mut again = String::new();
        back.write_key(&mut again);
        assert!(again == text[start..], "a key reads back as itself");
        text.push('\n');
    }
    if text.len() > cap {
        return cap + 1;
    }
    std::ptr::copy_nonoverlapping(text.as_ptr(), out, text.len());
    text.len()
}

/// For the A/B test of `encoderFor`: classes as `[count, len, members..., len, members...]`, then `count` inputs of 8
/// u64 fields (present, blocked, jp, js, flagged, rarity, extra, lo); writes each canonical key, one per line.
///
/// # Safety
/// The pointers must hold what they describe, `out` `cap` bytes.
#[no_mangle]
pub unsafe extern "C" fn kernel_canonical_keys(spec: *const u32, spec_len: usize, lines: u32, fields: *const u64, count: usize, out: *mut u8, cap: usize) -> usize {
    let spec = std::slice::from_raw_parts(spec, spec_len);
    let mut classes = Vec::new();
    let mut at = 1;
    for _ in 0..spec[0] {
        let len = spec[at] as usize;
        classes.push(spec[at + 1..at + 1 + len].to_vec());
        at += 1 + len;
    }
    let enc = encoder::Canonical::new(classes, lines);
    let f = std::slice::from_raw_parts(fields, 8 * count);
    let mut text = String::new();
    for c in 0..count {
        let g = &f[8 * c..8 * c + 8];
        enc.encode(g[0] as u32, g[1] as u32, g[2] as u32, g[3] as u32, g[4] as u32, g[5] as u8, g[6] as i64 as i32, g[7]).write_key(&mut text);
        text.push('\n');
    }
    if text.len() > cap {
        return cap + 1;
    }
    std::ptr::copy_nonoverlapping(text.as_ptr(), out, text.len());
    text.len()
}

// ── Action spaces (space.rs), held here between calls and named by number. ──

struct WasmHost;

impl space::Host for WasmHost {
    #[allow(unused_variables)]
    fn num(&mut self, sp: u32, f: u32, a: u32, b: u32, c: u32) -> f64 {
        #[cfg(target_arch = "wasm32")]
        {
            unsafe { host::space_num(sp, f, a, b, c) }
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            panic!("no host outside WebAssembly")
        }
    }
    #[allow(unused_variables)]
    fn shares(&mut self, sp: u32, f: u32, a: u32, b: u32, c: u32, out: &mut [f64]) -> usize {
        #[cfg(target_arch = "wasm32")]
        {
            unsafe { host::space_shares(sp, f, a, b, c, out.as_mut_ptr(), out.len() as u32) as usize }
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            panic!("no host outside WebAssembly")
        }
    }
    #[allow(unused_variables)]
    fn worth(&mut self, sp: u32, kind: u32, key: &str) -> f64 {
        #[cfg(target_arch = "wasm32")]
        {
            unsafe { host::space_worth(sp, kind, key.as_ptr(), key.len() as u32) }
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            panic!("no host outside WebAssembly")
        }
    }
    #[allow(unused_variables)]
    fn index(&mut self, sp: u32, key: &str) -> i32 {
        #[cfg(target_arch = "wasm32")]
        {
            unsafe { host::space_index(sp, key.as_ptr(), key.len() as u32) }
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            panic!("no host outside WebAssembly")
        }
    }
}

thread_local! {
    static SPACES: std::cell::RefCell<Vec<Option<space::Space>>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// A new action space from its spec (rustKernel.ts `rustSpace` lays it out): `[n, capPrefix, capSuffix, junkFamilies,
/// K, flagK, blockedK, afterFracture, canonical lines, class count, magicPrefix, magicSuffix, (len, members...)..., then per position: side,
/// rollable, conflict, fractured; then the K
/// lines, each position's level and ALCHEMY_MOD_COUNT; then
/// what `space_new` reads below]`. Returns its number, which the host's questions carry.
///
/// # Safety
/// `spec` must hold `len` elements laid out as above.
#[no_mangle]
pub unsafe extern "C" fn space_new(spec: *const u32, len: usize) -> u32 {
    let g = std::slice::from_raw_parts(spec, len);
    let n = g[0];
    let mut at = 12;
    let mut classes = Vec::new();
    for _ in 0..g[9] {
        let l = g[at] as usize;
        classes.push(g[at + 1..at + 1 + l].to_vec());
        at += 1 + l;
    }
    let mut side = Vec::new();
    let mut rollable = Vec::new();
    let mut conflict = Vec::new();
    let mut fractured = Vec::new();
    for _ in 0..n {
        side.push(g[at]);
        rollable.push(g[at + 1] != 0);
        conflict.push(g[at + 2]);
        fractured.push(g[at + 3] != 0);
        at += 4;
    }
    // Then the K level lines and each position's accepted level (u32::MAX: none), then ALCHEMY_MOD_COUNT.
    let level = |x: u32| if x == u32::MAX { f64::INFINITY } else { x as f64 };
    let line_levels: Vec<f64> = g[at..at + g[4] as usize].iter().map(|&x| level(x)).collect();
    at += g[4] as usize;
    let levels: Vec<f64> = g[at..at + n as usize].iter().map(|&x| level(x)).collect();
    at += n as usize;
    let alchemy_mods = g[at];
    at += 1;
    // Then per position: desecrated kind, Perfect Essence rolls, regular Essence rolls; the essence mask, the
    // crafted cap (u32::MAX: none) and whether the Fracturing Orb is in play.
    let mut desecrated = Vec::new();
    let mut perfect_ok = Vec::new();
    let mut essence_ok = Vec::new();
    for _ in 0..n {
        desecrated.push(g[at] as u8);
        perfect_ok.push(g[at + 1] != 0);
        essence_ok.push(g[at + 2] != 0);
        at += 3;
    }
    let (essence_mask, crafted_cap, fracture) = (g[at], g[at + 1], g[at + 2] != 0);
    at += 3;
    let bones = read_bones(g, &mut at, n);
    let spec = space::Spec { n, side, rollable, conflict, fractured, cap_prefix: g[1], cap_suffix: g[2], magic_prefix: g[10], magic_suffix: g[11], junk_families: g[3] != 0, k: g[4], line_levels, levels, alchemy_mods, desecrated, perfect_ok, essence_ok, essence_mask, crafted_cap, fracture };
    let enc = encoder::Encoder { canonical: encoder::Canonical::new(classes, g[8]), flag_k: g[5], blocked_k: g[6], n, after_fracture: g[7] != 0 };
    SPACES.with(|sp| {
        let mut v = sp.borrow_mut();
        let id = v.iter().position(|x| x.is_none()).unwrap_or(v.len());
        let mut made = space::Space::new(id as u32, spec, enc);
        made.bones = Some(bones);
        if id == v.len() {
            v.push(Some(made));
        } else {
            v[id] = Some(made);
        }
        id as u32
    })
}

/// The desecration tables (desecrate.rs `Bones`): `desecratable`; per position `srcOk, alteredMember, members
/// (count, then mod, minIndex each), siblings (count, then mod, tiers, altered each)`; per side and pool (normal,
/// desecrated, otherworldly) the junk candidates (count, then mod, conflict, inList, wantedBy, normal, family each); the
/// families (count), each with those it shuts out (count, then their numbers); per boss
/// and side its carved pool (count, then mod, conflict, rolls, at, blocks each; -1 as u32::MAX).
fn read_bones(g: &[u32], at: &mut usize, n: u32) -> desecrate::Bones {
    let mut next = || {
        let v = g[*at];
        *at += 1;
        v
    };
    let desecratable = next() != 0;
    let mut positions = Vec::new();
    for _ in 0..n {
        let src_ok = next() != 0;
        let altered_member = next() != 0;
        let mut members = Vec::new();
        for _ in 0..next() {
            members.push(desecrate::Member { m: next(), min_index: next() });
        }
        let mut siblings = Vec::new();
        for _ in 0..next() {
            siblings.push(desecrate::Sibling { m: next(), tiers: next(), altered: next() != 0 });
        }
        positions.push(desecrate::Landing { src_ok, altered_member, members, siblings });
    }
    let mut junk: [[Vec<desecrate::JunkMod>; 3]; 2] = Default::default();
    for side in junk.iter_mut() {
        for pool in side.iter_mut() {
            for _ in 0..next() {
                pool.push(desecrate::JunkMod { m: next(), conflict: next(), in_list: next() != 0, wanted_by: next(), normal: next() != 0, family: next() });
            }
        }
    }
    let mut shuts = Vec::new();
    for _ in 0..next() {
        let len = next();
        shuts.push((0..len).map(|_| next()).collect());
    }
    let mut boss: [[Vec<desecrate::BossMod>; 2]; 3] = Default::default();
    for b in boss.iter_mut() {
        for side in b.iter_mut() {
            for _ in 0..next() {
                side.push(desecrate::BossMod { m: next(), conflict: next(), rolls: next() != 0, at: next() as i32, blocks: next() as i32 });
            }
        }
    }
    desecrate::Bones { desecratable, positions, junk, shuts, boss }
}

/// Lets an action space go.
#[no_mangle]
pub extern "C" fn space_free(id: u32) {
    SPACES.with(|sp| {
        if let Some(x) = sp.borrow_mut().get_mut(id as usize) {
            *x = None;
        }
    });
}

/// One move's outcomes from one state, written as `key@bits` lines (bits: the probability's 16 hex digits), for the
/// A/B check against the TypeScript. `state`: 13 u64 fields, the 11 of `kernel_state_keys` then the expanding
/// state's fracture and unknown mark. `op` 0: `addOutcomes(s, floor = a, side = b, into = c)`; 1: `removeOutcomes(s, side = a)`;
/// 2: `lightOutcomes(s)`; 3: `chaosOutcomes(s, side = a)`; 4: `twoAdds(s, floor = a)`; 5: `alchemyOutcomes(s)`;
/// 6: `whittledChaosOutcomes(s, floor = a)`; 7: `fractureOutcomes(s)`; 8: `perfectEssenceOutcomes(s, i = a, side = b)`;
/// 9: `essenceOutcomes(s, i = a)`; 10: `contemptOutcomes(s)`; 11: `pairOutcomes(s, ip = a, is = b)` (as i32);
/// 12: `markOutcomes(s, side = a)`; 13: `desecrateOutcomes(s, boss = a, side = b)`, then `#pool=` its size;
/// 14: `desecrateAnyOutcomes(s, side = a, floor = b, altered = c)`, then `#atoms=` and `#scen=` lines when it has them;
/// 15: `forgemarkOutcomes(s, on = a, floor = b)`; 16: `bloodmarkOutcomes(s, on = a, faction = b)` (`on`: a blocked
/// position, or forgemark.rs `ON_SIDE` + side).
/// Returns the text's length, or `cap + 1` if it does not fit.
///
/// # Safety
/// `state` must hold 13 elements, `out` `cap` bytes.
#[no_mangle]
pub unsafe extern "C" fn space_dist(id: u32, state: *const u64, op: u32, a: u32, b: u32, c: u32, out: *mut u8, cap: usize) -> usize {
    let g = std::slice::from_raw_parts(state, 13);
    let s = state::State {
        present: g[0] as u32,
        blocked: g[1] as u32,
        jp: g[2] as u32,
        js: g[3] as u32,
        flagged: g[4] as u32,
        rarity: g[5] as u8,
        extra: g[6] as i64 as i32,
        lo: g[7],
        frac: g[8] as u32,
        unknown: g[9] != 0,
        mark: g[10] != 0,
        pend: g[10].saturating_sub(1) as u8,
    };
    let cur = encoder::Cur { frac: g[11] as u32, unknown: g[12] != 0 };
    use std::fmt::Write;
    let mut tail = String::new();
    let d = SPACES.with(|sp| {
        let mut v = sp.borrow_mut();
        let space = v[id as usize].as_mut().expect("a live action space");
        let mut h = WasmHost;
        match op {
            13 => {
                let (d, pool) = space.desecrate_outcomes(&mut h, cur, &s, a, b);
                let _ = writeln!(tail, "#pool={}", pool);
                d
            }
            14 => {
                let (d, offer) = space.desecrate_any_outcomes(&mut h, cur, &s, a, b, c != 0);
                if let Some(o) = offer {
                    tail.push_str("#atoms=");
                    for (j, (m, outs)) in o.atoms.iter().enumerate() {
                        if j > 0 {
                            tail.push(';');
                        }
                        let _ = write!(tail, "{:016x}[", m.to_bits());
                        for (t, (k, p)) in outs.iter().enumerate() {
                            if t > 0 {
                                tail.push(',');
                            }
                            k.write_key(&mut tail);
                            let _ = write!(tail, "@{:016x}", p.to_bits());
                        }
                        tail.push(']');
                    }
                    tail.push_str("\n#scen=");
                    for (j, (p, drop)) in o.scenarios.iter().enumerate() {
                        if j > 0 {
                            tail.push(';');
                        }
                        let _ = write!(tail, "{:016x}/", p.to_bits());
                        for (t, x) in drop.iter().enumerate() {
                            if t > 0 {
                                tail.push('.');
                            }
                            let _ = write!(tail, "{}", x);
                        }
                    }
                    tail.push('\n');
                }
                d
            }
            0 => space.add_outcomes(&mut h, cur, &s, a, b, c as u8),
            1 => space.remove_outcomes(cur, &s, a),
            2 => space.light_outcomes(cur, &s),
            3 => space.chaos_outcomes(&mut h, cur, &s, a),
            4 => space.two_adds(&mut h, cur, &s, a),
            5 => space.alchemy_outcomes(&mut h, cur, &s),
            6 => space.whittled_chaos_outcomes(&mut h, cur, &s, a),
            7 => space.fracture_outcomes(&s),
            8 => space.perfect_essence_outcomes(cur, &s, a, b),
            9 => space.essence_outcomes(cur, &s, a),
            10 => space.contempt_outcomes(cur, &s),
            11 => space.pair_outcomes(cur, &s, a as i32, b as i32),
            12 => space.mark_outcomes(cur, &s, a),
            15 => space.forgemark_outcomes(&mut h, cur, &s, a, b),
            16 => space.bloodmark_outcomes(&mut h, &s, a, b),
            20 => space.multi_forgemark_outcomes(&mut h, cur, &s, a, b),
            _ => panic!("no such move family"),
        }
    });
    let mut text = String::new();
    for j in 0..d.len() {
        d.keys[j].write_key(&mut text);
        let _ = writeln!(text, "@{:016x}", d.p[j].to_bits());
    }
    text.push_str(&tail);
    if text.len() > cap {
        return cap + 1;
    }
    std::ptr::copy_nonoverlapping(text.as_ptr(), out, text.len());
    text.len()
}

/// The space's moves (rustProgram.ts `programWords`), then its restart's outcomes: `restart` holds their keys, one
/// per line, and their odds follow the program's words (`restart_count` of them).
///
/// # Safety
/// `words` must hold `len` numbers, `restart` `restart_len` bytes of UTF-8.
#[no_mangle]
pub unsafe extern "C" fn space_program(id: u32, words: *const f64, len: usize, restart: *const u8, restart_len: usize, restart_count: usize) {
    let w = std::slice::from_raw_parts(words, len);
    let text = std::str::from_utf8(std::slice::from_raw_parts(restart, restart_len)).expect("restart keys as UTF-8");
    let odds = &w[len - restart_count..];
    let mut dist = space::Dist::default();
    for (j, k) in text.split('\n').filter(|l| !l.is_empty()).enumerate() {
        let s = state::State::parse(k).expect("a restart key");
        dist.keys.push(s);
        dist.p.push(odds[j]);
    }
    let prog = actions::read_program(&w[..len - restart_count], dist);
    SPACES.with(|sp| {
        sp.borrow_mut()[id as usize].as_mut().expect("a live action space").program = Some(prog);
    });
}

/// A state's moves (`withLock(actionsOf(s))`), as rustProgram.ts `describeDefs` spells them. `state`: the 11 fields
/// of `kernel_state_keys`. Returns the text's length, or `cap + 1` if it does not fit.
///
/// # Safety
/// `state` must hold 11 elements, `out` `cap` bytes.
#[no_mangle]
pub unsafe extern "C" fn space_defs(id: u32, state: *const u64, out: *mut u8, cap: usize) -> usize {
    let s = state_of(std::slice::from_raw_parts(state, 11));
    let text = with_program(id, |me, prog, inner| {
        let defs = me.defs(&mut WasmHost, prog, &s, inner);
        let mut text = String::new();
        actions::describe(&defs, &mut text);
        text
    });
    if text.len() > cap {
        return cap + 1;
    }
    std::ptr::copy_nonoverlapping(text.as_ptr(), out, text.len());
    text.len()
}

/// A state from the 11 fields of `kernel_state_keys`.
fn state_of(g: &[u64]) -> state::State {
    state::State {
        present: g[0] as u32,
        blocked: g[1] as u32,
        jp: g[2] as u32,
        js: g[3] as u32,
        flagged: g[4] as u32,
        rarity: g[5] as u8,
        extra: g[6] as i64 as i32,
        lo: g[7],
        frac: g[8] as u32,
        unknown: g[9] != 0,
        mark: g[10] != 0,
        pend: g[10].saturating_sub(1) as u8,
    }
}

/// Runs `f` on the space with its program and its catalysts' spaces, taken out of the table while it works.
fn with_program<T>(id: u32, f: impl FnOnce(&mut space::Space, &actions::Program, &mut [space::Space]) -> T) -> T {
    let (mut me, prog, mut inner) = SPACES.with(|sp| {
        let mut v = sp.borrow_mut();
        let mut me = v[id as usize].take().expect("a live action space");
        let prog = me.program.take().expect("a program for the space");
        let inner: Vec<space::Space> = prog.catalysts.iter().map(|c| v[c.space as usize].take().expect("a live catalyst space")).collect();
        (me, prog, inner)
    });
    let r = f(&mut me, &prog, &mut inner);
    SPACES.with(|sp| {
        let mut v = sp.borrow_mut();
        for (c, x) in prog.catalysts.iter().zip(inner) {
            v[c.space as usize] = Some(x);
        }
        me.program = Some(prog);
        v[id as usize] = Some(me);
    });
    r
}

thread_local! {
    static BUILT: std::cell::RefCell<build::Built> = std::cell::RefCell::new(build::Built::default());
}

/// Forgets the lattice numbers the space has met: a new build numbers its states afresh.
#[no_mangle]
pub extern "C" fn space_lattice_reset(id: u32) {
    SPACES.with(|sp| {
        if let Some(Some(x)) = sp.borrow_mut().get_mut(id as usize) {
            x.names.forget_lattice();
        }
    });
}

/// How many outcomes the rolls kept for a space made from now on may hold (adds.rs); returns what it was. For tests.
#[no_mangle]
pub extern "C" fn space_rolls_room(room: u32) -> u32 {
    adds::ROLLS_ROOM.swap(room as usize, std::sync::atomic::Ordering::Relaxed) as u32
}

/// A state's moves compiled for the solve (build.rs): returns how many moves, or -1 where one leaves the lattice. The
/// moves, outcomes and odds are then at `built_moves`, `built_to` and `built_prob` (`built_len` outcomes), until the
/// next call. `state`: the 11 fields of `kernel_state_keys`; `own`: its lattice number.
///
/// # Safety
/// `state` must hold 11 elements.
#[no_mangle]
pub unsafe extern "C" fn space_build(id: u32, state: *const u64, restartable: u32, own: i32) -> i32 {
    let s = state_of(std::slice::from_raw_parts(state, 11));
    BUILT.with(|b| {
        let mut out = b.borrow_mut();
        let ok = with_program(id, |me, prog, inner| me.build(&mut WasmHost, prog, &s, inner, restartable != 0, own, &mut out));
        match ok {
            Ok(()) => (out.moves.len() / build::MOVE_WORDS) as i32,
            Err(()) => -1,
        }
    })
}

#[no_mangle]
pub extern "C" fn built_moves() -> *const f64 {
    BUILT.with(|b| b.borrow().moves.as_ptr())
}
#[no_mangle]
pub extern "C" fn built_to() -> *const i32 {
    BUILT.with(|b| b.borrow().to.as_ptr())
}
#[no_mangle]
pub extern "C" fn built_prob() -> *const f64 {
    BUILT.with(|b| b.borrow().prob.as_ptr())
}
#[no_mangle]
pub extern "C" fn built_len() -> usize {
    BUILT.with(|b| b.borrow().to.len())
}

// ── The sweeps (solve.rs): one solve's copy of the moves, filled and read by rustSolve.ts. ──

thread_local! {
    static SOLVES: std::cell::RefCell<Vec<Option<Box<solve::Solve>>>> = const { std::cell::RefCell::new(Vec::new()) };
}

fn with_solve<R>(id: u32, f: impl FnOnce(&mut solve::Solve) -> R) -> R {
    SOLVES.with(|s| f(s.borrow_mut()[id as usize].as_mut().expect("no such solve")))
}

/// A solve over `n` states whose moves fill `chunks` row chunks, with `families` action families. Returns its number.
#[no_mangle]
pub extern "C" fn solve_new(n: usize, families: usize) -> u32 {
    let mut s = Box::<solve::Solve>::default();
    s.n = n;
    s.firsts = vec![0; n];
    s.counts = vec![0; n];
    s.families = vec![0; families.max(1)];
    s.goal = vec![0; n];
    s.reach = vec![0; n];
    s.reach_pf = vec![0; n];
    s.finish = vec![0.0; n];
    s.v = vec![0.0; n];
    s.pol = vec![0; n];
    SOLVES.with(|all| {
        let mut all = all.borrow_mut();
        if let Some(at) = all.iter().position(|x| x.is_none()) {
            all[at] = Some(s);
            at as u32
        } else {
            all.push(Some(s));
            (all.len() - 1) as u32
        }
    })
}

/// The next chunk of solve `id`'s moves, where the host stored them (moveMemory.ts), `len` entries: rows (0), heads (1),
/// destinations (2) or odds (3).
///
/// # Safety
/// `at` must hold `len` entries of that column until `solve_free`, and nobody else may write them during a call.
#[no_mangle]
pub unsafe extern "C" fn solve_chunk(id: u32, which: u32, at: usize, len: usize) {
    use std::slice::from_raw_parts;
    with_solve(id, |s| match which {
        0 => s.rows.push(from_raw_parts(at as *const u32, len)),
        1 => s.heads.push(from_raw_parts(at as *const f64, len)),
        2 => s.out.push(from_raw_parts(at as *const i32, len)),
        _ => s.odds.push(from_raw_parts(at as *const f64, len)),
    })
}

/// Where column `which` lives (rustSolve.ts `COL_*`); `c` is column 21's length.
#[no_mangle]
pub extern "C" fn solve_ptr(id: u32, which: u32, c: usize) -> *mut u8 {
    with_solve(id, |s| match which {
        1 => s.firsts.as_mut_ptr() as *mut u8,
        2 => s.counts.as_mut_ptr() as *mut u8,
        3 => s.families.as_mut_ptr() as *mut u8,
        4 => s.goal.as_mut_ptr(),
        5 => s.reach.as_mut_ptr(),
        6 => s.reach_pf.as_mut_ptr(),
        7 => s.finish.as_mut_ptr() as *mut u8,
        8 => s.v.as_mut_ptr() as *mut u8,
        9 => s.pol.as_mut_ptr() as *mut u8,
        10 => s.deltas.as_mut_ptr() as *mut u8,
        11 => s.w_start.as_mut_ptr() as *mut u8,
        12 => s.w_to.as_mut_ptr() as *mut u8,
        13 => s.w_pr.as_mut_ptr() as *mut u8,
        14 => s.self_w.as_mut_ptr() as *mut u8,
        15 => s.spend_of.as_mut_ptr() as *mut u8,
        16 => s.pol_cost.as_mut_ptr() as *mut u8,
        17 => s.is_term.as_mut_ptr(),
        18 => s.c_of.as_mut_ptr() as *mut u8,
        19 => s.q_of.as_mut_ptr() as *mut u8,
        // `c` is how many actions there are: room for each one's kind.
        21 => {
            s.kinds.resize(c, 0);
            s.kinds.as_mut_ptr() as *mut u8
        }
        22 => s.best.as_mut_ptr() as *mut u8,
        23 => s.next.as_mut_ptr() as *mut u8,
        24 => s.next_val.as_mut_ptr() as *mut u8,
        _ => std::ptr::null_mut(),
    })
}

/// The moves are in: sizes the scratch.
#[no_mangle]
pub extern "C" fn solve_prepare(id: u32) {
    with_solve(id, |s| s.prepare());
}

/// Up to `max` sweeps (solve.rs `sweeps`); returns how many ran, each one's change at `solve_ptr(10)`.
#[no_mangle]
pub extern "C" fn solve_sweeps(id: u32, with_restart: u32, max: usize, tol: f64, has_lock: u32) -> usize {
    with_solve(id, |s| s.sweeps(with_restart != 0, max, tol, has_lock != 0))
}

/// Policy improvement on the policy at `solve_ptr(9)`; how many states changed.
#[no_mangle]
pub extern "C" fn solve_improve(id: u32, keep_ties: u32, rules: u32) -> u32 {
    with_solve(id, |s| s.improve(keep_ties != 0, rules))
}

/// Each state's best move and runner-up against the V at `solve_ptr(8)` (solve.rs `best_two`), the actions' kinds at
/// `solve_ptr(21)`; answers at `solve_ptr(22..=24)`.
#[no_mangle]
pub extern "C" fn solve_best_two(id: u32) {
    with_solve(id, |s| s.best_two());
}

/// The frozen chain of the policy at `solve_ptr(9)`; returns its outcome count (`w_to`'s length).
#[no_mangle]
pub extern "C" fn solve_chain(id: u32) -> usize {
    with_solve(id, |s| {
        s.chain();
        s.w_to.len()
    })
}

/// The policy at `solve_ptr(9)` costed exactly (evaluate.rs), `restart` the state a start over lands on: 1 with its values
/// at `solve_ptr(8)`, 0 where it has none, 2 where its loops could not be solved here.
#[no_mangle]
pub extern "C" fn solve_evaluate(id: u32, restart: usize) -> u32 {
    with_solve(id, |s| s.evaluate(restart))
}

/// Phase A solved exactly (push.rs) from the V at `solve_ptr(8)`, and the plan at `solve_ptr(9)` where `warm`: 1 when it
/// applies. Then `solve_push_cost` and the improvement pass (`RULE_PUSH`) in turn.
#[no_mangle]
pub extern "C" fn solve_push_start(id: u32, warm: u32) -> u32 {
    with_solve(id, |s| s.push_start(warm != 0) as u32)
}

/// The plan costed: push.rs `FAILED`, `COSTED` or `DROPPED`.
#[no_mangle]
pub extern "C" fn solve_push_cost(id: u32) -> u32 {
    with_solve(id, |s| s.push_cost())
}

/// 1 when some offer the last pass marked would keep otherwise than it was costed.
#[no_mangle]
pub extern "C" fn solve_push_stale(id: u32) -> u32 {
    with_solve(id, |s| s.push_stale() as u32)
}

/// `heuristicPolicy` into `solve_ptr(9)`, `start` the state a restart lands on.
#[no_mangle]
pub extern "C" fn solve_heuristic(id: u32, start: usize) {
    with_solve(id, |s| s.heuristic(start));
}

/// Where solve `id` lives, for a helper thread (`solve_improve_part`); stays put until `solve_free`.
#[no_mangle]
pub extern "C" fn solve_addr(id: u32) -> usize {
    with_solve(id, |s| s as *const solve::Solve as usize)
}

/// The widest offer of solve `id`, to size a helper's `Ctx`.
#[no_mangle]
pub extern "C" fn solve_widest(id: u32) -> usize {
    with_solve(id, |s| s.widest)
}

/// A helper thread's own memo (solve.rs `Ctx`), for offers up to `widest` outcomes; `ctx_free` lets it go.
#[no_mangle]
pub extern "C" fn ctx_new(widest: usize) -> usize {
    Box::into_raw(Box::new(solve::Ctx::new(widest))) as usize
}

/// Lets a helper's memo go.
///
/// # Safety
/// `ctx` must come from `ctx_new` and not be in use.
#[no_mangle]
pub unsafe extern "C" fn ctx_free(ctx: usize) {
    drop(Box::from_raw(ctx as *mut solve::Ctx));
}

/// The improvement pass over states `lo..hi` of the solve at `solve` with the memo at `ctx`, run by any thread that
/// shares this module's memory; writes the policy at `solve_ptr(9)` for those states and returns how many changed.
///
/// # Safety
/// `solve` from `solve_addr` and `ctx` from `ctx_new`, both live; no two threads on overlapping states or one `ctx`.
#[no_mangle]
pub unsafe extern "C" fn solve_improve_part(solve: usize, ctx: usize, lo: usize, hi: usize, keep_ties: u32, rules: u32) -> u32 {
    let s = &*(solve as *const solve::Solve);
    s.improve_part(&mut *(ctx as *mut solve::Ctx), lo, hi, keep_ties != 0, rules)
}

/// The improvement pass over states `lo..hi` with the solve's own memo: the calling thread's share.
#[no_mangle]
pub extern "C" fn solve_improve_range(id: u32, lo: usize, hi: usize, keep_ties: u32, rules: u32) -> u32 {
    with_solve(id, |s| s.improve_part(s.main_ctx(), lo, hi, keep_ties != 0, rules))
}

/// Splits the states into `parts` runs of about equal work (each move counts its outcomes, an offer's many times
/// over, for `exactKeep`): writes `parts + 1` boundaries to `out`.
///
/// # Safety
/// `out` must hold `parts + 1` elements.
#[no_mangle]
pub unsafe extern "C" fn solve_split(id: u32, parts: usize, out: *mut u32) {
    let out = std::slice::from_raw_parts_mut(out, parts + 1);
    with_solve(id, |s| s.split(parts, out));
}

/// Lets a solve go.
#[no_mangle]
pub extern "C" fn solve_free(id: u32) {
    SOLVES.with(|all| {
        if let Some(x) = all.borrow_mut().get_mut(id as usize) {
            *x = None;
        }
    });
}

/// How many words of keep weights, of tables' parts and of odds tables this thread keeps before it lets them go
/// (keeps.rs), 0 for its own limit; it starts over now. For the tests.
#[no_mangle]
pub extern "C" fn keeps_room(answers: usize, parts: usize, tables: usize) {
    keeps::STORE.with(|s| {
        let mut s = s.borrow_mut();
        s.answer_room = if answers == 0 { keeps::ANSWER_ROOM } else { answers };
        s.part_room = if parts == 0 { keeps::PART_ROOM } else { parts };
        s.table_room = if tables == 0 { keeps::TABLE_ROOM } else { tables };
        s.start_over();
    })
}

/// How many keep weights this thread has worked out, not found. For the tests.
#[no_mangle]
pub extern "C" fn keeps_worked() -> u32 {
    keeps::STORE.with(|s| s.borrow().worked)
}

/// One offer's keep weights through this thread's store, as a solve asks for them: the table's `len` numbers, `k`
/// outcomes in `order`, into `w`. `fresh` forgets what the last call knew, as a new solve does. For the tests.
///
/// # Safety
/// `table`, `order` and `w` must hold `len` f64, `k` i32 and `k` f64.
#[no_mangle]
pub unsafe extern "C" fn keeps_weigh(table: *const f64, len: usize, k: usize, offer: i32, order: *const i32, w: *mut f64, m: u32, fresh: u32) {
    thread_local! {
        static SEEN: std::cell::RefCell<keeps::Seen> = std::cell::RefCell::new(keeps::Seen::default());
    }
    let odds = std::slice::from_raw_parts(table, len);
    let (order, w) = (std::slice::from_raw_parts(order, k), std::slice::from_raw_parts_mut(w, k));
    SEEN.with(|seen| {
        let mut seen = seen.borrow_mut();
        if fresh != 0 {
            *seen = Default::default();
        }
        keeps::STORE.with(|s| s.borrow_mut().weights(&mut seen, m, odds, m as i32, 0, offer, order, w));
    });
}
