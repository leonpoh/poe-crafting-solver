import { describe, expect, it } from 'vitest';
import { decodeState } from '../../packages/optimizer/src/markovState.ts';
import { withPrices } from '../test/simplePage.tsx';
import type { EnginePolicyNode, PolicyMod } from './engineTypes.ts';
import { countedMoves, isCopy, movedMods } from './itemMoves.ts';
import { runSolve } from './solve.ts';

const LIGHT = '+#% to Lightning Resistance';
const made: PolicyMod = { id: 'essence', text: LIGHT, type: 'suffix', essence: true }, rolled: PolicyMod = { id: 'rolled', text: LIGHT, type: 'suffix' };
const node = (over: Partial<EnginePolicyNode>): EnginePolicyNode => ({
  key: 'k', present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: false, isGoal: false, depth: 1, visitRate: 0, expectedCost: 10, ...over,
});
const words = (from: EnginePolicyNode, to: EnginePolicyNode): string[] => {
  const m = movedMods(from, to);
  return [...m.landed.map((x) => `+${x.part} ${x.mod.id ?? x.mod.text}`), ...m.gone.map((x) => `-${x.part} ${x.mod.id ?? x.mod.text}`)];
};

describe('which mods a move moved', () => {
  it('goes by which mod it is, not by its words or what it counts as', () => {
    // The Essence's one is the second copy once the rolled one lands: it never moved.
    expect(words(node({ present: [made] }), node({ present: [rolled], obstacles: [made] }))).toEqual(['+want rolled']);
    expect(words(node({ present: [rolled], obstacles: [made] }), node({ present: [made] }))).toEqual(['-want rolled']);
    expect(words(node({ present: [made] }), node({ present: [rolled] }))).toEqual(['+want rolled', '-want essence']);
    expect(words(node({ present: [made], blocked: [rolled] }), node({ present: [made] }))).toEqual(['-low rolled']);
  });
  it('counts a mod that took the place of the same one as none won and none lost', () => {
    const counts = (a: EnginePolicyNode, b: EnginePolicyNode) => { const m = countedMoves(a, b); return [m.landed.map((x) => x.mod.id), m.gone.map((x) => x.mod.id)]; };
    expect(counts(node({ present: [made] }), node({ present: [rolled] }))).toEqual([[], []]);
    expect(counts(node({ present: [made] }), node({ present: [{ ...rolled, id: 'life', text: '+# to maximum Life' }] }))).toEqual([['life'], ['essence']]);
  });
  it('counts the rolled copy as none lost where the one that stays counts as wanted without it', () => {
    const both = node({ present: [rolled], obstacles: [made] });
    expect(isCopy(rolled, node({ present: [made] }), both)).toBe(true);
    expect(isCopy(rolled, node({ obstacles: [made] }), both)).toBe(false);
  });
  it('goes by what a group\'s Essence mod really is, not the name the solver keeps it under', () => {
    const wears = { id: 'essence', text: '+30% to Lightning Resistance', type: 'suffix' as const, essence: true as const };
    const roll = (id: string, name: string): PolicyMod => ({ id, text: `+#% to ${name} Resistance`, type: 'suffix' });
    const [cold, lightning] = [roll('cold', 'Cold'), roll('lightning', 'Lightning')];
    const really = (x: PolicyMod) => (x.essence ? ['+X% to Cold Resistance'] : undefined);
    const copy = (x: PolicyMod): boolean => isCopy(x, node({ present: [wears] }), node({ present: [wears, x] }), really);
    expect([copy(cold), copy(lightning)]).toEqual([true, false]);
  });
  it('one orb never lands two mods where the solver only calls a low roll by its twin\'s name', () => {
    // A low "Fire or Lightning" is Fire's until one of the two is on the item, and Lightning's then.
    const fire: PolicyMod = { id: 'fire', text: '+#% to Fire Resistance', type: 'suffix' };
    const one = node({ blocked: [fire] }), two = node({ present: [fire], blocked: [rolled] });
    const moves = (a: EnginePolicyNode, b: EnginePolicyNode, by: string) => { const m = countedMoves(a, b, by); return [m.landed.map((x) => `${x.part} ${x.mod.id}`), m.gone.map((x) => `${x.part} ${x.mod.id}`)]; };
    for (const by of ['Exalt', 'Chaos (Greater)', 'Desecrate + Omen of Light']) expect(moves(one, two, by), by).toEqual([['want fire'], []]);
    expect(moves(two, one, 'Chaos')).toEqual([[], ['want fire']]);
    // A low roll that really took another's place, and a reforge, which rolls every mod anew.
    expect(moves(one, node({ blocked: [rolled] }), 'Chaos')).toEqual([['low rolled'], ['low fire']]);
    expect(moves(one, two, 'Undying Hide (on a junk suffix)')[0]).toEqual(['want fire', 'low rolled']);
  });
  it('goes by the words in a plan saved before its mods had ids', () => {
    const bare = ({ id: _i, ...x }: PolicyMod): PolicyMod => x;
    expect(words(node({ present: [bare(made)] }), node({ present: [rolled, made] }))).toEqual(['+want rolled']);
    expect(words(node({ present: [bare(rolled)] }), node({ present: [bare(rolled), bare(rolled)] }))).toEqual([`+want ${LIGHT}`]);
  });
});

it('a finish says what landed on each real finished item, not on the one the goal is drawn as', () => {
  const engine = withPrices({});
  const t = (modId: string) => ({ modId: `Rings/${modId}`, tierDisplay: 4, slot: 1, need: 2 });
  const m = runSolve(engine, { kind: 'lab', from: { baseId: 'Rings', level: 80 }, targets: [t('FireResistance'), t('ChaosResistance'), t('Dexterity')], baseCost: 5, runes: [], effort: { maxMillis: 30_000, maxNodes: 50, stepRoutes: false } } as never).markov;
  const table = m.routes!, textOf = (id: string): string => engine.data.mods.get(id)!.text!, goals = m.edges.filter((e) => e.ends);
  expect(goals.length).toBeGreaterThan(0);
  for (const e of goals) {
    const i = table.keys.indexOf(e.from as never), was = decodeState(e.from as never).present, seen = new Map<string, number>();
    for (let k = table.outStart[i]!; k < table.outStart[i + 1]!; k++) {
      const j = table.outTo[k]!;
      if (!table.goal[j]) continue;
      const now = decodeState(table.keys[j]!).present;
      const on = table.positions.flatMap((ids, p) => ((now >> p) & 1 && !((was >> p) & 1) ? [textOf(ids[0]!)] : [])).join();
      seen.set(on, (seen.get(on) ?? 0) + table.outProb[k]!);
    }
    expect(new Map(e.ends!.map((x) => [x.landed.join(), x.prob]))).toEqual(seen);
    expect(e.ends!.reduce((a, x) => a + x.prob, 0)).toBeCloseTo(e.prob, 12);
  }
  expect(goals.some((e) => e.ends!.length > 1)).toBe(true);
});
