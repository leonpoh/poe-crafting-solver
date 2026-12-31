// The simple page's orders on one craft, each step timed: one side first, then the other (step 2 from a held
// Rare, or rebuyable at step 1's price), and all at once. SHEET=frozen reads the frozen price sheet.
//
//   npx tsx scripts/wand-orders.mts [wand|boots]   (ONLY=whole: the whole craft alone)
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { loadFrozenPrices } from '../packages/optimizer/src/frozenPrices.ts';
import { runSolve, type SolveRequest } from '../src/lib/solve.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = process.env.SHEET === 'frozen' ? loadFrozenPrices() : loadPrices('data/patches/0.5.0');
const eng = { data, prices };
const div = (prices.currency as Record<string, number>).divine!;
const crafts = {
  wand: { base: 'Wands', level: 82, caps: { prefixes: 3, suffixes: 3 }, pre: ['WeaponSpellDamage'], suf: ['IncreasedCastSpeed'], tier: 1 },
  boots3: { base: 'Boots_dex_int', level: 82, caps: { prefixes: 3, suffixes: 3 }, pre: ['MovementVelocity', 'IncreasedLife'], suf: ['FireResistance'], tier: Number(process.env.TIER ?? 1) },
  amulet: { base: 'Amulets', level: 82, caps: { prefixes: 3, suffixes: 3 }, pre: ['IncreasedLife'], suf: ['FireResistance'], tier: Number(process.env.TIER ?? 1) },
  boots: { base: 'Boots_dex_int', level: 82, caps: { prefixes: 3, suffixes: 3 }, pre: ['MovementVelocity', 'IncreasedLife'], suf: ['FireResistance', 'LightningResistance'], tier: Number(process.env.TIER ?? 1) },
} as const;
const c = crafts[(process.argv[2] ?? 'wand') as keyof typeof crafts];
const t = (id: string) => ({ modId: `${c.base}/${id}`, tierDisplay: c.tier });
const pre = c.pre.map(t), suf = c.suf.map(t);
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };
const NOBONES = ['desecrate', 'desecrate_ancient', 'desecrate_gnawed'];
const timed = (label: string, req: SolveRequest) => {
  const at = performance.now();
  const r = runSolve(eng, req).markov;
  console.log(`${label}: ${r.expectedCost.toFixed(1)} ex (${(r.expectedCost / div).toFixed(1)} div) ${r.bound} ${r.routes?.keys.length ?? '?'} states ${((performance.now() - at) / 1000).toFixed(1)} s`);
  return r;
};
const all = [...pre, ...suf];
const spare2 = { prefixes: c.caps.prefixes - pre.length, suffixes: c.caps.suffixes - suf.length };
for (const first of process.env.ONLY === 'whole' ? [] : ['prefixes', 'suffixes'] as const) {
  const firstT = first === 'prefixes' ? pre : suf;
  const spare1 = first === 'prefixes' ? { prefixes: c.caps.prefixes - pre.length, suffixes: c.caps.suffixes } : { prefixes: c.caps.prefixes, suffixes: c.caps.suffixes - suf.length };
  const s1 = timed(`${first} step 1`, { kind: 'lab', from: { baseId: c.base, level: c.level }, targets: firstT, effort, spare: spare1, excluded: NOBONES, baseCost: div });
  const item = { baseId: c.base, level: c.level, rarity: 'rare' as const, prefixes: first === 'prefixes' ? pre : [], suffixes: first === 'suffixes' ? suf : [] };
  const s2 = timed(`${first} step 2 held`, { kind: 'item', item, targets: all, effort, spare: spare2 });
  const s2r = timed(`${first} step 2 rebuyable`, { kind: 'lab', from: { item }, targets: all, effort, spare: spare2, rebuyable: true, baseCost: s1.expectedCost + div });
  console.log(`  ${first} total: held ${((s1.expectedCost + s2.expectedCost) / div).toFixed(1)} div, rebuyable ${((s1.expectedCost + s2r.expectedCost) / div).toFixed(1)} div`);
}
timed('whole', { kind: 'lab', from: { baseId: c.base, level: c.level }, targets: all, effort, spare: spare2, baseCost: div });
