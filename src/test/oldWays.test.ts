// NO NEW SPOT WORKS OUT A STEP CARD THE OLD WAY. Ten of one scan's thirteen bugs were such spots, left over from before (2026-12-31).
import { describe, expect, it } from 'vitest';
import { oldWays, program, type Spot } from './oldWays.ts';
import { ALLOWED, OWNERS } from './oldWaysAllowed.ts';

const ROOT = process.cwd();
const CUT = 120;
const key = (s: Pick<Spot, 'way' | 'file' | 'code'>): string => `${s.way} ${s.file}: ${s.code.slice(0, CUT)}`;
const INSTEAD = {
  words: 'tell mods apart with src/lib/itemMoves.ts and lines with src/simple/lineChanges.ts, never by their words',
  views: 'ask planView (src/simple/planView.ts) what a card holds and what a result does',
  parts: 'ask handOver (src/simple/handOver.ts) how a part ends',
  joined: 'build a sentence with phrase or inRow (src/lib/gameText.ts)',
} as const;

describe('the old ways', () => {
  const prog = program(ROOT);
  const spots = oldWays(prog, ROOT, (f) => /^src\/(?:simple|overlay|lib)\//.test(f)).filter((s) => !OWNERS.some((o) => o.way === s.way && o.file === s.file));

  it('are in no new spot, and the list of the right ones names none that is gone', () => {
    const left = ALLOWED.flatMap((a) => a.code.map((code) => key({ ...a, code })));
    const fresh = spots.filter((s) => { const i = left.indexOf(key(s)); if (i >= 0) left.splice(i, 1); return i < 0; });
    expect(fresh.map((s) => `${s.file}:${s.line} ${s.code.slice(0, CUT)}: ${INSTEAD[s.way]}`)).toEqual([]);
    expect(left).toEqual([]);
  });

  it('are found in code that has them', () => {
    // The one place's own words show that each kind is still seen: a renamed type or function would find nothing, and pass.
    const own = oldWays(prog, ROOT, (f) => OWNERS.some((o) => o.file === f));
    for (const o of OWNERS) expect(own.some((s) => s.way === o.way && s.file === o.file), `${o.way} in ${o.file}`).toBe(true);
    expect(spots.some((s) => s.way === 'joined')).toBe(true);
  });
}, 120_000);
