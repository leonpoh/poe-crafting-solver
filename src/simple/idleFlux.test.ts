import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import type { Engine } from '../lib/engine.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { wantedCount } from './cardWords.tsx';
import { finishReader } from './realFinish.ts';

const PATCH = 'data/patches/0.5.0';
const sheet = loadFrozenPrices();
// The recorded sheet is older than the Fluxes.
const eng: Engine = { data: loadShippedPatch(PATCH), prices: { ...sheet, currency: { ...sheet.currency, 'flux:chaos': 110 } } };
const ring = { baseId: 'Rings', level: 82 };
const targets = [{ modId: 'Rings/IncreasedMana', tierDisplay: 4 }, { modId: 'Rings/ChaosResistance', tierDisplay: 4 }];
const elemental = /(Fire|Cold|Lightning) Resistance/;

// A ring that asks for Mana and Chaos Resistance: part 2 starts with an Essence's Chaos Resistance on it and never takes it
// off, yet each elemental resistance a Void Flux could turn was drawn as a mod asked for, with a card of its own (2026-12-29).
describe('a resistance a Flux could turn, beside the one asked for', () => {
  it('is junk in a plan that never loses the one asked for, on its cards and its finished items', () => {
    // With Life since 2026-12-30: with Mana the plan with the Flux weighed no longer comes out lower than the one without, once junk's odds were exact.
    const targets = [{ modId: 'Rings/IncreasedLife', tierDisplay: 4 }, { modId: 'Rings/ChaosResistance', tierDisplay: 4 }];
    // Part 2 of the ring: from a Rare with the Chaos Resistance, which a start over makes again for 28 ex.
    const m = runSolve(eng, {
      kind: 'lab', from: { item: { ...ring, rarity: 'rare', prefixes: [], suffixes: [targets[1]!] } }, targets, rebuyable: true, baseCost: 27.250854685099846,
      effort: { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy', fractureOrb: true },
      spare: { prefixes: 2, suffixes: 2 }, runes: [], excluded: ['essence:perfect:Rings/PerfectEssence_EssenceAbyss', 'fracturing', 'forgemark', 'forgemark_greater', 'forgemark_perfect', 'OmenofWhittling'],
    } as unknown as SolveRequest).markov;
    expect(m.flux).toBeUndefined();
    expect(m.fluxSpare?.members).toHaveLength(3);
    const drawn = m.nodes.filter((n) => n.visitRate > 0);
    expect(drawn.length).toBeGreaterThan(5);
    for (const n of drawn) expect([...n.present, ...n.blocked].filter((x) => elemental.test(x.text)), n.key).toEqual([]);
    // Nothing is lost by it: an item still holds as many mods as the state has.
    expect(drawn.some((n) => n.junkSuffixes > 0)).toBe(true);
    const finish = finishReader(eng, m)!;
    const ends = drawn.flatMap((n) => finish(n.key));
    expect(ends.length).toBeGreaterThan(0);
    for (const f of ends) expect(f.node.present.filter((x) => elemental.test(x.text))).toEqual([]);
  }, 300_000);

  it('keeps its name where the plan may finish on it', () => {
    const m = runSolve(eng, { kind: 'lab', from: ring, targets, baseCost: 6.6, spare: { prefixes: 2, suffixes: 2 }, runes: [] } as unknown as SolveRequest).markov;
    expect(m.flux?.members).toHaveLength(3);
    expect(m.nodes.some((n) => n.present.some((x) => elemental.test(x.text)))).toBe(true);
    // Only one of the resistances on an item can count: the rest are junk to the player, by name (2026-12-30).
    const resists = m.nodes.map((n) => n.present.filter((x) => /Resistance/.test(x.text)));
    const two = resists.filter((xs) => xs.length > 1);
    expect(two.length).toBeGreaterThan(0);
    // None counts beside a low roll of one of them: the Flux finishes no such item, and a card said "2 of 2 wanted mods" over one (2026-12-30).
    const lowOf = (n: (typeof m.nodes)[number]): boolean => n.blocked.some((x) => /Resistance/.test(x.text)) && !n.present.some((x) => /Chaos Resistance/.test(x.text));
    for (const n of m.nodes) expect(n.present.filter((x) => /Resistance/.test(x.text) && !x.extra), n.key).toHaveLength(lowOf(n) ? 0 : Math.min(1, n.present.filter((x) => /Resistance/.test(x.text)).length));
    const stuck = m.nodes.filter((n) => lowOf(n) && n.present.some((x) => elemental.test(x.text)));
    expect(stuck.length).toBeGreaterThan(0);
    for (const n of stuck) {
      expect(finishReader(eng, m)!.slots!(n.key)!.flat().map((x) => x.text), n.key).toContain('+#% to Chaos Resistance');
      expect(wantedCount(n.present, {}), n.key).toBe(n.present.filter((x) => !elemental.test(x.text)).length);
    }
    // The one asked for is the one that counts, where it is there.
    const asked = two.filter((xs) => xs.some((x) => /Chaos Resistance/.test(x.text)));
    expect(asked.length).toBeGreaterThan(0);
    for (const xs of asked) expect(xs.find((x) => !x.extra)!.text).toMatch(/Chaos Resistance/);
    // Of two the Flux could turn, a bone's is the junk one: a Cold it lands beside a Fire is no better than the Fire.
    const boned = m.nodes.filter((n) => n.desecratedTarget !== undefined && elemental.test(n.desecratedTarget)
      && n.present.filter((x) => /Resistance/.test(x.text)).length > 1 && !n.present.some((x) => /Chaos/.test(x.text)));
    expect(boned.length).toBeGreaterThan(0);
    for (const n of boned) expect(n.present.find((x) => x.text === n.desecratedTarget)!.extra, n.key).toBe(true);
    // A finished item turned by the Flux still holds one resistance asked for, and no more.
    const finish = finishReader(eng, m)!;
    const turned = m.nodes.flatMap((n) => finish(n.key)).filter((x) => x.flux);
    expect(turned.length).toBeGreaterThan(0);
    for (const x of turned) expect(x.finished.present.filter((y) => /Resistance/.test(y.text) && !y.extra).map((y) => y.text)).toEqual([expect.stringMatching(/Chaos Resistance/)]);
  }, 300_000);
});
