import { afterEach, describe, it, expect } from 'vitest';
import { whiteItem } from '../../../engine/src/index.ts';
import { loadShippedPatch } from '../../../engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../frozenPrices.ts';
import { optimizePareto, type TierTarget } from '../optimize.ts';
import { setRustMoves, setRustShadow, shadowFailures } from '../rustSpace.ts';
import { auditCraft } from './auditCraft.ts';
import { GameEmulator, PROJECT_RULES } from './gameEmulator.ts';

// The two rules read from the game's glossary on 2026-12-30 (packages/engine/src/gameRules101.test.ts), end to end: a
// craft on each kind of slot-moving base, solved, then played by the game emulator, which is written apart from the
// solver. An emulator that let a Magic item hold one a side, or a solver that did, refuses or misprices here.

const data = loadShippedPatch('data/patches/0.5.0');
const frozen = loadFrozenPrices();
const target = (id: string, n: number): TierTarget => {
  const len = data.mods.get(id)!.tiers.length;
  return { modId: id, minTierIndex: Math.max(0, len - Math.min(n, len)) };
};
const LIFE = 'Amulets/IncreasedLife'; const MANA = 'Amulets/IncreasedMana';
const FIRE = 'Amulets/FireResistance'; const COLD = 'Amulets/ColdResistance';
const CASES = [
  { name: 'Dusk Amulet, two prefixes', base: 'Amulets_4p2s', targets: [target(LIFE, 4), target(MANA, 4)] },
  { name: 'Gloam Amulet, two suffixes', base: 'Amulets_2p4s', targets: [target(FIRE, 4), target(COLD, 4)] },
  { name: 'Twisted Amulet, one of each', base: 'Amulets_2p3s', targets: [target(LIFE, 4), target(FIRE, 4)] },
  { name: 'Absent Amulet, one of each', base: 'Amulets_2p2s', targets: [target(LIFE, 4), target(FIRE, 4)] },
];

afterEach(() => { setRustShadow(false); setRustMoves(undefined); });

describe('slot-moving bases, played out against the game', () => {
  for (const c of CASES) {
    it(c.name, () => {
      shadowFailures.length = 0;
      setRustShadow(true); // the Rust moves beside the TypeScript ones, to the last bit
      const a = auditCraft(data, frozen, whiteItem(data.bases.get(c.base)!, 82), c.targets, { runs: 2000, seed: 7, minSamples: 300, rules: PROJECT_RULES });
      expect(shadowFailures).toEqual([]);
      expect(a.refused).toBeUndefined();
      expect(a.bound).toBe('exact');
      expect(a.checked.pairs).toBeGreaterThan(0);
      expect(a.odds.flatMap((o) => o.impossible.map((x) => `${o.state} ${o.action} → ${x.to}`))).toEqual([]);
      expect(a.z).toBeLessThan(4);
    }, 300_000);
  }

  it('the step routes open an Absent Amulet on Alchemy, never on a Transmute it can\'t take', () => {
    const absent = data.bases.get('Amulets_2p2s')!;
    const four = optimizePareto(data, frozen, absent, [LIFE, MANA, FIRE, COLD].map((modId) => ({ modId })));
    expect(four.frontier.map((p) => p.steps.map((s) => s.currency))).toContainEqual(['alchemy']);
    for (const p of [...four.frontier, ...optimizePareto(data, frozen, absent, CASES[3]!.targets).frontier]) {
      expect(p.probability).toBeGreaterThan(0);
      expect(p.steps.some((s) => s.currency === 'transmute' || s.currency === 'augment')).toBe(false);
    }
  });
  it('the step routes put both prefixes of a Dusk Amulet on while it is Magic', () => {
    const r = optimizePareto(data, frozen, data.bases.get('Amulets_4p2s')!, CASES[0]!.targets);
    expect(r.frontier.some((p) => p.steps[0]!.currency === 'transmute' && p.steps[1]?.currency === 'augment' && p.probability > 0)).toBe(true);
  });
});

// "Currency with a Minimum Modifier Level cannot be used on items with an item level below the Minimum Modifier Level."
// Whittling with a Greater or Perfect Chaos Orb was read there as a removal that adds nothing, so a plan for a low item
// level bought one to take a bad modifier off for sure (found 2026-12-30: rings of level 30 and 45, at everyday prices).
describe('a stronger Chaos Orb on an item under its minimum level', () => {
  const ring = data.bases.get('Rings')!;
  // Two modifiers at the best tier the level allows, with the omen cheap and an Annulment dear: the plan wants the removal.
  const prices = { ...frozen, currency: { ...frozen.currency, annul: 5000 }, omens: { ...frozen.omens, OmenofWhittling: 5 } };
  const bestAt = (id: string, level: number): TierTarget =>
    ({ modId: id, minTierIndex: data.mods.get(id)!.tiers.filter((t) => t.ilvl <= level).length - 1 });
  const wants = (level: number) => ['Rings/IncreasedLife', 'Rings/FireResistance', 'Rings/ColdResistance'].map((id) => bestAt(id, level));
  for (const [level, refused] of [[30, ['greater', 'perfect']], [45, ['perfect']]] as const) {
    it(`item level ${level}: no plan whittles with ${refused.join(' or ')} Chaos`, () => {
      shadowFailures.length = 0;
      setRustShadow(true);
      const a = auditCraft(data, prices, whiteItem(ring, level), wants(level), { runs: 1000, seed: 7, minSamples: 300, rules: PROJECT_RULES });
      expect(shadowFailures).toEqual([]);
      expect(a.refused).toBeUndefined();
      const chaos = [...a.result.routes!.actions].filter((x) => x.currency === 'chaos' && x.whittle);
      expect(chaos.length).toBeGreaterThan(0); // the omen is still played, on an orb the item takes
      expect(chaos.filter((x) => x.currency === 'chaos' && (refused as readonly string[]).includes(x.strength ?? 'base'))).toEqual([]);
    }, 300_000);
  }

  it('the game emulator refuses it', () => {
    const emu = new GameEmulator(data);
    const item = { ...whiteItem(ring, 30), rarity: 'rare' as const, prefixes: [{ modId: 'Rings/IncreasedLife', tierName: data.mods.get('Rings/IncreasedLife')!.tiers[0]!.name }] };
    const env = { rng: () => 0.5, start: item, worth: () => 0 };
    expect(emu.play({ currency: 'chaos', whittle: true, strength: 'greater' }, item, env)).toHaveProperty('illegal');
    expect(emu.play({ currency: 'chaos', whittle: true }, item, env)).toHaveProperty('item');
  });
});
