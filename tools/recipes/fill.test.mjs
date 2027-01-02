import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyFill, cheapestWay, finishOf, planCost, shareOf, stepZeroCost, waysOf } from './fillCore.mjs';
import { catalystsToReach, maxQualityOf } from '../../packages/engine/src/quality.ts';

// The maintainer's fill script, read against saved plans as GET /api/share/<id> returns them (server/json.mjs
// encoding). Nothing here calls the live site.
const fixture = (name) => readFileSync(`tools/recipes/__fixtures__/${name}`, 'utf8');
const recipes = () => JSON.parse(readFileSync('data/simple/recipes.json', 'utf8'));

describe('shareOf: which plan a link names, and where to fetch it', () => {
  it('reads a full share link', () => {
    expect(shareOf('https://site.test/simple.html?c=eyJ2IjoxfQ&p=AbCdEfGhIjKlMnOpQrStUv'))
      .toEqual({ origin: 'https://site.test', id: 'AbCdEfGhIjKlMnOpQrStUv' });
  });
  it('reads a bare id with a site given', () => {
    expect(shareOf('AbCdEfGhIjKlMnOpQrStUv', 'https://site.test/')).toEqual({ origin: 'https://site.test', id: 'AbCdEfGhIjKlMnOpQrStUv' });
  });
  it('refuses a link with no plan, a bad id, and a bare id with no site', () => {
    expect(shareOf('https://site.test/simple.html?c=eyJ2IjoxfQ')).toBeNull();
    expect(shareOf('https://site.test/?p=short')).toBeNull();
    expect(shareOf('AbCdEfGhIjKlMnOpQrStUv')).toBeNull();
    expect(shareOf('not a link')).toBeNull();
  });
});

describe('planCost: the cheapest way the saved plan shows, as the page adds it up', () => {
  it('splits the flattened steps into ways (each starts from a white base) and keeps the cheapest', () => {
    // Prefixes first 1,200 + 800; suffixes first 500 + 900 (a ceiling); the whole craft cannot finish.
    expect(planCost(fixture('share-plan.json'))).toEqual({ cost: 1400, bound: 'upper', pricesOf: '2026-11-20', divine: 400, craft: 'eyJ2IjoxLCJtIjoidyJ9' });
  });
  it('a fracture-first way runs step 0 from white, then from the item: one way, not two', () => {
    expect(planCost(fixture('share-plan-fracture.json'))).toEqual({ cost: 600, bound: 'lower', pricesOf: '2026-11-19', divine: 350, craft: 'eyJ2IjoxfQ' });
  });
  it('refuses a way that mixes a floor and a ceiling, a plan with no finite way, and one with no divine rate', () => {
    const plan = JSON.parse(fixture('share-plan.json'));
    const as = (st, bound) => ({ ...st, result: { markov: { ...st.result.markov, bound } } });
    const mixed = { ...plan, stages: [as(plan.stages[0], 'upper'), as(plan.stages[1], 'lower')] };
    expect(() => planCost(JSON.stringify(mixed))).toThrow(/floor and a ceiling/);
    expect(() => planCost(JSON.stringify({ ...plan, stages: [plan.stages[4]] }))).toThrow(/no way/);
    expect(() => planCost(JSON.stringify({ ...plan, rates: {} }))).toThrow(/divine/);
    expect(() => planCost('{"v":2}')).toThrow(/plan/);
  });
});

describe('cheapestWay: the ways as an opened saved plan shows them', () => {
  const white = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [] };
  const item = { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 }], suffixes: [] };
  const step2 = { kind: 'item', item, targets: [] };
  const restart = { kind: 'lab', from: { item }, targets: [], rebuyable: true, baseCost: 10 };
  const at = (expectedCost, bound = 'exact') => ({ markov: { applicable: true, feasible: true, expectedCost, bound } });
  it('a step 2 able to start over replaces the first only where it is exact and cheaper, never both counted', () => {
    // As the page saves a way whose step 2 was replaced: step 1, the step 2 shown, the one it replaced.
    expect(cheapestWay([{ req: white, result: at(100) }, { req: restart, result: at(300) }, { req: step2, result: at(500) }])).toEqual({ cost: 400, bound: 'exact' });
    // At other prices the first is the cheaper again, or the other is only a bound: the first stands.
    expect(cheapestWay([{ req: white, result: at(100) }, { req: restart, result: at(600) }, { req: step2, result: at(500) }])).toEqual({ cost: 600, bound: 'exact' });
    expect(cheapestWay([{ req: white, result: at(100) }, { req: restart, result: at(300, 'upper') }, { req: step2, result: at(500) }])).toEqual({ cost: 600, bound: 'exact' });
  });
  // The page takes such a step 2 since 2027-01-02 and this did not: a shared link's preview said 600 over a page saying 400.
  it('takes a kept step 2 costed again at today\'s prices, as the page does, and never one below zero', () => {
    const again = (cost) => ({ markov: { ...at(cost, 'upper').markov, recosted: true } });
    const plan = (r) => [{ req: white, result: at(100) }, { req: restart, result: r }, { req: step2, result: at(500) }];
    expect(cheapestWay(plan(again(300)))).toEqual({ cost: 400, bound: 'upper' });
    expect(cheapestWay(plan(again(600)))).toEqual({ cost: 600, bound: 'exact' });
    expect(cheapestWay(plan(at(-5)))).toEqual({ cost: 600, bound: 'exact' });
    // The other step 2 has no answer yet.
    expect(cheapestWay(plan(at(300)).map((st) => (st.req === step2 ? { req: step2 } : st)))).toEqual({ cost: 400, bound: 'exact' });
  });
  it('carries the last of three steps from a middle one costed again', () => {
    const end = (js) => ({ prob: 1, present: ['A'], jp: 0, js, flag: 'none', frac: 'none' });
    const last = { ...step2, item: { ...item, suffixes: [{ modId: 'Wands/IncreasedCastSpeed', tierDisplay: 5 }] } };
    /** As a note names a state (carry.ts `signature`). */
    const named = (e) => `${e.present}/${e.jp}/${e.js}/${e.flag}/${e.frac}`;
    const noted = (r, carry) => ({ markov: { ...r.markov, carry } });
    const plan = (middle) => [
      { req: white, result: noted(at(100), { endings: [end(0)], values: null }) },
      { req: step2, result: noted(middle, { endings: [end(1)], values: [[named(end(0)), 50]] }) },
      { req: last, result: noted(at(10), { endings: null, values: [[named(end(1)), 30]] }) },
    ];
    expect(cheapestWay(plan(at(50)))).toEqual({ cost: 180, bound: 'exact' });
    expect(cheapestWay(plan({ markov: { ...at(50, 'upper').markov, recosted: true } }))).toEqual({ cost: 180, bound: 'upper' });
  });
  it('counts the finished item\'s quality alone when it picks a step 2, and none for the bases thrown away', () => {
    const ring = { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 4 }] };
    const held = { ...item, baseId: 'Rings', prefixes: [{ modId: 'Rings/IncreasedLife', tierDisplay: 4 }] };
    const over = { markov: { ...at(300).markov, replay: { movesPerCraft: { restart: 9 } } } };
    const plan = [{ req: ring, result: at(100) }, { req: { ...restart, from: { item: held } }, result: over }, { req: { ...step2, item: held }, result: at(500) }];
    const each = catalystsToReach(82, 0, 20) * 10;
    expect(cheapestWay(plan, undefined, undefined, { 'catalyst:flesh': 10 })).toEqual({ cost: 400 + each, bound: 'exact' });
  });
  // Fracture first as the page saves it (SimpleApp `copyLink`): step 0 (the roll from white, its answer the whole
  // step, `zero` its pricing), step 1 from the fractured Rare (able to start over at step 0's price), step 2.
  const locked = { ...item, prefixes: [{ ...item.prefixes[0], fractured: true }] };
  const lockOnly = { ...locked, suffixes: [] };
  const withSide = { ...locked, suffixes: [{ modId: 'Wands/IncreasedCastSpeed', tierDisplay: 5 }] };
  const roll = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 }], baseCost: 10 };
  const zero = { cost: 40, perAttempt: 12, success: 0.25, annuls: 3, roll: 1, fill: { rarity: 'rare', mods: 1, orbs: ['exalt', 'exalt', 'exalt'] } };
  const fracture = (z = zero) => [
    { req: roll, result: at(30), ...(z ? { zero: z } : {}) },
    { req: { kind: 'lab', from: { item: lockOnly }, targets: [], rebuyable: true, baseCost: 40 }, result: at(20) },
    { req: { kind: 'item', item: withSide, targets: [] }, result: at(10) },
  ];
  const split = [{ req: white, result: at(1000) }, { req: step2, result: at(1000) }];
  it('counts a fracture-first way, step 0 included, where it is the cheapest: the page opens a saved plan on it', () => {
    expect(cheapestWay([...split, ...fracture()])).toEqual({ cost: 60, bound: 'exact' });
    // Its step 1 (a Lab step from the fractured Rare that can start over) is a step of it, not a step 2 replaced.
    expect(cheapestWay([...split, ...fracture()].slice(2))).toEqual({ cost: 60, bound: 'exact' });
  });
  it('a fracture-first way whose step 2 was replaced by one able to start over: the replaced one is not counted', () => {
    const [s0, s1, s2] = fracture();
    const alt = { req: { kind: 'lab', from: { item: withSide }, targets: [], rebuyable: true, baseCost: 100 }, result: at(5) };
    expect(cheapestWay([...split, s0, s1, alt, s2])).toEqual({ cost: 55, bound: 'exact' });
  });
  it('as saved, leaves out a fracture-first way whose step 0 pricing the plan did not keep: opening cannot show it', () => {
    expect(cheapestWay([...split, ...fracture(null)])).toEqual({ cost: 2000, bound: 'exact' });
  });
  it('at today\'s prices, prices step 0 from the roll answered today and the orbs, as the page does', async () => {
    const { stepZeroCost: pageZero, stepZeroPrices } = await import('../../src/simple/fractureFirst.ts');
    const sheet = { fracturing: 7, annul: 2, augment: 0.5, regal: 1.5, exalt: 1 };
    // The roll answered today: 60% of runs end on a 1-mod Magic item, 40% on a 2-mod Rare.
    const node = (rarity, junk, visitRate) => ({ isGoal: true, isStart: false, visitRate, rarity, present: [{}], blocked: [], junkPrefixes: 0, junkSuffixes: junk });
    const rolled = { markov: { applicable: true, feasible: true, expectedCost: 3, bound: 'exact', nodes: [node('magic', 0, 0.6), node('rare', 1, 0.4)] } };
    const z = pageZero(rolled.markov, 10, stepZeroPrices(sheet));
    expect(stepZeroCost(rolled.markov, 10, sheet)).toBeCloseTo(z.cost, 10);
    const answers = [at(1000), at(1000), rolled, at(20), at(10)];
    const got = cheapestWay([...split, ...fracture(null)].map(({ req }) => ({ req })), (_st, i) => answers[i], { sheet });
    expect(got.bound).toBe('exact');
    expect(got.cost).toBeCloseTo(z.cost - 10 + 20 + 10, 10);
    // An orb with no price today: no price for the way, so none today (the page then shows the plan as saved).
    expect(() => cheapestWay([...split, ...fracture(null)].map(({ req }) => ({ req })), (_st, i) => answers[i], { sheet: { ...sheet, fracturing: undefined } })).toThrow(/step 0/);
  });
  it('prices step 0 from a real roll as the page does, from the whole answer, the cut one and the note the server keeps', async () => {
    const [{ stepZeroCost: pageZero, stepZeroPrices }, { runSolve }, { loadShippedPatch }, { loadFrozenPrices }, { answerOfNote, noteOf, sentNote }, { routeOnly }] = await Promise.all([
      import('../../src/simple/fractureFirst.ts'), import('../../src/lib/solve.ts'), import('../../packages/engine/src/loadPatch.ts'),
      import('../../packages/optimizer/src/frozenPrices.ts'), import('../../server/goals.mjs'), import('../../src/simple/routeOnly.ts')]);
    const prices = loadFrozenPrices();
    const sheet = prices.currency;
    const p = stepZeroPrices(sheet);
    const roll = { kind: 'lab', from: { baseId: 'Belts', level: 82 }, targets: [{ modId: 'Belts/IncreasedLife', tierDisplay: 3 }], runes: [],
      baseCost: 1, spare: { prefixes: 1, suffixes: 2 }, excluded: ['desecrate', 'desecrate_ancient', 'desecrate_gnawed'],
      effort: { maxMillis: 60_000, maxNodes: 200, maxSweeps: 1_000_000, solver: 'policy', fractureOrb: false } };
    const r = runSolve({ data: loadShippedPatch('data/patches/0.5.0'), prices }, roll);
    const { cost } = pageZero(r.markov, 1, p);
    // Three Exalted Orbs a try, whatever the roll left on the item, until 2026-12-29.
    expect(cost).toBeLessThan(4 * (1 + r.markov.expectedCost + 3 * sheet.exalt + sheet.fracturing) + 3 * sheet.annul - 1);
    expect(stepZeroCost(r.markov, 1, sheet)).toBeCloseTo(cost, 9);
    expect(pageZero(routeOnly(r).markov, 1, p).cost).toBe(cost);
    // The note as it crosses to the server and is checked there: no table, no arrows.
    const note = noteOf(JSON.parse(JSON.stringify(sentNote(roll, r.markov))));
    const kept = answerOfNote({ ...note, bound: r.markov.bound, expectedCost: r.markov.expectedCost });
    expect('routes' in kept.markov).toBe(false);
    expect(stepZeroCost(kept.markov, 1, sheet)).toBeCloseTo(cost, 9);
  });
  it('prices a craft on one side only: its one step, the craft all at once from the white base', () => {
    // A ring wanting three resistances, all suffixes: the page solves it all at once (orders.ts), one step.
    const ring = { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [{ modId: 'Rings/FireResistance', tierDisplay: 2 }], spare: { prefixes: 3, suffixes: 0 } };
    expect(cheapestWay([{ req: ring, result: at(250) }])).toEqual({ cost: 250, bound: 'exact' });
  });
  it('a held item\'s plan: each split and the craft all at once, every one from the item, are ways of their own', () => {
    const held = { ...item, rarity: 'magic' };
    const s1 = { kind: 'lab', from: { item: held }, targets: [], orFresh: true };
    const stages = [{ req: s1, result: at(300) }, { req: step2, result: at(300) }, { req: s1, result: at(100) }, { req: step2, result: at(200) }, { req: s1, result: at(500) }];
    expect(cheapestWay(stages)).toEqual({ cost: 300, bound: 'exact' });
    expect(waysOf(stages).map((w) => w.length)).toEqual([2, 2, 1]);
  });
  it('prices each step with the answers it is given (the server\'s, at today\'s prices)', () => {
    const today = [at(50), at(70)];
    expect(cheapestWay([{ req: white, result: at(100) }, { req: step2, result: at(500) }], (_st, i) => today[i])).toEqual({ cost: 120, bound: 'exact' });
  });
});

describe('applyFill: writes one grade of one recipe', () => {
  const entry = { share: 'AbCdEfGhIjKlMnOpQrStUv', craft: 'eyJ2IjoxfQ', cost: 600, bound: 'lower', pricesOf: '2026-11-19', divine: 350 };
  it('sets that grade and leaves the rest alone', () => {
    const before = recipes();
    const untouched = structuredClone(before);
    const after = applyFill(before, 'caster-wand', 't14', entry);
    const wand = (f) => f.recipes.find((r) => r.id === 'caster-wand');
    expect(wand(after).grades.t14).toEqual(entry);
    expect(wand(after).grades.t1).toEqual(wand(untouched).grades.t1);
    expect(after.recipes.filter((r) => r.id !== 'caster-wand')).toEqual(before.recipes.filter((r) => r.id !== 'caster-wand'));
    // The file read in is left as it was.
    expect(before).toEqual(untouched);
  });
  it('refuses an unknown recipe or grade', () => {
    expect(() => applyFill(recipes(), 'nope', 't14', entry)).toThrow(/recipe/);
    expect(() => applyFill(recipes(), 'caster-wand', 't9', entry)).toThrow(/grade/);
  });
});

describe('finishOf: what a library or shared cost adds besides the mods (finishItems.ts, as the page total adds it)', () => {
  const step = (baseId, targets, extra = {}) => ({ kind: 'lab', from: { baseId, level: 82 }, targets: targets.map((modId) => ({ modId, tierDisplay: 1 })), ...extra });
  const answer = { markov: { applicable: true, feasible: true, expectedCost: 100, bound: 'exact' } };
  it('an Absent Amulet pays one Perfect Flux; a ring its catalysts to the cap; a wand nothing', () => {
    expect(finishOf([step('Amulets_2p2s', ['Amulets/IncreasedMana'])], { perfect_flux: 65_000 })).toBeGreaterThanOrEqual(65_000);
    expect(finishOf([step('Rings', ['Rings/FireResistance'])], { 'catalyst:xophs': 100 })).toBeCloseTo(100 * catalystsToReach(82, 0, 20), 6);
    expect(finishOf([step('Wands', ['Wands/IncreasedMana'])], { 'catalyst:xophs': 100 })).toBe(0);
  });
  // A Breach Ring (40%) that also gets the Essence of the Breach's "+20% to Maximum Quality" buys catalysts to 60%, as the
  // page's card does (maxQualityOf).
  it('a raised maximum adds up, as on the page card', () => {
    const breach = step('Rings', ['Rings/FireResistance', 'Rings/PerfectEssence_LocalMaximumQuality'], { maxQuality: 40 });
    expect(finishOf([breach], { 'catalyst:xophs': 100 })).toBeCloseTo(100 * catalystsToReach(82, 0, 60), 6);
    expect(maxQualityOf('Breach Ring', ['Rings/PerfectEssence_LocalMaximumQuality'])).toBe(60);
  });
  // Quality goes on the finished item, after the mods (2027-01-02): a base the plan throws away takes none.
  it('raises the finished item once, and takes off what an older plan paid for the bases it threw away', () => {
    const ring = step('Rings', ['Rings/FireResistance']);
    const one = 100 * catalystsToReach(82, 0, 20);
    const over = (n) => ({ replay: { movesPerCraft: { restart: n }, spendByMove: [] } });
    expect(finishOf([ring], { 'catalyst:xophs': 100 }, [over(1.5)])).toBeCloseTo(one, 6);
    expect(finishOf([ring], { 'catalyst:xophs': 100 }, [over(9), over(0.5)], true)).toBeCloseTo(one, 6);
    const counted = { ...ring, perBase: { key: 'catalyst:xophs', n: catalystsToReach(82, 0, 20) } };
    expect(finishOf([counted], { 'catalyst:xophs': 100 }, [over(1.5)])).toBeCloseTo(-0.5 * one, 6);
    expect(finishOf([counted], { 'catalyst:xophs': 100 }, [over(1.5)], false, { want: 0, baseLimit: 20 })).toBeCloseTo(-1.5 * one, 6);
    expect(finishOf([step('Wands', ['Wands/IncreasedMana'])], { etcher: 2 })).toBeCloseTo(2 * catalystsToReach(82, 0, 20), 6);
  });
  // The library's card of a craft at a typed quality (craftIndex.mjs `craftId`), priced as the page prices it.
  it('raises the item to a typed quality, with the infuser past its limit', () => {
    const ring = [{ req: step('Rings', ['Rings/FireResistance']) }];
    const sheet = { 'catalyst:xophs': 100, vaal_catalysing_infuser: 7, whetstone: 2 };
    const paid = (stages, quality) => cheapestWay(stages, () => answer, { sheet, quality }).cost - 100;
    expect(paid(ring, undefined)).toBeCloseTo(100 * catalystsToReach(82, 0, 20), 6);
    expect(paid(ring, { want: 10, baseLimit: 20 })).toBeCloseTo(100 * catalystsToReach(82, 0, 10), 6);
    expect(paid(ring, { want: 0, baseLimit: 20 })).toBe(0);
    expect(paid(ring, { want: 30, baseLimit: 20 })).toBeCloseTo(100 * catalystsToReach(82, 0, 20) + 7, 6);
    // A Warbow goes to 40% by itself; its steps' requests don't say so, only the craft's base name does.
    const bow = [{ req: step('Bows', ['Bows/IncreasedAttackSpeed']) }];
    expect(paid(bow, undefined)).toBeCloseTo(2 * catalystsToReach(82, 0, 20), 6);
    expect(paid(bow, { want: 40, baseLimit: 40 })).toBeCloseTo(2 * catalystsToReach(82, 0, 40), 6);
  });
  it('cheapestWay at today\'s prices adds it once; the saved cost (no sheet) does not', () => {
    const stages = [{ req: step('Amulets_2p2s', ['Amulets/IncreasedMana']) }];
    expect(cheapestWay(stages, () => answer, { sheet: { perfect_flux: 65_000 } }).cost).toBeGreaterThanOrEqual(65_100);
    expect(cheapestWay(stages, () => answer).cost).toBe(100);
  });
  // Since 2026-12-07: a rune the plan sockets is bought once (Kolr's Hunt for +2 Projectile gloves), in any step's
  // request (a rune socketed last is only in the last); and a Profit crafts row adds the finish to a saved plan's cost.
  it('buys each socketed rune once, from any step', () => {
    const reqs = [step('Gloves_dex', ['Gloves_dex/IncreasedLife']), step('Gloves_dex', [], { runes: ['kolrs-hunt'] }), step('Gloves_dex', [], { runes: ['kolrs-hunt'] })];
    expect(finishOf(reqs, { 'rune:kolrs-hunt': 1155 })).toBe(1155);
    expect(finishOf([step('Gloves_dex', ['Gloves_dex/IncreasedLife'])], { 'rune:kolrs-hunt': 1155 })).toBe(0);
  });
  it('cheapestWay with a finish sheet adds the finish to the saved answers', () => {
    const stages = [{ req: step('Gloves_dex', ['Gloves_dex/IncreasedLife'], { runes: ['kolrs-hunt'] }), result: answer }];
    expect(cheapestWay(stages, undefined, undefined, { 'rune:kolrs-hunt': 1155 }).cost).toBe(1255);
    expect(cheapestWay(stages).cost).toBe(100);
  });
  // The page picks the catalyst for the mods the player asked for. Counting a step's Essence copy of one, or the mods "Anything
  // except" leaves okay, chose another catalyst: a ring's quality read 0.3 div for 0.8 (2026-12-30).
  it('chooses the catalyst by the mods asked for, not by okay mods or a mod\'s Essence copy', () => {
    const sheet = { 'catalyst:xophs': 100, 'catalyst:flesh': 7 };
    const fire = finishOf([step('Rings', ['Rings/FireResistance'])], sheet);
    expect(fire).toBeCloseTo(100 * catalystsToReach(82, 0, 20), 6);
    const okay = step('Rings', ['Rings/FireResistance']);
    okay.targets.push({ modId: 'Rings/IncreasedLife', tierDisplay: 1, okay: true }, { modId: 'Rings/IncreasedMana', tierDisplay: 1, okay: true });
    expect(finishOf([okay], sheet)).toBe(fire);
    const life = finishOf([step('Rings', ['Rings/FireResistance', 'Rings/IncreasedLife'])], sheet);
    expect(finishOf([step('Rings', ['Rings/FireResistance', 'Rings/IncreasedLife', 'Rings/Essence_IncreasedLife'])], sheet)).toBe(life);
  });
});
