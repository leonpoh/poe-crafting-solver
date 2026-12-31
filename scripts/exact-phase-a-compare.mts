// Old against new for the exact phase A (markovExactPhaseA.ts): the same crafts solved with phase A's
// value-iteration sweeps (`exactPhaseA: false`) and with the exact policy iteration, side by side —
// expected cost, bound, the first move each plan makes, and the time.
//
//   npx tsx scripts/exact-phase-a-compare.mts [maxSeconds] [name filter]
//   DROP=<price keys> npx tsx scripts/exact-phase-a-compare.mts …   (a new move against the solve without it)
//
// Crafts are picked by rule from the shipped data (the most common mods of each side, at their second
// tier), so a data refresh cannot quietly swap what is measured. Shipped prices. Stdout only: a markdown
// table for docs/validation.md.
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { whiteItem } from '../packages/engine/src/item.ts';
import { resolveMod } from '../packages/engine/src/pool.ts';
import { desecrationOmenForMod } from '../packages/engine/src/probability.ts';
import type { ItemState, Mod, PlacedMod } from '../packages/engine/src/types.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import type { Prices } from '../packages/optimizer/src/cost.ts';
import type { MarkovOptions } from '../packages/optimizer/src/markovFromItem.ts';
import { markovBoneFreeFirst } from '../packages/optimizer/src/markovBoneFree.ts';
import type { TierTarget } from '../packages/optimizer/src/optimize.ts';
import { toTierTargets } from '../src/lib/engineMap.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadPrices('data/patches/0.5.0');
const maxMillis = Number(process.argv[2] ?? 300) * 1000;

const weightOf = (m: Mod): number => m.tiers.reduce((s, t) => s + t.weight, 0);
/** The `n` most common mods of a pool that roll at item level 82, with no family shared. */
function common(ids: readonly string[], n: number, skip: ReadonlySet<string> = new Set()): Mod[] {
  const fams = new Set<string>();
  const out: Mod[] = [];
  for (const m of ids.map((id) => resolveMod(data, id)).filter((m) => m.tiers.length >= 1)
    .sort((a, b) => weightOf(b) - weightOf(a))) {
    if (out.length >= n) break;
    const f = m.family ?? m.id;
    if (fams.has(f) || skip.has(f)) continue;
    fams.add(f);
    out.push(m);
  }
  return out;
}
/** Tier N as the game counts it (1 = best) — the app's own conversion — or the best one item level 82 rolls. */
const tier = (n: number) => (m: Mod): TierTarget => {
  for (let k = n; ; k++) {
    const t = toTierTargets(data, [{ modId: m.id, tierDisplay: k }])[0]!;
    if ((m.tiers[t.minTierIndex ?? 0]?.ilvl ?? 0) <= 82 || k > m.tiers.length) return t;
  }
};
const t1 = tier(1);
const t2 = tier(2);
const any = (m: Mod): TierTarget => ({ modId: m.id });
const placed = (m: Mod): PlacedMod => ({ modId: m.id, tierName: m.tiers[0]!.name });

interface Craft { name: string; start: ItemState; targets: TierTarget[]; white: boolean }
const crafts: Craft[] = [];
const white = (id: string, p: number, s: number, name: string, tierOf = t2): void => {
  const b = data.bases.get(id)!;
  crafts.push({ name, white: true, start: whiteItem(b, 82),
    targets: [...common(b.pools.normal.prefixes, p), ...common(b.pools.normal.suffixes, s)]
      .map((m) => tierOf(m)) });
};
white('Boots_dex_int', 1, 2, 'Boots (ES/Evasion), 1 prefix + 2 suffixes, T2');
white('Wands', 2, 1, 'Wand, 2 prefixes + 1 suffix, T2');
white('Wands', 2, 2, 'Wand, 2 prefixes + 2 suffixes, T2');
white('Rings', 1, 2, 'Ring, 1 prefix + 2 suffixes, T2');
white('Amulets', 2, 1, 'Amulet, 2 prefixes + 1 suffix, T2');
white('Belts', 1, 2, 'Belt, 1 prefix + 2 suffixes, T2');
white('Gloves_str', 2, 1, 'Gloves (Armour), 2 prefixes + 1 suffix, T2');
white('Helmets_int', 1, 2, 'Helmet (ES), 1 prefix + 2 suffixes, T2');
white('Body_Armours_str_dex', 2, 2, 'Body Armour (Armour/Evasion), 2 + 2, T2');
white('Bows', 2, 1, 'Bow, 2 prefixes + 1 suffix, T2');
white('Quivers', 1, 2, 'Quiver, 1 prefix + 2 suffixes, T2');
white('Sceptres', 1, 2, 'Sceptre, 1 prefix + 2 suffixes, T2');
white('Jewels_ruby', 1, 1, 'Ruby jewel, 1 prefix + 1 suffix');
white('Tablets_ritual', 2, 2, 'Ritual tablet, 2 prefixes + 2 suffixes');
// The slow kind: top tiers, where phase A's sweeps ran to millions.
white('Boots_dex_int', 1, 2, 'Boots (ES/Evasion), 1 prefix + 2 suffixes, T1', t1);
white('Wands', 3, 0, 'Wand, 3 prefixes, T1', t1);
white('Wands', 2, 1, 'Wand, 2 prefixes + 1 suffix, T1', t1);
white('Rings', 1, 2, 'Ring, 1 prefix + 2 suffixes, T1', t1);
white('Amulets', 2, 1, 'Amulet, 2 prefixes + 1 suffix, T1', t1);
white('Body_Armours_str_dex', 2, 1, 'Body Armour (Armour/Evasion), 2 + 1, T1', t1);
white('Wands', 2, 2, 'Wand, 2 prefixes + 2 suffixes, T1', t1);
// Crafts measured slow on the old path (2026-11-17), named outright.
const named = (id: string, mods: readonly string[], tierN: number, name: string): void => {
  const b = data.bases.get(id)!;
  crafts.push({ name, white: true, start: whiteItem(b, 82), targets: mods.map((m) => tier(tierN)(resolveMod(data, `${id}/${m}`))) });
};
named('Boots_dex_int', ['MovementVelocity', 'FireResistance', 'LightningResistance'], 1, 'Boots: Movement Speed, Fire and Lightning Res, T1');
named('Wands', ['WeaponSpellDamage', 'FireDamageWeaponPrefix', 'WeaponSpellDamageAndMana'], 1, 'Wand: spell damage, fire damage, spell damage + mana, T1');
named('Wands', ['WeaponSpellDamage', 'GlobalIncreaseSpellSkillGemLevelWeapon', 'IncreasedCastSpeed', 'SpellCriticalStrikeChance'], 2, 'Wand: spell damage, +spell levels, cast speed, spell crit, T2');
named('Wands', ['WeaponSpellDamage', 'FireDamageWeaponPrefix', 'GlobalIncreaseSpellSkillGemLevelWeapon', 'IncreasedCastSpeed', 'SpellCriticalStrikeChance'], 2, 'Wand: those four + fire damage, T2');
// An essence-only mod as a target.
for (const id of ['Boots_dex_int', 'Wands']) {
  const b = data.bases.get(id)!;
  const ess = [...b.pools.essence.prefixes, ...b.pools.essence.suffixes].map((x) => resolveMod(data, x)).find((m) => m.source === 'essence');
  if (!ess) continue;
  const other = ess.type === 'prefix' ? common(b.pools.normal.suffixes, 1) : common(b.pools.normal.prefixes, 1);
  crafts.push({ name: `${id === 'Wands' ? 'Wand' : 'Boots'}, an Essence mod + 1 normal (T2)`, white: true, start: whiteItem(b, 82),
    targets: [any(ess), ...other.map(t2)] });
}
// A desecrated (boss) mod as a target, from white and on a held Rare.
for (const id of ['Wands', 'Rings', 'Amulets']) {
  const b = data.bases.get(id)!;
  const des = [...b.pools.desecrated.suffixes, ...b.pools.desecrated.prefixes].map((x) => resolveMod(data, x))
    .find((m) => desecrationOmenForMod(m) !== undefined);
  if (!des) continue;
  const other = des.type === 'prefix' ? common(b.pools.normal.suffixes, 1) : common(b.pools.normal.prefixes, 1);
  crafts.push({ name: `${id.replace(/s$/, '')}, a boss desecrated mod + 1 normal (T2)`, white: true, start: whiteItem(b, 82),
    targets: [any(des), ...other.map(t2)] });
}
// Held Rares: one target on, junk beside it, no start-over.
for (const id of ['Boots_dex_int', 'Wands', 'Rings']) {
  const b = data.bases.get(id)!;
  const [p1, p2] = common(b.pools.normal.prefixes, 2);
  const [s1, s2] = common(b.pools.normal.suffixes, 2);
  const junk = common(b.pools.normal.suffixes, 1, new Set([s1!, s2!].map((m) => m.family ?? m.id)))[0]!;
  crafts.push({ name: `${id === 'Wands' ? 'Wand' : id === 'Rings' ? 'Ring' : 'Boots'}, held Rare (1 of 4 on, 1 junk)`, white: false,
    start: { base: b, level: 82, rarity: 'rare', prefixes: [placed(p1!)], suffixes: [placed(junk)] },
    targets: [p1!, p2!, s1!, s2!].map(any) });
}

const label = (a: unknown): string => {
  if (!a || typeof a !== 'object') return '—';
  const o = a as Record<string, unknown>;
  return Object.entries(o).filter(([, v]) => v !== undefined && v !== false).map(([k, v]) => (k === 'currency' ? String(v) : `${k}=${String(v)}`)).join(' ');
};
// `DROP=OmenofGreaterExaltation,...` compares a NEW MOVE instead: "old" is the same exact solve with those
// price keys taken off the sheet (an unpriced currency is never offered), "new" the shipped sheet.
const drop = (process.env['DROP'] ?? '').split(',').filter(Boolean);
const without = (keys: readonly string[]): Prices => {
  const strip = (r: Record<string, number>): Record<string, number> =>
    Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k)));
  return { ...prices, currency: strip(prices.currency), omens: strip(prices.omens) };
};
const oldPrices = drop.length > 0 ? without(drop) : prices;
const run = (c: Craft, isNew: boolean) => {
  // `COMPARE=loops` compares phase B's plan costing instead: sweeps (old) against loop by loop (new).
  const loops = process.env['COMPARE'] === 'loops';
  // `COMPARE=warmup`: phase A's warm-up sweeps (old) against none (new).
  const warmup = process.env['COMPARE'] === 'warmup';
  const exactPhaseA = drop.length > 0 || loops || warmup ? true : isNew;
  const opts: MarkovOptions = { solver: 'policy', maxIters: 10_000_000, maxMillis, exactPhaseA, ...(drop.includes('fracturing') || process.env['FRACTURE'] === '1' ? { fractureOrb: true } : {}), ...(loops ? { evalByLoops: isNew } : {}), ...(warmup ? { sweepsBeforeExact: isNew ? 0 : 2000 } : {}), ...(process.env['OLD_EXACT'] === '1' && !isNew ? { exactEvaluation: true } : {}), ...(c.white ? { restartCost: 0 } : {}) };
  const t = Date.now();
  // As the app solves it (src/lib/engine.ts): a craft whose bones are optional is solved without them first.
  const r = markovBoneFreeFirst(data, isNew ? prices : oldPrices, c.start, c.targets, opts);
  const s = (Date.now() - t) / 1000;
  const first = r.nodes.find((n) => n.isStart)?.action;
  return { s, cost: r.feasible ? r.expectedCost : NaN, bound: r.feasible ? r.bound : `no number (${r.reason ?? ''})`, first: label(first) };
};
const fmt = (x: number): string => (Number.isFinite(x) ? x.toPrecision(8) : '—');
console.log('| Craft | Old cost | New cost | Rel. diff | Old first move | New first move | Old s | New s |');
console.log('|---|---|---|---|---|---|---|---|');
const only = process.argv[3];
for (const c of only ? crafts.filter((x) => x.name.includes(only)) : crafts) {
  const o = run(c, false);
  const n = run(c, true);
  const rel = Number.isFinite(o.cost) && Number.isFinite(n.cost) ? Math.abs(n.cost - o.cost) / o.cost : NaN;
  const flag = o.first !== n.first ? ' **differs**' : '';
  console.log(`| ${c.name} | ${fmt(o.cost)} ${o.bound} | ${fmt(n.cost)} ${n.bound} | ${Number.isFinite(rel) ? rel.toExponential(1) : '—'} | ${o.first} | ${n.first}${flag} | ${o.s.toFixed(1)} | ${n.s.toFixed(1)} |`);
}
