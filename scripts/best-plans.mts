// The Best items pages' step lists and figures (data/best/plans.json), read from the plans the library saved for
// each version (data/simple/recipes.json `grades.<id>.share`) on the live site: one summary per plan, keyed by its id,
// so a page shows a summary only while its recipe still names that plan (src/best/data.ts).
//
//   npx jiti scripts/best-plans.mts                         every version with a saved plan and no summary yet
//   npx jiti scripts/best-plans.mts --site http://localhost:4174 --redo
//
// Then `WRITE_BEST=1 npx vitest run src/best` to write the pages. GET /api/share/<id> is what a player's browser
// fetches when it opens the plan; nothing else is asked of the server.
import { readFileSync, writeFileSync } from 'node:fs';
import { decode } from '../server/json.mjs';
import { summarize, type PlanSummary } from '../src/best/planSummary.ts';
import { siteSheet } from '../tools/recipes/siteSheet.mjs';
import { LADDER } from '../src/best/ladder.ts';

const PLANS = 'data/best/plans.json';
const args = process.argv.slice(2);
const at = args.indexOf('--site');
const site = at >= 0 ? args[at + 1]! : 'https://poecraftingsolver.com';
const redo = args.includes('--redo');

interface Row { readonly recipe: string; readonly strong: string; readonly starter: string }
const items = (JSON.parse(readFileSync('data/best/items.json', 'utf8')) as { items: Row[] }).items;
const recipes = (JSON.parse(readFileSync('data/simple/recipes.json', 'utf8')) as { recipes: { id: string; grades: Record<string, { share?: string }> }[] }).recipes;
// Each version's recipe and the grade it is worked out at (src/best/ladder.ts).
const wanted = items.flatMap((r) => [r.recipe, r.strong, r.starter].map((id, i) => ({ id, grade: LADDER[i]!.grade })));

async function main(): Promise<void> {
  let sheet: Awaited<ReturnType<typeof siteSheet>> | undefined;
  let file: Record<string, PlanSummary> = {};
  try { file = JSON.parse(readFileSync(PLANS, 'utf8')) as Record<string, PlanSummary>; } catch { /* first run */ }
  const keep: Record<string, PlanSummary> = {};
  for (const { id, grade } of wanted) {
    const share = recipes.find((r) => r.id === id)?.grades[grade]?.share;
    if (!share) { console.log(`${id} ${grade}: no saved plan yet`); continue; }
    if (file[share] && !redo) { keep[share] = file[share]; continue; }
    const res = await fetch(`${site}/api/share/${share}`);
    if (!res.ok) { console.log(`${id} ${grade}: the server answered ${res.status} for plan ${share}`); continue; }
    try {
      keep[share] = summarize(decode(await res.text()) as never, sheet ??= await siteSheet(site));
      console.log(`${id} ${grade}: ${keep[share].parts.reduce((n, p) => n + p.steps.length, 0)} steps, plan ${share}`);
    } catch (e) {
      console.log(`${id} ${grade}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const round = (_: string, v: unknown): unknown => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(4)) : v);
  writeFileSync(PLANS, `${JSON.stringify(keep, round)}\n`);
  console.log(`${Object.keys(keep).length} plan(s) in ${PLANS}`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
