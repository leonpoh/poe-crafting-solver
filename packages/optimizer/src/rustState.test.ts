// The Rust spelling of item states (packages/optimizer-rs/src/state.rs) against the TypeScript's (markovState.ts):
// every field, every optional part of a key (crafted mark, level buckets, fracture, unknown, Abyssal Mark).

import { describe, expect, it } from 'vitest';
import { encodeState, withFrac, withMark, withPend, type McRarity } from './markovState.ts';
import { rustCanonicalKeys, rustStateKeys, type RustStateFields } from './rustKernel.ts';
import { encoderFor } from './markovSymmetry.ts';

const RARITIES: readonly McRarity[] = ['normal', 'magic', 'rare'];

describe('Rust state keys', () => {
  it('spell every state as the TypeScript does', () => {
    let seed = 7;
    const r = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const states: RustStateFields[] = [];
    for (let c = 0; c < 4000; c++) {
      // Level buckets: base-8 digits up to 8^17, as a LowCode can hold.
      let lo = 0;
      if (r(3) > 0) for (let d = 0; d < 1 + r(17); d++) lo = lo * 8 + r(8);
      states.push({
        present: r(256), blocked: r(256), jp: r(4), js: r(4), flagged: r(12), rarity: r(3),
        extra: r(4) === 0 ? r(11) - 2 : 0, lo: r(2) === 0 ? 0 : lo, frac: r(2) === 0 ? 0 : r(12),
        unknown: r(3) === 0, ...(r(4) === 0 ? { mark: true, ...(r(2) === 0 ? { pend: r(20) } : {}) } : { mark: false }),
      });
    }
    const ts = states.map((s) => {
      const k = withFrac(encodeState(s.present, s.blocked, s.jp, s.js, s.flagged, RARITIES[s.rarity], s.extra, s.lo), s.frac, s.unknown);
      return s.pend !== undefined ? withPend(k, s.pend) : s.mark ? withMark(k) : k;
    });
    expect(rustStateKeys(states)).toEqual(ts);
  });

  it('canonicalise interchangeable targets as encoderFor does, buckets and the bone\'s mark travelling with them', () => {
    let seed = 11;
    const r = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const shapes: { classes: number[][]; lines: number }[] = [
      { classes: [[0, 1]], lines: 0 },
      { classes: [[0, 2, 3], [4]], lines: 0 },
      { classes: [[1, 2], [3, 5, 6]], lines: 2 },
      { classes: [[0, 1, 2]], lines: 3 },
      { classes: [[5]], lines: 1 },
    ];
    for (const { classes, lines } of shapes) {
      const inputs = Array.from({ length: 3000 }, () => {
        let lo = 0;
        for (let d = 0; d < 2 * lines + 1 + 7; d++) lo = lo * 8 + (r(3) === 0 ? r(lines + 1) : 0);
        return { present: r(128), blocked: r(128), jp: r(3), js: r(3), flagged: r(3) === 0 ? 3 + r(7) : r(3), rarity: r(3), extra: r(5) === 0 ? (r(2) === 0 ? 3 + r(7) : r(5) - 2) : 0, lo: lines > 0 ? lo : 0 };
      });
      const enc = encoderFor(classes, lines);
      const ts = inputs.map((s) => enc(s.present, s.blocked, s.jp, s.js, s.flagged, RARITIES[s.rarity], s.extra, s.lo));
      expect(rustCanonicalKeys(classes, lines, inputs)).toEqual(ts);
    }
  });
});
