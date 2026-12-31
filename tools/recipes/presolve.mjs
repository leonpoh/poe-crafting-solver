#!/usr/bin/env node
// Work out every library recipe grade that has no saved plan yet, the way a player would, and record it
// (data/simple/recipes.json), so every card in the craft library opens with a cost (the maintainer's call,
// 2026-12-05: "every library recipe pre-solved").
//
//   node tools/recipes/presolve.mjs --site https://poecraftingsolver.com            every grade with no plan
//   node tools/recipes/presolve.mjs --site http://localhost:4174 --only caster-wand,speed-boots --grades t14
//   node tools/recipes/presolve.mjs --site … --redo                                 every grade, again
//
// Options: --minutes <n> (the most one grade may take, default 45), --tabs <n> (grades worked out side by side,
// default 1: each solve already uses every core), --log <file> (one JSON line per grade: how long it took, its cost),
// --file <recipes.json> (write a copy instead of the shipped file: a trial run against a local site).
//
// For each grade it opens My crafts, the recipe saved in it, in a real browser (Playwright's Chromium), presses the grade's button,
// lets the page work the craft out (each step's plan goes up to the server, which checks and keeps it, as for any
// player), waits for the FINAL price (no Stop button, no "still checking" note), presses "Share this craft", reads
// the link and fills the grade from the saved plan (fillCore.mjs, as fill.mjs does). The file is written after every
// grade, so a run stopped halfway keeps what it finished. It sends the server nothing a player's browser doesn't.
//
// A card offers only the grades that already have a cost, so a site built from the shipped file never shows an
// unsolved grade's button. Run it against a local build made with every grade's plan stripped (empty `grades`),
// then hand the plans to the live server with publish.mjs (--export, then publish).
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { applyFill, planCost, shareOf } from './fillCore.mjs';
import { siteSheet } from './siteSheet.mjs';

const SHIPPED = new URL('../../data/simple/recipes.json', import.meta.url);
let FILE = SHIPPED;

function argsOf(argv) {
  const o = { site: '', only: null, grades: null, redo: false, minutes: 45, tabs: 1, log: '', headed: false, file: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--site') o.site = next();
    else if (a === '--only') o.only = new Set(next().split(','));
    else if (a === '--grades') o.grades = new Set(next().split(','));
    else if (a === '--redo') o.redo = true;
    else if (a === '--minutes') o.minutes = Number(next());
    else if (a === '--tabs') o.tabs = Math.max(1, Number(next()) || 1);
    else if (a === '--log') o.log = next();
    else if (a === '--headed') o.headed = true;
    else if (a === '--file') o.file = next();
    else throw new Error(`Unknown option ${a}`);
  }
  if (!/^https?:\/\//.test(o.site)) throw new Error('Usage: node tools/recipes/presolve.mjs --site https://<the site> [--only ids] [--grades t14,t12,t1] [--redo] [--minutes 45] [--tabs 1] [--log file]');
  return o;
}

/** The grades to work out, in the library's order: cheapest grade first, so a long run fills most cards early. */
export function todo(file, { only = null, grades = null, redo = false } = {}) {
  const order = file.grades.map((g) => g.id).reverse();
  const out = [];
  for (const g of order) {
    if (grades && !grades.has(g)) continue;
    for (const r of file.recipes) {
      if (only && !only.has(r.id)) continue;
      if (!redo && r.grades?.[g]?.share) continue;
      out.push({ recipe: r.id, title: r.title, base: r.base, grade: g, label: file.grades.find((x) => x.id === g).label });
    }
  }
  return out;
}

/**
 * The browser's storage for one grade: the notes a first visit shows are off, and the recipe is saved in My crafts. The
 * library lists a recipe only once it has a cost (2026-12-29); My crafts lists it either way, with the same card.
 */
export const storageFor = (origin, job) => ({
  cookies: [],
  origins: [{ origin, localStorage: [
    { name: 'poe2htc.simple.saved.v1', value: JSON.stringify([{ key: `pick:${job.recipe}`, title: job.title, base: job.base, patch: '', at: '' }]) },
    { name: 'poe2htc.simple.tour.intro.v1', value: '1' },
    { name: 'poe2htc.simple.tour.follow.v1', value: '1' },
    { name: 'poe2htc.simple.askRun.v1', value: '0' },
  ] }],
});

/** One grade, start to saved plan: its share id, or throws with what went wrong. */
async function solveOne(browser, site, job, minutes) {
  const origin = new URL(site).origin;
  const ctx = await browser.newContext({ storageState: storageFor(origin, job) });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const page = await ctx.newPage();
  try {
    await page.goto(`${origin}/#my-crafts`);
    const lib = page.locator('section.lib');
    await lib.getByRole('heading', { name: 'My crafts' }).waitFor({ timeout: 120_000 });
    const card = lib.locator('article.lib-card').filter({ has: page.getByRole('heading', { name: job.title, exact: true }) }).first();
    await card.waitFor({ timeout: 60_000 });
    await card.locator('button.lib-grade').filter({ hasText: job.label }).first().click();
    // A big craft asks first.
    const big = page.getByRole('button', { name: 'Start working it out' });
    const results = page.locator('.s-results, main');
    const share = page.getByRole('button', { name: /^Share this craft$/ }).first();
    const deadline = Date.now() + minutes * 60_000;
    let told = Date.now();
    // The share button can be ready for a moment before the solve starts: it must stay so for four looks in a row.
    let readyFor = 0;
    // Done: the share button is ready, nothing is running, and no "still checking" note is up.
    for (;;) {
      if (Date.now() > deadline) throw new Error(`not done in ${minutes} min`);
      if (await big.isVisible().catch(() => false)) await big.click().catch(() => {});
      const ready = await share.isEnabled().catch(() => false)
        && !(await page.getByRole('button', { name: /^Stop$/ }).first().isVisible().catch(() => false))
        && !(await results.getByText(/^Still checking/).first().isVisible().catch(() => false));
      readyFor = ready ? readyFor + 1 : 0;
      if (readyFor >= 4) break;
      // Once a minute, what the page says it is doing, so a slow grade shows where it is.
      if (Date.now() - told > 60_000) {
        told = Date.now();
        const doing = (await page.locator('body').innerText().catch(() => '')).split('\n').find((l) => /steps done|still weighing|checking whether|putting the steps/.test(l));
        if (doing) console.log(`  ${job.recipe} ${job.grade}: ${doing.trim().slice(0, 160)}`);
      }
      await page.waitForTimeout(2000);
    }
    await share.click();
    const copied = page.getByText(/^Link copied/).first();
    await copied.waitFor({ timeout: 300_000 });
    const said = (await copied.innerText()).trim();
    if (!/exact plan/.test(said)) throw new Error(`the plan was not saved: "${said}"`);
    const link = await page.evaluate(() => navigator.clipboard.readText());
    const s = shareOf(link);
    if (!s) throw new Error(`no plan in the link ${link}`);
    const res = await page.request.get(`${origin}/api/share/${s.id}`);
    if (!res.ok()) throw new Error(`GET /api/share/${s.id} answered ${res.status()}`);
    return { id: s.id, text: await res.text() };
  } finally {
    await ctx.close();
  }
}

async function main() {
  const o = argsOf(process.argv.slice(2));
  if (o.file) FILE = o.file;
  const jobs = todo(JSON.parse(readFileSync(FILE, 'utf8')), o);
  console.log(`${jobs.length} grade(s) to work out on ${o.site}`);
  const sheet = await siteSheet(o.site);
  let browser = await chromium.launch({ headless: !o.headed });
  let next = 0;
  let failed = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      const t0 = Date.now();
      try {
        const { id, text } = await solveOne(browser, o.site, job, o.minutes);
        const { craft, ...cost } = planCost(text, sheet);
        // Read the file again just before writing: another tab may have filled a grade meanwhile.
        const file = JSON.parse(readFileSync(FILE, 'utf8'));
        writeFileSync(FILE, `${JSON.stringify(applyFill(file, job.recipe, job.grade, { share: id, craft, ...cost }), null, 2)}\n`);
        const secs = Math.round((Date.now() - t0) / 1000);
        console.log(`${job.recipe} ${job.grade}: ${Math.round(cost.cost / cost.divine)} div (${cost.bound}) in ${secs} s, plan ${id}`);
        if (o.log) appendFileSync(o.log, `${JSON.stringify({ ...job, ok: true, secs, share: id, cost: cost.cost, div: cost.cost / cost.divine, bound: cost.bound })}\n`);
      } catch (e) {
        failed++;
        const secs = Math.round((Date.now() - t0) / 1000);
        const why = e instanceof Error ? e.message.split('\n')[0] : String(e);
        console.log(`${job.recipe} ${job.grade}: FAILED after ${secs} s: ${why}`);
        if (o.log) appendFileSync(o.log, `${JSON.stringify({ ...job, ok: false, secs, why })}\n`);
        // A browser that died takes every later grade with it: start a new one.
        if (!browser.isConnected()) browser = await chromium.launch({ headless: !o.headed });
      }
    }
  };
  await Promise.all(Array.from({ length: o.tabs }, worker));
  await browser.close().catch(() => {});
  console.log(`Done: ${jobs.length - failed} filled, ${failed} failed.`);
  process.exitCode = failed ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('presolve.mjs')) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
