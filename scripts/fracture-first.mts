// Fracture first (src/simple/fractureFirst.ts) on a big craft: step 0 for each candidate mod, then steps 1
// and 2 from the held Rare with that mod fractured.
//
//   npx tsx scripts/fracture-first.mts quarterstaff|bow [candidate filter]
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { runSolve, type SolveRequest } from '../src/lib/solve.ts';
import { stepZeroCost, stepZeroPrices } from '../src/simple/fractureFirst.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadPrices(process.env.PRICES_DIR ?? 'data/patches/0.5.0');
const eng = { data, prices };
const which = process.argv[2] ?? 'quarterstaff';
const filter = process.argv[3];
const crafts = {
  quarterstaff: { base: 'Quarterstaves', level: 81, baseCost: 494.6, runes: ['serles-triumph'], caps: { prefixes: 3, suffixes: 4 },
    pre: ['LocalFireDamage', 'LocalColdDamage', 'LocalLightningDamage'],
    suf: ['LocalBaseCriticalStrikeChance', 'LocalCriticalStrikeMultiplier', 'GlobalIncreaseMeleeSkillGemLevelWeapon', 'LocalIncreasedAttackSpeed'] },
} as const;
const c = crafts[which as keyof typeof crafts];
const t = (id: string) => ({ modId: `${c.base}/${id}`, tierDisplay: 1 });
const pre = c.pre.map(t), suf = c.suf.map(t);
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };
const p0 = stepZeroPrices(prices.currency as Record<string, number>)!;
const div = (prices.currency as Record<string, number>).divine!;
const NOBONES = { excluded: ['desecrate', 'desecrate_ancient', 'desecrate_gnawed'] };
/** SAVEBONE=1: no bones in steps 0 and 1. BONE1=1 (with it): step 1 may desecrate, step 2 may not. */
const bone0 = process.env.SAVEBONE ? NOBONES : {};
const bone1 = process.env.SAVEBONE && !process.env.BONE1 ? NOBONES : {};
const bone2 = process.env.BONE1 ? NOBONES : {};
const fmt = (x: number) => `${(x / div).toFixed(1)} div`;
for (const x of [...pre, ...suf]) {
  if (filter && !x.modId.includes(filter)) continue;
  const side = pre.includes(x) ? 'prefixes' : 'suffixes';
  const other = side === 'prefixes' ? 'suffixes' : 'prefixes';
  let at = Date.now();
  const r0 = runSolve(eng, { kind: 'lab', from: { baseId: c.base, level: c.level }, targets: [x], runes: [...c.runes], baseCost: c.baseCost,
    effort: { ...effort, fractureOrb: false }, ...bone0 });
  const z = stepZeroCost(r0.markov, c.baseCost, p0);
  console.log(`\n${x.modId} (${side}) step 0: ${z ? fmt(z.cost) : 'none'}  roll ${fmt(r0.markov.expectedCost)} success ${z?.success.toFixed(3)} fill ${JSON.stringify(z?.fill)}  ${(Date.now() - at) / 1000}s`);
  if (!z || process.env.STEP0ONLY) continue;
  const fr = { ...x, fractured: true };
  const item = { baseId: c.base, level: c.level, rarity: 'rare' as const, prefixes: side === 'prefixes' ? [fr] : [], suffixes: side === 'suffixes' ? [fr] : [], runes: [...c.runes] };
  const firstT = other === 'prefixes' ? pre : suf;
  const spare1 = { [other]: 0, [side]: c.caps[side] - 1 } as { prefixes: number; suffixes: number };
  const req1: SolveRequest = { kind: 'lab', from: { item }, targets: [...firstT, x], runes: [...c.runes], effort, spare: spare1, rebuyable: true, baseCost: z.cost, ...bone1 };
  at = Date.now();
  const r1 = runSolve(eng, req1);
  console.log(`  step 1 (${other}): ${fmt(r1.markov.expectedCost)} bound ${r1.markov.bound} ${(Date.now() - at) / 1000}s`);
  const item2 = { ...item, [other]: firstT, [side]: [fr] };
  const req2: SolveRequest = { kind: 'item', item: item2, targets: [...pre, ...suf], runes: [...c.runes], effort, spare: { prefixes: 0, suffixes: 0 }, ...bone2 };
  at = Date.now();
  if (process.env.STEP1ONLY) continue;
  const r2 = runSolve(eng, req2);
  console.log(`  step 2 (${side}): ${fmt(r2.markov.expectedCost)} bound ${r2.markov.bound} ${(Date.now() - at) / 1000}s`);
  console.log(`  TOTAL ${fmt(z.cost + r1.markov.expectedCost + r2.markov.expectedCost)}`);
}
