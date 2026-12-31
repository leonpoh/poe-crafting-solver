// The Rust move building reads the action space's state numbering through its host (`host.index`, rustProgram.ts)
// while a state is built. Left on the host after, it held the build's whole scope, its move tables with it: a host
// stays reachable once its space is freed (the action space keeps it to tell it was freed), and the engine holds a host
// it read during a job to the job's end. A held amulet's step 2 with the Fracturing Orb kept ~1 GB of a finished
// solve's moves alive that way while the next solve built its own, and the browser ran out of memory (2026-12-19).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { RustSpace, setRustMoves } from '../../packages/optimizer/src/rustSpace.ts';
import { runSolve, type SolveRequest } from './solve.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };
const wand = (id: string) => ({ modId: `Wands/${id}`, tierDisplay: 1 });

afterEach(() => { setRustMoves(undefined); vi.restoreAllMocks(); });

describe('a Rust action space\'s host', () => {
  it('reads the state numbering while a state is built, and lets go of it after', () => {
    setRustMoves(true);
    const indexOf = (s: RustSpace): unknown => (s.host as { index?: unknown }).index;
    const spaces = new Set<RustSpace>();
    // Every value the host's numbering is set to, in order, watched from the first build of each space on.
    const sets: string[] = [];
    let readDuring = 0;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the space as `this` below
    const build = RustSpace.prototype.build;
    vi.spyOn(RustSpace.prototype, 'build').mockImplementation(function (this: RustSpace, ...a: Parameters<RustSpace['build']>) {
      if (!spaces.has(this)) {
        spaces.add(this);
        let v: unknown = indexOf(this);
        sets.push(typeof v);
        Object.defineProperty(this.host, 'index', { get: () => v, set: (x: unknown) => { v = x; sets.push(typeof x); }, configurable: true });
      }
      if (typeof indexOf(this) === 'function') readDuring++;
      return build.apply(this, a);
    });
    const held: SolveRequest = {
      kind: 'item', effort, spare: { prefixes: 2, suffixes: 2 },
      item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [wand('WandMoreSpellDamage')], suffixes: [] },
      targets: [wand('WandMoreSpellDamage'), wand('IncreasedCastSpeed')],
    };
    expect(Number.isFinite(runSolve({ data, prices }, held).markov?.expectedCost)).toBe(true);
    expect(spaces.size).toBeGreaterThan(0);
    expect(readDuring).toBeGreaterThan(0);
    // Set for a build, cleared after it, every time.
    expect(sets.length).toBeGreaterThan(2);
    sets.forEach((t, i) => expect(t, `set ${i}`).toBe(i % 2 === 0 ? 'function' : 'undefined'));
    for (const s of spaces) expect(indexOf(s)).toBeUndefined();
  }, 300_000);
});
