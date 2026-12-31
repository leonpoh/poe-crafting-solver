import { describe, it, expect } from 'vitest';
import { loadPatch, FROZEN_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import { decodeState, encodeState, FRAC_JUNK_PREFIX, withFrac } from '../../packages/optimizer/src/markovState.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { carryRoots, indexEndings, type Ending } from './carry.ts';
import { heldMods } from './positions.ts';

// WHERE A STEP 1 MAY LEAVE THE ITEM, READ KIND BY KIND (2026-12-30). `carryRoots` runs once for every solve of a split's
// whole plan, over the whole table; it describes one state of each kind (all but the junk's levels) and answers for the rest.
// The numbers below were recorded from the code that described every state; the Whittling one again on 2026-12-31, when a bone's
// offers changed and its table's order with them (that code reads the new table the same).
const eng = { data: loadPatch(FROZEN_PATCH_DIR), prices: loadFrozenPrices() };
const t = (base: string, tier: number) => (id: string) => ({ modId: `${base}/${id}`, tierDisplay: tier });
const hash = (a: readonly number[]): number => a.reduce((h, i) => Math.imul(h ^ i, 16777619) >>> 0, 2166136261);
const solved = (req: SolveRequest, prices = eng.prices) => runSolve({ ...eng, prices }, req).markov.routes!;

describe('carryRoots, read kind by kind', () => {
  it('a table with the Omen of Whittling, whose states differ mostly in their junk\'s levels', () => {
    const wand = t('Wands', 1);
    const table = solved({ kind: 'item', item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [wand('WeaponSpellDamage')], suffixes: [] },
      targets: [wand('WeaponSpellDamage'), wand('IncreasedCastSpeed')], spare: { prefixes: 2, suffixes: 2 }, runes: [],
      effort: { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy', fractureOrb: true } },
    { ...eng.prices, omens: { ...eng.prices.omens, OmenofWhittling: 1 } });
    const roots = carryRoots(table);
    const levels = (i: number): boolean => (decodeState(table.keys[i]!).lo ?? 0) !== 0;
    // The craft this is about: many roots are another's twin but for the levels, and some hold the mod this step wants.
    expect(roots.filter(levels).length).toBeGreaterThan(roots.length / 2);
    expect(roots.some((i) => decodeState(table.keys[i]!).present === 3)).toBe(true);
    expect([table.keys.length, roots.length, hash(roots)]).toEqual([3249, 470, 1281063697]);
  }, 60_000);

  it('a group ("any 2 of these three"), where the start names only some of what step 1 may land', () => {
    const g = (['Fire', 'Cold', 'Lightning'] as const).map((el, i) => ({ modId: `Rings/${el}Resistance`, tierDisplay: 4 + i, slot: 1, need: 2 }));
    const table = solved({ kind: 'item', item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [], suffixes: heldMods(g) },
      targets: [t('Rings', 5)('IncreasedLife'), ...g], runes: [], spare: { prefixes: 2, suffixes: 1 } });
    const roots = carryRoots(table);
    expect([table.keys.length, roots.length, hash(roots)]).toEqual([3770, 375, 1129001621]);
  }, 60_000);

  it('a state with a mod locked is a kind of its own, whatever its junk\'s levels', () => {
    const open = encodeState(1, 0, 1, 0, 0, 'rare', 0, 1);
    const table = { keys: [open, withFrac(open, FRAC_JUNK_PREFIX)], positions: [['Wands/A']], slotMasks: [1], obstacles: { prefix: 0, suffix: 0 }, restartIdx: 0 } as unknown as RouteTable;
    const ending = (frac: Ending['frac']): Ending => ({ prob: 1, present: ['Wands/A'], jp: 1, js: 0, flag: 'none', frac });
    expect(table.keys[0]).toContain('~');
    expect(indexEndings(table, [ending('none'), ending('junk-prefix')])).toEqual([0, 1]);
  });
});
