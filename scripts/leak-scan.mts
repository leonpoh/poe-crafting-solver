// Memory left behind by solves: runs the same crafts round after round in one process, drops every answer, and reads
// the heap after a full collection. A leak shows as memory that grows from round to round, or that stays after the
// answers are gone. Measurement only; it changes nothing.
// Run with tsx installed (`npm i --no-save tsx`).
//
//   node --expose-gc --import tsx scripts/leak-scan.mts [rounds] [craft|case ...]
//   PER=1 prints each solve's answer size, PEAK=1 its peak, ONEJOB=1 runs them all in one job (no rounds), SNAP=<dir>
//   writes a heap snapshot at the end (read it with a retainer walk: what holds the biggest arrays, and through what).
import { writeHeapSnapshot, serialize } from 'node:v8';
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { runSolve, type SolveRequest } from '../src/lib/solve.ts';
import { CASES } from './speed-bench-cases.mts';
import { kernelExports } from '../packages/optimizer/src/rustKernel.ts';
import { restartable, redoCost } from '../src/simple/restartStep.ts';

const gc = (globalThis as { gc?: () => void }).gc;
if (!gc) throw new Error('run with node --expose-gc');
const full = () => { for (let i = 0; i < 4; i++) gc(); };
const mb = (b: number) => (b / 2 ** 20).toFixed(1);
const wasm = () => { try { return kernelExports().memory.buffer.byteLength; } catch { return 0; } };
// Each read waits a macrotask first: a worker runs one solve per message, and V8 keeps every WeakRef target it handed out
// until the job ends (`weak_refs_keep_during_job`), so reading inside the job would count those as leaks.
const tick = () => new Promise<void>((r) => setImmediate(r));
const read = async () => { if (process.env.ONEJOB !== "1") await tick(); full(); const m = process.memoryUsage(); return { heap: m.heapUsed, ab: m.arrayBuffers, ext: m.external, rss: m.rss, wasm: wasm() }; };
const show = (tag: string, r: ReturnType<typeof read>) => console.log(`${tag.padEnd(34)} heap ${mb(r.heap).padStart(8)}  arrayBuffers ${mb(r.ab).padStart(8)}  wasm ${mb(r.wasm).padStart(8)}  rss ${mb(r.rss).padStart(8)} MB`);

const data = loadShippedPatch('data/patches/0.5.0'), prices = loadPrices('data/patches/0.5.0');
const eng = { data, prices };
const div = (prices.currency as Record<string, number>).divine!;
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };
const t = (b: string, id: string, tier: number) => ({ modId: `${b}/${id}`, tierDisplay: tier });
const CRAFTS: Record<string, () => { on: typeof eng; req: SolveRequest }[]> = {
  wand: () => {
    const b = 'Wands', pre = [t(b, 'WandMoreSpellDamage', 1)], suf = [t(b, 'IncreasedCastSpeed', 1)];
    const s1: SolveRequest = { kind: 'lab', from: { baseId: b, level: 82 }, targets: pre, effort, spare: { prefixes: 2, suffixes: 3 }, excluded: ['desecrate', 'desecrate_ancient', 'desecrate_gnawed'], baseCost: div };
    const held: SolveRequest = { kind: 'item', item: { baseId: b, level: 82, rarity: 'rare', prefixes: pre, suffixes: [] }, targets: [...pre, ...suf], effort, spare: { prefixes: 2, suffixes: 2 } };
    return [{ on: eng, req: s1 }, { on: eng, req: held }];
  },
  boots3: () => {
    const b = 'Boots_dex_int', pre = [t(b, 'MovementVelocity', 2), t(b, 'IncreasedLife', 2)], suf = [t(b, 'FireResistance', 2)];
    const s1: SolveRequest = { kind: 'lab', from: { baseId: b, level: 82 }, targets: pre, effort, spare: { prefixes: 1, suffixes: 3 }, excluded: ['desecrate', 'desecrate_ancient', 'desecrate_gnawed'], baseCost: div };
    const held: SolveRequest = { kind: 'item', item: { baseId: b, level: 82, rarity: 'rare', prefixes: pre, suffixes: [] }, targets: [...pre, ...suf], effort, spare: { prefixes: 1, suffixes: 2 } };
    const again = restartable(held, redoCost([], div));
    return [{ on: eng, req: s1 }, { on: eng, req: held }, ...(again ? [{ on: eng, req: again }] : [])];
  },
};
const rounds = Number(process.argv[2] ?? 3);
const only = process.argv.slice(3);
const jobs = () => [
  ...Object.entries(CRAFTS).filter(([k]) => !only.length || only.includes(k)).flatMap(([k, f]) => f().map((j, i) => ({ name: `${k}#${i}`, ...j }))),
  ...CASES.filter((c) => !only.length || only.includes(c.name)).map((c) => ({ name: c.name, on: { data, prices: c.prices(prices) }, req: c.req(div) })),
];
show('start', await read());
// ONEJOB=1: every solve in one job, as a worker runs one solve per message: what the WeakRefs keep stays (see `read`).
if (process.env.ONEJOB === '1') {
  for (const j of jobs()) { const t1 = performance.now(); runSolve(j.on, j.req, () => {}); console.log(j.name, ((performance.now() - t1) / 1000).toFixed(0), 's'); }
  show('all solved in one job, answers dropped', await read());
  if (process.env.SNAP) console.log('snapshot:', writeHeapSnapshot(`${process.env.SNAP}/onejob.heapsnapshot`));
  process.exit(0);
}
/** One solve: what it peaks at (PEAK=1), what its answer holds, and what stays once the answer is dropped (PER=1). */
async function one(j: ReturnType<typeof jobs>[number], last: boolean): Promise<void> {
  const before = await read();
  // PEAK=1: what is alive at the solve's busiest moment (a full collection once a second, from its progress reports).
  let peak = 0, next = performance.now() + 1000;
  const onProgress = process.env.PEAK !== '1' ? () => {} : () => {
    if (performance.now() < next) return;
    full(); const m = process.memoryUsage(); peak = Math.max(peak, m.heapUsed + m.arrayBuffers + wasm()); next = performance.now() + 1000;
  };
  const t1 = performance.now();
  const res = runSolve(j.on, j.req, onProgress);
  if (process.env.PEAK === '1') console.log(`  ${j.name.padEnd(22)} cost ${res.markov.expectedCost} peak live ${mb(peak)} MB (heap + arrayBuffers + wasm) over ${((performance.now() - t1) / 1000).toFixed(0)} s, from ${mb(before.heap + before.ab + before.wasm)}`);
  if (!last || process.env.PER !== '1') return;
  const held = await read();
  console.log(`  ${j.name.padEnd(22)} posted ${mb(serialize(res).byteLength)} MB; held +${mb(held.heap - before.heap)} heap +${mb(held.ab - before.ab)} ab`);
}
for (let r = 1; r <= rounds; r++) {
  const t0 = performance.now();
  for (const j of jobs()) await one(j, r === rounds);
  show(`round ${r} (${((performance.now() - t0) / 1000).toFixed(0)} s), answers dropped`, await read());
}
if (process.env.SNAP) console.log('snapshot (answers dropped):', writeHeapSnapshot(`${process.env.SNAP}/dropped.heapsnapshot`));
