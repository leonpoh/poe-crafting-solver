import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { runSolve } from '../src/lib/solve.ts';
import { carriedCost, endingsOf, indexEndings, landedEndings } from '../src/simple/carry.ts';
import { routeOnly } from '../src/simple/routeOnly.ts';
import { answerOfNote, carryNote, noteOf, sentNote } from './goals.mjs';
import { cheapestWay } from '../tools/recipes/fillCore.mjs';

// ONE COST FOR ONE PLAN (2026-12-05). A library card read 1.85 div, the plan it opened 2.2 div (white base left
// out): the card added step 2 up from the clean Rare, the page from where step 1 really leaves the item (carry.ts).
// The card's sum (fillCore.mjs `cheapestWay`) now carries too, from the answers' tables (a saved plan, a share's
// preview) or from the notes the solve server keeps in their place (server/goals.mjs `carryNote`): the same number.
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const prefix = { modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 };
const suffix = { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 5 };
const step1 = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [prefix], runes: [], spare: { prefixes: 2, suffixes: 3 } };
const step2 = { kind: 'item', item: { baseId: 'Wands', level: 82, rarity: 'rare', prefixes: [prefix], suffixes: [] }, targets: [prefix, suffix], runes: [] };

/** An answer as the solve server prices a recipe from it (solveServer.mjs `todayAnswer`): its note, through JSON. */
function slim(req, r) {
  const m = r.markov;
  const carry = JSON.parse(JSON.stringify(carryNote(req, m)));
  return { markov: { applicable: true, feasible: true, expectedCost: m.expectedCost, bound: m.bound, nodes: [], carry } };
}

describe('a plan adds up to one cost, wherever it is added up', () => {
  const one = runSolve(eng, step1);
  const two = runSolve(eng, step2);
  const stages = [{ req: step1, result: one }, { req: step2, result: two }];
  const carried = carriedCost(one.markov, two.markov);

  it('carries step 2 from step 1\'s endings, which costs more here than the clean Rare', () => {
    expect(one.markov.bound).toBe('exact');
    expect(two.markov.bound).toBe('exact');
    expect(carried).not.toBeNull();
    expect(Math.abs(carried - two.markov.expectedCost)).toBeGreaterThan(1e-6);
  });

  it('the card\'s sum of a saved plan is step 1 plus step 2 carried: the total the opened plan shows', () => {
    expect(cheapestWay(stages)).toEqual({ cost: one.markov.expectedCost + carried, bound: 'exact' });
  });

  it('the same from the answers a player is handed (cut to their route) and from the server\'s notes', () => {
    const cut = [routeOnly(one), routeOnly(two)];
    expect(cheapestWay(stages, (_st, i) => cut[i])).toEqual(cheapestWay(stages));
    const notes = [slim(step1, one), slim(step2, two)];
    expect(cheapestWay(stages.map(({ req }) => ({ req })), (_st, i) => notes[i])).toEqual(cheapestWay(stages));
  });

  it('a note keeps only its own half: endings for a step from a white base, values for a step from an item', () => {
    const a = carryNote(step1, one.markov);
    const b = carryNote(step2, two.markov);
    expect(a.endings?.length).toBeGreaterThan(1);
    expect(a.values).toBeNull();
    expect(b.endings).toBeNull();
    expect(b.values?.length).toBeGreaterThan(0);
  });
});

describe('the plan library keeps an answer\'s carry note beside it', () => {
  it('with the answer, replaced or let go with it', async () => {
    const { mkdtempSync, writeFileSync, readdirSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { libraryStore } = await import('./library.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'carry-library-'));
    const file = join(mkdtempSync(join(tmpdir(), 'carry-answer-')), 'full.pack.gz');
    writeFileSync(file, 'packed');
    const lib = libraryStore(dir);
    const key = 'a'.repeat(32);
    const carry = { endings: [{ prob: 1, present: ['A'], jp: 0, js: 0, flag: 'none', frac: 'none' }], values: null };
    await lib.put(key, 'sheet', file, carry);
    expect(await lib.get(key)).toEqual({ prices: 'sheet', file: join(dir, `${key}.pack.gz`), carry });
    // An answer kept again without one (a note from before 2026-12-05) does not keep the old one's.
    await lib.put(key, 'sheet', file);
    expect((await lib.get(key)).carry).toBeUndefined();
    await lib.put(key, 'sheet', file, carry);
    await lib.remove(key);
    expect(readdirSync(dir)).toEqual([]);
  });
});

// ONE FLUX FOR ONE PLAN (2026-12-29). A part 1 that ends on another resistance paid for the Flux in its own cost, and part 2,
// which goes on with that resistance, paid for it again: boots with Life and Lightning tier 4 read 33 ex over what they cost.
describe('a Flux of a two-part plan is counted once', () => {
  const eng2 = { ...eng, prices: { ...eng.prices, currency: { ...eng.prices.currency, 'flux:lightning': 51.76 } } };
  const life = { modId: 'Boots_dex/IncreasedLife', tierDisplay: 4 };
  const lightning = { modId: 'Boots_dex/LightningResistance', tierDisplay: 4 };
  const plan = (first, side, spare) => {
    const reqs = [
      { kind: 'lab', from: { baseId: 'Boots_dex', level: 82 }, targets: [first], runes: [], spare, baseCost: 400 },
      { kind: 'item', item: { baseId: 'Boots_dex', level: 82, rarity: 'rare', prefixes: [], suffixes: [], [side]: [first] }, targets: [life, lightning], runes: [] },
    ];
    return reqs.map((req) => ({ req, result: runSolve(eng2, req) }));
  };
  const stages = plan(lightning, 'suffixes', { prefixes: 3, suffixes: 2 });
  const [one, two] = stages.map((s) => s.result.markov);
  /** What the two parts' moves cost and the Flux where part 2 finishes, by walking both plans: no value of the solver's but a finish's. */
  const walked = () => {
    let paid = 0;
    let finish1 = 0;
    const walk = (t, start, atGoal) => {
      let mass = start;
      for (let n = 0; n < 60_000; n++) {
        let left = 0;
        const next = new Map();
        for (const [i, p] of mass) {
          if (t.goal[i] === 1) { atGoal(i, p); continue; }
          left += p;
          paid += p * t.actCost[i];
          for (let j = t.outStart[i]; j < t.outStart[i + 1]; j++) next.set(t.outTo[j], (next.get(t.outTo[j]) ?? 0) + p * t.outProb[j]);
        }
        mass = next;
        if (left < 1e-10) break;
      }
    };
    walk(one.routes, new Map([[one.routes.restartIdx, 1]]), (i, p) => { finish1 += p * one.routes.value[i]; });
    const ends = landedEndings(endingsOf(one.routes), two.routes);
    const at = indexEndings(two.routes, ends);
    walk(two.routes, new Map(ends.map((e, k) => [at[k], e.prob])), (i, p) => { paid += p * two.routes.value[i]; });
    return { paid, finish1 };
  };

  it('the total is what the moves cost and one Flux, where part 2 ends', () => {
    expect(one.flux?.wanted).toBe(lightning.modId);
    const { paid, finish1 } = walked();
    expect(finish1).toBeGreaterThan(20);
    expect(Math.abs(cheapestWay(stages).cost - paid)).toBeLessThan(0.05);
  });

  it('the same from the answers a player is handed and from the server\'s notes', () => {
    const cost = cheapestWay(stages).cost;
    const cut = stages.map((s) => routeOnly(s.result));
    expect(cheapestWay(stages, (_st, i) => cut[i]).cost).toBeCloseTo(cost, 6);
    const notes = stages.map((s) => answerOfNote({ expectedCost: s.result.markov.expectedCost, bound: 'exact', ...noteOf(JSON.parse(JSON.stringify(sentNote(s.req, s.result.markov)))) }));
    expect(notes[0].markov.carry.flux).toBeDefined();
    expect(cheapestWay(stages.map(({ req }) => ({ req })), (_st, i) => notes[i]).cost).toBeCloseTo(cost, 6);
  });

  it('a part 1 with no Flux of its own is not touched', () => {
    const [a, b] = plan(life, 'prefixes', { prefixes: 2, suffixes: 3 }).map((s) => s.result.markov);
    expect(a.flux).toBeUndefined();
    const ends = landedEndings(endingsOf(a.routes), b.routes);
    const plain = indexEndings(b.routes, ends).reduce((x, i, k) => x + ends[k].prob * b.routes.value[i], 0);
    expect(carriedCost(a, b)).toBe(plain);
  });
});
