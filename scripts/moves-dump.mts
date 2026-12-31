// Writes every state's moves, as markovMovesTap.ts spells them, for the speed bench's crafts (or some of them): the
// yardstick for the Rust port of move building, which must write the same text for every state.
//
//   npx tsx scripts/moves-dump.mts <out-dir> [craft...]      PRICES=<dir> as speed-bench.mts
//   RUST_SHADOW=1: also work out every move the Rust port has (rustSpace.ts) both ways; any difference fails the run.
//   NO_DUMP=1: write no files (with RUST_SHADOW=1, only the check).
//
// One file per lattice build of each solve (craft, order, step, build), states in the order first built; a state
// built twice in one build must come out the same both times, or the script fails. Prints each file's state count and hash.

import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { describeMoves, tapMoves } from '../packages/optimizer/src/markovMovesTap.ts';
import { setRustShadow, shadowChecks, shadowFailures } from '../packages/optimizer/src/rustSpace.ts';
import { runSolve, type SolveRequest } from '../src/lib/solve.ts';
import { restartable, redoCost } from '../src/simple/restartStep.ts';

interface Craft { readonly base: string; readonly level: number; readonly tier: number; readonly pre: readonly string[]; readonly suf: readonly string[] }
// The speed bench's quick crafts (scripts/speed-bench.mts).
const CRAFTS: Record<string, Craft> = {
  wand: { base: 'Wands', level: 82, tier: 1, pre: ['WandMoreSpellDamage'], suf: ['IncreasedCastSpeed'] },
  amulet: { base: 'Amulets', level: 82, tier: 2, pre: ['IncreasedLife'], suf: ['FireResistance'] },
  boots3: { base: 'Boots_dex_int', level: 82, tier: 2, pre: ['MovementVelocity', 'IncreasedLife'], suf: ['FireResistance'] },
  boots4: { base: 'Boots_dex_int', level: 82, tier: 2, pre: ['MovementVelocity', 'IncreasedLife'], suf: ['FireResistance', 'LightningResistance'] },
};
const NOBONES = ['desecrate', 'desecrate_ancient', 'desecrate_gnawed'];
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };

const [out, ...only] = process.argv.slice(2);
if (!out) { console.error('usage: moves-dump.mts <out-dir> [craft...]'); process.exit(2); }
mkdirSync(out, { recursive: true });
const dir = process.env.PRICES ?? 'data/patches/0.5.0';
const data = loadShippedPatch('data/patches/0.5.0'), prices = loadPrices(dir);
const eng = { data, prices };
const div = prices.currency.divine!;
let failed = false;
if (process.env.RUST_SHADOW === '1') setRustShadow(true);

const dump = (name: string, req: SolveRequest): unknown => {
  // NO_DUMP=1 (with RUST_SHADOW=1): only the shadow's check, no files.
  if (process.env.NO_DUMP === '1') return runSolve(eng, req);
  // One lattice build after another, each written as it goes (a big build's text is past a string's limit): a state
  // the first time it is built, and the hash of its text, so a second build of it in the same build is checked.
  let build: { fd: number; seen: Map<string, string>; hash: ReturnType<typeof createHash>; i: number } | undefined;
  let count = 0;
  const close = (): void => {
    if (!build) return;
    closeSync(build.fd);
    console.log(`${name} build ${build.i}: ${build.seen.size} states, sha256 ${build.hash.digest('hex').slice(0, 16)}`);
  };
  tapMoves({
    build: () => {
      close();
      build = { fd: openSync(join(out, `${name}-b${count}.txt`), 'w'), seen: new Map(), hash: createHash('sha256'), i: count++ };
    },
    state: (key, defs) => {
      const b = build!;
      const text = describeMoves(key, defs) + '\n';
      const h = createHash('sha1').update(text).digest('hex');
      const was = b.seen.get(key);
      if (was === undefined) { b.seen.set(key, h); writeSync(b.fd, text); b.hash.update(text); }
      else if (was !== h) { console.error(`${name}: state ${key} built twice in one build, differently`); failed = true; }
    },
  });
  try {
    return runSolve(eng, req);
  } finally {
    close();
    tapMoves(undefined);
  }
};

for (const name of only.length ? only : Object.keys(CRAFTS)) {
  const c = CRAFTS[name];
  if (!c) throw new Error(`no craft "${name}": ${Object.keys(CRAFTS).join(', ')}`);
  const t = (id: string) => ({ modId: `${c.base}/${id}`, tierDisplay: c.tier });
  const pre = c.pre.map(t), suf = c.suf.map(t), all = [...pre, ...suf];
  for (const order of ['prefixes', 'suffixes'] as const) {
    const first = order === 'prefixes' ? pre : suf;
    const spare1 = order === 'prefixes' ? { prefixes: 3 - pre.length, suffixes: 3 } : { prefixes: 3, suffixes: 3 - suf.length };
    const s1 = dump(`${name}-${order}-step1`, { kind: 'lab', from: { baseId: c.base, level: c.level }, targets: first, effort, spare: spare1, excluded: NOBONES, baseCost: div });
    const item = { baseId: c.base, level: c.level, rarity: 'rare' as const, prefixes: order === 'prefixes' ? pre : [], suffixes: order === 'suffixes' ? suf : [] };
    const held: SolveRequest = { kind: 'item', item, targets: all, effort, spare: { prefixes: 3 - pre.length, suffixes: 3 - suf.length } };
    dump(`${name}-${order}-step2held`, held);
    const again = restartable(held, redoCost([s1 as never], div));
    if (again) dump(`${name}-${order}-step2restart`, again);
  }
}
if (shadowChecks.size) console.log(`checked against the Rust: ${[...shadowChecks].map(([f, c]) => `${f} ${c}`).join(', ')}`);
if (shadowFailures.length) { console.error(`${shadowFailures.length} moves differ from the Rust's (each logged above)`); failed = true; }
process.exit(failed ? 1 : 0);
