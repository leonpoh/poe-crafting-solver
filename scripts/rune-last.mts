// Serle's Triumph socketed last (src/simple/runeLast.ts) on the white 7-mod Bolting Quarterstaff a player's recipe
// beat (2026-12-05): each step as the page asks it, and the rune in from the start for comparison.
//
//   npx tsx scripts/rune-last.mts [cd|cc|as|melee] [step1|step2|step3|old]   (default: cd, every step)
//   Each big step takes ~30 minutes on one core.
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { runSolve, type SolveRequest } from '../src/lib/solve.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadPrices('data/patches/0.5.0');
const eng = { data, prices };
const div = (prices.currency as Record<string, number>).divine!;
const B = 'Quarterstaves', LV = 81, R = ['serles-triumph'];
const t = (id: string, extra: object = {}) => ({ modId: `${B}/${id}`, tierDisplay: 1, ...extra });
const SUF = { cc: 'LocalBaseCriticalStrikeChance', cd: 'LocalCriticalStrikeMultiplier', melee: 'GlobalIncreaseMeleeSkillGemLevelWeapon', as: 'LocalIncreasedAttackSpeed' } as const;
const preG = ['IncreasedWeaponElementalDamagePercent', 'LocalFireDamage', 'LocalColdDamage', 'LocalLightningDamage'].map((id) => t(id, { slot: 1, need: 3 }));
const pre3 = [t('LocalFireDamage'), t('LocalColdDamage'), t('LocalLightningDamage')];
const effort = { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' as const, fractureOrb: true };
const BONES = ['desecrate', 'desecrate_ancient', 'desecrate_gnawed', 'desecrate_altered'];
const last = (process.argv[2] ?? 'cd') as keyof typeof SUF;
const only = process.argv[3];
const others = Object.entries(SUF).filter(([k]) => k !== last).map(([, id]) => t(id));
const all = [...preG, ...Object.values(SUF).map((id) => t(id))];
const rare = (prefixes: object[], suffixes: object[], runes: string[] = []) => ({ baseId: B, level: LV, rarity: 'rare' as const, prefixes, suffixes, ...(runes.length ? { runes } : {}) });
const timed = (label: string, req: SolveRequest) => {
  const at = performance.now();
  const r = runSolve(eng, { playOut: true, ...req } as SolveRequest).markov;
  console.log(`${label}: ${(r.expectedCost / div).toFixed(1)} div ${r.bound} ${r.routes?.keys.length ?? '?'} states ${((performance.now() - at) / 1000).toFixed(1)} s`);
};
const steps: Record<string, SolveRequest> = {
  step1: { kind: 'lab', from: { baseId: B, level: LV }, targets: preG, effort, excluded: BONES, spare: { prefixes: 0, suffixes: 3 }, baseCost: div },
  step2: { kind: 'item', item: rare(pre3, []), targets: all.filter((x) => x.modId !== `${B}/${SUF[last]}`), effort, boneFreeEnd: true, spare: { prefixes: 0, suffixes: 0 } },
  step3: { kind: 'item', item: rare(pre3, others, R), targets: all, runes: R, effort, spare: { prefixes: 0, suffixes: 0 } },
  old: { kind: 'lab', from: { baseId: B, level: LV }, targets: Object.values(SUF).map((id) => t(id)), runes: R, effort, excluded: BONES, spare: { prefixes: 3, suffixes: 0 }, baseCost: div },
};
console.log(`1 div = ${div} ex; left for last: ${last}`);
for (const [k, req] of Object.entries(steps)) if (!only || only === k) timed(k === 'old' ? 'rune in from the start, suffixes first step 1' : k, req);
