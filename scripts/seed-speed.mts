// How much a plan sent from a player's browser saves the solve server (src/lib/planSeed.ts).
//
//   npx tsx scripts/seed-speed.mts [reps] [held]
//
// With `held`, the same boots as an item held (a Rare with the Movement Speed already on it): no start over.
//
// A from-white boots craft (Evasion/Energy Shield boots: Movement Speed, Fire and Lightning Resistance, Tier 1), as the server solves it: unseeded on the value solver (the
// server's default), unseeded on the policy solver, and seeded with the policy solver's own plan as a browser
// would send it (plain JSON), and seeded with a wrong plan (every move shifted to the next). Interleaved, medians. Stdout only — the numbers go in docs/validation.md.
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { listMods } from '../src/lib/engine.ts';
import { runSolve, type SolveRequest } from '../src/lib/solve.ts';
import { seedOf } from '../src/lib/planSeed.ts';

const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadPrices('data/patches/0.5.0') };
const mods = listMods(eng.data, 'Boots_dex_int');
const all = [...mods.prefixes, ...mods.suffixes];
const pick = (id: string) => all.find((m) => m.id === id)!.id;
const targets = [
  { modId: pick('Boots_dex_int/MovementVelocity'), tierDisplay: 1 },
  { modId: pick('Boots_dex_int/FireResistance'), tierDisplay: 1 },
  { modId: pick('Boots_dex_int/LightningResistance'), tierDisplay: 1 },
];
const effort = { maxMillis: 20 * 60_000, maxNodes: 200, maxSweeps: 10_000_000 };
const craft: SolveRequest = process.argv[3] === 'held'
  ? { kind: 'item', targets, effort, item: { baseId: 'Boots_dex_int', level: 82, rarity: 'rare', prefixes: [{ modId: targets[0]!.modId, tierDisplay: 1 }], suffixes: [] } }
  : { kind: 'lab', from: { baseId: 'Boots_dex_int', level: 82 }, targets, effort };
const reps = Number(process.argv[2] ?? 3);
const time = (r: SolveRequest) => { const t = Date.now(); const got = runSolve(eng, r); return { s: (Date.now() - t) / 1000, cost: got.markov.expectedCost, bound: got.markov.bound, got }; };

const policy = time({ ...craft, effort: { ...effort, solver: 'policy' } });
const seed = JSON.parse(JSON.stringify(seedOf(policy.got.markov.routes!)));
console.log('plan size', JSON.stringify(seed).length, 'bytes,', seed.keys.length, 'states');
const n = seed.actions.length;
const wrong = { ...seed, act: seed.act.map((a: number) => (a < 0 ? a : (a + 1) % n)) };
const runs: Record<string, number[]> = { value: [], policy: [policy.s], seeded: [], wrong: [] };
for (let i = 0; i < reps; i++) {
  const v = time(craft); runs.value!.push(v.s); console.log('value ', v.s, v.cost, v.bound);
  if (i > 0) { const p = time({ ...craft, effort: { ...effort, solver: 'policy' } }); runs.policy!.push(p.s); console.log('policy', p.s, p.cost, p.bound); }
  const s = time({ ...craft, seed }); runs.seeded!.push(s.s); console.log('seeded', s.s, s.cost, s.bound);
  const w = time({ ...craft, seed: wrong }); runs.wrong!.push(w.s); console.log('wrong ', w.s, w.cost, w.bound);
}
const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
for (const [k, a] of Object.entries(runs)) console.log(k, 'median', med(a), 's');
