import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { markovFromItem, type MarkovOptions, type MarkovResult } from '../../packages/optimizer/src/markovFromItem.ts';
import { buildItemState, toTierTargets } from './engineMap.ts';

// The split's whole plan (markovSplit.ts step 5) copies each state's moves off the builds made before it rather than
// build them again (markovPriorMoves.ts, 2026-12-08). On a real craft, with what the synthetic fixtures lack: bone
// offers with their weighted candidate blocks and Omens of Abyssal Echoes, the Fracturing Orb, Perfect Essences,
// starting over, and no tolerance given (the solve reads its cheapest move for one). Every field the same to the
// last bit as the split that builds every move afresh (`copyBuiltMoves: false`). The frozen sheet with a cheap
// Fracturing Orb: the craft must fracture for step 5 to open anything, whatever today's prices.
const data = loadShippedPatch('data/patches/0.5.0');
const t = (id: string) => ({ modId: `Wands/${id}`, tierDisplay: 1 });

/** Every field, typed arrays and Maps element by element, -0 told apart. */
const plain = (r: MarkovResult): unknown => {
  const { plainValues: _pv, policy, ...rest } = r;
  const arr = (a: ArrayLike<number>): unknown[] => Array.from(a, (v) => (Object.is(v, -0) ? 'neg0' : v));
  const routes = rest.routes ? Object.fromEntries(Object.entries(rest.routes).map(([k, v]) => [k, ArrayBuffer.isView(v) ? arr(v as unknown as ArrayLike<number>) : v])) : undefined;
  return { ...rest, policy: [...policy], ...(routes ? { routes } : {}) };
};

describe('the whole plan copying moves off the builds before it, on a real Wand', () => {
  for (const [name, held, lock] of [
    ['prefixes held', { prefixes: [t('WandMoreSpellDamage')], suffixes: [] }, undefined],
    ['suffixes held', { prefixes: [], suffixes: [t('IncreasedCastSpeed')] }, undefined],
    ["prefixes held, Hinekora's Lock", { prefixes: [t('WandMoreSpellDamage')], suffixes: [] }, 2],
  ] as const) {
    it(`is the fresh build's answer to the last bit (${name})`, () => {
      // A Fracturing Orb cheap enough to play (the frozen sheet's is not), and a Lock where it is weighed. Cheaper still
      // beside the Lock: at 20 a bone on a full item (2026-12-26) finishes that craft for less without fracturing.
      const frozen = loadFrozenPrices();
      const prices = { ...frozen, currency: { ...frozen.currency, fracturing: lock === undefined ? 20 : 2, ...(lock === undefined ? {} : { hinekora_lock: lock }) } };
      const item = buildItemState(data, { baseId: 'Wands', level: 82, rarity: 'rare', ...held });
      const targets = toTierTargets(data, [t('WandMoreSpellDamage'), t('IncreasedCastSpeed')]);
      const opts: MarkovOptions = { solver: 'policy', fractureOrb: true, restartCost: 300, keepRoutes: true, spare: { prefixes: 2, suffixes: 2 } };
      const fresh = markovFromItem(data, prices, item, targets, { ...opts, copyBuiltMoves: false });
      const copied = markovFromItem(data, prices, item, targets, opts);
      // The craft this is about: a plan that fractures (so the whole plan opens locked states) and plays bone offers.
      const played = new Set([...fresh.policy.values()].map((a) => a.currency));
      expect(played.has('fracture')).toBe(true);
      expect(played.has('desecrate')).toBe(true);
      if (lock !== undefined) expect(played.has('lock')).toBe(true);
      expect(fresh.bound).toBe('exact');
      expect(Object.is(copied.expectedCost, fresh.expectedCost)).toBe(true);
      expect(plain(copied)).toEqual(plain(fresh));
    }, 300_000);
  }
});
