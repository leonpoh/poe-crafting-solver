import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { CATALYSTS, catalystPriceKey } from '../packages/engine/src/quality.ts';
import { loadFrozenPrices } from '../packages/optimizer/src/frozenPrices.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { pack } from '../src/lib/pack.ts';
import { runSolve } from '../src/lib/solve.ts';
import { newBases, usesUpQuality } from '../src/lib/qualityPlan.ts';
import { redoCost, restartable } from '../src/simple/restartStep.ts';
import { forChecking } from '../src/simple/serverCache.ts';
import { priceHash } from './library.mjs';
import { answerOfNote, noteOf, sentNote } from './goals.mjs';
import { encode } from './json.mjs';
import { shareStore } from './shares.mjs';
import { cheapestWay } from '../tools/recipes/fillCore.mjs';

// A library card and the plan it opens count the same quality (2026-12-27). The server prices a card from the notes kept
// beside its answers, never from the answers. A plan solved from 2026-12-30 to 2027-01-02 holds the quality of every new base in
// its steps (`perBase`), which comes off again: so the notes say how many it starts over on (qualityPlan.ts `newBases`).
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
const life = { modId: 'Rings/IncreasedLife', tierDisplay: 5 };
const fire = { modId: 'Rings/FireResistance', tierDisplay: 3 };
const BASE = 5;

/** An answer as the server prices a card from it: the note its solver's browser sends, through JSON, read back. */
const kept = (req, { markov }) => answerOfNote({ bound: markov.bound, expectedCost: markov.expectedCost, ...noteOf(JSON.parse(JSON.stringify(sentNote(req, markov)))) });

const step1 = { kind: 'lab', from: { baseId: 'Rings', level: 82 }, targets: [life], runes: [], playOut: true, spare: { prefixes: 2, suffixes: 3 }, baseCost: BASE, perBase: { key: 'catalyst:flesh', n: 12 } };
/** A split ring whose step 2 starts over by making step 1 again: its steps and their answers. */
function ring(e) {
  const one = runSolve(e, step1);
  const step2 = restartable({ kind: 'item', item: { baseId: 'Rings', level: 82, rarity: 'rare', prefixes: [life], suffixes: [] },
    targets: [life, fire], runes: [], playOut: true, spare: { prefixes: 2, suffixes: 2 } }, redoCost([one], BASE));
  return { reqs: [step1, step2], answers: [one, runSolve(e, step2)] };
}

describe('a library card\'s quality, from the notes the server keeps', () => {
  it('comes off for every new base an older plan counted it on, as the opened plan takes it off', () => {
    const { reqs, answers } = ring(eng);
    expect(newBases(answers.map((r) => r.markov))).toBeGreaterThan(10);

    // The frozen sheet is older than the catalysts' prices: 1 ex each.
    const sheet = { sheet: { ...eng.prices.currency, ...Object.fromEntries(CATALYSTS.map((k) => [catalystPriceKey(k.id), 1])) } };
    const stages = reqs.map((req) => ({ req }));
    const whole = cheapestWay(stages, (_st, i) => answers[i], sheet);
    const card = cheapestWay(stages, (_st, i) => kept(reqs[i], answers[i]), sheet);
    expect(card.cost).toBeCloseTo(whole.cost, 6);
    const bare = cheapestWay(stages, (_st, i) => ({ markov: { ...answers[i].markov, replay: undefined } }), sheet);
    expect(card.cost).toBeLessThan(bare.cost - 10);
  }, 60_000);

  const played = (markov) => kept({ kind: 'item' }, { markov: { bound: 'exact', expectedCost: 1, ...markov } }).markov;

  it('keeps apart a held item set aside for a white base, whose new bases make nothing before them again', () => {
    const before = { replay: { movesPerCraft: { restart: 3 } } };
    const aside = { replay: { movesPerCraft: { restart: 2 } }, nodes: [{ isRestart: true, rarity: 'normal' }] };
    expect(newBases([before, aside])).toBe(5);
    expect(newBases([played(before), played(aside)])).toBe(5);
  });

  it('keeps whether the plan uses the quality up with an Omen of Catalysing Exaltation', () => {
    const omen = { replay: { movesPerCraft: {}, spendByMove: [{ label: "Exalt + Omen of Catalysing Exaltation + Xoph's Catalyst to 20% (about 20)" }] } };
    expect(usesUpQuality(omen)).toBe(true);
    expect(usesUpQuality(played(omen))).toBe(true);
    expect(usesUpQuality(played({ replay: { movesPerCraft: {} } }))).toBe(false);
  });

  it('reads a note with no bases, or with bases that make no sense, as one that counts none', () => {
    const note = { goals: [], carry: { endings: null, values: null } };
    for (const bases of [undefined, null, 'x', { again: -1 }, { again: Infinity }, { again: '5' }, { again: 1e12 }]) {
      const got = noteOf({ ...note, bases });
      expect(got).not.toBeNull();
      expect(newBases([answerOfNote({ bound: 'exact', expectedCost: 1, ...got }).markov])).toBe(0);
    }
  });
});

describe('the solve server itself', () => {
  // Both ways a sent plan is read again: from the fast cache, and from the plans kept for good once that is empty.
  it('prices a library card from the plans it was sent, without the quality of the bases thrown away', async () => {
    const today = { data: eng.data, prices: loadPrices('data/patches/0.5.0') };
    const { reqs, answers } = ring(today);
    const dir = (name) => mkdtempSync(join(tmpdir(), `card-${name}-`));
    const shares = dir('shares');
    const share = await shareStore(shares).put(encode({ v: 1, craft: 'eyJ2IjoxfQ', asOf: '2026-11-01T06:00:00Z', rates: { divine: 300 },
      stages: reqs.map((req, i) => ({ req, result: answers[i] })) }));
    const recipes = join(dir('recipes'), 'recipes.json');
    writeFileSync(recipes, JSON.stringify({ recipes: [{ id: 'ring', grades: { t1: { share } } }] }));
    const sheet = JSON.parse(readFileSync('data/patches/0.5.0/prices.json', 'utf8')).prices;
    const { cost } = cheapestWay(reqs.map((req) => ({ req })), (_st, i) => answers[i], { sheet });
    const bare = answers.map((r) => ({ markov: { ...r.markov, replay: undefined } }));
    expect(cost).toBeLessThan(cheapestWay(reqs.map((req) => ({ req })), (_st, i) => bare[i], { sheet }).cost - 1);

    const kept = dir('library');
    /** A server over the same kept plans, its fast cache empty; `ask` runs against it. */
    const serve = async (ask) => {
      const port = 26000 + Math.floor(Math.random() * 1000);
      const server = spawn(process.execPath, ['server/solveServer.mjs'], { stdio: ['ignore', 'pipe', 'inherit'],
        env: { ...process.env, PORT: String(port), MAX_JOBS: '0', SHARE_DIR: shares, RECIPES_FILE: recipes, RECIPES_EVERY_MS: '300', SOLVE_LIBRARY: kept, SOLVE_CACHE: dir('cache'), SOLVE_ANSWERS: dir('answers'), SOLVE_WORK: dir('work') } });
      try {
        await new Promise((ok) => { server.stdout.once('data', ok); });
        await ask(`http://localhost:${port}`);
        let got;
        for (let i = 0; i < 100; i++) {
          got = (await (await fetch(`http://localhost:${port}/api/recipes`)).json()).grades?.['ring/t1'];
          // Until the steps are priced today, the card is the saved plan's own cost and date.
          if (got && got.pricesOf !== '2026-11-01') break;
          await new Promise((ok) => { setTimeout(ok, 200); });
        }
        return got;
      } finally { server.kill(); }
    };
    const sent = await serve(async (at) => {
      for (const [i, req] of reqs.entries()) {
        const body = gzipSync(pack({ req, answer: forChecking(answers[i]), states: 9, prices: priceHash(), note: sentNote(req, answers[i].markov) }));
        const res = await fetch(`${at}/api/solve/seed`, { method: 'POST', headers: { 'content-type': 'application/x-poe2-plan+gzip' }, body });
        expect(res.status).toBe(202);
      }
    });
    expect(sent.cost).toBeCloseTo(cost, 6);
    // Two players' crafts from the same steps, one at the usual quality and one at a typed 10%: each card has its own cost.
    const link = (q) => Buffer.from(JSON.stringify({ v: 1, m: 'w', b: 'Rings', lv: 82, t: [['Rings/IncreasedLife', 5], ['Rings/FireResistance', 3]], sp: 1, o: 'a', ...q })).toString('base64url');
    const low = cheapestWay(reqs.map((req) => ({ req })), (_st, i) => answers[i], { sheet, quality: { want: 10, baseLimit: 20 } }).cost;
    expect(low).toBeLessThan(cost - 1);
    const cards = {};
    // A look-up brings a kept plan back into the fast cache, as a player opening the craft does.
    const again = await serve(async (at) => {
      for (const req of reqs) expect((await (await fetch(`${at}/api/solve/peek`, { method: 'POST', body: JSON.stringify(req) })).json()).status).toBe('done');
      for (const craft of [link({}), link({ q: 10 })]) {
        for (const who of ['203.0.113.1', '203.0.113.2']) {
          const res = await fetch(`${at}/api/library/seen`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': who }, body: JSON.stringify({ craft, reqs }) });
          expect(res.ok).toBe(true);
        }
      }
      for (let i = 0; i < 100 && Object.keys(cards).length < 2; i++) {
        for (const c of (await (await fetch(`${at}/api/library`)).json()).crafts) cards[c.craft] = c.cost.cost;
        await new Promise((ok) => { setTimeout(ok, 200); });
      }
    });
    expect(again.cost).toBeCloseTo(cost, 6);
    expect(Object.keys(cards)).toHaveLength(2);
    expect(cards[link({})]).toBeCloseTo(cost, 6);
    expect(cards[link({ q: 10 })]).toBeCloseTo(low, 6);
  }, 120_000);
});
