// THE WAYSTONES GUIDE, PLAYED IN THE GAME EMULATOR (packages/optimizer/src/audit/waystoneEmulator.ts).
//
// Every craft guide is tested against the simulation (the maintainer's rule, 2026-12-03). The guide's steps
// (guideFor) are played on thousands of random waystones, every tier and goal, and checked:
//  - LEGAL: the emulator accepts every step on every waystone it meets (no "Exalt a full waystone").
//  - WHAT THE PAGE SAYS HAPPENS, HAPPENS: Alchemy gives 4 modifiers; each Exalt adds 1; the omen reroll removes
//    every modifier and lands only the goal's kind; the guide ends at 6 modifiers.
//  - WHAT IT RESTS ON: the same play-through with each untraced rule switched off, so the test states plainly
//    what the guide depends on (several Chaotic omens on one Chaos; the reroll keeping the count).
import { describe, it, expect } from 'vitest';
import { GOALS, TIERS, guideFor, modsForTier, type Goal, type GuidePrices, type GuideStep, type LootKind } from './waystones.ts';
import {
  GUIDE_RULES, WaystoneEmulator, seeded, type Waystone, type WaystoneMove, type WaystoneRules,
} from '../../packages/optimizer/src/audit/waystoneEmulator.ts';

const KIND_OF_OMEN: Readonly<Record<string, LootKind>> = {
  'Omen of Chaotic Rarity': 'rarity', 'Omen of Chaotic Quantity': 'pack',
  'Omen of Chaotic Monsters': 'monsters', 'Omen of Chaotic Effectiveness': 'effectiveness',
};

/** The emulator moves a guide step stands for (an Exalt step used twice is two moves). */
function movesOf(step: GuideStep): WaystoneMove[] {
  if (step.kind === 'alchemy') return [{ kind: 'alchemy' }];
  if (step.kind === 'exalt') return Array.from({ length: step.uses[0]!.count }, () => ({ kind: 'exalt' as const }));
  const omens = step.uses.map((u) => KIND_OF_OMEN[u.name]).filter((k): k is LootKind => k !== undefined);
  return [{ kind: 'chaos', omens }];
}

interface Run { readonly refused: string[]; readonly afterSteps: Waystone[][] }

function playGuide(tier: number, goal: Goal, runs: number, rules: WaystoneRules = GUIDE_RULES, seed = 1, prices?: GuidePrices): Run {
  const emu = new WaystoneEmulator(modsForTier(tier), rules);
  const rnd = seeded(seed);
  const steps = guideFor(tier, goal, prices);
  const refused: string[] = [];
  const afterSteps: Waystone[][] = steps.map(() => []);
  for (let r = 0; r < runs; r++) {
    let w: Waystone = { rarity: 'normal', mods: [] };
    steps.forEach((s, i) => {
      for (const m of movesOf(s)) {
        const p = emu.play(w, m, rnd);
        if (!p.ok) { refused.push(`tier ${tier} ${goal} step ${i + 1}: ${p.why}`); return; }
        w = p.w;
      }
      afterSteps[i]!.push(w);
    });
  }
  return { refused, afterSteps };
}

const RUNS = 2000;

// 1.0: the Chaotic omens are no longer obtainable. With none priced, the guide is Alchemy and Exalts only.
const NO_OMENS: GuidePrices = { currency: { alchemy: 1, exalt: 1, chaos: 1 }, omens: {} };
describe('the Waystones guide without the Chaotic omens (1.0), played in the emulator', () => {
  for (const goal of GOALS) {
    it(`${goal}: Alchemy then Exalts, every step legal on every tier, ending at six modifiers`, () => {
      for (const tier of TIERS) {
        const steps = guideFor(tier, goal, NO_OMENS);
        expect(steps.map((s) => s.kind)).toEqual(['alchemy', 'exalt']);
        const { refused, afterSteps } = playGuide(tier, goal, RUNS, GUIDE_RULES, tier, NO_OMENS);
        expect(refused).toEqual([]);
        for (const w of afterSteps[0]!) expect(w.mods).toHaveLength(4);
        for (const w of afterSteps.at(-1)!) { expect(w.rarity).toBe('rare'); expect(w.mods).toHaveLength(6); }
      }
    });
  }
  it('keeps the omen reroll while every omen it uses is priced', () => {
    const omens = { OmenofChaoticRarity: 1, OmenofChaoticQuantity: 1, OmenofChaoticMonsters: 1, OmenofChaoticEffectiveness: 1 };
    expect(guideFor(15, 'rarity', { ...NO_OMENS, omens }).map((s) => s.kind)).toEqual(['alchemy', 'exalt', 'chaos-omens']);
    const { OmenofChaoticQuantity: _q, ...oneGone } = omens;
    expect(guideFor(15, 'rarity', { ...NO_OMENS, omens: oneGone }).map((s) => s.kind)).toEqual(['alchemy', 'exalt']);
  });
});

describe('the Waystones guide, played in the emulator', () => {
  for (const goal of GOALS) {
    it(`${goal}: every step is legal on every tier, and does what the page says`, () => {
      for (const tier of TIERS) {
        const steps = guideFor(tier, goal);
        const { refused, afterSteps } = playGuide(tier, goal, RUNS, GUIDE_RULES, tier);
        expect(refused).toEqual([]);
        steps.forEach((s, i) => {
          for (const w of afterSteps[i]!) {
            expect(w.rarity).toBe('rare');
            if (s.kind === 'alchemy') expect(w.mods).toHaveLength(4);
            if (s.kind === 'chaos-omens') {
              // Every modifier rerolled into the step's kind: as many as went in, or every one of that kind the
              // tier has when there are fewer (Magic and Rare Monsters: five).
              const have = modsForTier(tier).filter((m) => m.loot.kind === s.into).length;
              expect(w.mods).toHaveLength(Math.min(afterSteps[i - 1]![0]!.mods.length, have));
              expect(w.mods.every((m) => m.loot.kind === s.into)).toBe(true);
            }
          }
        });
        for (const w of afterSteps.at(-1)!) expect(w.mods).toHaveLength(6);
      }
    });
  }

  it('the reroll rests on several Chaotic omens applying to one Chaos Orb: with only one, other kinds come back', () => {
    const one = playGuide(15, 'rarity', RUNS, { ...GUIDE_RULES, omensStack: false });
    const reroll = guideFor(15, 'rarity').findIndex((s) => s.kind === 'chaos-omens');
    const onlyRarity = one.afterSteps[reroll]!.filter((w) => w.mods.every((m) => m.loot.kind === 'rarity')).length;
    expect(onlyRarity / RUNS).toBeLessThan(0.5);
  });

  it('rerolling last, at six modifiers, beats rerolling at five and exalting the sixth (Item Rarity, Pack Size)', () => {
    const order = (goal: LootKind, moves: WaystoneMove[], seed: number): number => {
      const emu = new WaystoneEmulator(modsForTier(15));
      const rnd = seeded(seed);
      let sum = 0;
      for (let r = 0; r < RUNS; r++) {
        let w: Waystone = { rarity: 'normal', mods: [] };
        for (const m of moves) { const p = emu.play(w, m, rnd); if (!p.ok) throw new Error(p.why); w = p.w; }
        sum += w.mods.filter((m) => m.loot.kind === goal).reduce((s, m) => s + m.loot.value, 0);
      }
      return sum / RUNS;
    };
    for (const goal of ['rarity', 'pack'] as const) {
      const omens = (['rarity', 'pack', 'monsters', 'effectiveness'] as const).filter((k) => k !== goal);
      const lastAtSix = order(goal, [{ kind: 'alchemy' }, { kind: 'exalt' }, { kind: 'exalt' }, { kind: 'chaos', omens }], 3);
      const atFive = order(goal, [{ kind: 'alchemy' }, { kind: 'exalt' }, { kind: 'chaos', omens }, { kind: 'exalt' }], 3);
      expect(lastAtSix, goal).toBeGreaterThan(atFive);
      // And the guide plays the better order.
      expect(guideFor(15, goal).map((s) => s.kind)).toEqual(['alchemy', 'exalt', 'chaos-omens']);
    }
  });

  it('every guide ends at six modifiers with the reroll last, and Waystones found gains from it', () => {
    for (const goal of GOALS) {
      const kinds = guideFor(15, goal).map((s) => s.kind);
      expect(kinds.slice(0, 3), goal).toEqual(['alchemy', 'exalt', 'chaos-omens']);
    }
    const found = (moves: WaystoneMove[]) => {
      const emu = new WaystoneEmulator(modsForTier(15));
      const rnd = seeded(5);
      let sum = 0;
      for (let r = 0; r < RUNS; r++) {
        let w: Waystone = { rarity: 'normal', mods: [] };
        for (const m of moves) { const p = emu.play(w, m, rnd); if (!p.ok) throw new Error(p.why); w = p.w; }
        sum += w.mods.reduce((s, m) => s + m.loot.waystones, 0);
      }
      return sum / RUNS;
    };
    const plain = found([{ kind: 'alchemy' }, { kind: 'exalt' }, { kind: 'exalt' }]);
    const guide = found(guideFor(15, 'waystones').flatMap(movesOf));
    expect(guide).toBeGreaterThan(plain);
  });

  it('every mod the omen step can land is of the goal kind, so the guide never needs more than one reroll', () => {
    for (const goal of ['rarity', 'pack', 'monsters'] as const) {
      for (const tier of TIERS) {
        const kinds = modsForTier(tier).filter((m) => m.loot.kind === goal);
        // Enough of the goal's kind on each side to fill the five the reroll gives back (3 + 2 at the most).
        const pre = kinds.filter((m) => m.side === 'prefix').length;
        const suf = kinds.filter((m) => m.side === 'suffix').length;
        expect(Math.min(pre, 3) + Math.min(suf, 3), `${goal} tier ${tier}`).toBeGreaterThanOrEqual(5);
      }
    }
  });
});
