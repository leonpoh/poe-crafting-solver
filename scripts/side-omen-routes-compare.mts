// Old against new for the removal side omens in the step routes (levers.ts, 2026-11-18): the same held-Rare
// crafts planned with the four Sinistral/Dextral Annulment and Erasure omens taken off the price sheet
// (an unpriced omen is never offered — "old") and with the shipped sheet ("new"). Cheapest and surest
// frontier points, and whether any step of the cheapest route spends a side omen.
//
//   npx tsx scripts/side-omen-routes-compare.mts
import { loadShippedPatch } from '../packages/engine/src/loadPatch.ts';
import { resolveMod } from '../packages/engine/src/pool.ts';
import type { ItemState, Mod, PlacedMod } from '../packages/engine/src/types.ts';
import { loadPrices } from '../packages/optimizer/src/loadPrices.ts';
import type { Prices } from '../packages/optimizer/src/cost.ts';
import { optimizeFromItem } from '../packages/optimizer/src/fromItem.ts';
import type { TierTarget } from '../packages/optimizer/src/optimize.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadPrices('data/patches/0.5.0');
const SIDE = ['OmenofSinistralAnnulment', 'OmenofDextralAnnulment', 'OmenofSinistralErasure', 'OmenofDextralErasure'];
const old: Prices = { ...prices, omens: Object.fromEntries(Object.entries(prices.omens).filter(([k]) => !SIDE.includes(k))) };

const weightOf = (m: Mod): number => m.tiers.reduce((s, t) => s + t.weight, 0);
function common(ids: readonly string[], n: number, skip = 0): Mod[] {
  const fams = new Set<string>(); const out: Mod[] = [];
  for (const m of ids.map((id) => resolveMod(data, id)).sort((a, b) => weightOf(b) - weightOf(a))) {
    const f = m.family ?? m.id;
    if (fams.has(f)) continue;
    fams.add(f); out.push(m);
  }
  return out.slice(skip, skip + n);
}
const placed = (m: Mod): PlacedMod => ({ modId: m.id, tierName: m.tiers[0]!.name });
const any = (m: Mod): TierTarget => ({ modId: m.id });

interface Craft { name: string; start: ItemState; targets: TierTarget[] }
const crafts: Craft[] = [];
for (const [id, label] of [['Wands', 'Wand'], ['Rings', 'Ring'], ['Boots_dex_int', 'Boots'], ['Amulets', 'Amulet']] as const) {
  const b = data.bases.get(id)!;
  const [p1, p2] = common(b.pools.normal.prefixes, 2);
  const [s1, s2] = common(b.pools.normal.suffixes, 2);
  const [jp] = common(b.pools.normal.prefixes, 1, 2);
  const [js] = common(b.pools.normal.suffixes, 1, 2);
  crafts.push({ name: `${label}: 2 targets on + junk prefix, want 2 more`, start: { base: b, level: 82, rarity: 'rare',
    prefixes: [placed(p1!), placed(jp!)], suffixes: [placed(s1!)] }, targets: [p1!, p2!, s1!, s2!].map(any) });
  crafts.push({ name: `${label}: 3 targets on + junk suffix, want 1 more`, start: { base: b, level: 82, rarity: 'rare',
    prefixes: [placed(p1!), placed(p2!)], suffixes: [placed(s1!), placed(js!)] }, targets: [p1!, p2!, s1!, s2!].map(any) });
}

const omens = (steps: readonly unknown[]): string => {
  const o = steps.map((s) => (s as { currency: string; omen?: string }))
    .filter((s) => (s.currency === 'annul' || s.currency === 'chaos') && (s.omen === 'sinistral' || s.omen === 'dextral'))
    .map((s) => `${s.currency}+${s.omen}`);
  return o.length ? o.join(', ') : '—';
};
const fmt = (x: number): string => x.toPrecision(6);
console.log('| Craft | Old cheapest (expected cost @ odds) | New cheapest | Old surest | New surest | Side omens in new cheapest | Old s | New s |');
console.log('|---|---|---|---|---|---|---|---|');
for (const c of crafts) {
  let t = Date.now(); const o = optimizeFromItem(data, old, c.start, c.targets); const os = (Date.now() - t) / 1000;
  t = Date.now(); const n = optimizeFromItem(data, prices, c.start, c.targets); const ns = (Date.now() - t) / 1000;
  const lo = (r: typeof o) => r.frontier[0]!; const hi = (r: typeof o) => r.frontier.at(-1)!;
  const pt = (p: { cost: { expected: number }; probability: number }) => `${fmt(p.cost.expected)} @ ${(p.probability * 100).toFixed(2)}%`;
  console.log(`| ${c.name} | ${pt(lo(o))} | ${pt(lo(n))} | ${pt(hi(o))} | ${pt(hi(n))} | ${omens(lo(n).steps)} | ${os.toFixed(1)} | ${ns.toFixed(1)} |`);
}
