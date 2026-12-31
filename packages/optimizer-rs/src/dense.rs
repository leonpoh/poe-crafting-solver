//! `solveDenseInPlace` (packages/optimizer/src/denseSolve.ts), line for line: Gaussian elimination with partial
//! pivoting, each right-hand side solved in place. See the TypeScript for why each step is as it is.

use crate::finite;

/// Solves `A·x = b` for the `nrhs` right-hand sides in `rhs` (each `m` long, one after another), in place.
/// False when a pivot is zero or a solution is not finite.
pub fn solve_dense_in_place(a: &mut [f64], m: usize, rhs: &mut [f64], nrhs: usize) -> bool {
    assert!(a.len() >= m * m && rhs.len() >= m * nrhs);
    // A −0 anywhere and the row is eliminated over every column (denseSolve.ts).
    let mut skips = true;
    for &v in &a[..m * m] {
        if v == 0.0 && v.is_sign_negative() {
            skips = false;
            break;
        }
    }
    let mut nz = vec![0usize; m];
    for k in 0..m {
        let mut p = k;
        for r in k + 1..m {
            if a[r * m + k].abs() > a[p * m + k].abs() {
                p = r;
            }
        }
        if !(a[p * m + k].abs() > 1e-300) {
            return false;
        }
        if p != k {
            for col in k..m {
                a.swap(k * m + col, p * m + col);
            }
            for q in 0..nrhs {
                rhs.swap(q * m + k, q * m + p);
            }
        }
        let pivot = a[k * m + k];
        let mut count = 0;
        for col in k..m {
            if a[k * m + col] != 0.0 {
                nz[count] = col;
                count += 1;
            }
        }
        let (top, bottom) = a.split_at_mut((k + 1) * m);
        let prow = &top[k * m..k * m + m];
        for r in k + 1..m {
            let row = &mut bottom[(r - k - 1) * m..(r - k) * m];
            let f = row[k] / pivot;
            if f == 0.0 {
                continue;
            }
            if skips && !f.is_nan() {
                for &col in &nz[..count] {
                    // SAFETY: every `col` is under `m`, the length of both rows.
                    unsafe {
                        let x = row.get_unchecked_mut(col);
                        *x = *x - f * *prow.get_unchecked(col);
                    }
                }
            } else {
                for col in k..m {
                    row[col] = row[col] - f * prow[col];
                }
            }
            for q in 0..nrhs {
                let bk = rhs[q * m + k];
                rhs[q * m + r] = rhs[q * m + r] - f * bk;
            }
        }
    }
    for r in (0..m).rev() {
        let arow = &a[r * m..r * m + m];
        for q in 0..nrhs {
            let b = &mut rhs[q * m..q * m + m];
            let mut x = b[r];
            for col in r + 1..m {
                x -= arow[col] * b[col];
            }
            b[r] = x / arow[r];
            if !finite(b[r]) {
                return false;
            }
        }
    }
    true
}
