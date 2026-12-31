// Where the solve server keeps what is small about each craft: Redis when REDIS_URL is set, else files on this
// machine's disk. The answers themselves are files, always (answers.mjs): too big for Redis's memory.
//
// Redis is what lets several server machines share who checks what; it expires keys itself. The disk store is
// the same thing for one machine: a folder per craft under SOLVE_CACHE, expired by the file's age and swept
// every few minutes.
//
// Both hold, per craft key:
//   error     why a check failed                                       (kept TTL)
//   progress  { fraction, seconds } while a solve runs                 (kept while the job lives)
//   claim     which server is solving it, so two never solve the same  (kept while the job lives)
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const atomic = (file, text) => { writeFileSync(`${file}.tmp`, text); renameSync(`${file}.tmp`, file); };

/**
 * A store on a Redis client (ioredis, or anything with get/set/del of the same shape).
 * `prefix` keeps the app's keys apart from anything else in the database.
 */
export function redisStore(client, { ttl, jobTtl, prefix = 'poe2solve:' }) {
  const k = (kind, key) => `${prefix}${kind}:${key}`;
  const secs = (ms) => Math.max(1, Math.ceil(ms / 1000));
  return {
    kind: 'redis',
    async getError(key) { const t = await client.get(k('error', key)); return t ? JSON.parse(t) : null; },
    async putError(key, err) { await client.set(k('error', key), JSON.stringify(err), 'EX', secs(ttl)); },
    async clearError(key) { await client.del(k('error', key)); },
    async getProgress(key) { const t = await client.get(k('progress', key)); return t ? JSON.parse(t) : null; },
    async putProgress(key, p) { await client.set(k('progress', key), JSON.stringify(p), 'EX', secs(jobTtl)); },
    /** True when this server now owns the solve; false when another one already does. */
    async claim(key, owner) { return (await client.set(k('claim', key), owner, 'EX', secs(jobTtl), 'NX')) === 'OK'; },
    async claimedBy(key) { return client.get(k('claim', key)); },
    async release(key) { await client.del(k('claim', key), k('progress', key)); },
    /** Redis expires keys itself. */
    async evict() {},
    sweep() {},
  };
}

/** The same, as a folder per craft on this machine's disk. */
export function diskStore(dir, { ttl }) {
  mkdirSync(dir, { recursive: true });
  const file = (key, name) => join(dir, key, name);
  const fresh = (p) => existsSync(p) && Date.now() - statSync(p).mtimeMs <= ttl;
  const ensure = (key) => mkdirSync(join(dir, key), { recursive: true });
  const read = (p) => (fresh(p) ? readFileSync(p, 'utf8') : null);
  const claims = new Map(); // one machine: who solves what lives in memory
  return {
    kind: 'disk',
    async getError(key) { const t = read(file(key, 'error.json')); return t ? JSON.parse(t) : null; },
    async putError(key, err) { ensure(key); atomic(file(key, 'error.json'), JSON.stringify(err)); },
    async clearError(key) { rmSync(file(key, 'error.json'), { force: true }); },
    async getProgress(key) { const p = file(key, 'progress.json'); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null; },
    async putProgress(key, p) { ensure(key); atomic(file(key, 'progress.json'), JSON.stringify(p)); },
    async claim(key, owner) { if (claims.has(key)) return false; claims.set(key, owner); return true; },
    async claimedBy(key) { return claims.get(key) ?? null; },
    async release(key) { claims.delete(key); rmSync(file(key, 'progress.json'), { force: true }); },
    /** Drop one craft's failure once it is past its hour, so the next plan sent is checked afresh. */
    async evict(key) {
      if (claims.has(key)) return;
      const done = file(key, 'error.json');
      if (existsSync(done) && Date.now() - statSync(done).mtimeMs > ttl) rmSync(join(dir, key), { recursive: true, force: true });
    },
    /** Delete every failure past its hour, and any folder nothing has touched for that long. */
    sweep() {
      for (const key of readdirSync(dir)) {
        if (!/^[0-9a-f]{32}$/.test(key) || claims.has(key)) continue;
        const done = file(key, 'error.json');
        const age = Date.now() - statSync(existsSync(done) ? done : join(dir, key)).mtimeMs;
        if (age > ttl) rmSync(join(dir, key), { recursive: true, force: true });
      }
    },
  };
}
