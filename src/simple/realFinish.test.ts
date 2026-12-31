import { describe, it, expect, vi } from 'vitest';
import { encodeState, withPend, type StateKey } from '../../packages/optimizer/src/markovState.ts';
import type { RouteTable } from '../../packages/optimizer/src/markovRoute.ts';
import type { Engine } from '../lib/engine.ts';
import type { EngineMarkovResult, EnginePolicyNode } from '../lib/engineTypes.ts';
import { alikeDrawn, finishReader, perWanted, type RealFinish } from './realFinish.ts';
import { blocksWanted } from './lowRoll.ts';

// WHAT ONLY THE PLAN'S TABLE SAYS about a card: which finishes the Lock's own orb makes, and the reroll line of each
// removal a bone makes on a full item. The drawn plan adds both up (2026-12-29).
/** The low rolls the drawn state of a key has. */
const lowOn = vi.hoisted(() => new Map<string, { id?: string; text: string; type: string }[]>());
vi.mock('../lib/engine.ts', () => ({ routeFor: (_: unknown, __: unknown, key: string) => ({ nodes: [{ key, present: [], blocked: lowOn.get(key) ?? [], junkPrefixes: 0, junkSuffixes: 2 }] }) }));

const start = encodeState(0, 0, 0, 0), clean = encodeState(1, 0, 0, 0), junky = encodeState(1, 0, 0, 1), miss = encodeState(0, 0, 1, 0);
const full = encodeState(0, 0, 3, 3), a = withPend(full, 0), b = withPend(full, 1);
/** A table of these states and moves: [from, to, chance, whether the Lock's orb is used on it]. */
function table(keys: StateKey[], moves: [StateKey, StateKey, number, 0 | 1][], line: Partial<Record<string, number>> = {}, uses = true): EngineMarkovResult {
  const sorted = keys.flatMap((k) => moves.filter((m) => m[0] === k));
  const outStart = [0];
  for (const k of keys) outStart.push(outStart.at(-1)! + moves.filter((m) => m[0] === k).length);
  const t = {
    keys, act: Int32Array.from(keys, () => -1), actions: [], actCost: new Float64Array(keys.length), positions: [['Life']], slotMasks: [1], obstacles: { prefix: 0, suffix: 0 },
    outStart: Int32Array.from(outStart), outTo: Int32Array.from(sorted, (m) => keys.indexOf(m[1])), outProb: Float64Array.from(sorted, (m) => m[2]),
    goal: Uint8Array.from(keys, (k) => (k === clean || k === junky ? 1 : 0)), rerollAbove: Float64Array.from(keys, (k) => line[k] ?? NaN),
    ...(uses ? { lockUsed: Uint8Array.from(sorted, (m) => m[3]) } : {}),
  } as unknown as RouteTable;
  return { nodes: [], routes: t } as unknown as EngineMarkovResult;
}
const eng = {} as Engine;

describe('finishReader', () => {
  const moves: [StateKey, StateKey, number, 0 | 1][] = [[start, clean, 0.1, 1], [start, junky, 0.2, 0], [start, miss, 0.7, 0]];

  it('tells the finishes the Lock\'s orb makes from those of the move made instead', () => {
    const { shown, other } = finishReader(eng, table([start, clean, junky, miss], moves))!.lock!(start)!;
    expect([shown.p, shown.fins.map((f) => f.key)]).toEqual([0.1, [clean]]);
    expect([other.p, other.fins.map((f) => f.key)]).toEqual([0.2, [junky]]);
  });

  // A Transcendent Alloy on a wand with a prefix and a suffix takes either off: one finish was drawn, at 100% (2026-12-29).
  it('gives each item that differs in the junk left beside the wanted mods, and one per set of wanted mods on request', () => {
    const fins = finishReader(eng, table([start, clean, junky, miss], moves))!(start);
    expect(fins.map((f) => [f.key, Math.round(f.share * 100)])).toEqual([[junky, 67], [clean, 33]]);
    expect(perWanted(fins).map((f) => [f.key, Math.round(f.share * 100)])).toEqual([[junky, 100]]);
  });

  it('says nothing where the plan has no such marks', () => {
    expect(finishReader(eng, table([start, clean, junky, miss], moves, {}, false))!.lock!(start)).toBeUndefined();
  });

  it('gives each item a full item\'s bone can leave the reroll lines of the removals before it', () => {
    const m = table([full, a, b, clean, miss], [[full, a, 0.5, 0], [full, b, 0.5, 0], [a, clean, 1, 0], [b, clean, 0.4, 0], [b, miss, 0.6, 0]], { [a]: 7 });
    const bars = finishReader(eng, m)!.bars!(full);
    // The second removal is never rerolled, so any offer after it is kept.
    expect(bars.get(clean)).toEqual([7, Infinity]);
    expect(bars.get(miss)).toEqual([Infinity]);
  });

  // "Anything except mods I don't want" on a Focus: Greater Essence of Sorcery's mod is one of the three okay prefixes, and a
  // card holding it beside another okay one said "1 of 3 wanted mods" and "Only one prefix slot left for two mods" (2026-12-29).
  it('counts an okay Essence\'s mod, and every mod a group needs', () => {
    const okay = { text: 'Any okay prefix', type: 'prefix', okay: true };
    const all = encodeState(0b1110, 0, 0, 0), k = (present: number) => encodeState(present, 0, 0, 0);
    const keys = [k(0), k(0b1000), k(0b1010), k(0b0011), all, k(0b0110)];
    const m = table(keys, []);
    const mods = new Map([['Speed', { text: '#% increased Attack Speed', type: 'suffix' }], ['Sorcery', { text: '#% more Spell Damage', type: 'prefix', source: 'essence' }]]);
    const routes = { ...m.routes!, positions: [['Speed'], ['Foci/Okay_prefix_1'], ['Foci/Okay_prefix_2'], ['Sorcery']], slotMasks: [0b0001, 0b1110],
      goal: Uint8Array.from(keys, (x) => (x === all ? 1 : 0)) } as unknown as RouteTable;
    const slots = finishReader({ data: { mods } } as unknown as Engine, { ...m, routes })!.slots!;
    const speed = [{ text: '#% increased Attack Speed', type: 'suffix' }];
    expect(slots(k(0))).toEqual([speed, [okay], [okay], [okay]]);
    expect(slots(k(0b1000))).toEqual([speed, [okay], [okay]]);
    expect(slots(k(0b1010))).toEqual([speed, [okay]]);
    expect(slots(k(0b0011))).toEqual([[okay], [okay]]);
  });

  // Boots that want Fire and Cold: with the Cold on, a card called the low Fire "Junk: low Fire Resistance", as if it blocked nothing.
  it('says a low roll blocks a mod the item still needs, and only that', () => {
    const mods = new Map(['Fire', 'Cold'].map((id) => [id, { text: `+#% to ${id} Resistance`, type: 'suffix' }]));
    const fireLow = encodeState(0b10, 0b01, 0, 0);
    const m = table([fireLow, encodeState(0, 0b01, 0, 0)], []);
    const read = (slotMasks: number[], flux?: object) => finishReader({ data: { mods } } as unknown as Engine,
      { ...m, flux, routes: { ...m.routes!, positions: [['Fire'], ['Cold']], slotMasks, goal: new Uint8Array(2) } } as unknown as Parameters<typeof finishReader>[1])!.blocks!;
    const fire = { text: '+#% to Fire Resistance', type: 'suffix' } as const;
    expect(read([0b01, 0b10])(fireLow, fire)).toBe(true);
    // Any 1 of the two, and the Cold is on.
    expect(read([0b11])(fireLow, fire)).toBe(false);
    // Fire asked for, and a Flux turns the Cold into it: not beside a low Fire.
    expect(read([0b11], { wanted: 'Fire', members: ['Cold'] })(fireLow, fire)).toBe(true);
    expect(read([0b11], { wanted: 'Cold', members: ['Fire'] })(fireLow, fire)).toBe(false);
  });

  // A ring held with a low Fire Resistance from an Essence: "blocks yours", and the same card's Exalted Orb landed the Fire beside it.
  it('says a low roll of an Essence\'s copy blocks nothing while the rolled mod can land beside it', () => {
    const mods = new Map([['Fire', 'normal'], ['Made', 'essence']].map(([id, source]) => [id, { text: '+#% to Fire Resistance', type: 'suffix', source }]));
    const madeLow = encodeState(0, 0b10, 0, 0), made = { text: '+#% to Fire Resistance', type: 'suffix', essence: true } as const;
    const m = table([madeLow, encodeState(0, 0b01, 0, 0)], []);
    const read = (positions: string[][], slotMasks: number[]) => finishReader({ data: { mods } } as unknown as Engine,
      { ...m, routes: { ...m.routes!, positions, slotMasks, goal: new Uint8Array(2) } })!;
    const both = read([['Fire'], ['Made']], [0b11]);
    expect(both.blocks!(madeLow, made)).toBe(false);
    expect(blocksWanted(made, both.slots!(madeLow), () => ['Fire'])).toBe(false);
    expect(both.blocks!(madeLow, { text: made.text, type: 'suffix' })).toBe(true);
    // Only the Essence's is asked for: the low one is in its way.
    const alone = read([['Fire'], ['Made']], [0b10]);
    expect(alone.blocks!(madeLow, made)).toBe(true);
    expect(blocksWanted(made, alone.slots!(madeLow), () => ['Fire'])).toBe(true);
  });

  // "Any 1 of Fire or Lightning" at one tier: the solver keeps "Lightning beside a low Fire" as Fire beside a low Lightning, and the
  // cards named the Fire (a Vile Robe's Exalted Orb took the low Fire off, landed a Fire and landed a low Lightning).
  it('names the mods of a group it keeps as one together, and only those', () => {
    const mod = (id: string, weights: number[]) => [id, { text: `+#% to ${id}`, type: 'suffix', source: 'normal', tiers: weights.map((weight, i) => ({ ilvl: i + 1, weight })) }] as const;
    const read = (weights: number[], keys: StateKey[]) => {
      const m = table(keys, []);
      const routes = { ...m.routes!, positions: [['Fire'], ['Lightning'], ['Life']], slotMasks: [0b011, 0b100] } as unknown as RouteTable;
      return [...finishReader({ data: { mods: new Map([mod('Fire', [10, 5]), mod('Lightning', weights), mod('Life', [10, 5])]) } } as unknown as Engine, { ...m, routes })!.twins!];
    };
    const both = ['+#% to Fire', '+#% to Lightning'].map((t) => t.replace('+#', '+X'));
    // Fire at its tier or low, a Lightning only ever beside one as good: the solver keeps them as one.
    const folded = [encodeState(0b001, 0, 0, 0), encodeState(0b001, 0b010, 0, 0), encodeState(0, 0b001, 0, 0), encodeState(0b011, 0, 0, 0)];
    expect(read([10, 5], folded).map(([, all]) => all.length)).toEqual([2, 2]);
    expect(new Set(read([10, 5], folded).map(([t]) => t.replace('#', 'X')))).toEqual(new Set(both.map((t) => t.replace('#', 'X'))));
    // A state with the Lightning alone, other odds, or a Lightning never seen: each by its own name.
    expect(read([10, 5], [...folded, encodeState(0b010, 0, 0, 0)])).toEqual([]);
    expect(read([10, 4], folded)).toEqual([]);
    expect(read([10, 5], [encodeState(0b001, 0, 0, 0), encodeState(0, 0b001, 0, 0)])).toEqual([]);
  });

  // A shield's bone: with Cold on, a low Fire counts as junk, so both removals end as one state, and the list for the low Fire had no
  // Cold on it (2026-12-30).
  it('tells a finish after a low roll came off from one after junk did', () => {
    const from = encodeState(0, 2, 0, 2), end = encodeState(1, 0, 0, 2);
    const lowOff = withPend(encodeState(0, 0, 0, 2), 1), junkOff = withPend(encodeState(0, 2, 0, 1), 1);
    lowOn.set(from, [{ id: 'Fire', text: 'low Fire', type: 'suffix' }]);
    const m = table([from, lowOff, junkOff, end], [[from, lowOff, 0.4, 0], [from, junkOff, 0.6, 0], [lowOff, end, 1, 0], [junkOff, end, 1, 0]], {}, false);
    Object.assign(m.routes!, { act: Int32Array.from([0, -1, -1, -1]), actions: [{ currency: 'desecrate', side: 'suffix', over: 3 }], positions: [['Cold'], ['Fire']], slotMasks: [1], goal: Uint8Array.from([0, 0, 0, 1]) });
    const fins = finishReader({ data: { mods: new Map([['Fire', { text: 'low Fire' }]]) } } as unknown as Engine, m)!(from);
    const seen = (fs: readonly RealFinish[]) => fs.map((f) => [Number(f.share.toFixed(3)), f.node.blocked.map((x) => x.text).join(), f.node.junkSuffixes]);
    expect(seen(fins)).toEqual([[0.6, 'low Fire', 1], [0.4, '', 2]]);
    expect(seen(perWanted(fins))).toEqual(seen(fins));
    expect(alikeDrawn(fins)).toHaveLength(2);
  });

  // "Any 1 of Fire or Lightning": with a low Fire on the item, the solver keeps the Fire a bone lands as Fire beside a low LIGHTNING. The
  // low Fire was added to that again, so a Spike Trap's bone was drawn taking two junk mods off and landing two (2026-12-30).
  it('keeps one low roll beside a mod it can\'t tell from it, not two', () => {
    const from = encodeState(0, 0b01, 0, 2), end = encodeState(0b01, 0b10, 0, 1), junkOff = withPend(encodeState(0, 0b01, 0, 1), 1);
    const mod = (id: string) => [id, { text: `low ${id}`, type: 'suffix', source: 'normal', tiers: [{ ilvl: 1, weight: 10 }, { ilvl: 2, weight: 5 }] }] as const;
    lowOn.set(from, [{ id: 'Fire', text: 'low Fire', type: 'suffix' }]);
    lowOn.set(end, [{ text: 'low Lightning', type: 'suffix' }]);
    const m = table([from, junkOff, end], [[from, junkOff, 1, 0], [junkOff, end, 1, 0]], {}, false);
    Object.assign(m.routes!, { act: Int32Array.from([0, -1, -1]), actions: [{ currency: 'desecrate', side: 'suffix', over: 3 }], positions: [['Fire'], ['Lightning']], slotMasks: [0b11], goal: Uint8Array.from([0, 0, 1]) });
    const [fin, ...more] = finishReader({ data: { mods: new Map([mod('Fire'), mod('Lightning')]) } } as unknown as Engine, m)!(from);
    expect(more).toEqual([]);
    // Its junk is the drawn state's own (two, in this file's stand-in for `routeFor`): none of it is that low roll.
    expect([fin!.node.blocked.map((x) => x.text), fin!.node.junkSuffixes]).toEqual([['low Lightning'], 2]);
  });

  // "Any 1 of" two mods only a bone makes: the card named one, told the player to reroll the other away, and gave the chance of both
  // as that one's (2026-12-30). One bone's mod an item, so the table never holds the two together.
  it('names two desecrated mods it keeps as one together, where one boss has both', () => {
    const mod = (id: string, boss: string) => [id, { id, text: `#% ${id}`, type: 'suffix', source: 'desecrated', tags: [boss], tiers: [{ ilvl: 65, weight: 2500 }] }] as const;
    const read = (boss: string, keys: StateKey[]) => {
      const m = table(keys, []);
      const routes = { ...m.routes!, positions: [['Deflect'], ['Crit']], slotMasks: [0b11] } as unknown as RouteTable;
      return [...finishReader({ data: { mods: new Map([mod('Deflect', 'ulaman_mod'), mod('Crit', boss)]) } } as unknown as Engine, { ...m, routes })!.twins!];
    };
    const folded = [encodeState(0, 0, 1, 2), encodeState(0b01, 0, 0, 2)], apart = [...folded, encodeState(0b10, 0, 0, 2)];
    expect(read('ulaman_mod', folded).map(([, all]) => all.length)).toEqual([2, 2]);
    // Both drawn by name, or another boss's mod: each by its own.
    expect(read('ulaman_mod', apart)).toEqual([]);
    expect(read('kurgal_mod', folded)).toEqual([]);
  });

  // "Any 1 of Cold or Lightning" where the Lightning's essence is the cheaper: the solver keeps both essences' mods as the Cold's,
  // and a Greater Essence of Grounding was drawn making a Cold Resistance.
  it('says which mod the plan\'s essence makes, whatever the solver calls it', () => {
    const mod = (id: string, source: string) => [id, { text: `+#% to ${id}`, type: 'suffix', source, tiers: [{ ilvl: 1, weight: 0 }] }] as const;
    const data = { mods: new Map([mod('Cold', 'normal'), ['EssCold', { ...mod('Cold', 'essence')[1] }], ['EssLightning', { ...mod('Lightning', 'essence')[1] }]] as never) };
    const read = (...targets: string[]) => {
      const m = { ...table([start, clean], [[start, clean, 1, 0]]), nodes: [{ key: start }] as never };
      const routes = { ...m.routes!, positions: [['Cold'], ['EssCold'], ['EssLightning']], slotMasks: [0b111], act: Int32Array.from([0, targets.length - 1]),
        actions: targets.map((target) => ({ currency: 'essence', target, tierIndex: 0, level: 'GREATER' })) } as unknown as RouteTable;
      return finishReader({ data } as unknown as Engine, { ...m, routes })!;
    };
    expect(read('EssLightning').essences!.get('+X% to Cold')).toEqual(['+X% to Lightning']);
    expect(read('EssLightning').forces!(start)).toBe('+X% to Lightning');
    // The other essence is the move of an item the plan never reaches.
    expect(read('EssLightning', 'EssCold').essences!.get('+X% to Cold')).toEqual(['+X% to Lightning']);
    expect(read('EssCold').essences!.get('+X% to Cold')).toBeUndefined();
  });
});

// A Regal Orb on a focus with the Cold asked for: "Junk suffix" at 39%, and "Junk suffix" again at 13% for a low Fire (2026-12-29).
describe('alikeDrawn', () => {
  const cold = { text: '+#% to Cold Resistance', type: 'suffix' as const, tier: 2 }, fire = { text: '+#% to Fire Resistance', type: 'suffix' as const, tier: 2 };
  const fin = (key: string, share: number, o: Partial<EnginePolicyNode>): RealFinish => {
    const node = { key, rarity: 'rare', present: [cold], blocked: [], junkPrefixes: 0, junkSuffixes: 0, ...o } as unknown as EnginePolicyNode;
    return { key, share, node, finished: node };
  };
  const drawn = (fins: RealFinish[], later?: 'prefix' | 'suffix') => alikeDrawn(fins, later).map((f) => [f.key, Math.round(f.share * 100)]);

  it('gives a low roll and other junk beside the finished mods one result, the likelier one, and keeps every other item apart', () => {
    const fins = [fin('prefix', 0.43, { junkPrefixes: 1 }), fin('junk', 0.39, { junkSuffixes: 1 }), fin('low', 0.13, { blocked: [fire] }), fin('both', 0.05, { present: [cold, fire] })];
    expect(drawn(fins)).toEqual([['prefix', 43], ['junk', 52], ['both', 5]]);
    // On the side the next part crafts, one reads "for part 2" and the other "Junk suffix".
    expect(drawn(fins, 'suffix')).toEqual([['prefix', 43], ['junk', 39], ['low', 13], ['both', 5]]);
    expect(drawn([fins[1]!, fin('carved', 0.13, { junkSuffixes: 1, desecratedJunk: 'suffix' })])).toHaveLength(2);
  });
});
