// A fixed set of crafts, solved the way the simple page splits them, each solve timed by phase. It is the
// yardstick for solver speed-ups: a speed-up ships only if every cost below comes out the same to the last bit
// (the maintainer's rule: a speed-up never raises a craft's cost) and the time goes down.
//
//   npx tsx scripts/speed-bench.mts run <out.json> [quick|coverage|sceptre|all] [craft...]
//   npx tsx scripts/speed-bench.mts compare <before.json> <after.json>
//
// `run` solves each craft both ways round (prefixes first, suffixes first): step 1 from a white base without
// bones, step 2 from the held Rare, and step 2 able to start over at step 1's price plus a new base
// (restartStep.ts). It writes every solve's cost (and its exact bits), bound, states, seconds and the seconds
// spent in each progress phase, plus how many times a phase was entered (a lattice built twice shows as two
// `actions` entries). `compare` prints old against new and exits 1 if any cost, bound or step is missing or differs, or any plan
// or its spend on any currency (`plan`, speed-bench-plan.mts: no speed-up may change what a currency costs).
//
// RUST_SHADOW=1 checks the moves ported to Rust against the TypeScript as they are built (rustSpace.ts): slower, for
// the port's check, never for timing.
// KERNEL=ts|rust picks the linear solves (packages/optimizer/src/linearKernel.ts: the TypeScript or their Rust port),
// and the move building and the sweeps follow it unless RUST_MOVES=0|1 / RUST_SOLVE=0|1 say otherwise (rustSpace.ts
// `rustMovesOn`, rustSolve.ts `rustSolveOn`); the file records which ran. Each pair must compare identical.
//
// Prices: the shipped sheet, or PRICES=<dir holding a prices.json> to pin one so runs on different days compare
// (the price bot rewrites the shipped sheet daily). Not the frozen test sheet: it prices no Fracturing Orb or
// Omen of Whittling, so it skips the very solves that take the time. Each file records its sheet's hash. The
// requests follow the page's (SimpleApp's `startCard`) closely but not exactly: no runes, step 1 always
// without bones, a 1 div base.
//
// `quick` also runs the COVERAGE crafts (speed-bench-cases.mts, `coverage` alone): small crafts on test price
// sheets of their own, so that between them every move the solver has is played, and `compare` fails when one is
// not (the maintainer's rule, 2026-12-04: a speed-up is checked on crafts that use every currency). Timings move ~40% between single runs on a loaded machine: interleave old and
// new and take medians before calling anything faster.
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { cpus } from 'node:os';
import { createHash } from 'node:crypto';
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { runSolve, type SolveRequest, type SolveProgress } from '../src/lib/solve.ts';
import { restartable, redoCost } from '../src/simple/restartStep.ts';
import { planPrint, type PlanPrint } from './speed-bench-plan.mts';
import { CASES, MOVES, movesOf } from './speed-bench-cases.mts';
import { rustMovesOn, shadowChecks, shadowFailures } from '../packages/optimizer/src/rustSpace.ts';
import { rustSolveOn } from '../packages/optimizer/src/rustSolve.ts';
import { rustThreadCount, stopRustThreads } from '../packages/optimizer/src/rustThreads.ts';
import { startRustThreadsNode } from '../packages/optimizer/src/rustThreadsNode.ts';
import { kernel, kernelNamed, chooseKernel } from '../packages/optimizer/src/linearKernel.ts';

interface Craft { readonly base: string; readonly level: number; readonly tier: number; readonly pre: readonly string[]; readonly suf: readonly string[] }
/** `quick` finishes in minutes; the white Shrine Sceptre (six Tier 1 mods) takes an hour or more on one core. */
const CRAFTS: Record<string, Craft & { readonly suite: 'quick' | 'sceptre' }> = {
  // The 1.0 data (2026-12-12) has no `WeaponSpellDamage` on Wands: its spell damage prefix is `WandMoreSpellDamage`. With
  // the old id the Wand rows and the Wand coverage cases found no plan, and nine moves went unplayed.
  wand: { suite: 'quick', base: 'Wands', level: 82, tier: 1, pre: ['WandMoreSpellDamage'], suf: ['IncreasedCastSpeed'] },
  amulet: { suite: 'quick', base: 'Amulets', level: 82, tier: 2, pre: ['IncreasedLife'], suf: ['FireResistance'] },
  boots3: { suite: 'quick', base: 'Boots_dex_int', level: 82, tier: 2, pre: ['MovementVelocity', 'IncreasedLife'], suf: ['FireResistance'] },
  boots4: { suite: 'quick', base: 'Boots_dex_int', level: 82, tier: 2, pre: ['MovementVelocity', 'IncreasedLife'], suf: ['FireResistance', 'LightningResistance'] },
  sceptre: {
    suite: 'sceptre', base: 'Sceptres', level: 82, tier: 1,
    pre: ['IncreasedMana', 'LocalIncreasedSpiritPercent', 'LocalIncreasedSpiritAndMana'],
    suf: ['Intelligence', 'ManaRegeneration', 'PerfectEssence_SoulCore'],
  },
};
const NOBONES = ['desecrate', 'desecrate_ancient', 'desecrate_gnawed'];
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };

export interface BenchRow {
  readonly craft: string; readonly order: 'prefixes' | 'suffixes'; readonly step: 'step1' | 'step2held' | 'step2restart' | 'case';
  readonly cost: number; readonly costBits: string; readonly bound: string; readonly states: number | null;
  readonly seconds: number; readonly phases: Record<string, number>; readonly entries: Record<string, number>;
  /** The plan itself and its spend per move kind (speed-bench-plan.mts): absent in files written before 2026-12-04. */
  readonly plan?: PlanPrint;
}
export interface BenchFile {
  readonly sha: string; readonly at: string; readonly sheet: string; readonly cpu: string; readonly rows: BenchRow[];
  /** The linear solves that ran (KERNEL): absent in files written before 2026-12-15, which ran the TypeScript. */
  readonly kernel?: string;
  /** Who built the moves (`rustMovesOn`): absent in files written before 2026-12-15, which built them in TypeScript. */
  readonly moves?: string;
  /** Who ran the sweeps (`rustSolveOn`): absent in files written before 2026-12-15 (part 3), which ran them in TypeScript. */
  readonly sweeps?: string;
}

const bits = (x: number): string => { const b = Buffer.alloc(8); b.writeDoubleBE(x); return b.toString('hex'); };

function run(out: string, suite: string, only: readonly string[]): void {
  const k = kernelNamed(process.env.KERNEL);
  if (process.env.KERNEL !== undefined && k === undefined) throw new Error(`KERNEL must be ts or rust, not "${process.env.KERNEL}"`);
  if (k) chooseKernel(k);
  const dir = process.env.PRICES ?? 'data/patches/0.5.0';
  const sheet = `${dir}/prices.json sha1 ${createHash('sha1').update(readFileSync(`${dir}/prices.json`)).digest('hex').slice(0, 12)}`;
  const data = loadShippedPatch('data/patches/0.5.0'), prices = loadPrices(dir);
  const eng = { data, prices };
  const div = (eng.prices.currency as Record<string, number>).divine!;
  let sha = 'unknown';
  try { sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim() + (execSync('git status --porcelain', { encoding: 'utf8' }).trim() ? '+dirty' : ''); } catch { /* not a checkout */ }
  const file: BenchFile = { sha, at: new Date().toISOString(), sheet, cpu: `${cpus()[0]?.model ?? '?'} x${cpus().length}`, kernel: kernel().name, moves: rustMovesOn() && process.env.RUST_SHADOW !== '1' ? 'rust' : 'ts', sweeps: rustSolveOn() ? (rustThreadCount() > 1 ? `rust x${rustThreadCount()}` : 'rust') : 'ts', rows: [] };
  const caseNames = new Set(CASES.map((c) => c.name));
  const names = only.length ? only.filter((n) => !caseNames.has(n))
    : Object.keys(CRAFTS).filter((k) => suite === 'all' || CRAFTS[k]!.suite === suite);
  const cases = only.length ? CASES.filter((c) => only.includes(c.name))
    : suite === 'quick' || suite === 'coverage' || suite === 'all' ? CASES : [];
  const save = () => writeFileSync(out, JSON.stringify(file, null, 1));

  const timed = (craft: string, order: BenchRow['order'], step: BenchRow['step'], req: SolveRequest, on = eng) => {
    const phases: Record<string, number> = {}, entries: Record<string, number> = {};
    const start = performance.now();
    let phase = '', since = start;
    const onProgress = (p: SolveProgress | { phase: '' }) => {
      if (p.phase === phase) return;
      const now = performance.now();
      if (phase) phases[phase] = (phases[phase] ?? 0) + (now - since) / 1000;
      phase = p.phase; since = now;
      if (phase) entries[phase] = (entries[phase] ?? 0) + 1;
    };
    const full = runSolve(on, req, onProgress), r = full.markov;
    onProgress({ phase: '' });
    const row: BenchRow = {
      craft, order, step, cost: r.expectedCost, costBits: bits(r.expectedCost), bound: r.bound, states: r.routes?.keys.length ?? null,
      seconds: (performance.now() - start) / 1000,
      phases: Object.fromEntries(Object.entries(phases).map(([k, v]) => [k, +v.toFixed(2)])), entries,
      // Read after the clock stops: it is the check, not the solve.
      ...(r.routes ? { plan: planPrint(r.routes, r.routes.restartIdx) } : {}),
    };
    file.rows.push(row); save();
    console.log(`${craft} ${order} ${step}: ${r.expectedCost} ex ${r.bound} ${row.states ?? '?'} states ${row.seconds.toFixed(1)} s ${JSON.stringify(row.phases)} ${JSON.stringify(entries)}`);
    return full;
  };

  for (const name of names) {
    const c = CRAFTS[name];
    if (!c) throw new Error(`no craft "${name}": ${Object.keys(CRAFTS).join(', ')}`);
    const t = (id: string) => ({ modId: `${c.base}/${id}`, tierDisplay: c.tier });
    const pre = c.pre.map(t), suf = c.suf.map(t), all = [...pre, ...suf];
    const spare2 = { prefixes: 3 - pre.length, suffixes: 3 - suf.length };
    for (const order of ['prefixes', 'suffixes'] as const) {
      const first = order === 'prefixes' ? pre : suf;
      const spare1 = order === 'prefixes' ? { prefixes: 3 - pre.length, suffixes: 3 } : { prefixes: 3, suffixes: 3 - suf.length };
      const s1 = timed(name, order, 'step1', { kind: 'lab', from: { baseId: c.base, level: c.level }, targets: first, effort, spare: spare1, excluded: NOBONES, baseCost: div });
      const item = { baseId: c.base, level: c.level, rarity: 'rare' as const, prefixes: order === 'prefixes' ? pre : [], suffixes: order === 'suffixes' ? suf : [] };
      const held: SolveRequest = { kind: 'item', item, targets: all, effort, spare: spare2 };
      timed(name, order, 'step2held', held);
      const again = restartable(held, redoCost([s1], div));
      if (again) timed(name, order, 'step2restart', again);
    }
  }
  for (const c of cases) timed(c.name, 'prefixes', 'case', c.req(div), { data, prices: c.prices(prices) });
  if (shadowChecks.size) console.log(`checked against the Rust: ${[...shadowChecks].map(([f, n]) => `${f} ${n}`).join(', ')}`);
  if (shadowFailures.length) throw new Error(`${shadowFailures.length} moves differ from the Rust's (each logged above)`);
  console.log(`wrote ${out}`);
}

/** How many rows play each move variant (spend on it above 0). */
function movesPlayed(rows: readonly BenchRow[]): Map<string, number> {
  const n = new Map<string, number>();
  for (const r of rows) {
    const set = new Set<string>();
    for (const [k, v] of Object.entries(r.plan?.spend ?? {})) if (v > 0) for (const m of movesOf(k)) set.add(m);
    for (const m of set) n.set(m, (n.get(m) ?? 0) + 1);
  }
  return n;
}

function compare(beforePath: string, afterPath: string): number {
  const read = (p: string) => JSON.parse(readFileSync(p, 'utf8')) as BenchFile;
  const a = read(beforePath), b = read(afterPath);
  if (a.sheet.split(' sha1 ')[1] !== b.sheet.split(' sha1 ')[1]) console.log(`PRICE SHEETS DIFFER (${a.sheet} vs ${b.sheet}): costs will not match`);
  const key = (r: BenchRow) => `${r.craft} ${r.order} ${r.step}`;
  const after = new Map(b.rows.map((r) => [key(r), r]));
  let bad = 0, unchecked = 0, tb = 0, ta = 0;
  console.log(`before ${a.sha} (${a.at})  after ${b.sha} (${b.at})`);
  for (const r of a.rows) {
    const n = after.get(key(r));
    if (!n) { console.log(`MISSING  ${key(r)}`); bad++; continue; }
    // The plan too, not only its total: every move at every item, and the spend on each move kind (the
    // maintainer's rule, 2026-12-03). A file from before plans were printed is checked on the total alone.
    const planned = r.plan !== undefined && n.plan !== undefined;
    if (!planned) unchecked++;
    const kinds = planned ? [...new Set([...Object.keys(r.plan!.spendBits), ...Object.keys(n.plan!.spendBits)])] : [];
    const moved = kinds.filter((k) => r.plan!.spendBits[k] !== n.plan!.spendBits[k]);
    const samePlan = !planned || (r.plan!.planHash === n.plan!.planHash && moved.length === 0);
    const same = n.costBits === r.costBits && n.bound === r.bound && samePlan;
    if (!same) bad++;
    tb += r.seconds; ta += n.seconds;
    console.log(`${same ? 'same    ' : 'DIFFERS '} ${key(r).padEnd(32)} ${r.seconds.toFixed(1).padStart(8)} s -> ${n.seconds.toFixed(1).padStart(8)} s`
      + `${same ? '' : `   cost ${r.cost} ${r.bound} -> ${n.cost} ${n.bound}`}`
      + `${planned && r.plan!.planHash !== n.plan!.planHash ? '   PLAN DIFFERS' : ''}`
      + `${moved.map((k) => `   spend ${k} ${r.plan!.spend[k] ?? 0} -> ${n.plan!.spend[k] ?? 0}`).join('')}${r.states !== n.states ? `   states ${r.states} -> ${n.states}` : ''}`);
  }
  // Which moves the checked plans actually play: a speed-up is proved on a move only where some row plays it and
  // came out the same (the maintainer's rule, 2026-12-04). A move no row plays fails the compare.
  const played = movesPlayed(a.rows.filter((r) => after.has(key(r))));
  const missing: string[] = MOVES.filter((m) => !played.has(m));
  console.log(`moves played (rows each): ${MOVES.map((m) => `${m} ${played.get(m) ?? 0}`).join(', ')}`);
  if (missing.length) console.log(`NOT COVERED (no checked row plays them): ${missing.join(', ')}`);
  // A move the list does not know (a new one in the solver) belongs in MOVES and a coverage craft.
  const unlisted = [...played.keys()].filter((m) => !(MOVES as readonly string[]).includes(m));
  if (unlisted.length) { console.log(`MOVES NOT IN THE LIST (add them to speed-bench-cases.mts): ${unlisted.join(', ')}`); missing.push(...unlisted); }
  console.log(`total ${tb.toFixed(1)} s -> ${ta.toFixed(1)} s; ${bad ? `${bad} row(s) differ or are missing` : 'every cost identical to the last bit'}`
    + `${bad ? '' : unchecked ? `; ${unchecked} row(s) without a printed plan, checked on the total only` : ', and every plan and its spend per currency'}`
    + `${missing.length ? `; ${missing.length} move(s) not covered` : `; all ${MOVES.length} moves covered`}`);
  return bad || missing.length ? 1 : 0;
}

const [cmd, x, y, ...rest] = process.argv.slice(2);
if (cmd === 'run' && x) {
  // RUST_THREADS=n: the Rust passes on n threads (n - 1 helpers), started before any solve.
  const threads = Number(process.env.RUST_THREADS ?? 1);
  if (threads > 1 && !(await startRustThreadsNode(threads - 1))) throw new Error('the threaded Rust solve could not start');
  run(x, y ?? 'quick', rest);
  stopRustThreads();
}
else if (cmd === 'compare' && x && y) process.exit(compare(x, y));
else { console.error('usage: speed-bench.mts run <out.json> [quick|coverage|sceptre|all] [craft...|case...] | compare <before.json> <after.json>'); process.exit(2); }
