// The Desecration keep odds (`exactKeep`) with its three-shown pass over the atoms still holding a share only
// (2026-12-10): the same numbers to the last bit as the pass over every atom it replaced, which is kept here,
// verbatim save its scratch arrays and where it reads the block, as the reference for ordinary mods of one side.
import { describe, it, expect } from 'vitest';
import { atomBlock, exactKeep, heldSets, type OfferAtom, type OfferScenario } from './markovOffer.ts';

function exactKeepBefore(
  P: ArrayLike<number>, b0: number, K: number, offer: number, order: (r: number) => number, w: { [i: number]: number },
): void {
  if (offer > 3) throw new Error(`exactKeep: an offer of ${offer} (the sums are for three)`);
  const A = P[b0]!;
  let E = 0;
  let sc0 = b0 + 2;
  for (let a = 0; a < A; a++) { const c = P[sc0 + 2]!; E += c; sc0 += 3 + 2 * c; }
  const m = new Float64Array(A), F = new Float64Array(A), m0 = new Float64Array(A), F0 = new Float64Array(A), id = new Float64Array(A);
  const atomOf = new Int32Array(E), share = new Float64Array(E), outStart = new Int32Array(K + 2), ws = new Float64Array(K);
  // Count each outcome's entries, then place them (a counting sort): removing an outcome touches its atoms only.
  outStart.fill(0, 0, K + 2);
  for (let a = 0, at = b0 + 2; a < A; a++) {
    const c = P[at + 2]!;
    m0[a] = P[at]!;
    F0[a] = 0;
    for (let e = 0; e < c; e++) { outStart[P[at + 3 + 2 * e]! + 2]!++; F0[a] = F0[a]! + P[at + 4 + 2 * e]!; }
    at += 3 + 2 * c;
  }
  for (let j = 0; j < K; j++) outStart[j + 2] = outStart[j + 2]! + outStart[j + 1]!;
  for (let a = 0, at = b0 + 2; a < A; a++) {
    const c = P[at + 2]!;
    for (let e = 0; e < c; e++) {
      const j = P[at + 3 + 2 * e]!;
      const slot = outStart[j + 1]!++;
      atomOf[slot] = a; share[slot] = P[at + 4 + 2 * e]!;
    }
    at += 3 + 2 * c;
  }
  for (let j = 0; j < K; j++) w[j] = 0;
  const S = P[sc0]!;
  for (let sc = 0, at = sc0 + 1; sc < S; sc++) {
    const p = P[at]!, d = P[at + 5]!;
    for (let a = 0; a < A; a++) { m[a] = m0[a]!; F[a] = F0[a]!; }
    for (let e = 0; e < d; e++) m[P[at + 6 + e]!] = 0;
    let G = P[at + 6 + d]!, Q = P[at + 7 + d]!, R = P[at + 8 + d]!;
    at += 9 + d;
    let live = 0;
    let mass = 0;
    for (let a = 0; a < A; a++) { mass += m[a]!; if (m[a]! > 0) live++; }
    if (!(mass > 0) || !(p > 0)) continue;
    for (let a = 0; a < A; a++) { m[a] = m[a]! / mass; id[a] = m[a]! < 1 ? 1 / (1 - m[a]!) : 0; }
    const L = Math.min(offer, live);
    // L = 2: Σ_i g_i (G − g_i) / (1 − m_i) = G·Q2 − R2, with Q2 = Σ g/(1 − m) and R2 = Σ g²/(1 − m).
    if (L === 2) {
      Q = 0; R = 0;
      for (let a = 0; a < A; a++) { const g = m[a]! * F[a]!; Q += g * id[a]!; R += g * g * id[a]!; }
    }
    // Rounding left by the running sums is snapped: a share within 1e-12 of 0 or 1 is that.
    const shareNow = (): number => {
      const x = L >= 2 ? G * Q - R : L === 1 ? G : 1;
      return x < 1e-12 ? 0 : x > 1 - 1e-12 ? 1 : x;
    };
    let prev = shareNow();
    for (let r = 0; r < K; r++) {
      const idx = order(r);
      // The last outcome left is kept whenever nothing cheaper was: no sums to move.
      if (r === K - 1) { ws[idx] = prev; break; }
      for (let e = outStart[idx]!; e < outStart[idx + 1]!; e++) {
        const x = atomOf[e]!;
        const f0 = F[x]!;
        let f = f0 - share[e]!;
        if (f < 1e-12) f = 0;
        if (f === f0) continue;
        F[x] = f;
        const mx = m[x]!;
        const go = mx * f0, gn = mx * f;
        G += gn - go;
        if (L === 2) {
          Q += (gn - go) * id[x]!;
          R += (gn * gn - go * go) * id[x]!;
        } else if (L >= 3) {
          const dx = 1 - mx;
          let dq = 0;
          let dr = 0;
          for (let j = 0; j < A; j++) {
            if (j === x) continue;
            const gj = m[j]! * F[j]!;
            if (!(gj > 0)) continue;
            const dxj = dx - m[j]!;
            if (!(dxj > 1e-15)) continue;
            const c = (id[x]! + id[j]!) / dxj; // c_xj + c_jx
            dq += gj * c;
            dr += gj * c * (gj + gn + go);
          }
          Q += (gn - go) * dq;
          R += (gn - go) * dr;
        }
      }
      const next = shareNow();
      ws[idx] = Math.max(0, prev - next);
      prev = next;
    }
    for (let j = 0; j < K; j++) w[j] = w[j]! + p * ws[j]!;
  }
}


const bits = (x: number): string => { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, x); return b.getBigUint64(0).toString(16); };

describe('exactKeep — skipping the emptied atoms changes no bit', () => {
  it('gives the old pass\'s numbers exactly, atoms emptying as outcomes are taken away, with held-junk scenarios', () => {
    let seed = 7;
    const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    let emptied = 0;
    for (let trial = 0; trial < 400; trial++) {
      const K = 2 + Math.floor(rnd() * 8);
      const n = 1 + Math.floor(rnd() * 12);
      const atoms: OfferAtom[] = [];
      for (let a = 0; a < n; a++) {
        const outs: [number, number][] = [];
        let left = 1;
        const parts = 1 + Math.floor(rnd() * 3);
        for (let q = 0; q < parts; q++) {
          const f = q === parts - 1 ? left : left * rnd();
          left -= f;
          outs.push([Math.floor(rnd() * K), f]);
        }
        // Some atoms land one outcome whole, so they empty at once when it is taken; some land several.
        atoms.push({ m: 100 + rnd() * 9000, side: 0, carved: false, outs });
      }
      const held = Math.floor(rnd() * Math.min(3, n));
      const scenarios: OfferScenario[] = held > 0 && n > held ? heldSets(atoms.map((x) => x.m), held).map((x) => ({ ...x, side: 0 })) : [{ p: 1, side: 0, drop: [] }];
      const block = atomBlock(atoms, scenarios);
      const order = Array.from({ length: K }, (_, j) => j).sort(() => rnd() - 0.5);
      {
        const want = new Array<number>(K).fill(0);
        const got = new Array<number>(K).fill(0);
        exactKeepBefore(block, 0, K, 3, (r) => order[r]!, want);
        exactKeep(block, 0, K, 3, (r) => order[r]!, got);
        expect(got.map(bits)).toEqual(want.map(bits));
      }
      if (atoms.some((x) => x.outs.length === 1)) emptied++;
    }
    expect(emptied).toBeGreaterThan(100);
  });

  // 2026-12-12: the pass reads each atom's m·F from a kept array (`g`), drops an emptied atom in the same pass, and
  // reads the share through a plain function rather than a closure over the sums. Wide pools too: past 64 atoms the
  // scratch arrays (`g` among them) are grown, and most atoms land in several outcomes, as a real Desecration's do.
  it('gives the old pass\'s numbers exactly on wide pools (up to 90 atoms), the scratch grown on the way', () => {
    let seed = 2026;
    const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    let wide = 0;
    for (let trial = 0; trial < 120; trial++) {
      const K = 4 + Math.floor(rnd() * 20);
      const n = 3 + Math.floor(rnd() * 88);
      if (n > 64) wide++;
      const atoms: OfferAtom[] = [];
      for (let a = 0; a < n; a++) {
        const outs: [number, number][] = [];
        let left = 1;
        const parts = 1 + Math.floor(rnd() * 4);
        for (let q = 0; q < parts; q++) {
          const f = q === parts - 1 ? left : left * rnd();
          left -= f;
          outs.push([Math.floor(rnd() * K), f]);
        }
        atoms.push({ m: 50 + rnd() * 5000, side: 0, carved: false, outs });
      }
      const held = Math.floor(rnd() * 3);
      const scenarios: OfferScenario[] = held > 0 && n > held && n <= 20 ? heldSets(atoms.map((x) => x.m), held).map((x) => ({ ...x, side: 0 })) : [{ p: 1, side: 0, drop: [] }];
      const block = atomBlock(atoms, scenarios);
      const order = Array.from({ length: K }, (_, j) => j).sort(() => rnd() - 0.5);
      {
        const want = new Array<number>(K).fill(0);
        const got = new Array<number>(K).fill(0);
        exactKeepBefore(block, 0, K, 3, (r) => order[r]!, want);
        exactKeep(block, 0, K, 3, (r) => order[r]!, got);
        expect(got.map(bits)).toEqual(want.map(bits));
      }
    }
    expect(wide).toBeGreaterThan(20);
  });

  it('reads a block placed after other odds (`b0`), as a move stores it', () => {
    const atoms: OfferAtom[] = [
      { m: 9000, side: 0, carved: false, outs: [[0, 4 / 9], [1, 5 / 9]] }, { m: 9000, side: 0, carved: false, outs: [[1, 1]] }, { m: 4000, side: 0, carved: false, outs: [[2, 1]] },
      { m: 7000, side: 0, carved: false, outs: [[2, 0.5], [0, 0.5]] }, { m: 6000, side: 0, carved: false, outs: [[1, 1]] },
    ];
    const P = [0.25, 0.25, 0.5, ...atomBlock(atoms, [{ p: 1, side: 0, drop: [] }])];
    const want = [0, 0, 0];
    const got = [0, 0, 0];
    exactKeepBefore(P, 3, 3, 3, (r) => [2, 0, 1][r]!, want);
    exactKeep(P, 3, 3, 3, (r) => [2, 0, 1][r]!, got);
    expect(got.map(bits)).toEqual(want.map(bits));
  });
});
