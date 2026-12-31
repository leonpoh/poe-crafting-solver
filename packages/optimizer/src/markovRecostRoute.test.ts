import { describe, it, expect } from 'vitest';
import type { ItemState, ItemBase } from '../../engine/src/index.ts';
import { loadPatch } from '../../engine/src/index.ts';
import { markovFromItem } from './markovFromItem.ts';
import type { MarkovOptions } from './markovFromItem.ts';
import type { RouteTable } from './markovRoute.ts';
import type { TierTarget } from './optimize.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { loadPrices } from './loadPrices.ts';
import type { Prices } from './cost.ts';
import { pruneRoutes } from './markovRoutePrune.ts';

// THE RE-COST (markovRecostRoute.ts, 2026-11-30): a plan solved at one sheet, costed at another. Its answer is
// what following THAT plan costs at the new prices, so the quick check (markovCheckRoute.ts), which re-derives
// every price, odd and sum at the new sheet, must pass the re-costed table as it stands.
const real = loadPatch('data/patches/0.5.0');
const wand = real.bases.get('Wands')!;
const frozen = loadFrozenPrices();
const live = loadPrices('data/patches/0.5.0');
const XCOLD = 'Wands/DamageGainedAsCold';
const CAST = 'Wands/IncreasedCastSpeed';
const CARVED = 'Wands/Desecrated_WeaponDamageTypePrefix';
const item = (base: ItemBase, rarity: ItemState['rarity']): ItemState => ({ base, level: 82, rarity, prefixes: [], suffixes: [] });
/** Another day's sheet: every currency between 30% cheaper and 30% dearer, each by its own fixed amount. */
const factor = (k: string): number => { let h = 7; for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) % 1000; return 0.7 + 0.6 * (h / 1000); };
const moved = (p: Prices): Prices => ({ ...p, currency: Object.fromEntries(Object.entries(p.currency).map(([k, v]) => [k, v * factor(k)])) });

interface Craft { readonly name: string; readonly prices: Prices; readonly start: ItemState; readonly targets: readonly TierTarget[]; readonly opts: MarkovOptions }
const CRAFTS: readonly Craft[] = [
  { name: 'a held Rare', prices: frozen, start: item(wand, 'rare'), targets: [{ modId: XCOLD }, { modId: CAST }], opts: {} },
  { name: 'from white, with restart', prices: frozen, start: item(wand, 'normal'), targets: [{ modId: XCOLD }, { modId: CAST }], opts: { restartCost: 0.5, solver: 'policy' } },
  { name: 'a desecrated target (an offer)', prices: live, start: item(wand, 'rare'), targets: [{ modId: CARVED }, { modId: CAST }], opts: {} },
  { name: 'with the Fracturing Orb and Whittling', prices: live, start: item(wand, 'normal'),
    targets: [{ modId: XCOLD }, { modId: CAST }, { modId: CARVED }], opts: { restartCost: 0.5, solver: 'policy', fractureOrb: true } },
];

const solve = (c: Craft, prices: Prices) => markovFromItem(real, prices, c.start, c.targets, { ...c.opts, keepRoutes: true });
const recost = (c: Craft, prices: Prices, t: RouteTable) => markovFromItem(real, prices, c.start, c.targets, { ...c.opts, checkRoute: t, recostRoute: true });
const check = (c: Craft, prices: Prices, t: RouteTable) => markovFromItem(real, prices, c.start, c.targets, { ...c.opts, checkRoute: t });

describe('a plan re-costed at another day\'s prices', () => {
  for (const c of CRAFTS) {
    it(`${c.name}: costs that plan at the new prices, an upper bound on the craft`, () => {
      const then = solve(c, c.prices);
      expect(then.bound).toBe('exact');
      // The route the server keeps (routeOnly.ts): every state the plan reaches from its start.
      const t = pruneRoutes(then.routes!, [then.routes!.restartIdx]);
      // At its own prices, the re-cost is the plan's own cost.
      const same = recost(c, c.prices, t);
      expect(same.routeCheck?.ok).toBe(true);
      expect(Math.abs(same.expectedCost / then.expectedCost - 1)).toBeLessThan(4e-3);
      // At another day's: a different cost, never below the craft's own cheapest at those prices, said as a bound.
      const today = moved(c.prices);
      const again = recost(c, today, t);
      expect(again.routeCheck?.ok).toBe(true);
      expect(again.bound).toBe('upper');
      expect(again.expectedCost).not.toBeCloseTo(then.expectedCost, 2);
      const fresh = solve(c, today);
      expect(again.expectedCost).toBeGreaterThanOrEqual(fresh.expectedCost * (1 - 4e-3));
      // …and exactly what that plan costs there: the quick check at the new sheet passes the re-costed table.
      const rc = again.routeCheck!;
      if (!rc.ok || !rc.recost) throw new Error('no re-cost');
      const table: RouteTable = { ...t, value: rc.recost.value, actCost: rc.recost.actCost };
      const verdict = check(c, today, table);
      expect(verdict.routeCheck).toMatchObject({ ok: true });
      expect(verdict.expectedCost).toBeCloseTo(again.expectedCost, 9);
    }, 120_000);
  }
});
