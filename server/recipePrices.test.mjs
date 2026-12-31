import { describe, it, expect, vi } from 'vitest';
import { encode } from './json.mjs';
import { recipeGrades, recipePricer, recordCost } from './recipePrices.mjs';

// THE RECIPE LIBRARY'S COSTS (GET /api/recipes): a grade priced from this server's checked answers at today's
// prices where it holds every step of the grade's saved plan; else the saved plan's own cost and date; else the
// cost recipes.json records. Fakes for the store here; cache.test.mjs runs the real server.

const item = { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 }], suffixes: [] };
const step1 = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 }] };
const step2 = { kind: 'item', item, targets: [{ modId: 'Wands/IncreasedCastSpeed', tierDisplay: 5 }] };
const at = (expectedCost, bound = 'exact') => ({ markov: { applicable: true, feasible: true, expectedCost, bound } });
const share = encode({ v: 1, craft: 'eyJ2IjoxfQ', asOf: '2026-11-20T06:00:00Z', rates: { divine: 400 }, stages: [{ req: step1, result: at(1200) }, { req: step2, result: at(800) }] });
const file = { recipes: [
  { id: 'caster-wand', grades: { t1: { share: 'AbCdEfGhIjKlMnOpQrStUv' }, t12: { cost: 900, bound: 'upper', pricesOf: '2026-11-19', divine: 350 }, t14: {} } },
] };
const today = () => ({ pricesOf: '2026-11-24', divine: 420 });
const keyed = (answers) => (req) => Promise.resolve(answers.get(JSON.stringify(req)) ?? null);

describe('the recipe pricer', () => {
  it('prices a grade from today\'s checked answers to every step of its saved plan, at today\'s sheet', async () => {
    const answers = new Map([[JSON.stringify(step1), at(1000)], [JSON.stringify(step2), at(500)]]);
    const p = recipePricer({ grades: recipeGrades(file), readShare: async () => share, lookup: keyed(answers), ensure: vi.fn(), today });
    const t = await p.refresh();
    expect(t['caster-wand/t1']).toEqual({ cost: 1500, bound: 'exact', pricesOf: '2026-11-24', divine: 420 });
  });

  it('falls back to the saved plan\'s cost and date where a step has no answer today, and to the file\'s record', async () => {
    const answers = new Map([[JSON.stringify(step1), at(1000)]]);
    const p = recipePricer({ grades: recipeGrades(file), readShare: async () => share, lookup: keyed(answers), ensure: vi.fn(), today });
    const t = await p.refresh();
    expect(t['caster-wand/t1']).toEqual({ cost: 2000, bound: 'exact', pricesOf: '2026-11-20', divine: 400 });
    expect(t['caster-wand/t12']).toEqual({ cost: 900, bound: 'upper', pricesOf: '2026-11-19', divine: 350 });
    expect(t['caster-wand/t14']).toBeUndefined();
  });

  it('a saved plan that can\'t be read is no cost, never a blank: the record stands, or nothing', async () => {
    const p = recipePricer({ grades: recipeGrades({ recipes: [{ id: 'r', grades: { t1: { share: 'x', cost: 5, bound: 'exact', pricesOf: '2026-11-01', divine: 300 } } }] }),
      readShare: async () => null, lookup: async () => null, ensure: vi.fn(), today });
    expect((await p.refresh())['r/t1']).toEqual({ cost: 5, bound: 'exact', pricesOf: '2026-11-01', divine: 300 });
    expect(recordCost({ cost: 5, bound: 'exact' })).toBeNull();
  });

  it('a saved plan too big to read is priced from its record, and never read again', async () => {
    const readShare = vi.fn(async () => { throw new Error('too big'); });
    const p = recipePricer({ grades: recipeGrades({ recipes: [{ id: 'r', grades: { t1: { share: 'x', cost: 5, bound: 'exact', pricesOf: '2026-11-01', divine: 300 } } }] }),
      readShare, lookup: async () => null, ensure: vi.fn(), today });
    expect((await p.refresh())['r/t1']).toEqual({ cost: 5, bound: 'exact', pricesOf: '2026-11-01', divine: 300 });
    await p.warm();
    await p.refresh();
    expect(readShare).toHaveBeenCalledTimes(1);
  });

  it('warms only the steps this server has no answer to, one at a time, from the saved plan\'s own answer', async () => {
    const answers = new Map([[JSON.stringify(step1), at(1000)]]);
    let running = 0;
    let most = 0;
    const ensure = vi.fn(async (req, saved) => {
      running++; most = Math.max(most, running);
      await new Promise((ok) => setTimeout(ok, 5));
      answers.set(JSON.stringify(req), at(saved.markov.expectedCost - 100));
      running--;
    });
    const p = recipePricer({ grades: recipeGrades(file), readShare: async () => share, lookup: keyed(answers), ensure, today });
    await p.warm();
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(ensure.mock.calls[0][0]).toEqual(step2);
    expect(ensure.mock.calls[0][1].markov.expectedCost).toBe(800);
    expect(most).toBe(1);
    expect((await p.refresh())['caster-wand/t1']).toEqual({ cost: 1700, bound: 'exact', pricesOf: '2026-11-24', divine: 420 });
  });

  it('prices a fracture-first way at today\'s prices: step 0 from the roll answered today and today\'s orbs', async () => {
    const locked = { ...item, prefixes: [{ ...item.prefixes[0], fractured: true }] };
    const roll = { ...step1, baseCost: 10 };
    const f1 = { kind: 'lab', from: { item: locked }, targets: [{ modId: 'Wands/IncreasedCastSpeed', tierDisplay: 5 }], rebuyable: true, baseCost: 40 };
    const plan = encode({ v: 1, craft: 'eyJ2IjoxfQ', asOf: '2026-11-20', rates: { divine: 400 }, stages: [
      { req: step1, result: at(1200) }, { req: step2, result: at(800) },
      { req: roll, result: at(30), zero: { cost: 40, perAttempt: 10, success: 0.25, annuls: 3, roll: 1, fill: { rarity: 'rare', mods: 4, orbs: [] } } },
      { req: f1, result: at(20) },
    ] });
    // Today the roll ends on a 4-mod Rare: one try in four locks the mod, then three Annulments.
    const rolled = { markov: { ...at(5).markov, nodes: [{ isGoal: true, visitRate: 1, rarity: 'rare', present: [{}], blocked: [], junkPrefixes: 1, junkSuffixes: 2 }] } };
    const answers = new Map([[JSON.stringify(step1), at(1000)], [JSON.stringify(step2), at(500)], [JSON.stringify(roll), rolled], [JSON.stringify(f1), at(25)]]);
    const sheet = () => ({ ...today(), currency: { fracturing: 6, annul: 2, augment: 1, regal: 1, exalt: 1 } });
    const p = recipePricer({ grades: recipeGrades(file), readShare: async () => plan, lookup: keyed(answers), ensure: vi.fn(), today: sheet });
    // Step 0: (10 + 5 + 0 + 6) / 0.25 + 3 × 2 = 90, the first base (10) left out; then step 1's 25.
    expect((await p.refresh())['caster-wand/t1']).toEqual({ cost: 105, bound: 'exact', pricesOf: '2026-11-24', divine: 420 });
  });
});
