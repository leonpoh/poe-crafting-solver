import { describe, it, expect } from 'vitest';
import { limitsOf } from '../../packages/engine/src/item.ts';
import { decodeState, type StateKey } from '../../packages/optimizer/src/markovState.ts';
import { runSolve } from '../lib/solve.ts';
import { readCards } from '../test/readCards.ts';
import { withPrices } from '../test/simplePage.tsx';
import { finishReader } from './realFinish.ts';
import { withTwins } from './essenceTwins.ts';
import { offeredMods } from './keepMods.ts';
import { walkOf } from './words.ts';

// "ANY 1 OF COLD OR LIGHTNING": the solver keeps both essences' mods as one. An Essence of Thawing makes Cold, the card drew Cold
// NEW, and the recipe view beside it said "Cold Resistance (essence) lands, Lightning Resistance lands" of the one mod (2026-12-31).
describe('an essence\'s mod in words', () => {
  it('is the one the essence makes, on the map and in the recipe view as on the item', () => {
    const engine = withPrices({ 'essence:normal:Amulets/Essence_ColdResistance': 0.01, 'essence:greater:Amulets/Essence_ColdResistance': 0.01 });
    const mod = (name: string, tierDisplay: number, slot?: number) => ({ modId: `Amulets/${name}`, tierDisplay, ...(slot ? { slot, need: 1 } : {}) });
    const base = 'Amulets_2p4s', offered = offeredMods(engine.data, base, []);
    const targets = withTwins([mod('LightningResistance', 6, 1), mod('ColdResistance', 5, 1), mod('IncreasedCastSpeed', 4)], [...offered.prefixes, ...offered.suffixes], { held: [] });
    const { markov: m } = runSolve(engine, { kind: 'lab', from: { baseId: base, level: 82 }, targets, runes: [], baseCost: 20, effort: { maxMillis: 120_000, maxNodes: 50, stepRoutes: false } });
    const { prefixes, suffixes } = limitsOf(engine.data.bases.get(base));
    const said = [...readCards(engine, m, { prefixes, suffixes }).values()].filter((c) => /Essence of/.test(c.step.use)).flatMap(({ card }) => card.results.map((r) => {
      const drawn = card.diffOf(card.outcome(r), r, r.did);
      return { made: drawn.some((l) => l.added && l.t === '+X% to Cold Resistance (essence)'), row: card.rowSaid(r, drawn), what: r.what };
    })).filter((x) => x.made);
    expect(said.length).toBeGreaterThan(0);
    for (const { row, what } of said) { expect(row).toMatch(/^\+X% to Cold Resistance/); expect(`${row} ${what}`).not.toContain('Lightning'); }
  }, 300_000);
});

// At shipped prices the plan may end on another resistance and a Flux, and that rule still said the low copy blocks (2026-12-31).
it('an Essence\'s low copy blocks nothing where a Flux is priced too, until the item holds a resistance to turn', () => {
  const engine = withPrices({}), offered = offeredMods(engine.data, 'Rings', []);
  const life = (tierDisplay: number) => ({ modId: 'Rings/IncreasedLife', tierDisplay });
  const targets = withTwins([life(3), { modId: 'Rings/FireResistance', tierDisplay: 3 }], [...offered.prefixes, ...offered.suffixes], { held: ['Rings/Essence_FireResistance'] });
  const { markov: m } = runSolve(engine, { kind: 'lab', from: { item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [life(2)], suffixes: [{ modId: 'Rings/Essence_FireResistance', tierDisplay: 4 }, { modId: 'Rings/Strength', tierDisplay: 2 }] } },
    targets, spare: { prefixes: 2, suffixes: 2 }, runes: [], baseCost: 20, effort: { maxMillis: 120_000, maxNodes: 50, stepRoutes: false } });
  const { blocks } = finishReader(engine, m)!, start = m.nodes.find((n) => n.isStart)!;
  const held = walkOf(m, () => '', 500).steps().map((x) => x.node).filter((n) => n.blocked.some((x) => x.essence && x.text.includes('Fire')) && !n.isGoal);
  const says = (n: typeof start): boolean => blocks!(n.key, n.blocked.find((x) => x.essence)!);
  expect(m.flux).toBeDefined();
  expect(start.blocked.map((x) => x.essence)).toEqual([true]);
  expect(says(start)).toBe(false);
  const holds = (n: typeof start, of: readonly string[]): boolean => m.routes!.positions.some((ids, p) => (decodeState(n.key as StateKey).present & (1 << p)) !== 0 && ids.some((id) => of.includes(id)));
  const turns = held.filter((n) => holds(n, m.flux!.members) && !holds(n, ['Rings/FireResistance']));
  expect(turns.length).toBeGreaterThan(0);
  for (const n of turns) expect(says(n)).toBe(true);
}, 300_000);
