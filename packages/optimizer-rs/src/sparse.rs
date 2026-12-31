//! `solveSparse` (packages/optimizer/src/sparseSolve.ts), line for line: restarted GMRES preconditioned by ILU(0),
//! then the deflated solve when GMRES stalls. See the TypeScript for why each step is as it is.

use crate::{finite, hypot};

/// A square sparse matrix, row by row, columns sorted (`SparseMatrix`).
pub struct SparseMatrix<'a> {
    pub n: usize,
    pub row_start: &'a [i32],
    pub col: &'a [i32],
    pub val: &'a [f64],
}

const RESTART: usize = 60;
const MAX_ITERS: usize = 20_000;
pub const RESIDUAL: f64 = 1e-13;

#[inline(always)]
fn rs(a: &SparseMatrix, r: usize) -> usize {
    // SAFETY: r ≤ n and row_start holds n + 1 entries (checked where the matrix is built).
    unsafe { *a.row_start.get_unchecked(r) as usize }
}

fn multiply(a: &SparseMatrix, x: &[f64], out: &mut [f64]) {
    for r in 0..a.n {
        let mut s = 0.0;
        for e in rs(a, r)..rs(a, r + 1) {
            // SAFETY: entries lie under row_start[n] ≤ col.len() = val.len(), columns under n ≤ x.len().
            unsafe { s += *a.val.get_unchecked(e) * *x.get_unchecked(*a.col.get_unchecked(e) as usize) };
        }
        out[r] = s;
    }
}

fn frobenius(a: &SparseMatrix) -> f64 {
    let mut s = 0.0;
    for e in 0..rs(a, a.n) {
        s += a.val[e] * a.val[e];
    }
    s.sqrt()
}

fn norm(v: &[f64]) -> f64 {
    let mut s = 0.0;
    for &x in v {
        s += x * x;
    }
    s.sqrt()
}

pub struct Ilu {
    lu: Vec<f64>,
    diag_at: Vec<i32>,
}

fn ilu0(a: &SparseMatrix) -> Option<Ilu> {
    let n = a.n;
    let col = a.col;
    let mut lu: Vec<f64> = a.val[..rs(a, n)].to_vec();
    let mut diag_at = vec![-1i32; n];
    for r in 0..n {
        for e in rs(a, r)..rs(a, r + 1) {
            if col[e] as usize == r {
                diag_at[r] = e as i32;
            }
        }
    }
    let mut where_ = vec![-1i32; n];
    for r in 0..n {
        if diag_at[r] < 0 {
            return None;
        }
        for e in rs(a, r)..rs(a, r + 1) {
            where_[col[e] as usize] = e as i32;
        }
        for e in rs(a, r)..rs(a, r + 1) {
            let k = col[e] as usize;
            if k >= r {
                break;
            }
            let piv = lu[diag_at[k] as usize];
            if piv == 0.0 {
                return None;
            }
            let f = lu[e] / piv;
            lu[e] = f;
            for g in (diag_at[k] as usize + 1)..rs(a, k + 1) {
                let w = where_[col[g] as usize];
                if w >= 0 {
                    lu[w as usize] = lu[w as usize] - f * lu[g];
                }
            }
        }
        for e in rs(a, r)..rs(a, r + 1) {
            where_[col[e] as usize] = -1;
        }
        if !(lu[diag_at[r] as usize].abs() > 1e-300) {
            return None;
        }
    }
    Some(Ilu { lu, diag_at })
}

/// z = (LU)⁻¹·v.
fn precondition(a: &SparseMatrix, f: &Ilu, v: &[f64], z: &mut [f64]) {
    let n = a.n;
    let col = a.col;
    let lu = &f.lu[..];
    for r in 0..n {
        let mut s = v[r];
        let d = f.diag_at[r] as usize;
        for e in rs(a, r)..d {
            // SAFETY: e < row_start[n] = lu.len(); columns under n.
            unsafe { s -= *lu.get_unchecked(e) * *z.get_unchecked(*col.get_unchecked(e) as usize) };
        }
        z[r] = s;
    }
    for r in (0..n).rev() {
        let mut s = z[r];
        let d = f.diag_at[r] as usize;
        for e in d + 1..rs(a, r + 1) {
            // SAFETY: as above.
            unsafe { s -= *lu.get_unchecked(e) * *z.get_unchecked(*col.get_unchecked(e) as usize) };
        }
        z[r] = s / lu[d];
    }
}

/// `ilu0` after the checks `solve_sparse` makes, for the A/B test of the deflated solve alone.
pub fn ilu0_checked(a: &SparseMatrix) -> Option<Ilu> {
    check(a);
    ilu0(a)
}

fn check(a: &SparseMatrix) {
    assert!(a.row_start.len() > a.n);
    let nnz = rs(a, a.n);
    assert!(a.col.len() >= nnz && a.val.len() >= nnz);
    for r in 0..a.n {
        assert!(a.row_start[r] >= 0 && a.row_start[r] <= a.row_start[r + 1]);
    }
    for e in 0..nnz {
        assert!((a.col[e] as usize) < a.n);
    }
}

/// `solveSparse`: `x` holds the first guess and gets the answer. True when the residual check passes.
pub fn solve_sparse(a: &SparseMatrix, b: &[f64], x: &mut [f64]) -> bool {
    solve_sparse_sides(a, [b], [x])[0]
}

/// `solveSparse` for `R` right-hand sides of one matrix, each with its own guess and answer: the matrix is checked and
/// factored once, then each side is solved on its own, to the same bits as `R` calls.
pub fn solve_sparse_sides<const R: usize>(a: &SparseMatrix, b: [&[f64]; R], mut x: [&mut [f64]; R]) -> [bool; R] {
    check(a);
    let Some(f) = ilu0(a) else { return [false; R] };
    std::array::from_fn(|l| solve_factored(a, &f, b[l], x[l]))
}

/// At least `len` numbers in `v`. The search directions are asked for one at a time: systems settle in well
/// under half the restart length on average, and clearing room for all of them was more work than some solves.
fn grown(v: &mut Vec<f64>, len: usize) {
    if v.len() < len {
        v.resize(len, 0.0);
    }
}

/// `solveSparse` once the matrix is checked and factored.
fn solve_factored(a: &SparseMatrix, f: &Ilu, b: &[f64], x: &mut [f64]) -> bool {
    assert!(b.len() >= a.n && x.len() >= a.n);
    if gmres(a, f, b, x) {
        return true;
    }
    for i in 0..a.n {
        if !finite(x[i]) {
            x[..a.n].fill(0.0);
            break;
        }
    }
    solve_deflated(a, f, b, x)
}

struct Settler {
    b_norm: f64,
    a_norm: f64,
}

impl Settler {
    fn new(a: &SparseMatrix, b: &[f64]) -> Self {
        Settler { b_norm: norm(&b[..a.n]), a_norm: frobenius(a) }
    }
    fn settled(&self, r: f64, x: &[f64]) -> bool {
        r <= RESIDUAL * self.b_norm || r <= RESIDUAL * (self.a_norm * norm(x) + self.b_norm)
    }
}

const DEFLATED_BYTES: f64 = (128u64 * (1 << 20)) as f64;
const DEFLATED_MAX_RESTART: f64 = 200.0;
const DEFLATED_MAX_ITERS: usize = 6_000;

/// `solveDeflated`: GMRES with a longer restart and ILU(0) plus a correction along the all-ones vector.
pub fn solve_deflated(a: &SparseMatrix, f: &Ilu, b: &[f64], x: &mut [f64]) -> bool {
    let n = a.n;
    let b = &b[..n];
    let x = &mut x[..n];
    if norm(b) == 0.0 {
        x.fill(0.0);
        return true;
    }
    let restart = 30f64.max(DEFLATED_MAX_RESTART.min((DEFLATED_BYTES / (8.0 * n as f64)).floor() - 1.0)) as usize;
    let ones = vec![1.0f64; n];
    let mut ae = vec![0.0f64; n];
    multiply(a, &ones, &mut ae);
    let mut e_ae = 0.0;
    for i in 0..n {
        e_ae += ae[i];
    }
    let mut tmp = vec![0.0f64; n];
    let prec = |v: &[f64], z: &mut [f64], tmp: &mut [f64]| {
        precondition(a, f, v, z);
        if !(e_ae != 0.0) {
            return;
        }
        multiply(a, z, tmp);
        let mut s = 0.0;
        for i in 0..n {
            s += v[i] - tmp[i];
        }
        let c = s / e_ae;
        for i in 0..n {
            z[i] = z[i] + c;
        }
    };
    let settler = Settler::new(a, b);
    let mut vv = Vec::with_capacity((restart + 1) * n);
    grown(&mut vv, n);
    let mut h = vec![0.0f64; (restart + 1) * restart];
    let mut cs = vec![0.0f64; restart];
    let mut sn = vec![0.0f64; restart];
    let mut g = vec![0.0f64; restart + 1];
    let mut w = vec![0.0f64; n];
    let mut z = vec![0.0f64; n];
    let residual = |x: &[f64], w: &mut [f64]| -> f64 {
        multiply(a, x, w);
        for i in 0..n {
            w[i] = b[i] - w[i];
        }
        norm(w)
    };
    let mut iters = 0usize;
    let mut last = f64::INFINITY;
    while iters < DEFLATED_MAX_ITERS {
        let beta = residual(x, &mut w);
        if settler.settled(beta, x) {
            return true;
        }
        if beta > 0.9 * last {
            return false;
        }
        last = beta;
        for i in 0..n {
            vv[i] = w[i] / beta;
        }
        g.fill(0.0);
        g[0] = beta;
        let mut j = 0usize;
        while j < restart && iters < DEFLATED_MAX_ITERS {
            grown(&mut vv, (j + 2) * n);
            let (left, right) = vv.split_at_mut((j + 1) * n);
            prec(&left[j * n..(j + 1) * n], &mut z, &mut tmp);
            let vj1 = &mut right[..n];
            multiply(a, &z, vj1);
            let hn = gram_schmidt(left, j, vj1, &mut h, restart, n);
            h[(j + 1) * restart + j] = hn;
            if hn > 0.0 {
                for q in 0..n {
                    vj1[q] = vj1[q] / hn;
                }
            }
            for i in 0..j {
                let av = h[i * restart + j];
                let c = h[(i + 1) * restart + j];
                h[i * restart + j] = cs[i] * av + sn[i] * c;
                h[(i + 1) * restart + j] = -sn[i] * av + cs[i] * c;
            }
            let av = h[j * restart + j];
            let c = h[(j + 1) * restart + j];
            let d = hypot(av, c);
            if d == 0.0 {
                return false;
            }
            cs[j] = av / d;
            sn[j] = c / d;
            h[j * restart + j] = d;
            h[(j + 1) * restart + j] = 0.0;
            g[j + 1] = -sn[j] * g[j];
            g[j] = cs[j] * g[j];
            if g[j + 1].abs() <= 0.1 * RESIDUAL * beta || hn == 0.0 {
                j += 1;
                break;
            }
            j += 1;
            iters += 1;
        }
        let mut y = vec![0.0f64; j];
        for i in (0..j).rev() {
            let mut s = g[i];
            for k in i + 1..j {
                s -= h[i * restart + k] * y[k];
            }
            y[i] = s / h[i * restart + i];
        }
        w.fill(0.0);
        for k in 0..j {
            let vk = &vv[k * n..(k + 1) * n];
            let yk = y[k];
            for q in 0..n {
                w[q] = w[q] + yk * vk[q];
            }
        }
        prec(&w, &mut z, &mut tmp);
        for q in 0..n {
            x[q] = x[q] + z[q];
        }
        for q in 0..n {
            if !finite(x[q]) {
                return false;
            }
        }
    }
    let r = residual(x, &mut w);
    settler.settled(r, x)
}

/// `gramSchmidt`: modified Gram-Schmidt of `w` against the first `j + 1` vectors of `v` (each `n` long),
/// coefficients into `h[i·stride + j]`; returns ‖w‖ after.
pub fn gram_schmidt(v: &[f64], j: usize, w: &mut [f64], h: &mut [f64], stride: usize, n: usize) -> f64 {
    let w = &mut w[..n];
    let v0 = &v[..n];
    let mut hh = 0.0;
    for q in 0..n {
        hh += w[q] * v0[q];
    }
    for i in 0..=j {
        h[i * stride + j] = hh;
        let vi = &v[i * n..(i + 1) * n];
        let mut s = 0.0;
        if i < j {
            let next = &v[(i + 1) * n..(i + 2) * n];
            for q in 0..n {
                let t = w[q] - hh * vi[q];
                w[q] = t;
                s += t * next[q];
            }
        } else {
            for q in 0..n {
                let t = w[q] - hh * vi[q];
                w[q] = t;
                s += t * t;
            }
        }
        hh = s;
    }
    hh.sqrt()
}

fn gmres(a: &SparseMatrix, f: &Ilu, b: &[f64], x: &mut [f64]) -> bool {
    let n = a.n;
    let b = &b[..n];
    let x = &mut x[..n];
    let b_norm = norm(b);
    if b_norm == 0.0 {
        x.fill(0.0);
        return true;
    }
    let mut vv = Vec::with_capacity((RESTART + 1) * n);
    grown(&mut vv, n);
    let mut zz = Vec::with_capacity(RESTART * n);
    let mut h = vec![0.0f64; (RESTART + 1) * RESTART];
    let mut cs = [0.0f64; RESTART];
    let mut sn = [0.0f64; RESTART];
    let mut g = [0.0f64; RESTART + 1];
    let mut w = vec![0.0f64; n];
    let residual = |x: &[f64], w: &mut [f64]| -> f64 {
        multiply(a, x, w);
        for i in 0..n {
            w[i] = b[i] - w[i];
        }
        norm(w)
    };
    let a_norm = frobenius(a);
    let settled = |r: f64, x: &[f64]| -> bool { r <= RESIDUAL * b_norm || r <= RESIDUAL * (a_norm * norm(x) + b_norm) };
    let mut iters = 0usize;
    let mut last = f64::INFINITY;
    while iters < MAX_ITERS {
        let beta = residual(x, &mut w);
        if settled(beta, x) {
            return true;
        }
        if beta > 0.9 * last {
            return false;
        }
        last = beta;
        for i in 0..n {
            vv[i] = w[i] / beta;
        }
        g.fill(0.0);
        g[0] = beta;
        let mut j = 0usize;
        while j < RESTART && iters < MAX_ITERS {
            grown(&mut vv, (j + 2) * n);
            grown(&mut zz, (j + 1) * n);
            let zj = &mut zz[j * n..(j + 1) * n];
            let (left, right) = vv.split_at_mut((j + 1) * n);
            precondition(a, f, &left[j * n..(j + 1) * n], zj);
            let vj1 = &mut right[..n];
            multiply(a, zj, vj1);
            let hn = gram_schmidt(left, j, vj1, &mut h, RESTART, n);
            h[(j + 1) * RESTART + j] = hn;
            if hn > 0.0 {
                for q in 0..n {
                    vj1[q] = vj1[q] / hn;
                }
            }
            for i in 0..j {
                let av = h[i * RESTART + j];
                let c = h[(i + 1) * RESTART + j];
                h[i * RESTART + j] = cs[i] * av + sn[i] * c;
                h[(i + 1) * RESTART + j] = -sn[i] * av + cs[i] * c;
            }
            let av = h[j * RESTART + j];
            let c = h[(j + 1) * RESTART + j];
            let d = hypot(av, c);
            if d == 0.0 {
                return false;
            }
            cs[j] = av / d;
            sn[j] = c / d;
            h[j * RESTART + j] = d;
            h[(j + 1) * RESTART + j] = 0.0;
            g[j + 1] = -sn[j] * g[j];
            g[j] = cs[j] * g[j];
            if g[j + 1].abs() <= 0.1 * RESIDUAL * b_norm || hn == 0.0 {
                j += 1;
                break;
            }
            j += 1;
            iters += 1;
        }
        let mut y = vec![0.0f64; j];
        for i in (0..j).rev() {
            let mut s = g[i];
            for k in i + 1..j {
                s -= h[i * RESTART + k] * y[k];
            }
            y[i] = s / h[i * RESTART + i];
        }
        for k in 0..j {
            let zk = &zz[k * n..(k + 1) * n];
            let yk = y[k];
            for q in 0..n {
                x[q] = x[q] + yk * zk[q];
            }
        }
        for q in 0..n {
            if !finite(x[q]) {
                return false;
            }
        }
    }
    let r = residual(x, &mut w);
    settled(r, x)
}
