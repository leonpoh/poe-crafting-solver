#!/usr/bin/env node
// The weekly Discord post of the craft library's top profit crafts (the maintainer's call, 2026-12-18): what goes in it
// is src/simple/weeklyProfit.ts; when it goes out, server/weeklyPost.mjs, which runs this script in its own process
// (the TypeScript is loaded through Vite, as server/solveJob.mjs loads the solver, and the memory goes when it ends).
//
//   node tools/discord/weeklyProfit.mjs --dry       print the post it would send
//   node tools/discord/weeklyProfit.mjs             send it to DISCORD_PROFIT_WEBHOOK
//
// It reads what the site serves (API: the solve server's own address, else the live site): the library
// (GET /api/library), the hand-picked recipes' costs (GET /api/recipes) and the shared sell prices
// (POST /api/sellprice/many), exactly as the library page asks them, with the league and divine rate of the price
// sheet in data/patches/0.5.0 (refreshed by every build). It prints one line: posted, nothing, or the failure.
import { createServer } from 'vite';

const dry = process.argv.includes('--dry');
const API = process.env.API ?? 'https://poecraftingsolver.com';
const ORIGIN = process.env.SITE_ORIGIN ?? 'https://poecraftingsolver.com';
const HOOK = process.env.DISCORD_PROFIT_WEBHOOK ?? '';
/** A week with no sure profit posts a short note asking players to price-check crafts, unless this is 0. */
const EMPTY_NOTE = process.env.WEEKLY_EMPTY_NOTE !== '0';

async function json(path, init) {
  const r = await fetch(`${API}${path}`, { ...init, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${path} answered ${r.status}`);
  return r.json();
}

async function main() {
  if (!dry && !/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(HOOK)) throw new Error('DISCORD_PROFIT_WEBHOOK is not a Discord webhook');
  const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
  try {
    const load = (p) => vite.ssrLoadModule(p);
    const { loadShippedPatch } = await load('/packages/engine/src/loadPatch.ts');
    const { loadPrices } = await load('/packages/optimizer/src/loadPrices.ts');
    const { readLibrary } = await load('/src/simple/libraryData.ts');
    const { RECIPES } = await load('/src/simple/recipes.ts');
    const { readLiveCosts, withLive } = await load('/src/simple/recipePrices.ts');
    const { specsOf } = await load('/src/simple/libraryProfit.ts');
    const { cleanSummary } = await load('/src/lib/sellPrice.ts');
    const { weeklyEntries, weeklyTop, weeklyMessage } = await load('/src/simple/weeklyProfit.ts');

    const data = loadShippedPatch('data/patches/0.5.0');
    const prices = loadPrices('data/patches/0.5.0');
    const league = prices.meta?.league;
    const divine = prices.currency?.divine;
    if (!league || !(divine > 0)) throw new Error('the price sheet names no league or divine rate');

    const lib = readLibrary(await json('/api/library'));
    const live = readLiveCosts(await json('/api/recipes'));
    const entries = weeklyEntries(data, withLive(RECIPES, live), lib);
    const specs = specsOf(data, entries, league);
    const sells = new Map();
    for (let i = 0; i < specs.length; i += 1000) {
      const part = specs.slice(i, i + 1000);
      const j = await json('/api/sellprice/many', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ specs: part.map((s) => s.spec) }) });
      part.forEach((s, k) => { const sum = cleanSummary(j?.summaries?.[k]); if (sum) sells.set(s.key, sum); });
    }
    const now = Date.now();
    const rows = weeklyTop(data, entries, sells, now, divine);
    const msg = weeklyMessage(rows, { origin: ORIGIN, divine, now, emptyNote: EMPTY_NOTE });
    if (dry) {
      console.error(`${entries.length} crafts in the library, ${sells.size} with a sell price, ${rows.length} posted`);
      console.log(JSON.stringify(msg, null, 2));
      return rows.length > 0 ? 'posted (dry)' : 'nothing';
    }
    if (!msg) return 'nothing';
    // `wait=true`: Discord answers with the message it made, so the log names it (on 2026-12-21 a post Discord took
    // was not in the channel, and a plain 204 left nothing to trace it by).
    const r = await fetch(`${HOOK}?wait=true`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(msg), signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`Discord answered ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const made = await r.json().catch(() => null);
    console.error(`Discord message ${made?.id ?? '(no id)'} in channel ${made?.channel_id ?? '(none)'}`);
    return rows.length > 0 ? 'posted' : 'nothing';
  } finally {
    await vite.close();
  }
}

main().then((result) => { console.log(result); process.exit(0); }, (e) => { console.log(`failed: ${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
