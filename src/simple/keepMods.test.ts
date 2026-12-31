import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import type { EngineMod } from '../lib/engineTypes.ts';
import { keepMods, offeredMods } from './keepMods.ts';
import { membersOf, pseudoTargets } from './pseudo.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const listOf = (base: string): EngineMod[] => { const m = offeredMods(data, base, []); return [...m.prefixes, ...m.suffixes]; };
const boots = listOf('Boots_dex_int'), rings = listOf('Rings');
const by = (list: readonly EngineMod[], text: RegExp, source = 'normal'): EngineMod => {
  const m = list.find((x) => text.test(x.text) && x.source === source);
  if (!m) throw new Error(`no ${text}`);
  return m;
};

describe('another kind of base keeps the mods it can have', () => {
  it('keeps a mod the new base has, as its own mod, and names one it does not have', () => {
    const fire = by(boots, /^\+#% to Fire Resistance$/), speed = by(boots, /Movement Speed/);
    const { targets, left } = keepMods([{ modId: speed.id, tierDisplay: 2 }, { modId: fire.id, tierDisplay: 3 }], boots, rings);
    expect(targets).toEqual([{ modId: by(rings, /^\+#% to Fire Resistance$/).id, tierDisplay: 3 }]);
    expect(left.map((t) => t.modId)).toEqual([speed.id]);
  });

  it('keeps the number asked for, not the tier\'s name, and drops a mod that never reaches it there', () => {
    const life = by(boots, /^\+# to maximum Life$/), ringLife = by(rings, /^\+# to maximum Life$/);
    const low = (m: EngineMod, tier: number): number => Number(/\d+/.exec(m.tiers.find((t) => t.display === tier)!.range)![0]);
    for (const t of life.tiers) {
      const { targets, left } = keepMods([{ modId: life.id, tierDisplay: t.display }], boots, rings);
      const kept = targets[0];
      if (kept) expect(low(rings.find((m) => m.id === kept.modId)!, kept.tierDisplay)).toBeGreaterThanOrEqual(low(life, t.display));
      else expect(low(life, t.display)).toBeGreaterThan(low(ringLife, 1));
      expect(targets.length + left.length).toBe(1);
    }
  });

  it('a group that loses a mod asks for what is left of it, and one mod left is no group', () => {
    const fire = by(boots, /^\+#% to Fire Resistance$/), cold = by(boots, /^\+#% to Cold Resistance$/);
    const amulets = listOf('Amulets');
    const only = amulets.filter((m) => m.text !== cold.text);
    const { targets } = keepMods([{ modId: fire.id, tierDisplay: 3, slot: 1, need: 1 }, { modId: cold.id, tierDisplay: 3, slot: 1, need: 1 }], boots, only);
    expect(targets).toEqual([{ modId: by(amulets, /^\+#% to Fire Resistance$/).id, tierDisplay: 3 }]);
  });

  it('a total resistance is asked again of the mods that give it on the new base', () => {
    const asked = pseudoTargets(membersOf(rings, 'Fire'), 20).map((t) => ({ ...t, slot: 1, need: 1, pseudo: { el: 'Fire' as const, min: 20 } }));
    const amulets = listOf('Amulets');
    const { targets, left } = keepMods(asked, rings, amulets);
    expect(left).toEqual([]);
    expect(targets.map((t) => t.modId)).toEqual(pseudoTargets(membersOf(amulets, 'Fire'), 20).map((t) => t.modId));
    expect(keepMods(asked, rings, boots.filter((m) => !/Resistance/.test(m.text)))).toMatchObject({ targets: [], left: [{ pseudo: { min: 20 } }] });
  });
});
