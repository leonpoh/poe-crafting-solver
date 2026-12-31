import { describe, it, expect } from 'vitest';
import { loadPatch } from '../../engine/src/loadPatch.ts';
import { alchemyProbability, greaterExaltProbability } from '../../engine/src/probability.ts';
import { whiteItem } from '../../engine/src/item.ts';
import { loadFrozenPrices } from './frozenPrices.ts';
import { pricesForBase, type Prices } from './cost.ts';
import { createActionSpace, type ActionDef } from './markovActions.ts';
import { FLAG_NONE, decodeState, encodeState, sideIndexOf, type McTarget } from './markovState.ts';

// The Omen of Greater Exaltation and the Orb of Alchemy as MDP moves (2026-11-18). Each must give the
// odds the engine's own multi-draw recursion gives (`multiDrawProbability`, which the step planners
// use and which is Monte-Carlo validated), and must cost what the step planners charge.
const data = loadPatch('data/patches/0.5.0');
const frozen = loadFrozenPrices();
// Each test states the two prices it reads, and `unpriced` takes both off the sheet.
const priced: Prices = { ...frozen, currency: { ...frozen.currency, alchemy: 3 }, omens: { ...frozen.omens, OmenofGreaterExaltation: 20 } };
const { alchemy: _a, ...noAlchemy } = priced.currency;
const { OmenofGreaterExaltation: _g, ...noOmen } = priced.omens;
const unpriced: Prices = { ...priced, currency: noAlchemy, omens: noOmen };
const wands = data.bases.get('Wands')!;
const IDS = ['Wands/IncreasedMana', 'Wands/DamageGainedAsFire', 'Wands/Intelligence', 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon'];
const listOf = (ids: readonly string[]): McTarget[] => ids.map((id) => {
  const mod = data.mods.get(id)!;
  return { mods: [{ mod, minIndex: 0 }], type: mod.type, fractured: false }; // any tier
});
const space = (ids: readonly string[], prices: Prices) => {
  const list = listOf(ids);
  return createActionSpace({
    data, prices: pricesForBase(prices, wands), level: 82, pools: wands.pools, list,
    side: sideIndexOf(list), desecratable: false, bossTargetable: false,
  });
};
const all = (n: number) => (1 << n) - 1;
/** P(the move leaves every target on the item). */
const pAll = (a: ActionDef, n: number): number => {
  let p = 0;
  for (const [k, q] of a.dist) if (decodeState(k).present === all(n)) p += q;
  return p;
};
const total = (a: ActionDef): number => [...a.dist.values()].reduce((s, q) => s + q, 0);
const isGE = (a: ActionDef) => a.action.currency === 'exalt' && a.action.double === true;

describe('the Omen of Greater Exaltation in the MDP', () => {
  const ids = [IDS[0]!, IDS[2]!]; // a prefix and a suffix
  const emptyRare = decodeState(encodeState(0, 0, 0, 0, FLAG_NONE, 'rare'));
  it('lands both mods with the odds the engine gives two draws', () => {
    const ge = space(ids, priced).actionsOf(emptyRare).find((a) => isGE(a) && a.action.currency === 'exalt' && a.action.strength === 'base')!;
    expect(ge).toBeDefined();
    const want = greaterExaltProbability(data, { ...whiteItem(wands, 82), rarity: 'rare' }, ids.map((modId) => ({ modId })));
    expect(want).toBeGreaterThan(0);
    expect(pAll(ge, ids.length)).toBeCloseTo(want, 12);
    expect(total(ge)).toBeCloseTo(1, 12);
  });
  it('costs the orb plus the omen, and is never offered without a price or with one slot open', () => {
    const ge = space(ids, priced).actionsOf(emptyRare).find(isGE)!;
    expect(ge.cost).toBeCloseTo((frozen.currency['exalt'] ?? 0) + 20, 9);
    expect(space(ids, unpriced).actionsOf(emptyRare).some(isGE)).toBe(false);
    // Two junk prefixes and three junk suffixes: one slot left.
    const oneOpen = decodeState(encodeState(0, 0, 2, 3, FLAG_NONE, 'rare'));
    expect(space(ids, priced).actionsOf(oneOpen).some(isGE)).toBe(false);
  });
});

describe('the Orb of Alchemy in the MDP', () => {
  const white = decodeState(encodeState(0, 0, 0, 0, FLAG_NONE, 'normal'));
  const isAlch = (a: ActionDef) => a.action.currency === 'alchemy';
  it('turns a white item Rare with four mods, with the odds the engine gives four draws', () => {
    const alch = space(IDS, priced).actionsOf(white).find(isAlch)!;
    expect(alch).toBeDefined();
    const want = alchemyProbability(data, wands, IDS, { level: 82 });
    expect(want).toBeGreaterThan(0);
    expect(pAll(alch, IDS.length)).toBeCloseTo(want, 12);
    expect(total(alch)).toBeCloseTo(1, 12);
    for (const k of alch.dist.keys()) {
      const s = decodeState(k);
      expect(s.rarity).toBe('rare');
      let mods = s.jp + s.js;
      for (let i = 0; i < IDS.length; i++) if ((s.present >> i) & 1) mods++;
      expect(mods).toBe(4);
    }
  });
  it('costs an Orb of Alchemy, and is offered only where the sheet prices it', () => {
    expect(space(IDS, priced).actionsOf(white).find(isAlch)!.cost).toBe(3);
    expect(space(IDS, unpriced).actionsOf(white).some(isAlch)).toBe(false);
    const magic = decodeState(encodeState(0, 0, 1, 0, FLAG_NONE, 'magic'));
    expect(space(IDS, unpriced).actionsOf(magic).some(isAlch)).toBe(false);
    const rare = decodeState(encodeState(0, 0, 1, 0, FLAG_NONE, 'rare'));
    expect(space(IDS, priced).actionsOf(rare).some(isAlch)).toBe(false);
  });
  // "Upgrades a Normal or Magic item to a Rare item with 4 random modifiers … Current modifiers are not retained."
  it('works on a Magic item, whose own mods are gone: the same odds as on a white one (2026-12-26)', () => {
    const s = space(IDS, priced);
    const onWhite = s.actionsOf(white).find(isAlch)!.dist;
    for (const [present, blocked, jp, js] of [[0, 0, 1, 0], [0, 0, 1, 1], [1, 0, 0, 0], [0, 1, 0, 0]] as const) {
      const magic = decodeState(encodeState(present, blocked, jp, js, FLAG_NONE, 'magic'));
      const alch = s.actionsOf(magic).find(isAlch);
      expect(alch, `${present} ${blocked} ${jp} ${js}`).toBeDefined();
      expect([...alch!.dist].sort()).toEqual([...onWhite].sort());
    }
  });
});
