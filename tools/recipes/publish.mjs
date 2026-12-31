#!/usr/bin/env node
// Carry library plans worked out on one copy of the site to another, so the slow work runs where there is time and
// processor to spare and the live site only stores the result (the maintainer's call, 2026-12-05).
//
//   1. Work the grades out on a local copy:   node e2e/serve-site.mjs, then
//      node tools/recipes/presolve.mjs --site http://localhost:4174 --file /tmp/recipes.json
//   2. Export their saved plans:              node tools/recipes/publish.mjs --export --site http://localhost:4174 \
//                                               --file /tmp/recipes.json --dir plans/ --since data/simple/recipes.json
//   3. Save them on the live site and fill    node tools/recipes/publish.mjs --site https://poecraftingsolver.com \
//      data/simple/recipes.json:                --dir plans/
//
// Step 3 sends each plan exactly as a player's browser does when they press "Share this craft" (POST /api/share,
// gzipped), and records the id the site gives it with the plan's own cost, bound, price date and divine rate
// (fillCore.mjs, as fill.mjs does). The plan is the same bytes, so the card's cost is the plan's. The live server
// then prices each grade at today's prices from the plan's own steps (server/recipePrices.mjs, warming).
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { applyFill, planCost } from './fillCore.mjs';
import { siteSheet } from './siteSheet.mjs';

const SHIPPED = new URL('../../data/simple/recipes.json', import.meta.url);

function argsOf(argv) {
  const o = { site: '', dir: '', file: '', exporting: false, only: null, since: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--site') o.site = argv[++i];
    else if (a === '--dir') o.dir = argv[++i];
    else if (a === '--file') o.file = argv[++i];
    else if (a === '--only') o.only = new Set(argv[++i].split(','));
    else if (a === '--export') o.exporting = true;
    else if (a === '--since') o.since = argv[++i];
    else throw new Error(`Unknown option ${a}`);
  }
  if (!/^https?:\/\//.test(o.site) || !o.dir) throw new Error('Usage: node tools/recipes/publish.mjs [--export] --site https://<site> --dir <folder> [--file recipes.json] [--only recipe/grade,…]');
  return o;
}

/** A plan's file name: "<recipe>__<grade>.json.gz". */
export const fileOf = (recipe, grade) => `${recipe}__${grade}.json.gz`;
export function gradeOfFile(name) {
  const m = /^([a-z0-9-]+)__([a-z0-9]+)\.json\.gz$/.exec(name);
  return m ? { recipe: m[1], grade: m[2] } : null;
}

async function exportPlans(o) {
  const file = JSON.parse(readFileSync(o.file || SHIPPED, 'utf8'));
  mkdirSync(o.dir, { recursive: true });
  // --since <recipes.json>: only the grades whose plan is not the one that file names (the ones worked out here).
  const before = o.since ? JSON.parse(readFileSync(o.since, 'utf8')) : null;
  const was = (id, grade) => before?.recipes?.find((x) => x.id === id)?.grades?.[grade]?.share;
  let n = 0;
  for (const r of file.recipes) {
    for (const [grade, rec] of Object.entries(r.grades ?? {})) {
      if (!rec?.share || (o.only && !o.only.has(`${r.id}/${grade}`)) || (before && was(r.id, grade) === rec.share)) continue;
      const res = await fetch(`${new URL(o.site).origin}/api/share/${rec.share}`);
      if (!res.ok) { console.log(`${r.id} ${grade}: plan ${rec.share} answered ${res.status}, left out`); continue; }
      const text = await res.text();
      planCost(text); // refuses what is not a saved plan
      writeFileSync(join(o.dir, fileOf(r.id, grade)), gzipSync(text));
      n++;
    }
  }
  console.log(`${n} plan(s) written to ${o.dir}`);
}

async function publishPlans(o) {
  const origin = new URL(o.site).origin;
  const sheet = await siteSheet(origin);
  let ok = 0;
  let failed = 0;
  for (const name of readdirSync(o.dir).sort()) {
    const g = gradeOfFile(name);
    if (!g || (o.only && !o.only.has(`${g.recipe}/${g.grade}`))) continue;
    const zipped = readFileSync(join(o.dir, name));
    const text = gunzipSync(zipped).toString('utf8');
    try {
      const { craft, ...cost } = planCost(text, sheet);
      const res = await fetch(`${origin}/api/share`, { method: 'POST', headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' }, body: zipped });
      const answer = await res.json().catch(() => ({}));
      if (!res.ok || typeof answer.id !== 'string') throw new Error(`the site answered ${res.status} ${answer.message ?? ''}`);
      const file = JSON.parse(readFileSync(SHIPPED, 'utf8'));
      writeFileSync(SHIPPED, `${JSON.stringify(applyFill(file, g.recipe, g.grade, { share: answer.id, craft, ...cost }), null, 2)}\n`);
      console.log(`${g.recipe} ${g.grade}: ${Math.round(cost.cost / cost.divine)} div (${cost.bound}), plan ${answer.id}`);
      ok++;
    } catch (e) {
      console.log(`${g.recipe} ${g.grade}: FAILED: ${e instanceof Error ? e.message : e}`);
      failed++;
    }
  }
  console.log(`Done: ${ok} saved, ${failed} failed.`);
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1]?.endsWith('publish.mjs')) {
  const o = argsOf(process.argv.slice(2));
  (o.exporting ? exportPlans(o) : publishPlans(o)).catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
