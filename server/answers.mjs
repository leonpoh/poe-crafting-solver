// The checked answers the solve server hands out, as FILES on this machine's disk (SOLVE_ANSWERS, a volume):
// one gzipped packed answer per craft (src/lib/pack.ts), with a small note beside it (its bound and cost).
//
// Files, not Redis: a big craft's answer is tens of megabytes even gzipped (a held Quarterstaff's step 2 was
// 415 MB as JSON, about 25 MB packed and gzipped, 2026-11-24), and Redis holds every value in memory on a
// 4 GB machine, with a 512 MB cap on any one value. Redis, where it is set, still keeps what is small and
// shared between server machines: who is checking which craft, how far along, and failures (store.mjs).
//
// An answer is served for SOLVE_TTL_MS (12 hours): the key carries the price sheet (cacheKey.mjs), so a price
// refresh moves every craft to a new key, and the lifetime only bounds how long an unasked answer takes room.
// Gone from here, an answer still comes back from the plan library (library.mjs), kept for good.
//
// A note with `unchecked: true` is a big plan kept as its player's browser sent it, which this server cannot check
// in time (solveServer.mjs): the next player's browser checks it before showing it, and asks for it to be dropped
// when it is wrong (`dropUnchecked`). It is never put in the library of proved answers (it is kept for good beside
// it, `bigPlans` in solveServer.mjs).
import { copyFile, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const KEY = /^[0-9a-f]{32}$/;

export function answerStore(dir, { ttl }) {
  mkdirSync(dir, { recursive: true });
  const pack = (key) => join(dir, `${key}.pack.gz`);
  const note = (key) => join(dir, `${key}.json`);
  const tmp = (file) => `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  /** Is the answer still within its lifetime? Its note is written last, so a note means a whole answer. */
  const fresh = (key) => { try { return Date.now() - statSync(note(key)).mtimeMs <= ttl; } catch { return false; } };
  return {
    /** The answer's note ({ bound, expectedCost, bytes }) and its file, or null. */
    async get(key) {
      if (!KEY.test(key) || !fresh(key)) return null;
      try { return { note: JSON.parse(await readFile(note(key), 'utf8')), file: pack(key) }; } catch { return null; }
    },
    /** Keep the packed, gzipped answer at `from` (copied: the job's folder may be on another disk). */
    async put(key, from, info) {
      if (!KEY.test(key)) return;
      const t = tmp(pack(key));
      await copyFile(from, t);
      await rename(t, pack(key));
      const bytes = (await stat(pack(key))).size;
      const n = tmp(note(key));
      await writeFile(n, JSON.stringify({ ...info, bytes }));
      await rename(n, note(key));
    },
    /**
     * Drop an UNCHECKED answer (a big plan kept as its player's browser sent it: solveServer.mjs) that the next
     * player's browser found wrong. A checked answer is never dropped this way: false.
     */
    async dropUnchecked(key) {
      if (!KEY.test(key)) return false;
      let n;
      try { n = JSON.parse(await readFile(note(key), 'utf8')); } catch { return false; }
      if (n?.unchecked !== true) return false;
      await rm(note(key), { force: true });
      await rm(pack(key), { force: true });
      return true;
    },
    /** Drop one craft's answer once it is past its lifetime. */
    async evict(key) {
      if (!KEY.test(key) || !existsSync(note(key)) || fresh(key)) return;
      await rm(note(key), { force: true });
      await rm(pack(key), { force: true });
    },
    /** Delete every answer past its lifetime, and any half-written file left by a restart. */
    sweep() {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        let age;
        try { age = Date.now() - statSync(p).mtimeMs; } catch { continue; }
        if (f.endsWith('.tmp') ? age > 60 * 60_000 : age > ttl) rmSync(p, { force: true });
      }
    },
  };
}
