// The plan checker, run outside the server process so the server keeps answering while it works. It checks a
// plan a player's browser sent (solveServer.mjs, POST /api/solve/seed); it never solves a craft from nothing.
//
// Two ways to run it:
//   node server/solveJob.mjs <jobDir>    one job, then exit
//   forked by solveServer.mjs            a WARM worker: loads the solver and the data once, then runs every
//                                        job the server sends it ({ dir }), answering { done: dir } each time.
//                                        Loading costs seconds; paying it once per worker rather than once per
//                                        craft is what lets the server answer a small craft in well under one.
//
// A job reads <jobDir>/request.json and its plan — plan.pack.gz (a plan a browser sent, packed: src/lib/pack.ts),
// seed.json (the same as JSON, from a tab opened before 2026-11-25) or kept.pack.gz (an answer from the plan
// library, re-priced from its own plan) — writes <jobDir>/progress.json while it runs, then, when the plan
// proved out: full.pack.gz (the whole answer, for the library), answer.pack.gz (the answer players are handed:
// its route table cut to the plan's route, src/simple/routeOnly.ts) and, last, note.json ({ bound, cost, and what carrying it needs: goals.mjs `carryNote` });
// else skip.json (it did not, or there was no plan) or error.json. The solver code is TypeScript that imports data files as Vite URLs, so it is loaded through
// Vite's SSR module loader rather than plain `import`. The data itself is read from disk, as the tests do.
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { sentNote } from './goals.mjs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createServer } from 'vite';
import { decode } from './json.mjs';
import { seedOfResult } from './library.mjs';

// Value-iteration sweeps: the clock (SOLVE_SEED_MAX_MILLIS) is the check's limit, not the sweep count.
const MAX_SWEEPS = Number(process.env.SOLVE_MAX_SWEEPS ?? 10_000_000);
/** A solve from a sent plan: the plan proves out in a fraction of a second when it is right. */
const SEED_MAX_MILLIS = Number(process.env.SOLVE_SEED_MAX_MILLIS ?? 60_000);
const atomic = (file, text) => { writeFileSync(`${file}.tmp`, text); renameSync(`${file}.tmp`, file); };

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const { loadShippedPatch } = await vite.ssrLoadModule('/packages/engine/src/loadPatch.ts');
const { loadPrices } = await vite.ssrLoadModule('/packages/optimizer/src/loadPrices.ts');
const { runSolve } = await vite.ssrLoadModule('/src/lib/solve.ts');
const { pack, unpack } = await vite.ssrLoadModule('/src/lib/pack.ts');
const { routeOnly } = await vite.ssrLoadModule('/src/simple/routeOnly.ts');
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
/** The most a sent plan may unzip to: no real plan comes near (a 3,000,000-state seed is ~150 MB packed). */
const MAX_PLAN_BYTES = Number(process.env.SOLVE_PLAN_MAX_UNZIPPED ?? 1024 ** 3);
const unzipped = (file) => new Uint8Array(gunzipSync(readFileSync(file), { maxOutputLength: MAX_PLAN_BYTES }));

/**
 * The plan a player's browser sent for this craft (solveServer.mjs, POST /api/solve/seed), to check. Only ever
 * a starting point: the answer stored is the one the check reaches here.
 */
function seedIn(dir) {
  try {
    if (existsSync(join(dir, 'plan.pack.gz'))) return unpack(unzipped(join(dir, 'plan.pack.gz')))?.seed ?? undefined;
    if (existsSync(join(dir, 'kept.pack.gz'))) return seedOfResult(unpack(unzipped(join(dir, 'kept.pack.gz')))) ?? undefined;
    if (existsSync(join(dir, 'seed.json'))) return JSON.parse(readFileSync(join(dir, 'seed.json'), 'utf8'));
  } catch { /* unreadable: no plan */ }
  return undefined;
}

/** A proved answer, written as the server keeps it: whole for the library, cut to its route for players. */
function keep(dir, result, req) {
  const whole = gzipSync(pack(result));
  writeFileSync(join(dir, 'full.pack.gz'), whole);
  const shown = routeOnly(result);
  writeFileSync(join(dir, 'answer.pack.gz'), shown === result ? whole : gzipSync(pack(shown)));
  const m = result.markov;
  atomic(join(dir, 'note.json'), JSON.stringify({ bound: m.bound, expectedCost: Number.isFinite(m.expectedCost) ? m.expectedCost : null, ...sentNote(req, m) }));
}

function runJob(dir) {
  try {
    const req = decode(readFileSync(join(dir, 'request.json'), 'utf8'));
    // A plan this server proved at older prices, re-priced at today's (server/library.mjs): improved from the
    // plan until proved, where a sent plan is only checked.
    const repricing = existsSync(join(dir, 'reprice.json'));
    let last = 0;
    const started = Date.now();
    const solveOnce = (seed, maxMillis) => runSolve(eng, {
      // The policy solver, as the app's own effort presets run: same answers, and on a bone craft the only
      // one seeded from the plan without bones (15.9 s → 0.6 s on a three-mod boots craft, 2026-11-17).
      // `fractureOrb` prices the orb so a plan that plays it can be checked; a check never searches further,
      // but a re-pricing improves from the plan, on the orb's lattice where it could pay (markovFracture.ts).
      ...req, ...(seed === undefined ? {} : { seed, checkOnly: true }), ...(repricing ? { reprice: true } : {}), effort: { maxMillis, maxNodes: 200, maxSweeps: MAX_SWEEPS, solver: 'policy', fractureOrb: true },
    }, (p) => {
      if (Date.now() - last < 1000) return;
      last = Date.now();
      atomic(join(dir, 'progress.json'), JSON.stringify({ fraction: p.fraction, seconds: Math.round((Date.now() - started) / 1000) }));
    });
    const seed = seedIn(dir);
    // No plan, no check: every craft is solved in the player's browser, never here (the maintainer's call,
    // 2026-11-17).
    if (seed === undefined) { atomic(join(dir, 'skip.json'), '{}'); return true; }
    // On a short clock, with no plain solve behind it: nobody is waiting (that player has their answer), so a
    // plan that does not prove out is simply dropped — a faked plan for a big craft holds a worker seconds. (A solve's own failures are caught inside it and come
    // back as no answer, which is why the result is checked, not just the throw.)
    let result;
    try { result = solveOnce(seed, SEED_MAX_MILLIS); } catch { result = undefined; }
    if (result?.markov?.feasible && result.markov.bound === 'exact') keep(dir, result, req);
    else atomic(join(dir, 'skip.json'), '{}');
    return true;
  } catch (err) {
    atomic(join(dir, 'error.json'), JSON.stringify({ message: err instanceof Error ? err.message : String(err) }));
    return false;
  }
}

if (process.send) {
  // Warm worker: the server sends jobs one at a time.
  process.on('message', (m) => {
    if (!m || typeof m.dir !== 'string') return;
    runJob(m.dir);
    process.send({ done: m.dir });
  });
  // The server went away: so does its worker.
  process.on('disconnect', () => process.exit(0));
  process.send({ ready: true });
} else {
  const ok = runJob(process.argv[2]);
  if (!ok) process.exitCode = 1;
  await vite.close();
}
