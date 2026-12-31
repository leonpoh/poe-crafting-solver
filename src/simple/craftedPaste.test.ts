import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { listMods, listPerfectEssences } from '../lib/engine.ts';
import { itemModsFrom, readPastedItem } from '../lib/pasteItem.ts';
import { runSolve } from '../lib/solve.ts';
import { withTwins } from './essenceTwins.ts';

// A PASTED ITEM'S "(crafted)" MOD (2026-12-29). It was read as the rolled mod it prints like, so the item seemed to
// have its one crafted slot free: a belt with a crafted Cold Resistance was planned to take a Perfect Essence's mod
// beside it, which the game refuses, at a third of what the craft costs.
const eng = { data: loadShippedPatch('data/patches/0.5.0'), prices: loadFrozenPrices() };
const belts = listMods(eng.data, 'Belts');
const all = [...belts.prefixes, ...belts.suffixes, ...listPerfectEssences(eng.data, 'Belts')];
const paste = (mark: string): string => ['Item Class: Belts', 'Rarity: Rare', 'Doom Loop', 'Plate Belt', '--------', 'Item Level: 82', '--------',
  '+132 to maximum Life', `+37% to Cold Resistance${mark}`].join('\n');
const read = (mark: string) => itemModsFrom(readPastedItem(eng.data, paste(mark))!, undefined, { assume: true });
const cold = { modId: 'Belts/ColdResistance', tierDisplay: 3 };
const life = { modId: 'Belts/IncreasedLife', tierDisplay: 4 };
const recoup = { modId: 'Belts/PerfectEssence_FireDamageTakenRecoupedAsLife', tierDisplay: 1 };

describe('a pasted "(crafted)" mod', () => {
  it('is the Essence’s mod, and an unmarked one the rolled mod', () => {
    expect(read(' (crafted)').suffixes.map((m) => m.modId)).toEqual(['Belts/Essence_ColdResistance']);
    expect(read('').suffixes.map((m) => m.modId)).toEqual(['Belts/ColdResistance']);
  });

  it('counts as the wanted mod it prints like, on a Rare too', () => {
    const held = read(' (crafted)').suffixes.map((m) => m.modId);
    expect(withTwins([life, cold], all, { perfectOnly: true }).map((t) => t.modId)).not.toContain('Belts/Essence_ColdResistance');
    const asked = withTwins([life, cold], all, { perfectOnly: true, held });
    const [a, b] = ['Belts/ColdResistance', 'Belts/Essence_ColdResistance'].map((id) => asked.find((t) => t.modId === id));
    expect(b?.slot).toBeDefined();
    expect(b?.slot).toBe(a?.slot);
  });

  it('makes way when another wanted mod is itself crafted', () => {
    const held = read(' (crafted)').suffixes.map((m) => m.modId);
    expect(withTwins([cold, recoup], all, { perfectOnly: true, held }).map((t) => t.modId)).not.toContain('Belts/Essence_ColdResistance');
  });

  it('never ends a plan with two crafted mods', () => {
    const cost = (mark: string): number => {
      const { prefixes, suffixes } = read(mark);
      const item = { baseId: 'Belts', level: 82, rarity: 'rare' as const, prefixes, suffixes };
      const targets = withTwins([life, cold, recoup], all, { perfectOnly: true, held: suffixes.map((m) => m.modId) });
      return runSolve(eng, { kind: 'item', item, targets, runes: [], spare: { prefixes: 2, suffixes: 1 } }).markov.expectedCost;
    };
    // The crafted copy has to come off and the rolled one has to be found: dearer than holding the rolled one.
    expect(cost(' (crafted)')).toBeGreaterThan(1.5 * cost(''));
  }, 120_000);
});

// A Ctrl+Alt+C copy says it in the header, and a crafted mod can be fractured too (a player's dagger, 2026-12-30): "Fractured
// Crafted Suffix Modifier" was read as the rolled mod it prints like, and the plan put an Essence of the Abyss on top.
describe('a pasted fractured crafted mod', () => {
  const lines = (speed: string[]): string => ['Item Class: Daggers', 'Rarity: Rare', 'Beast Stinger', 'Honed Dagger', '--------', 'Item Level: 82', '--------', ...speed,
    '--------', 'Fractured Item'].join('\n');
  const header = (marks: string): string => lines(['{ Prefix Modifier "Reliable" (Tier: 8) — Attack }', '+42(33-60) to Accuracy Rating',
    `{ ${marks}Suffix Modifier "of Infamy" (Tier: 2) — Attack, Speed }`, '25(23-25)% increased Attack Speed']);
  const plain = (marks: string): string => lines(['+42 to Accuracy Rating', `25% increased Attack Speed${marks}`]);
  const held = (text: string) => itemModsFrom(readPastedItem(eng.data, text)!, undefined, { assume: true });
  const essence = { modId: 'Daggers/Essence_IncreasedAttackSpeed', tierDisplay: 1 };
  const rolled = { modId: 'Daggers/LocalIncreasedAttackSpeed', tierDisplay: 2 };

  it('is the Essence’s mod, locked, in either kind of copy', () => {
    for (const text of [header('Fractured Crafted '), plain(' (crafted) (fractured)'), plain(' (fractured) (crafted)')]) {
      expect(held(text).suffixes, text).toEqual([{ ...essence, fractured: true }]);
    }
    expect(held(header('Crafted ')).suffixes).toEqual([essence]);
    expect(held(header('Fractured ')).suffixes).toEqual([{ ...rolled, fractured: true }]);
    expect(held(plain(' (fractured)')).suffixes).toEqual([{ ...rolled, fractured: true }]);
  });

  it('leaves no place for Essence of the Abyss', () => {
    const dagger = listMods(eng.data, 'Daggers');
    const mods = [...dagger.prefixes, ...dagger.suffixes, ...listPerfectEssences(eng.data, 'Daggers')];
    const marked = (text: string): boolean => {
      const { prefixes, suffixes } = held(text);
      const targets = withTwins([{ modId: 'Daggers/LocalPhysicalDamagePercent', tierDisplay: 4 }, rolled], mods, { perfectOnly: true, held: suffixes.map((m) => m.modId) });
      const { markov } = runSolve(eng, { kind: 'item', item: { baseId: 'Daggers', level: 82, rarity: 'rare', prefixes, suffixes }, targets, runes: [], spare: { prefixes: 2, suffixes: 2 } });
      expect(markov.feasible).toBe(true);
      return markov.nodes.some((n) => n.abyssMark === true);
    };
    expect(marked(header('Fractured '))).toBe(true);
    expect(marked(header('Fractured Crafted '))).toBe(false);
  }, 120_000);
});
