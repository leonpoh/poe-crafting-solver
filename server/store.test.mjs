import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diskStore, redisStore } from './store.mjs';

// THE TWO STORES, held to the same behaviour. Redis is played by a stand-in with Redis's semantics for the four
// commands the store uses (GET, SET … EX [NX], DEL), on a clock the test moves.

function fakeRedis() {
  let now = 0;
  const data = new Map();
  const live = (k) => { const e = data.get(k); if (e && e.until <= now) { data.delete(k); return undefined; } return e; };
  return {
    tick(ms) { now += ms; },
    async get(k) { return live(k)?.v ?? null; },
    async set(k, v, ...opts) {
      const ex = opts.indexOf('EX');
      const nx = opts.includes('NX');
      if (nx && live(k)) return null;
      data.set(k, { v: String(v), until: ex >= 0 ? now + Number(opts[ex + 1]) * 1000 : Infinity });
      return 'OK';
    },
    async del(...ks) { for (const k of ks) data.delete(k); return ks.length; },
  };
}

describe('the Redis store', () => {
  it('keeps a failure for its hour, then lets it go', async () => {
    const r = fakeRedis();
    const s = redisStore(r, { ttl: 60 * 60_000, jobTtl: 25 * 60_000 });
    await s.putError('k', { message: 'no' });
    expect(await s.getError('k')).toEqual({ message: 'no' });
    r.tick(60 * 60_000 - 1000);
    expect(await s.getError('k')).toEqual({ message: 'no' });
    r.tick(2000);
    expect(await s.getError('k')).toBeNull();
  });

  it('lets exactly one server claim a craft, until it is released or the claim runs out', async () => {
    const r = fakeRedis();
    const s = redisStore(r, { ttl: 60 * 60_000, jobTtl: 25 * 60_000 });
    expect(await s.claim('k', 'a')).toBe(true);
    expect(await s.claim('k', 'b')).toBe(false);
    expect(await s.claimedBy('k')).toBe('a');
    await s.putProgress('k', { fraction: 0.5 });
    expect(await s.getProgress('k')).toEqual({ fraction: 0.5 });
    await s.release('k');
    expect(await s.claimedBy('k')).toBeNull();
    expect(await s.getProgress('k')).toBeNull();
    expect(await s.claim('k', 'b')).toBe(true);
    // A server that died mid-solve: its claim lapses with the job's own limit, and another can take it.
    r.tick(25 * 60_000 + 1000);
    expect(await s.claim('k', 'c')).toBe(true);
  });

  it('keeps a failure, and clears it for a retry', async () => {
    const s = redisStore(fakeRedis(), { ttl: 60_000, jobTtl: 60_000 });
    await s.putError('k', { message: 'no' });
    expect(await s.getError('k')).toEqual({ message: 'no' });
    await s.clearError('k');
    expect(await s.getError('k')).toBeNull();
  });
});

describe('the disk store', () => {
  it('behaves the same on one machine', async () => {
    const s = diskStore(mkdtempSync(join(tmpdir(), 'store-')), { ttl: 60 * 60_000 });
    expect(await s.getError('0'.repeat(32))).toBeNull();
    await s.putError('0'.repeat(32), { message: 'no' });
    expect(await s.getError('0'.repeat(32))).toEqual({ message: 'no' });
    expect(await s.claim('0'.repeat(32), 'a')).toBe(true);
    expect(await s.claim('0'.repeat(32), 'b')).toBe(false);
    await s.release('0'.repeat(32));
    expect(await s.claim('0'.repeat(32), 'b')).toBe(true);
  });
});

describe('the answers on disk', () => {
  it('keeps an answer file with its note for its lifetime, then lets both go', async () => {
    const { answerStore } = await import('./answers.mjs');
    const { writeFileSync, existsSync } = await import('node:fs');
    const dir = mkdtempSync(join(tmpdir(), 'answers-'));
    const a = answerStore(dir, { ttl: 1_000 });
    const key = 'a'.repeat(32);
    expect(await a.get(key)).toBeNull();
    const src = join(mkdtempSync(join(tmpdir(), 'job-')), 'answer.pack.gz');
    writeFileSync(src, 'twelve bytes');
    await a.put(key, src, { bound: 'exact', expectedCost: 42 });
    const kept = await a.get(key);
    expect(kept.note).toEqual({ bound: 'exact', expectedCost: 42, bytes: 12 });
    expect(existsSync(kept.file)).toBe(true);
    // Not a key: never a path.
    expect(await a.get('../../etc/passwd')).toBeNull();
    await new Promise((ok) => setTimeout(ok, 1_200));
    expect(await a.get(key)).toBeNull();
    await a.evict(key);
    expect(existsSync(kept.file)).toBe(false);
  });
});
