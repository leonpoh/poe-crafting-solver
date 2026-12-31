#!/usr/bin/env node
// Popular rare items, from characters read off poe.ninja (tools/popular/collect.js) to a summary per build and slot.
//
// Usage: npx tsx tools/popular/run.mjs <reads.json> [--out data/popular/<league>.json] [--md <report.md>]
//          [--patch 0.5.0] [--compulsory 0.7] [--min-share 0.1] [--min-wearers 3] [--site https://poecraftingsolver.com]
//
// <reads.json> is what collect.js saves: { league, readAt, builds: [{ className, skill, share }], characters: [{ who,
// className, skill, items: [poe.ninja items] }] }. Every item is read with resolveProfileItems, the same reader as the
// Streamer gear tab and Profit crafts, so a mod can't be read two ways. Corrupted items are KEPT here (unlike Profit
// crafts): this counts what players want on an item, and a corrupted one still shows it.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPatch } from '../../packages/engine/src/loadPatch.ts';
import { resolveProfileItems } from '../../packages/engine/src/profileItems.ts';
import { isPooled, pooledAmong } from '../../src/lib/pooled.ts';
import { craftableIds } from '../../server/profitResolve.mjs';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import { summarize, craftOf, craftLink, POOL_ID } from './summarize.mjs';
import { toMarkdown } from './report.mjs';

const LEAGUE_ONLY = /^\w+: (Conquerors|Reforged)/;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

function main() {
  const file = process.argv[2];
  if (!file || file.startsWith('--')) throw new Error('usage: npx tsx tools/popular/run.mjs <reads.json> [--out ...] [--md ...]');
  const reads = JSON.parse(readFileSync(file, 'utf8'));
  // A summary written by this tool re-reads as itself (see `builds` below).
  const relink = Array.isArray(reads.builds) && reads.builds.some((b) => Array.isArray(b.slots));
  const patch = arg('patch', '0.5.0');
  const site = arg('site', 'https://poecraftingsolver.com');
  const data = loadPatch(join(ROOT, `data/patches/${patch}`));
  // Each character's items are resolved once (the summary asks per slot and per item kind).
  const cache = new WeakMap();
  const lines = new Map();
  // Mods only a league mechanic grants (Conquerors' fractured mods, the reforging bench's) can't be crafted, so
  // they are counted apart from the lines our data should read and doesn't.
  let leagueOnly = 0;
  for (const c of Array.isArray(reads.characters) ? reads.characters : []) {
    for (const it of resolveProfileItems(data, c.items ?? []).items) {
      for (const u of it.unresolved) {
        if (LEAGUE_ONLY.test(u)) { leagueOnly++; continue; }
        lines.set(u, (lines.get(u) ?? 0) + 1);
      }
    }
  }
  const resolve = (items) => items.flatMap((x) => {
    if (!cache.has(x)) cache.set(x, resolveProfileItems(data, [x]).items);
    return cache.get(x);
  });
  const unresolved = [...lines.values()].reduce((a, b) => a + b, 0);
  const modInfo = (id) => {
    const m = data.mods.get(id);
    return m ? { text: m.text ?? id, side: m.type, source: m.source, pooled: isPooled(m) } : undefined;
  };
  const capsOf = (baseId) => {
    const l = data.bases.get(baseId)?.limits;
    return { prefixes: l?.prefixes ?? 3, suffixes: l?.suffixes ?? 3 };
  };
  // A summary written by this tool (data/popular/<league>.json) re-reads as itself: only its crafts are rebuilt, so a
  // change to how a craft is chosen needs no new poe.ninja read.
  const builds = relink ? reads.builds : summarize(reads.characters ?? [], {
    resolve, modInfo, caps: capsOf, kindOf: (baseId) => data.bases.get(baseId)?.category ?? baseId, kindName: (k) => k,
    compulsory: Number(arg('compulsory', '0.7')), minShare: Number(arg('min-share', '0.1')), minWearers: Number(arg('min-wearers', '3')),
  });
  const share = new Map((reads.builds ?? []).map((b) => [b.skill ? `${b.className} · ${b.skill}` : b.className, b.share]));
  for (const b of builds) {
    if (!relink) b.share = share.get(b.build) ?? null;
    for (const s of b.slots) {
      const top = s.bases[0];
      if (!top?.baseId) continue;
      const offered = craftableIds(data, top.baseId);
      const pooledIds = pooledAmong(offered, (id) => data.mods.get(id));
      const mods = craftOf(s, top.baseId, capsOf(top.baseId), offered, (id) => { const m = data.mods.get(id); return m ? familiesOf(m) : []; }, pooledIds);
      if (!mods) continue;
      // A rune's own mods (the +2 Projectile gloves) are aimed for with that rune socketed: the link names it.
      const runePools = Object.entries(data.bases.get(top.baseId)?.pools.rune ?? {});
      const runes = [...new Set(mods.flatMap((m) => runePools.filter(([, p]) => [...(p.prefixes ?? []), ...(p.suffixes ?? [])].includes(m.modId)).map(([r]) => r).slice(0, 1)))];
      const level = Math.max(s.level || 0, 82);
      s.craft = {
        baseId: top.baseId, baseName: top.name, level,
        mods: mods.map((m) => ({ modId: m.modId, text: m.text, side: m.side, ...(m.modId === POOL_ID ? { count: m.count } : { tier: m.tier }), ...(m.slot ? { anyOf: m.need } : {}) })),
        ...(runes.length ? { runes } : {}),
        link: craftLink(site, { baseId: top.baseId, baseName: top.name, level, mods, pooledIds, runes }),
      };
    }
  }
  const out = relink ? { ...reads, builds } : {
    league: reads.league ?? '', readAt: reads.readAt ?? '', patch, characters: (reads.characters ?? []).length,
    unresolvedMods: unresolved, leagueOnlyMods: leagueOnly,
    // Mod lines the game data could not place: data gaps (missing tiers, league-only mods) worth a look.
    unresolvedTop: [...lines].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([line, n]) => ({ line, n })), rules: { compulsory: Number(arg('compulsory', '0.7')), minShare: Number(arg('min-share', '0.1')) }, builds,
  };
  const outFile = arg('out', join(ROOT, `data/popular/${out.league || 'league'}.json`));
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, `${JSON.stringify(out, null, 1)}\n`);
  console.log(`${out.characters} characters, ${builds.length} builds -> ${outFile}${unresolved ? ` (${unresolved} mod lines not placed)` : ''}`);
  const md = arg('md', '');
  if (md) { writeFileSync(md, toMarkdown(out)); console.log(`report -> ${md}`); }
}

main();
