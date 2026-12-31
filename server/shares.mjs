// Shared crafts, kept for good. A player who copies a link to a craft they have worked out sends the plan
// they see (every step's request and answer, and the prices it was worked out on); whoever opens the link
// gets that exact plan back, however long ago it was shared and whatever the prices are now, without
// solving anything. Kept on disk (SHARE_DIR), gzipped, one file per plan, named by a hash of its text so the
// same plan shared twice is stored once.
//
// What is stored is what the sharer's browser worked out. The page says so when it shows one: it is the
// plan as it was on that day, at that day's prices, and the player can work it out again at today's.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { createGunzip, createGzip, gzip as gzipCb, gunzip as gunzipCb } from 'node:zlib';
import { planReader } from '../src/lib/planStream.ts';

// Off the event loop: zlib's async calls run on libuv's thread pool, so compressing a big plan (a few hundred
// ms for 8 MB, measured 2026-11-18) never holds up the cache look-ups other players are waiting on.
const gzip = promisify(gzipCb);
const gunzip = promisify(gunzipCb);

/** A plan's id: 22 url-safe characters (128 bits) of the hash of its text. */
export const SHARE_ID = /^[A-Za-z0-9_-]{22}$/;
/** The most steps a shared plan may hold: src/simple/sharePlan.ts `MAX_SHARED_STAGES`, which explains it (shares.test.mjs holds them equal). */
export const MAX_STAGES = 16;

/**
 * The most of a plan held as text at once when it is read piece by piece (planStream.ts): everything but its long lists.
 * A real plan's is well under 1 MB of its up to ~310 MB; one past this is not a plan the page wrote.
 */
export const MAX_HEAD = 32 * 1024 * 1024;

export function shareStore(dir, { maxTotal = 2 * 1024 ** 3 } = {}) {
  mkdirSync(dir, { recursive: true });
  const file = (id) => join(dir, `${id}.json.gz`);
  let total = 0;
  for (const f of readdirSync(dir)) if (f.endsWith('.json.gz')) total += statSync(join(dir, f)).size;
  return {
    /** Store a plan's text; its id, or null when the store is full. */
    async put(text) {
      const id = createHash('sha256').update(text).digest('base64url').slice(0, 22);
      if (existsSync(file(id))) return id;
      const gz = await gzip(text);
      if (total + gz.length > maxTotal) return null;
      const tmp = `${file(id)}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
      await writeFile(tmp, gz);
      await rename(tmp, file(id));
      total += gz.length;
      return id;
    },
    /**
     * Store a plan as its text arrives (`source`, an async iterable of bytes), never holding it whole: its id, or null
     * when the store is full. Throws "too big" past `maxPlain` bytes of text, "not a plan" on anything `isPlan` refuses
     * (it sees the plan with its long lists checked and left out). The same text gets the same id as `put`.
     */
    async putStream(source, { maxPlain = Infinity, isPlan = () => true } = {}) {
      const tmp = join(dir, `up.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`);
      const hash = createHash('sha256');
      const reader = planReader({ nodes: 'drop', edges: 'drop', keys: 'drop', typed: 'drop' }, MAX_HEAD);
      let size = 0;
      try {
        await pipeline(async function* () {
          for await (const c of source) {
            size += c.length;
            if (size > maxPlain) throw new Error('too big');
            hash.update(c);
            try { reader.push(c); } catch (e) { throw e?.message === 'too big' ? e : new Error('not a plan', { cause: e }); }
            yield c;
          }
        }, createGzip(), createWriteStream(tmp));
        let plan;
        try { plan = reader.end(); } catch (e) { throw new Error('not a plan', { cause: e }); }
        if (!isPlan(plan)) throw new Error('not a plan');
        const id = hash.digest('base64url').slice(0, 22);
        if (existsSync(file(id))) return id;
        const zipped = (await stat(tmp)).size;
        if (total + zipped > maxTotal) return null;
        await rename(tmp, file(id));
        total += zipped;
        return id;
      } finally { await rm(tmp, { force: true }); }
    },
    /** Where a stored plan sits, gzipped, and its size, to send it as it is; or null. */
    async zippedFile(id) {
      if (!SHARE_ID.test(id)) return null;
      try { return { path: file(id), size: (await stat(file(id))).size }; } catch { return null; }
    },
    /**
     * A stored plan, read piece by piece, its drawn arrows left out (nothing here reads them), or null when there is none
     * or it can't be read. A ~310 MB plan read as text ran the server out of memory (2026-12-30).
     */
    async getPlan(id) {
      const at = await this.zippedFile(id);
      if (!at) return null;
      const reader = planReader({ edges: 'drop' }, MAX_HEAD);
      try {
        await pipeline(createReadStream(at.path), createGunzip(), async (plain) => { for await (const c of plain) reader.push(c); });
        return reader.end();
      } catch { return null; }
    },
    /** A stored plan as it sits on disk, gzipped (sent as is to a browser that takes gzip), or null. */
    async getGzipped(id) {
      if (!SHARE_ID.test(id)) return null;
      try { return await readFile(file(id)); } catch { return null; }
    },
    /**
     * A stored plan's text, or null. With `maxLength`, a plan that unzips past it throws "too big" before more than
     * that much is held: the recipe pricer reads every library plan, and a few hundred MB each ran the server out of
     * memory (2026-12-21).
     */
    async get(id, { maxLength } = {}) {
      const gz = await this.getGzipped(id);
      if (!gz) return null;
      try {
        return (await gunzip(gz, maxLength ? { maxOutputLength: maxLength } : {})).toString('utf8');
      } catch (e) {
        if (maxLength && e?.code === 'ERR_BUFFER_TOO_LARGE') throw new Error('too big', { cause: e });
        throw e;
      }
    },
    get total() { return total; },
  };
}

/**
 * Is this a shared plan the page can read? Its shape only: the craft as the link spells it, the price sheet's
 * date and rates, and one to MAX_STAGES steps, each a solve request (`isRequest`) with an answer.
 */
export function isSharedPlan(p, isRequest) {
  if (!p || typeof p !== 'object' || p.v !== 1) return false;
  if (typeof p.craft !== 'string' || p.craft.length === 0 || p.craft.length > 20_000) return false;
  if (p.asOf !== undefined && (typeof p.asOf !== 'string' || p.asOf.length > 40)) return false;
  if (!p.rates || typeof p.rates !== 'object' || Array.isArray(p.rates)) return false;
  for (const [k, v] of Object.entries(p.rates)) if (!['chaos', 'divine'].includes(k) || typeof v !== 'number' || !(v > 0)) return false;
  if (!Array.isArray(p.stages) || p.stages.length === 0 || p.stages.length > MAX_STAGES) return false;
  return p.stages.every((s) => s && typeof s === 'object' && isRequest(s.req)
    && s.result && typeof s.result === 'object' && s.result.markov && typeof s.result.markov === 'object');
}
