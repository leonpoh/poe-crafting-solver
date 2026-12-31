// Entry checks of a craft that can't be made: each refusal, and beside it the nearest craft that must NOT be refused.
import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import type { EngineMod } from '../lib/engineTypes.ts';
import { runSolve } from '../lib/solve.ts';
import { perfectTwinsOf, twinsOf, withTwins } from './essenceTwins.ts';
import { impossible, type Wanted } from './impossible.ts';
import { offeredMods } from './keepMods.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const listOf = (base: string): EngineMod[] => { const m = offeredMods(data, base, []); return [...m.prefixes, ...m.suffixes]; };
const ask = (baseId: string, targets: readonly Wanted[], level = 82, more: { mods?: EngineMod[]; runes?: string[]; held?: Parameters<typeof impossible>[0]['held'] } = {}) =>
  impossible({ data, prices, baseId, level, runes: more.runes ?? [], mods: more.mods ?? listOf(baseId), targets, held: more.held, textOf: (id) => data.mods.get(id)!.text ?? id });
const BOOTS = 'Boots_dex_int';
const boots = listOf(BOOTS);
const last = (m: EngineMod): number => m.tiers.length;
/** One rolled mod of each exclusion group on a side. */
const apart = (list: readonly EngineMod[], type: 'prefix' | 'suffix'): EngineMod[] => {
  const seen = new Set<string>();
  return list.filter((m) => { const f = data.mods.get(m.id)!.family; if (m.type !== type || m.source !== 'normal' || seen.has(f)) return false; seen.add(f); return true; });
};

describe('too many mods on a side', () => {
  const four = apart(boots, 'prefix').slice(0, 4).map((m) => ({ modId: m.id, tierDisplay: last(m) }));
  it('four prefixes on boots: says how many fit', () => {
    expect(four).toHaveLength(4);
    expect(ask(BOOTS, four)).toEqual({ k: 'cant.many.prefix', p: { wanted: 4, max: 3 } });
    expect(ask(BOOTS, four.slice(0, 3))).toBeUndefined();
  });
  it('a group counts as many as it needs', () => {
    const grouped = four.map((t, i) => (i < 2 ? { ...t, slot: 1, need: 1 } : t));
    expect(ask(BOOTS, grouped)).toBeUndefined();
    expect(ask(BOOTS, four.map((t, i) => (i < 2 ? { ...t, slot: 1, need: 2 } : t)))?.k).toBe('cant.many.prefix');
  });
  it('a jewel holds two a side, and Potent Liquid Contempt makes room for one more', () => {
    const id = [...data.bases.keys()].find((k) => data.bases.get(k)!.category === 'Jewels')!;
    const pre = apart(listOf(id), 'prefix').map((m) => ({ modId: m.id, tierDisplay: last(m) }));
    const room = data.bases.get(id)!.contempt === undefined ? 2 : 3;
    expect(ask(id, pre.slice(0, room))).toBeUndefined();
    expect(ask(id, pre.slice(0, room + 1))).toEqual({ k: 'cant.many.prefix', p: { wanted: room + 1, max: room } });
  });
  it('mods the page itself leaves okay are not counted', () => {
    expect(ask(BOOTS, four.map((t) => ({ ...t, okay: true as const })))).toBeUndefined();
  });
});

describe('a tier the item level can\'t roll', () => {
  const life = boots.find((m) => m.id === `${BOOTS}/IncreasedLife`)!;
  const speed = boots.find((m) => m.id === `${BOOTS}/MovementVelocity`)!;
  it('Movement Speed at tier 1 on a level 5 item: names the tier and the level it needs', () => {
    const needs = speed.tiers.find((t) => t.display === 1)!.ilvl;
    expect(ask(BOOTS, [{ modId: speed.id, tierDisplay: 1 }], 5)).toEqual({ k: 'cant.level', p: { mod: data.mods.get(speed.id)!.text!, tier: 1, needs, level: 5 } });
    expect(ask(BOOTS, [{ modId: speed.id, tierDisplay: 1 }], needs)).toBeUndefined();
    expect(ask(BOOTS, [{ modId: speed.id, tierDisplay: 1 }], needs - 1)?.k).toBe('cant.level');
  });
  it('a mod an essence also gives is asked at the lower of the two levels', () => {
    const t = life.tiers.find((x) => x.display === 4)!;
    const m = ask(BOOTS, [{ modId: life.id, tierDisplay: 4 }], 1);
    expect(m?.k).toBe('cant.level');
    expect(Number(m!.p!.needs)).toBeLessThanOrEqual(t.ilvl);
    expect(ask(BOOTS, [{ modId: life.id, tierDisplay: 4 }], Number(m!.p!.needs))).toBeUndefined();
  });
  it('in a group, only when too few of its mods are left', () => {
    const group = (need: number): Wanted[] => [{ modId: speed.id, tierDisplay: 1, slot: 1, need }, { modId: life.id, tierDisplay: last(life), slot: 1, need }];
    expect(ask(BOOTS, group(1), 5)).toBeUndefined();
    expect(ask(BOOTS, group(2), 5)?.k).toBe('cant.levelGroup');
  });
  it('a mod the held item has already needs no level', () => {
    const held = { baseId: BOOTS, level: 5, rarity: 'rare' as const, prefixes: [{ modId: speed.id, tierDisplay: 1 }], suffixes: [] };
    expect(ask(BOOTS, [{ modId: speed.id, tierDisplay: 1 }], 5, { held })).toBeUndefined();
  });
});

// Until 2026-12-31 no item level was asked of these, so the page worked out a craft no essence can finish.
describe('a mod a Perfect Essence or an Alloy puts on, on an item below its level', () => {
  const wand = listOf('Wands');
  const priced = (m: EngineMod): boolean => prices.currency[`essence:perfect:${m.id}`] !== undefined;
  const alone = (source: EngineMod['source']): EngineMod =>
    wand.find((m) => m.source === source && m.tiers[0]!.ilvl > 1 && twinsOf(m, wand).length === 0 && priced(m))!;
  /** The cost of the craft as the page asks for it, or undefined where the solver finds no way. */
  const costOf = (mod: EngineMod, level: number): number | undefined => {
    const v = runSolve({ data, prices }, { kind: 'lab', from: { baseId: 'Wands', level }, targets: withTwins([{ modId: mod.id, tierDisplay: 1 }], wand),
      spare: { prefixes: 3, suffixes: 3 }, effort: { maxMillis: Infinity, maxNodes: 200, maxSweeps: 10_000_000, solver: 'policy' } }).markov;
    return v.feasible && Number.isFinite(v.expectedCost) ? v.expectedCost : undefined;
  };

  for (const source of ['perfect', 'alloy'] as const) {
    it(`${source}: says the level it needs, exactly where the solver finds no way`, { timeout: 300_000 }, () => {
      const mod = alone(source);
      const needs = mod.tiers[0]!.ilvl;
      const want = [{ modId: mod.id, tierDisplay: 1 }];
      expect(ask('Wands', want, needs - 1)).toEqual({ k: 'cant.level', p: { mod: data.mods.get(mod.id)!.text!, tier: 1, needs, level: needs - 1 } });
      expect(ask('Wands', want, needs)).toBeUndefined();
      expect(costOf(mod, needs - 1)).toBeUndefined();
      expect(costOf(mod, needs)).toBeGreaterThan(0);
    });
  }

  // A rolled mod one of them also gives: the lower of the two levels, never the essence's alone nor none at all.
  const rolled = wand.find((m) => m.source === 'normal' && perfectTwinsOf(m, wand).some((x) => x.tiers[0]!.ilvl > 1))!;
  it('a rolled mod it also gives is asked at the lower of the two levels', () => {
    for (const t of rolled.tiers) {
      const want = [{ modId: rolled.id, tierDisplay: t.display }];
      const asked = withTwins(want, wand).map((x) => wand.find((m) => m.id === x.modId)!.tiers.filter((y) => y.display <= x.tierDisplay));
      const needs = Math.min(...asked.flat().map((y) => y.ilvl));
      expect(ask('Wands', want, needs)).toBeUndefined();
      if (needs > 1) expect(ask('Wands', want, needs - 1)?.p?.needs).toBe(needs);
    }
  });
  it('a held item with the essence\'s copy on needs no level for it', () => {
    const copy = perfectTwinsOf(rolled, wand).find((x) => x.tiers[0]!.ilvl > 1)!;
    const want = [{ modId: rolled.id, tierDisplay: withTwins([{ modId: copy.id, tierDisplay: 1 }], wand).find((x) => x.modId === rolled.id)!.tierDisplay }];
    const on = [{ modId: copy.id, tierDisplay: 1 }];
    const held = { baseId: 'Wands', level: 2, rarity: 'rare' as const, prefixes: rolled.type === 'prefix' ? on : [], suffixes: rolled.type === 'suffix' ? on : [] };
    expect(ask('Wands', want, 2)?.k).toBe('cant.level');
    expect(ask('Wands', want, 2, { held })).toBeUndefined();
  });
});

describe('two mods of one exclusion group', () => {
  const rolled = boots.filter((m) => m.source === 'normal' || m.source === 'desecrated');
  const lone = (m: EngineMod): boolean => !boots.some((x) => x.id !== m.id && x.text === m.text);
  const pairOf = (list: readonly EngineMod[]): [EngineMod, EngineMod] => {
    for (const a of list) for (const b of list) if (a.id < b.id && data.mods.get(a.id)!.family === data.mods.get(b.id)!.family) return [a, b];
    throw new Error('no pair');
  };
  it('says they can\'t be on one item, and not when they are a group', () => {
    const [a, b] = pairOf(rolled.filter(lone));
    const t = [{ modId: a.id, tierDisplay: last(a) }, { modId: b.id, tierDisplay: last(b) }];
    expect(ask(BOOTS, t)?.k).toBe('cant.pair');
    expect(ask(BOOTS, t.map((x) => ({ ...x, slot: 1, need: 1 })))).toBeUndefined();
  });
});
