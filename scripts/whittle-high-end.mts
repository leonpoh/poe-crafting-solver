// The Omen of Whittling on high-end crafts: a held Rare with every wanted mod but one on at its top tier,
// and one low-level junk mod in the last slot — the slam-whittle-slam case the omen is bought for. "Old" is
// the same solve with the omen off the sheet; "new" the shipped sheet. Fracturing Orb off in both.
//
//   [REPLAY=1] [NOBONES=1] [PHASES=1 [MEM=1]] npx tsx scripts/whittle-high-end.mts [maxSeconds] [name filter]
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { resolveMod } from '../packages/engine/src/pool.ts';
import type { ItemState, Mod } from '../packages/engine/src/types.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import { markovBoneFreeFirst } from '../packages/optimizer/src/markovBoneFree.ts';
import type { TierTarget } from '../packages/optimizer/src/optimize.ts';
import { toTierTargets } from '../src/lib/engineMap.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadPrices('data/patches/0.5.0');
const maxMillis = Number(process.argv[2] ?? 600) * 1000;
/** REPLAY=1: play the plan with the omen 20,000 times in the real game's rules, against its V. */
const replay = process.env.REPLAY === '1';
/** NOBONES=1: the sheet without bones, so no mod on the item is ever a bone's. */
if (process.env.NOBONES === '1') {
  for (const k of Object.keys(prices.currency)) if (k.startsWith('desecrate')) delete (prices.currency as Record<string, number>)[k];
  delete (prices as { bones?: unknown }).bones;
}
const omens = Object.fromEntries(Object.entries(prices.omens).filter(([k]) => k !== 'OmenofWhittling'));
const without = { ...prices, omens };

/** Tier 1 that item level 82 rolls, as the app converts it. */
const t1 = (m: Mod): TierTarget => {
  for (let k = 1; ; k++) {
    const t = toTierTargets(data, [{ modId: m.id, tierDisplay: k }])[0]!;
    if ((m.tiers[t.minTierIndex ?? 0]?.ilvl ?? 0) <= 82 || k > m.tiers.length) return t;
  }
};
const placedAt = (m: Mod, t: TierTarget) => ({ modId: m.id, tierName: m.tiers[t.minTierIndex ?? 0]!.name });

interface Craft { name: string; base: string; on: string[]; want: string[]; junk: string }
const crafts: Craft[] = [
  { name: 'Boots: 3 of 4 T1 on, junk prefix, wants life', base: 'Boots_dex_int',
    on: ['MovementVelocity', 'FireResistance', 'LightningResistance'],
    want: ['IncreasedLife'], junk: 'IncreasedMana' },
  { name: 'Wand: 4 of 5 T1 on, junk suffix, wants spell crit', base: 'Wands',
    on: ['WeaponSpellDamage', 'FireDamageWeaponPrefix', 'GlobalIncreaseSpellSkillGemLevelWeapon', 'IncreasedCastSpeed'],
    want: ['SpellCriticalStrikeChance'], junk: 'Intelligence' },
  { name: 'Wand: 5 of 6 T1 on, junk suffix, wants spell crit', base: 'Wands',
    on: ['WeaponSpellDamage', 'FireDamageWeaponPrefix', 'WeaponSpellDamageAndMana', 'GlobalIncreaseSpellSkillGemLevelWeapon', 'IncreasedCastSpeed'],
    want: ['SpellCriticalStrikeChance'], junk: 'Intelligence' },
];

const fmt = (x: number): string => (Number.isFinite(x) ? x.toPrecision(8) : '—');
console.log('| Craft | Without Whittling | With | Change | First move | s (without → with) |');
console.log('|---|---|---|---|---|---|');
for (const c of process.argv[3] ? crafts.filter((x) => x.name.includes(process.argv[3]!)) : crafts) {
  const b = data.bases.get(c.base)!;
  const mod = (id: string): Mod => resolveMod(data, `${c.base}/${id}`);
  const junk = mod(c.junk);
  const on = c.on.map(mod);
  const tt = [...on, ...c.want.map(mod)].map(t1);
  const start: ItemState = {
    base: b, level: 82, rarity: 'rare',
    prefixes: [...on.filter((m) => m.type === 'prefix').map((m) => placedAt(m, tt[on.indexOf(m)]!)), ...(junk.type === 'prefix' ? [{ modId: junk.id, tierName: junk.tiers[0]!.name }] : [])],
    suffixes: [...on.filter((m) => m.type === 'suffix').map((m) => placedAt(m, tt[on.indexOf(m)]!)), ...(junk.type === 'suffix' ? [{ modId: junk.id, tierName: junk.tiers[0]!.name }] : [])],
  };
  const run = (p: typeof prices) => {
    const t = Date.now();
    console.error(`${c.name}: solving ${p === prices ? 'with' : 'without'} Whittling…`);
    let phase = '';
    // PHASES=1 prints when each phase of the solve starts, to tell building moves from solving them; MEM=1
    // adds the heap there (run with NODE_OPTIONS=--expose-gc for a collected one).
    const onProgress = process.env.PHASES ? (x: { phase: string }) => {
      if (x.phase !== phase) { phase = x.phase; console.error(`  ${x.phase} at ${((Date.now() - t) / 1000).toFixed(1)} s`, process.env.MEM ? (globalThis.gc?.(), `heap ${(process.memoryUsage().heapUsed / 1e6).toFixed(0)} MB, buffers ${(process.memoryUsage().arrayBuffers / 1e6).toFixed(0)} MB`) : ''); }
    } : undefined;
    const r = markovBoneFreeFirst(data, p, start, tt, { solver: 'policy', maxIters: 10_000_000, maxMillis, ...(onProgress ? { onProgress } : {}), ...(replay && p === prices ? { replay: { runs: 20_000, seed: 3 } } : {}) });
    return { r, s: (Date.now() - t) / 1000 };
  };
  const o = run(without);
  const n = run(prices);
  const first = n.r.nodes.find((x) => x.isStart)?.action;
  const rel = (n.r.expectedCost - o.r.expectedCost) / o.r.expectedCost;
  if (replay) console.error(`${c.name}: replay`, n.r.replay?.ok ? `${n.r.replay.meanCost.toFixed(0)} ± ${n.r.replay.stdErr.toFixed(0)} vs V ${n.r.expectedCost.toFixed(0)}` : n.r.replay);
  console.log(`| ${c.name} | ${fmt(o.r.expectedCost)} ${o.r.bound} | ${fmt(n.r.expectedCost)} ${n.r.bound} | ${(rel * 100).toFixed(2)}% | ${JSON.stringify(first)} | ${o.s.toFixed(1)} → ${n.s.toFixed(1)} |`);
}
