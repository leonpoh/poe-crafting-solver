import { describe, it, expect } from 'vitest';
import { GOALS, TIERS, countKind, guideFor, lootTotals, modsForTier, omensFor, rerollKind, stepPrice, tierArtUrl } from './waystones.ts';

const sheet = {
  currency: { alchemy: 2, exalt: 1, chaos: 60 },
  omens: { OmenofChaoticRarity: 0.2, OmenofChaoticQuantity: 0.4, OmenofChaoticMonsters: 0.1, OmenofChaoticEffectiveness: 0.2 },
};

describe('waystone data on the page', () => {
  it('offers tiers 1 to 16, each with its own modifiers and picture', () => {
    expect(TIERS).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    for (const t of TIERS) expect(tierArtUrl(t)).toMatch(/EndgameMap\d+\.png$/);
    expect(modsForTier(1).find((m) => m.type === 'MapMonsterDamageAsCold')!.lines[0]).toContain('(5–9)');
    expect(modsForTier(16).find((m) => m.type === 'MapMonsterDamageAsCold')!.lines[0]).toContain('(20–24)');
  });

  it('every modifier adds one loot kind and some Waystones found', () => {
    for (const t of [1, 15, 16]) {
      const pool = modsForTier(t);
      for (const m of pool) {
        expect(['rarity', 'pack', 'monsters', 'effectiveness']).toContain(m.loot.kind);
        expect(m.loot.value).toBeGreaterThan(0);
        expect(m.loot.waystones).toBeGreaterThan(0);
      }
      expect(countKind(t, 'rarity') + countKind(t, 'pack') + countKind(t, 'monsters') + countKind(t, 'effectiveness')).toBe(pool.length);
    }
    expect(countKind(15, 'rarity')).toBe(11);
  });
});

describe('the guide', () => {
  it('uses the three Chaotic omens that keep every other kind off', () => {
    expect(omensFor('rarity')).toEqual(['Omen of Chaotic Quantity', 'Omen of Chaotic Monsters', 'Omen of Chaotic Effectiveness']);
    expect(omensFor('pack')).not.toContain('Omen of Chaotic Quantity');
    // Waystones found rerolls into the kind whose modifiers add the most of it: Pack Size on every tier.
    for (const t of TIERS) expect(rerollKind(t, 'waystones')).toBe('pack');
  });

  for (const goal of GOALS) {
    it(`${goal}: every example waystone is one the game could hold`, () => {
      const steps = guideFor(15, goal);
      expect(steps[0]!.kind).toBe('alchemy');
      expect(steps[0]!.after.mods).toHaveLength(4);
      steps.forEach((s, i) => {
        for (const w of [s.before, s.after]) {
          expect(w.mods.filter((m) => m.side === 'prefix').length).toBeLessThanOrEqual(3);
          expect(w.mods.filter((m) => m.side === 'suffix').length).toBeLessThanOrEqual(3);
          expect(new Set(w.mods.map((m) => m.family)).size).toBe(w.mods.length);
        }
        // Each step starts from the waystone the step before ended with.
        if (i > 0) expect(s.before).toBe(steps[i - 1]!.after);
      });
      expect(steps.at(-1)!.after.mods).toHaveLength(6);
    });
  }

  it('the omen reroll removes every modifier and lands only the goal kind', () => {
    const reroll = guideFor(15, 'pack').find((s) => s.kind === 'chaos-omens')!;
    expect(reroll.removed).toHaveLength(reroll.before.mods.length);
    expect(reroll.after.mods.length).toBe(reroll.before.mods.length);
    expect(reroll.after.mods.every((m) => m.loot.kind === 'pack')).toBe(true);
    expect(reroll.uses.map((u) => u.name)).toEqual(['Chaos Orb', 'Omen of Chaotic Rarity', 'Omen of Chaotic Monsters', 'Omen of Chaotic Effectiveness']);
  });

  it('a waystone shows its loot added up', () => {
    const w = guideFor(15, 'rarity').find((s) => s.kind === 'chaos-omens')!.after;
    expect(lootTotals(w)).toEqual([
      { kind: 'rarity', value: w.mods.reduce((s, m) => s + m.loot.value, 0) },
      { kind: 'waystones', value: w.mods.reduce((s, m) => s + m.loot.waystones, 0) },
    ]);
  });

  it('a step is priced from the sheet, and not at all when an item has no price', () => {
    const steps = guideFor(15, 'rarity');
    const reroll = steps.find((s) => s.kind === 'chaos-omens')!;
    expect(stepPrice(steps[0]!, sheet)).toBe(2);
    expect(stepPrice(reroll, sheet)).toBeCloseTo(60 + 0.4 + 0.1 + 0.2, 9);
    expect(stepPrice(reroll, { ...sheet, omens: {} })).toBeUndefined();
    expect(stepPrice(guideFor(15, 'waystones')[1]!, sheet)).toBe(2);
  });
});
