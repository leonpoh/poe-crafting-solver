//! `solveByLoops` (packages/optimizer/src/chainByLoops.ts), line for line: a fixed plan's chain solved one loop
//! (strongly connected component) at a time, from the goal backwards. See the TypeScript for why.

use crate::dense::solve_dense_in_place;
use crate::finite;
use crate::sparse::{solve_sparse_sides, SparseMatrix};

pub const DENSE_LOOP_MAX: usize = 500;
pub const DENSE_FALLBACK_MAX: usize = 8_000;
const SORT_ROW_INSERTION: usize = 64;

/// The chain under a fixed plan (`LoopChain`), its constant sides apart (`solve_by_loops`).
pub struct LoopChain<'a> {
    pub m: usize,
    pub start: &'a [i32],
    pub to: &'a [i32],
    pub p: &'a [f64],
    pub diag: &'a [f64],
}

#[derive(Default)]
pub struct LoopStats {
    pub loops: usize,
    pub largest: usize,
    pub sparse: usize,
}

/// `sortRow`: the first `d` entries sorted by column, stably.
pub fn sort_row(col: &mut [i32], val: &mut [f64], d: usize) {
    if d > SORT_ROW_INSERTION {
        let mut pairs: Vec<(i32, f64)> = (0..d).map(|j| (col[j], val[j])).collect();
        pairs.sort_by_key(|u| u.0); // stable, as the array sort it mirrors
        for j in 0..d {
            col[j] = pairs[j].0;
            val[j] = pairs[j].1;
        }
        return;
    }
    for j in 1..d {
        let c = col[j];
        let v = val[j];
        let mut at = j as isize - 1;
        while at >= 0 && col[at as usize] > c {
            col[at as usize + 1] = col[at as usize];
            val[at as usize + 1] = val[at as usize];
            at -= 1;
        }
        col[(at + 1) as usize] = c;
        val[(at + 1) as usize] = v;
    }
}

struct Solver<'a, 'x, const R: usize> {
    c: &'a LoopChain<'a>,
    b: [&'a [f64]; R],
    x: [&'x mut [f64]; R],
    comp: Vec<i32>,
    local: Vec<i32>,
    loops: usize,
    largest: usize,
    sparse: usize,
    row_col: Vec<i32>,
    row_val: Vec<f64>,
}

impl<const R: usize> Solver<'_, '_, R> {
    #[inline(always)]
    fn st(&self, r: usize) -> usize {
        self.c.start[r] as usize
    }

    fn solve_component(&mut self, list: &[usize], id: i32) -> bool {
        let k = list.len();
        self.loops += 1;
        if k > self.largest {
            self.largest = k;
        }
        let c = self.c;
        if k == 1 {
            let r = list[0];
            let mut rhs = self.b.map(|b| b[r]);
            let mut d = c.diag[r];
            for e in self.st(r)..self.st(r + 1) {
                let t = c.to[e] as usize;
                if t == r {
                    d -= c.p[e];
                } else {
                    for l in 0..R {
                        rhs[l] += c.p[e] * self.x[l][t];
                    }
                }
            }
            for l in 0..R {
                let v = rhs[l] / d;
                if !finite(v) || !(d > 0.0) {
                    return false;
                }
                self.x[l][r] = v;
            }
            return true;
        }
        for (i, &r) in list.iter().enumerate() {
            self.local[r] = i as i32;
        }
        // The sides still to solve: all of them, or those the sparse solve could not settle.
        let mut left = [true; R];
        if k > DENSE_LOOP_MAX {
            left = self.solve_loop_sparse(list, id).map(|ok| !ok);
            if left == [false; R] {
                return true;
            }
            if k > DENSE_FALLBACK_MAX {
                return false;
            }
            for (i, &r) in list.iter().enumerate() {
                self.local[r] = i as i32;
            }
        }
        let mut sides = [0usize; R];
        let mut nrhs = 0;
        for l in 0..R {
            if left[l] {
                sides[nrhs] = l;
                nrhs += 1;
            }
        }
        let sides = &sides[..nrhs];
        let mut a = vec![0.0f64; k * k];
        let mut rhs = vec![0.0f64; k * nrhs];
        for i in 0..k {
            let r = list[i];
            a[i * k + i] = c.diag[r];
            let mut s = self.b.map(|b| b[r]);
            for e in self.st(r)..self.st(r + 1) {
                let t = c.to[e] as usize;
                if self.comp[t] == id {
                    let at = i * k + self.local[t] as usize;
                    a[at] = a[at] - c.p[e];
                } else {
                    for l in 0..R {
                        s[l] += c.p[e] * self.x[l][t];
                    }
                }
            }
            for (q, &l) in sides.iter().enumerate() {
                rhs[q * k + i] = s[l];
            }
        }
        if !solve_dense_in_place(&mut a, k, &mut rhs, nrhs) {
            for &r in list {
                self.local[r] = -1;
            }
            return false;
        }
        let mut ok = true;
        for i in 0..k {
            for (q, &l) in sides.iter().enumerate() {
                if !finite(rhs[q * k + i]) {
                    ok = false;
                }
                self.x[l][list[i]] = rhs[q * k + i];
            }
            self.local[list[i]] = -1;
        }
        ok
    }

    /// `solveLoopSparse` for each side: which of them it settled.
    fn solve_loop_sparse(&mut self, list: &[usize], id: i32) -> [bool; R] {
        let c = self.c;
        let k = list.len();
        let mut nnz = 0usize;
        for &r in list {
            nnz += 1 + self.st(r + 1) - self.st(r);
        }
        let mut row_start = vec![0i32; k + 1];
        let mut col = vec![0i32; nnz];
        let mut val = vec![0.0f64; nnz];
        let mut rhs = [(); R].map(|_| vec![0.0f64; k]);
        let mut guess = [(); R].map(|_| vec![0.0f64; k]);
        let mut q = 0usize;
        for i in 0..k {
            let r = list[i];
            row_start[i] = q as i32;
            let mut s = self.b.map(|b| b[r]);
            let mut d = 0usize;
            let need = 1 + self.st(r + 1) - self.st(r);
            if self.row_col.len() < need {
                self.row_col = vec![0; 2 * need];
                self.row_val = vec![0.0; 2 * need];
            }
            self.row_col[d] = i as i32;
            self.row_val[d] = c.diag[r];
            d += 1;
            for e in self.st(r)..self.st(r + 1) {
                let t = c.to[e] as usize;
                if self.comp[t] == id {
                    self.row_col[d] = self.local[t];
                    self.row_val[d] = -c.p[e];
                    d += 1;
                } else {
                    for l in 0..R {
                        s[l] += c.p[e] * self.x[l][t];
                    }
                }
            }
            sort_row(&mut self.row_col, &mut self.row_val, d);
            for j in 0..d {
                let ci = self.row_col[j];
                let v = self.row_val[j];
                if q > row_start[i] as usize && col[q - 1] == ci {
                    val[q - 1] = val[q - 1] + v;
                } else {
                    col[q] = ci;
                    val[q] = v;
                    q += 1;
                }
            }
            for l in 0..R {
                rhs[l][i] = s[l];
                let prev = self.x[l][r];
                guess[l][i] = if prev != 0.0 && finite(prev) { prev } else { s[l] / c.diag[r] };
            }
        }
        row_start[k] = q as i32;
        let m = SparseMatrix { n: k, row_start: &row_start, col: &col[..q], val: &val[..q] };
        let mut ok = solve_sparse_sides(&m, rhs.each_ref().map(|v| &v[..]), guess.each_mut().map(|v| &mut v[..]));
        for &r in list {
            self.local[r] = -1;
        }
        for l in 0..R {
            if !ok[l] {
                continue;
            }
            for i in 0..k {
                if !finite(guess[l][i]) {
                    ok[l] = false;
                }
                self.x[l][list[i]] = guess[l][i];
            }
        }
        if ok == [true; R] {
            self.sparse += 1;
        }
        ok
    }
}

/// `solveByLoops`: `diag·x − Σ p·x[to] = b` for every unknown, into `x`, for each of the `R` constant sides `b`.
///
/// Several sides share the chain's loops, their matrices and factors; each side's answer is what a call of its own
/// gives, to the last bit. False when any side cannot be solved (`x` is then of no use).
pub fn solve_by_loops<const R: usize>(c: &LoopChain, b: [&[f64]; R], x: [&mut [f64]; R], stats: &mut LoopStats) -> bool {
    let m = c.m;
    assert!(c.start.len() > m && c.diag.len() >= m);
    for l in 0..R {
        assert!(b[l].len() >= m && x[l].len() >= m);
    }
    let nnz = c.start[m].max(0) as usize;
    assert!(c.to.len() >= nnz && c.p.len() >= nnz);
    for r in 0..m {
        assert!(c.start[r] >= 0 && c.start[r] <= c.start[r + 1]);
    }
    for e in 0..nnz {
        assert!(c.to[e] >= 0 && (c.to[e] as usize) < m);
    }
    let mut index = vec![-1i32; m];
    let mut low = vec![0i32; m];
    let mut on_stack = vec![0u8; m];
    let mut stack = vec![0usize; m];
    let mut sp = 0usize;
    let mut call_v = vec![0usize; m];
    let mut call_e = vec![0usize; m];
    let mut next = 0i32;
    let mut members: Vec<usize> = Vec::new();
    let mut s = Solver {
        c,
        b,
        x,
        comp: vec![-1; m],
        local: vec![-1; m],
        loops: 0,
        largest: 0,
        sparse: 0,
        row_col: vec![0; 64],
        row_val: vec![0.0; 64],
    };
    let start = c.start;
    let mut ok = true;
    'roots: for root in 0..m {
        if index[root] != -1 {
            continue;
        }
        let mut depth: isize = 0;
        call_v[0] = root;
        call_e[0] = start[root] as usize;
        index[root] = next;
        low[root] = next;
        next += 1;
        stack[sp] = root;
        sp += 1;
        on_stack[root] = 1;
        while depth >= 0 {
            let v = call_v[depth as usize];
            if call_e[depth as usize] < start[v + 1] as usize {
                let e = call_e[depth as usize];
                call_e[depth as usize] = e + 1;
                let w = c.to[e] as usize;
                if index[w] == -1 {
                    index[w] = next;
                    low[w] = next;
                    next += 1;
                    stack[sp] = w;
                    sp += 1;
                    on_stack[w] = 1;
                    depth += 1;
                    call_v[depth as usize] = w;
                    call_e[depth as usize] = start[w] as usize;
                } else if on_stack[w] == 1 && index[w] < low[v] {
                    low[v] = index[w];
                }
                continue;
            }
            if low[v] == index[v] {
                members.clear();
                let id = v as i32;
                loop {
                    sp -= 1;
                    let w = stack[sp];
                    on_stack[w] = 0;
                    s.comp[w] = id;
                    members.push(w);
                    if w == v {
                        break;
                    }
                }
                if !s.solve_component(&members, id) {
                    ok = false;
                    break 'roots;
                }
            }
            depth -= 1;
            if depth >= 0 {
                let u = call_v[depth as usize];
                if low[v] < low[u] {
                    low[u] = low[v];
                }
            }
        }
    }
    stats.loops = s.loops;
    stats.largest = s.largest;
    stats.sparse = s.sparse;
    ok
}
