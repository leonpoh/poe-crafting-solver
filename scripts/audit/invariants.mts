// Invariant sweep: one craft per invocation, JSON line out (first run 2026-11-20).
//   npx tsx scripts/audit/invariants.mts <baseId> <k> <tier> <seed>      NOSPARE=1 for "Must stay empty"
// Picks k random mods of distinct families on the base (prefixes first), solves them as the home page does
// (policy solver, Fracturing Orb weighed, a 1 divine base, free slots open), and checks:
//   - every solve is exact, and its played-out mean agrees with the expected cost;
//   - dropping a target, or accepting one tier lower on each, never costs more;
//   - a held Rare / Magic / white item holding some of the targets never costs more than a new base + the craft;
//   - every step of every plan (steps.mts): outcomes sum to 1, V = cost + Σ p·V' where drawn, each orb changes
//     the mod count as it does in the game, and every result that lands a wanted mod is on its step.
import { readFileSync } from 'node:fs';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { indexPrices } from '../../packages/optimizer/src/cost.ts';
import { listMods, type ExistingItem } from '../../src/lib/engine.ts';
import { runSolve, type SolveRequest } from '../../src/lib/solve.ts';
import { stepFindings } from './steps.mts';
import { limitsOf } from '../../packages/engine/src/item.ts';

const [baseId, kS, tierS, seedS] = process.argv.slice(2);
const k = Number(kS), tier = Number(tierS);
let seed = Number(seedS);
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const data = loadShippedPatch('data/patches/0.5.0');
const eng = { data, prices: indexPrices(JSON.parse(readFileSync('data/patches/0.5.0/prices.json', 'utf8'))) };
const div = eng.prices.currency.divine as number;
const mods = listMods(data, baseId!);
const fam = new Set<string>();
const pick = (list: typeof mods.prefixes, n: number) => {
  const pool = list.filter((m) => m.source === 'normal');
  const out: typeof pool = [];
  for (let tries = 0; out.length < n && tries < 200; tries++) {
    const m = pool[Math.floor(rnd() * pool.length)]!;
    const fs = m.families ?? [m.family];
    if (fs.some((f) => fam.has(f))) continue;
    fs.forEach((f) => fam.add(f)); out.push(m);
  }
  return out;
};
const nPre = Math.ceil(k / 2), nSuf = Math.floor(k / 2);
const pre = pick(mods.prefixes, nPre), suf = pick(mods.suffixes, nSuf);
const tgt = [...pre, ...suf].map((m) => ({ modId: m.id, tierDisplay: Math.min(tier, (m as any).tiers?.length ?? tier) }));
const level = 82;
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };
const baseCost = div; // 1 divine placeholder, as the page
const limits = limitsOf(data.bases.get(baseId!));
const SPARE = process.env.NOSPARE ? {} : { spare: { prefixes: Math.max(0, limits.prefixes - Math.ceil(k / 2)), suffixes: Math.max(0, limits.suffixes - Math.floor(k / 2)) } };
const common = { playOut: true, effort, ...SPARE } as const;
const out: Record<string, unknown> = { baseId, k, tier, seed: Number(seedS), targets: tgt.map((t) => `${t.modId}@${t.tierDisplay}`) };
const findings: string[] = [];
let stepTag = '';
const solveCost = (req: SolveRequest) => {
  const t0 = Date.now();
  const r = runSolve(eng, req);
  const m = r.markov as any;
  if (m.feasible && m.bound === 'exact') { try { findings.push(...stepFindings(m, stepTag)); } catch (e) { findings.push(`${stepTag}: step check threw ${(e as Error).message}`); } }
  return { cost: m.feasible ? m.expectedCost as number : NaN, bound: m.bound, restart: m.restartCost, feasible: m.feasible,
    reason: m.reason, replay: m.replay ? { mean: m.replay.meanCost, se: m.replay.stdErr, runs: m.replay.runs } : null, replayReason: m.replayReason, s: (Date.now() - t0) / 1000 };
};
stepTag='fresh'; const fresh = solveCost({ kind: 'lab', from: { baseId: baseId!, level }, targets: tgt, baseCost, ...common });
out.fresh = fresh;
const freshTotal = fresh.cost + (fresh.restart ?? 0);
const chk = (name: string, r: ReturnType<typeof solveCost>) => {
  if (!r.feasible) { findings.push(`${name}: infeasible (${r.reason})`); return; }
  if (!Number.isFinite(r.cost) || r.cost < 0) findings.push(`${name}: bad cost ${r.cost}`);
  if (r.bound !== 'exact') findings.push(`${name}: bound ${r.bound}`);
  if (r.replay && r.replay.runs > 50) {
    const z = (r.replay.mean - r.cost) / Math.max(r.replay.se, 1e-9);
    if (Math.abs(z) > 5 && Math.abs(r.replay.mean - r.cost) / Math.max(r.cost, 1e-9) > 0.03) findings.push(`${name}: replay mean ${r.replay.mean.toFixed(1)} vs V ${r.cost.toFixed(1)} (z=${z.toFixed(1)})`);
  }
};
chk('fresh', fresh);
// Monotone: drop the last target.
if (tgt.length > 1) {
  stepTag='subset'; const sub = solveCost({ kind: 'lab', from: { baseId: baseId!, level }, targets: tgt.slice(0, -1), baseCost, ...common });
  out.subset = sub; chk('subset', sub);
  if (sub.cost > fresh.cost * (1 + 1e-6) + 1e-6) findings.push(`MONOTONE: subset ${sub.cost.toFixed(2)} > full ${fresh.cost.toFixed(2)}`);
}
// Looser tier on every target.
{
  const loose = tgt.map((t) => ({ ...t, tierDisplay: t.tierDisplay + 1 }));
  stepTag='loose'; const r = solveCost({ kind: 'lab', from: { baseId: baseId!, level }, targets: loose, baseCost, ...common });
  out.loose = r; chk('loose', r);
  if (r.cost > fresh.cost * (1 + 1e-6) + 1e-6) findings.push(`TIER: looser ${r.cost.toFixed(2)} > stricter ${fresh.cost.toFixed(2)}`);
}
// Held items: rare with half the targets on it (prefixes only), magic with one target, and a rare with the targets + junk.
const asMod = (t: { modId: string; tierDisplay: number }) => ({ modId: t.modId, tierDisplay: t.tierDisplay });
const preT = tgt.slice(0, pre.length), sufT = tgt.slice(pre.length);
const helds: [string, ExistingItem][] = [
  ['rare-prefixes', { baseId: baseId!, level, rarity: 'rare', prefixes: preT.map(asMod), suffixes: [] }],
  ['magic-one', { baseId: baseId!, level, rarity: 'magic', prefixes: [asMod(preT[0]!)], suffixes: [] }],
  ['normal', { baseId: baseId!, level, rarity: 'normal', prefixes: [], suffixes: [] }],
];
if (sufT.length) helds.push(['rare-all-but-one', { baseId: baseId!, level, rarity: 'rare', prefixes: preT.map(asMod), suffixes: sufT.slice(0, -1).map(asMod) }]);
const heldOut: Record<string, unknown> = {};
for (const [name, item] of helds) {
  stepTag=`held:${name}`; const r = solveCost({ kind: 'lab', from: { item }, targets: tgt, ...common, baseCost, orFresh: true });
  heldOut[name] = r; chk(`held:${name}`, r);
  if (r.cost > freshTotal * (1 + 1e-6) + 1e-6) findings.push(`HELD>FRESH: ${name} ${r.cost.toFixed(2)} > fresh+base ${freshTotal.toFixed(2)}`);
}
// The held normal base should be within base-cost of fresh (same item, no restart).
const hn = heldOut.normal as any;
if (hn && Math.abs(hn.cost - fresh.cost) / Math.max(fresh.cost, 1) > 0.02) findings.push(`NORMAL: held white ${hn.cost.toFixed(2)} vs fresh ${fresh.cost.toFixed(2)}`);
out.held = heldOut;
out.findings = findings;
out.div = div;
console.log(JSON.stringify(out));
