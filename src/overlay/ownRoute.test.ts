import { it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import { AND } from '../simple/carry.ts';
import { endedAs, thrownOut, type OverlayStage } from './ownRoute.ts';

// Part 1 wants the Life and calls every suffix junk. A Fire Resistance that landed on the way is one part 2 wants: read as
// junk, the finished item was on no card of part 2, which stayed on whatever card it was left on (2026-12-29).
const data = loadShippedPatch('data/patches/0.5.0');
const T = (id: string, tierDisplay = 4) => ({ modId: `Body_Armours_str/${id}`, tierDisplay });
const LIFE = T('IncreasedLife', 8), FIRE = T('FireResistance'), COLD = T('ColdResistance');
const words = (t: { modId: string }) => ({ text: data.mods.get(t.modId)!.text!, type: data.mods.get(t.modId)!.type });
const node = (key: string, held: readonly { modId: string }[], junkSuffixes: number, over: object = {}) => ({
  key, rarity: 'rare', present: held.map(words), blocked: [], junkPrefixes: 0, junkSuffixes, isStart: false, isGoal: false, ...over,
});
const plan = (nodes: object[], edges: object[] = []) => ({ nodes, edges }) as unknown as EngineMarkovResult;
const req = (...targets: object[]) => ({ kind: 'item', item: { baseId: 'Body_Armours_str', level: 82, rarity: 'rare', prefixes: [], suffixes: [] }, targets, runes: [], spare: { prefixes: 2, suffixes: 3 } }) as unknown as OverlayStage['req'];
const item = (...mods: string[]) => ['Item Class: Body Armours', 'Rarity: Rare', 'Doom Shell', 'Champion Cuirass', '--------', 'Item Level: 82', '--------', '{ Prefix Modifier "Robust" (Tier: 8) }', '+75 to maximum Life', ...mods].join('\n');
const FIRE_ON = '{ Suffix Modifier "of the Volcano" (Tier: 3) }\n+31% to Fire Resistance', COLD_ON = '{ Suffix Modifier "of the Polar Bear" (Tier: 3) }\n+31% to Cold Resistance';

const asked: (string | undefined)[] = [];
const first: OverlayStage = { req: req(LIFE), plans: [plan([node('magic', [], 0), node('done', [LIFE], 0, { isGoal: true })], [{ from: 'magic', to: 'done' }])] };
const second: OverlayStage = {
  req: req(LIFE, FIRE, COLD), plans: [plan([node('start', [LIFE], 0, { isStart: true })])],
  fromEnding: (_key, yours, shown) => {
    asked.push(yours);
    const held = [FIRE, COLD].filter((t) => yours?.split(AND).includes(t.modId));
    return plan([node(`with ${held.length}`, [LIFE, ...held], shown!.js - held.length)]);
  },
};
const at = { stage: 0, plan: 0, key: 'done' };

it('opens part 2 on the item with a mod of part 2 that landed early', () => {
  expect(endedAs(data, [first, second], item(FIRE_ON), at, { jp: 0, js: 1 })).toMatchObject({ ended: { how: { from: 'magic', yours: FIRE.modId } }, next: { stage: 1, key: 'with 1' } });
});

it('and with two of them', () => {
  expect(endedAs(data, [first, second], item(FIRE_ON, COLD_ON), at, { jp: 0, js: 2 })?.next.key).toBe('with 2');
});

// The strip says "Starting over is cheaper" there: it asks for this very junk, as the likeliest finish may be another item (2026-12-30).
it('says that part 2 throws a finished item away, asked for the junk that item holds', () => {
  const heard: unknown[] = [];
  const over = (key: string, yours?: string, shown?: unknown, exact?: boolean): boolean => { heard.push({ key, yours, shown, exact }); return true; };
  const gives = { ...second, fromEnding: Object.assign(() => null, { over }) };
  expect(thrownOut(data, [first, gives], item(), at, { jp: 0, js: 1 })).toBe(true);
  expect(heard).toEqual([{ key: 'magic', yours: undefined, shown: { jp: 0, js: 1 }, exact: true }]);
  expect(thrownOut(data, [first, second], item(), at, { jp: 0, js: 1 })).toBe(false);
});

// A Fire Resistance too low for part 2 was drawn as "Junk suffix", with an Exalted Orb to add the Fire it blocks: part 2's plan has
// a card for that very item, and it says a Chaos Orb (2026-12-30, a Fine Belt).
it('draws part 2 from the item with its low roll, where the card it is on calls it plain junk', () => {
  const LOW = '{ Suffix Modifier "of the Whelpling" (Tier: 8) }\n+7% to Fire Resistance';
  const shown: unknown[] = [];
  const route = (low: boolean) => plan([node(low ? 'low' : 'junk', [LIFE], low ? 0 : 1, low ? { blocked: [words(FIRE)] } : {})]);
  const next = (knows: boolean): OverlayStage => ({ ...second, plans: [route(false)], fromEnding: (_key, _yours, how) => { shown.push(how); return route(knows && how?.low !== undefined); } });
  const on = { stage: 1, plan: 0, key: 'junk' };
  expect(endedAs(data, [first, next(true)], item(LOW), at, { jp: 0, js: 1 }, undefined, on)?.next).toMatchObject({ stage: 1, key: 'low' });
  expect(shown[0]).toEqual({ jp: 0, js: 1, low: [FIRE.modId] });
  // Nothing better than the card it is on: that one stays, as for an item with no low roll of such a mod.
  expect(endedAs(data, [first, next(false)], item(LOW), at, { jp: 0, js: 1 }, undefined, on)).toBeUndefined();
  shown.length = 0;
  expect(endedAs(data, [first, next(true)], item('{ Suffix Modifier "of the Volcano" (Tier: 3) }\n+31% to Fire Resistance'), at, { jp: 0, js: 1 }, undefined, on)).toBeUndefined();
  expect(shown).toEqual([]);
});

// The same for a Cold Resistance where a Flux would have made it that Fire Resistance: the plan has a card for it too (2026-12-30).
it('and with a low roll of a resistance a Flux turns into the wanted one', () => {
  const LOW = '{ Suffix Modifier "of the Seal" (Tier: 8) }\n+7% to Cold Resistance';
  const flux = { name: 'Blazing Flux', key: 'flux:fire', price: 1, wanted: FIRE.modId, members: [COLD.modId], estimate: true };
  const shown: unknown[] = [];
  const part2 = (withFlux: boolean): OverlayStage => ({
    req: req(LIFE, FIRE), plans: [{ ...plan([node('junk', [LIFE], 1)]), ...(withFlux ? { flux } : {}) }],
    fromEnding: (_key, _yours, how) => { shown.push(how); return plan([node('low', [LIFE], 0, { blocked: [words(COLD)] })]); },
  });
  const on = { stage: 1, plan: 0, key: 'junk' };
  expect(endedAs(data, [first, part2(true)], item(LOW), at, { jp: 0, js: 1 }, undefined, on)?.next).toMatchObject({ stage: 1, key: 'low' });
  expect(shown[0]).toEqual({ jp: 0, js: 1, low: [COLD.modId] });
  expect(endedAs(data, [first, part2(false)], item(LOW), at, { jp: 0, js: 1 }, undefined, on)).toBeUndefined();
});
