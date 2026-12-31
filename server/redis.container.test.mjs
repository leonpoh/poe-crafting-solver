import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Redis from 'ioredis';
import { RedisContainer } from '@testcontainers/redis';
import { getContainerRuntimeClient } from 'testcontainers';
import { redisStore } from './store.mjs';
import { answerOf } from './answerOf.mjs';

// THE REDIS STORE AGAINST A REAL REDIS, in a throwaway container (Testcontainers). It needs a container
// runtime (Docker Desktop, Rancher Desktop, Podman…); without one it is skipped and says so, rather than
// failing every machine that has none. CI runners have Docker.

let runtime = false;
try { await getContainerRuntimeClient(); runtime = true; } catch { /* no Docker here */ }
if (!runtime) console.warn('redis.container.test: no container runtime found, skipping the real-Redis tests');

// A small white-base craft, and the plan a player's browser would send for it: the server solves nothing.
const WHITE = { kind: 'lab', from: { baseId: 'Wands', level: 82 }, targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 8 }] };
const { loadPatch } = await import('../packages/engine/src/loadPatch.ts');
const { loadPrices } = await import('../packages/optimizer/src/loadPrices.ts');
const { runSolve } = await import('../src/lib/solve.ts');
const { seedOf } = await import('../src/lib/planSeed.ts');
const eng = { data: loadPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const planFor = (req) => seedOf(runSolve(eng, req).markov.routes);

describe.skipIf(!runtime)('the plan cache on a real Redis', () => {
  let container;
  let url;
  beforeAll(async () => {
    container = await new RedisContainer('redis:7.4-alpine').start();
    url = container.getConnectionUrl();
  }, 180_000);
  afterAll(async () => { await container?.stop(); });

  it('keeps a failure and a claim for their lifetimes and lets them expire', async () => {
    const client = new Redis(url);
    try {
      const s = redisStore(client, { ttl: 1_500, jobTtl: 1_500, prefix: `t${Date.now()}:` });
      await s.putError('k', { message: 'no' });
      expect(await s.getError('k')).toEqual({ message: 'no' });
      expect(await s.claim('k', 'a')).toBe(true);
      expect(await s.claim('k', 'b')).toBe(false);
      await s.putProgress('k', { fraction: 0.4 });
      expect(await s.getProgress('k')).toEqual({ fraction: 0.4 });
      await new Promise((ok) => setTimeout(ok, 2_600));
      expect(await s.getError('k')).toBeNull();
      expect(await s.claim('k', 'b')).toBe(true);
    } finally { client.disconnect(); }
  }, 30_000);

  it('checks a plan once across two server machines sharing the Redis', async () => {
    // The answers are files on a disk both machines share (answers.mjs); Redis holds who checks what.
    const shared = mkdtempSync(join(tmpdir(), 'solve-answers-'));
    const start = (port) => {
      const p = spawn(process.execPath, ['server/solveServer.mjs'], {
        env: { ...process.env, PORT: String(port), REDIS_URL: url, MAX_JOBS: '1', SOLVE_ANSWERS: shared, SOLVE_WORK: mkdtempSync(join(tmpdir(), 'solve-work-')) },
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      return { p, up: new Promise((ok) => p.stdout.once('data', ok)) };
    };
    const base = 20000 + Math.floor(Math.random() * 1000);
    const a = start(base), b = start(base + 1);
    try {
      await Promise.all([a.up, b.up]);
      const req = { ...WHITE, nonce: Date.now() };
      const plan = planFor(req);
      const send = async (port) => (await fetch(`http://localhost:${port}/api/solve/seed`, { method: 'POST', body: JSON.stringify({ req, seed: plan }) })).json();
      // Machine A takes the check; machine B, sent the same plan a moment later, leaves it to A.
      const first = await send(base);
      expect(first.used).toBe(true);
      const second = await send(base + 1);
      expect(second).toEqual({ key: first.key, used: false });
      // Polling machine B, the checked answer arrives — checked on A.
      let st = { status: 'running' };
      for (let i = 0; i < 240 && st.status !== 'done'; i++) {
        await new Promise((ok) => setTimeout(ok, 500));
        st = await (await fetch(`http://localhost:${base + 1}/api/solve/${first.key}`)).json();
      }
      expect(st.status).toBe('done');
      expect((await answerOf(`http://localhost:${base + 1}`, st)).markov).toMatchObject({ feasible: true, bound: 'exact' });
    } finally {
      a.p.kill();
      b.p.kill();
    }
  }, 180_000);

  it('clears a claim left by a server that restarted, instead of showing "still checking" for its lifetime', async () => {
    const port = 22000 + Math.floor(Math.random() * 1000);
    const p = spawn(process.execPath, ['server/solveServer.mjs'], {
      env: { ...process.env, PORT: String(port), REDIS_URL: url, MAX_JOBS: '1', SOLVE_STALE_MS: '2000', SOLVE_WORK: mkdtempSync(join(tmpdir(), 'solve-work-')) },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const client = new Redis(url);
    try {
      await new Promise((ok) => p.stdout.once('data', ok));
      const req = { ...WHITE, nonce: `stale${Date.now()}` };
      const asked = await (await fetch(`http://localhost:${port}/api/solve/peek`, { method: 'POST', body: JSON.stringify(req) })).json();
      // What a restart leaves: the old server's claim, its last progress written a while ago.
      await client.set(`poe2solve:claim:${asked.key}`, 'gone:1:dead', 'EX', 1500);
      await client.set(`poe2solve:progress:${asked.key}`, JSON.stringify({ fraction: 0.3, seconds: 40, at: Date.now() - 60_000 }), 'EX', 1500);
      // Nobody is checking it: the poll says so, and the next plan sent is checked here.
      expect((await (await fetch(`http://localhost:${port}/api/solve/${asked.key}`)).json()).status).toBe('unknown');
      expect(await client.get(`poe2solve:claim:${asked.key}`)).toBeNull();
      const sent = await (await fetch(`http://localhost:${port}/api/solve/seed`, { method: 'POST', body: JSON.stringify({ req, seed: planFor(req) }) })).json();
      expect(sent.used).toBe(true);
      let st = { status: 'running' };
      for (let i = 0; i < 240 && st.status !== 'done'; i++) {
        await new Promise((ok) => setTimeout(ok, 500));
        st = await (await fetch(`http://localhost:${port}/api/solve/${asked.key}`)).json();
      }
      expect(st.status).toBe('done');
    } finally {
      client.disconnect();
      p.kill();
    }
  }, 180_000);
});
