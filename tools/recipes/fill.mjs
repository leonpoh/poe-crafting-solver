#!/usr/bin/env node
// Fill one grade of one library recipe from a plan saved on the server (fillCore.mjs).
//
//   node tools/recipes/fill.mjs <recipe-id> <grade> <share link>
//   node tools/recipes/fill.mjs <recipe-id> <grade> <plan id> --site https://<the site>
//
// How to get the link: open the recipe's grade in the library, let the page work it out, then press
// "Copy a link to this craft" once the final price is in: the link it copies names the saved plan (`&p=`).
// The script fetches GET <site>/api/share/<id>, adds up its cheapest way, and writes the share id, the craft,
// the cost, its bound, the price date and the divine rate into data/simple/recipes.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { applyFill, planCost, shareOf } from './fillCore.mjs';
import { siteSheet } from './siteSheet.mjs';

const FILE = new URL('../../data/simple/recipes.json', import.meta.url);

async function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf('--site');
  const site = at >= 0 ? args[at + 1] : undefined;
  const [recipeId, grade, link] = at >= 0 ? [...args.slice(0, at), ...args.slice(at + 2)] : args;
  if (!recipeId || !grade || !link) {
    console.error('Usage: node tools/recipes/fill.mjs <recipe-id> <grade> <share link | plan id --site https://…>');
    process.exit(2);
  }
  const share = shareOf(link, site);
  if (!share) throw new Error('No saved plan in that link (it needs a `p=` parameter), or a bare id without --site.');
  const res = await fetch(`${share.origin}/api/share/${share.id}`);
  if (!res.ok) throw new Error(`The server answered ${res.status} for plan ${share.id}.`);
  const { craft, ...cost } = planCost(await res.text(), await siteSheet(share.origin));
  const file = JSON.parse(readFileSync(FILE, 'utf8'));
  const next = applyFill(file, recipeId, grade, { share: share.id, craft, ...cost });
  writeFileSync(FILE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`${recipeId} ${grade}: ${Math.round(cost.cost)} ex (${cost.bound}), prices of ${cost.pricesOf}, saved plan ${share.id}.`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
