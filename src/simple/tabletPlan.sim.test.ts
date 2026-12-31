// THE TABLET PLANNER, PLAYED IN THE GAME EMULATOR (packages/optimizer/src/audit/gameEmulator.ts).
//
// Every craft guide is tested against the simulation (the maintainer's rule, 2026-12-03). The Atlas crafting page's
// tablet planner (TabletsView.tsx) asks the solver for a plan with the options below, the ones `solve.ts` turns the
// page's request into (`smallLattice` → heuristicSeed + exactEvaluation; `baseCost` → restartCost; `fillOnFinish`;
// `spare`; no Annulment Orb). Each plan is played thousands of times on real tablets with the emulator's dice:
//  - LEGAL: the game accepts every move the plan plays;
//  - ODDS: every move's outcomes are the ones the solver priced, and none it gave no chance;
//  - COST: the plan's average cost in the emulator sits on the cost the page shows, within the dice.
import { describe, it, expect } from 'vitest';
import { whiteItem } from '../../packages/engine/src/index.ts';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { pricesForBase, type Prices } from '../../packages/optimizer/src/cost.ts';
import { auditCraft } from '../../packages/optimizer/src/audit/auditCraft.ts';
import { PER_SIDE } from '../lib/tablets.ts';

const data = loadShippedPatch('data/patches/0.5.0');

/** The frozen sheet for a tablet, without the Annulment Orb the page excludes (a missing price is an orb not offered). */
function tabletPrices(baseId: string): Prices {
  const p = pricesForBase(loadFrozenPrices(), data.bases.get(baseId)!);
  const { annul: _annul, ...currency } = p.currency;
  return { ...p, currency };
}

interface Case {
  readonly name: string; readonly base: string; readonly targets: readonly string[]; readonly plain: number;
  /** Orb prices over the frozen sheet's. */
  readonly orbs?: Readonly<Record<string, number>>;
  /** A move the plan must play, as [the rarity it is played on, the currency]. */
  readonly plays?: readonly ['normal' | 'magic', string];
}

const CASES: readonly Case[] = [
  // A prefix and a suffix, both common: the plan mostly rolls straight up.
  { name: 'Ritual: Item Rarity + Ritual Tribute', base: 'Tablets_ritual', targets: ['Tablets/MapDroppedItemRarityIncrease', 'Tablets/RitualTributeIncrease'], plain: 1 },
  // Two prefixes: the plan needs a Regal and an Exalt to land on the same side.
  { name: 'Overseer: Experience + Item Rarity', base: 'Tablets_overseer', targets: ['Tablets/MapExperienceGainIncrease', 'Tablets/MapDroppedItemRarityIncrease'], plain: 1 },
  // One suffix alone, on a dear tablet: the other three slots are spare and filled with Exalts at the end.
  { name: 'Temple: Gold alone, tablets at 20 ex', base: 'Tablets_temple', targets: ['Tablets/MapDroppedGoldIncrease'], plain: 20 },
  // The 2026-12-26 report: orbs are pennies beside the tablet, so Transmute and Augment first, then an Orb of Alchemy
  // over a Magic tablet that missed (it takes Magic items, and replaces what they hold). Prices of that day, in ex.
  {
    name: 'Expedition: Effectiveness + Remnant, Alchemy over a missed Magic tablet', base: 'Tablets_expedition',
    targets: ['Tablets/MapMonsterEffectiveness', 'Tablets/ExpeditionChanceForVerisiumRemnant'], plain: 23,
    orbs: { transmute: 0.2706, augment: 0.2593, regal: 0.961, alchemy: 1.206, exalt: 1, chaos: 13.39 },
    plays: ['magic', 'alchemy'],
  },
];

describe('the Atlas crafting page’s tablet plans, played out against the game', () => {
  for (const c of CASES) {
    it(c.name, () => {
      const base = data.bases.get(c.base)!;
      const all = [...base.pools.normal.prefixes.map((id) => [id, 'prefix'] as const), ...base.pools.normal.suffixes.map((id) => [id, 'suffix'] as const)];
      const picked = (side: 'prefix' | 'suffix'): number => c.targets.filter((id) => all.some(([m, s]) => m === id && s === side)).length;
      const sheet = tabletPrices(c.base);
      const a = auditCraft(data, { ...sheet, currency: { ...sheet.currency, ...c.orbs } }, whiteItem(base, 100), c.targets.map((modId) => ({ modId })), {
        runs: 3000, seed: 11, minSamples: 300,
        solve: {
          restartCost: c.plain, fillOnFinish: true, heuristicSeed: true, exactEvaluation: true,
          spare: { prefixes: PER_SIDE - picked('prefix'), suffixes: PER_SIDE - picked('suffix') },
        },
      });
      expect(a.refused).toBeUndefined();
      expect(a.bound).toBe('exact');
      expect(a.result.feasible).toBe(true);
      if (c.plays) {
        const [rarity, currency] = c.plays;
        expect(a.result.nodes.some((n) => n.rarity === rarity && n.action?.currency === currency)).toBe(true);
      }
      // No Annulment Orb and no Desecration: neither is ever a tablet move.
      expect([...a.moves.keys()].filter((k) => k.includes('"annul"') || k.includes('"desecrate"'))).toEqual([]);
      expect(a.checked.pairs).toBeGreaterThan(0);
      expect(a.odds.flatMap((o) => o.impossible.map((x) => `${o.state} ${o.action} → ${x.to}`))).toEqual([]);
      expect(a.odds.filter((o) => o.maxZ > 6 && o.tv > 0.03).map((o) => `${o.state} ${o.action} z=${o.maxZ.toFixed(1)}`)).toEqual([]);
      // What the page shows (the plan's cost) is what the game charges, within the dice, both ways.
      expect(Math.abs(a.z), `emulator mean ${a.mean.toFixed(2)} vs solver ${a.V.toFixed(2)}`).toBeLessThan(4);
    }, 300_000);
  }
});
