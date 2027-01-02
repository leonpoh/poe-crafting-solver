import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { pack } from '../src/lib/pack.ts';
import { priceHash } from './library.mjs';
import { priceSheet } from '../src/lib/solverVersion.ts';
import { planKeys } from './keptPlan.mjs';

// A new base's price is in exalts, so it moves at every price refresh, and a plan may come from a tab opened before one. On
// 2027-01-01 6 of an amulet's 9 parts were never found again, and one kept under the wrong day's prices was dropped for everyone.

const craft = (level, baseCost) => ({ kind: 'lab', from: { baseId: 'Wands', level }, targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 8 }], ...(baseCost === undefined ? {} : { baseCost }) });

describe('the price sheet a page says it solved at', () => {
  it('is named as this server names its own, or every plan sent would read as one from other prices', () => {
    expect(priceSheet('.')).toBe(priceHash());
  });
});

describe('the keys a plan is kept and looked for under', () => {
  it('finds a plan kept at any base price within a quarter, and keeps no other craft there', () => {
    for (const cost of [0.3, 1, 124.9, 125, 13_862]) {
      for (const by of [0.801, 0.95, 1.05, 1.249]) expect(planKeys(craft(82, cost * by), 'd'), `${cost} x ${by}`).toContain(planKeys(craft(82, cost), 'd')[0]);
      expect(planKeys(craft(82, cost * 2), 'd')).not.toContain(planKeys(craft(82, cost), 'd')[0]);
      expect(planKeys(craft(81, cost), 'd')).not.toContain(planKeys(craft(82, cost), 'd')[0]);
      expect(planKeys(craft(82), 'd')).not.toContain(planKeys(craft(82, cost), 'd')[0]);
    }
  });
});

describe('a plan sent up, asked for again', () => {
  const port = 21000 + Math.floor(Math.random() * 1000);
  const at = `http://localhost:${port}/api/solve`;
  const TODAY = priceHash();
  const OLD = '0123456789abcdef';
  let server;
  const dir = (name) => mkdtempSync(join(tmpdir(), `kept-${name}-`));
  beforeAll(async () => {
    server = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, PORT: String(port), SOLVE_LIBRARY: dir('library'), SOLVE_CACHE: dir('cache'), SOLVE_ANSWERS: dir('answers'), SOLVE_WORK: dir('work'), MAX_JOBS: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
    });
    await new Promise((ok) => server.stdout.once('data', ok));
  }, 60_000);
  afterAll(() => { server?.kill(); });
  const json = async (path, body) => (await fetch(`${at}${path}`, { method: 'POST', body: JSON.stringify(body ?? {}) })).json();
  const peek = (req) => json('/peek', req);
  const send = async (req, prices, expectedCost, states = 200_000) => (await fetch(`${at}/seed`, { method: 'POST', headers: { 'content-type': 'application/x-poe2-plan+gzip' },
    body: gzipSync(pack({ req, states, ...(prices ? { prices } : {}), answer: { kind: 'lab', markov: { bound: 'exact', feasible: true, expectedCost, nodes: [], edges: [] } } })) })).json();

  it("is served as it is at the prices it was solved at, and to be costed again at any other", async () => {
    expect(await send(craft(70), TODAY, 7)).toMatchObject({ used: true });
    const now = await peek(craft(70));
    expect(now).toMatchObject({ status: 'done', expectedCost: 7, prices: TODAY });
    expect(now.reprice).toBeUndefined();
    // From a tab opened before the refresh, and from a page that does not say.
    for (const [level, prices] of [[71, OLD], [72, undefined]]) {
      expect(await send(craft(level), prices, 7)).toMatchObject({ used: true });
      expect(await peek(craft(level))).toMatchObject({ status: 'done', reprice: true });
      // One at today's prices takes its place, and is not replaced by an older one again.
      expect(await send(craft(level), TODAY, 8)).toMatchObject({ used: true });
      expect(await send(craft(level), OLD, 7)).toMatchObject({ used: false });
      const after = await peek(craft(level));
      expect(after).toMatchObject({ expectedCost: 8 });
      expect(after.reprice).toBeUndefined();
    }
  });

  it("is found again once the base costs other exalts, a big craft's only, and the nearest first", async () => {
    await send(craft(73, 1000), TODAY, 50);
    expect(await peek(craft(73, 1040))).toMatchObject({ status: 'done', reprice: true, expectedCost: 50 });
    expect(await peek(craft(73, 1300))).toMatchObject({ status: 'unknown' });
    expect(await peek(craft(73))).toMatchObject({ status: 'unknown' });
    await send(craft(73, 1200), TODAY, 60);
    expect(await peek(craft(73, 1190))).toMatchObject({ reprice: true, expectedCost: 60 });
    // A small craft is solved afresh as fast, and exact.
    await send(craft(74, 1000), TODAY, 50, 20_000);
    expect(await peek(craft(74, 1040))).toMatchObject({ status: 'unknown' });
  });

  it('is gone from every price of its base once a browser finds it wrong', async () => {
    const { key } = await send(craft(75, 1000), TODAY, 50);
    expect(await json(`/${key}/drop`)).toMatchObject({ dropped: true });
    expect(await peek(craft(75, 1000))).toMatchObject({ status: 'unknown' });
    expect(await peek(craft(75, 1010))).toMatchObject({ status: 'unknown' });
  });
});
