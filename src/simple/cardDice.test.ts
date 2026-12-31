import { describe, expect, it } from 'vitest';
import { limitsOf } from '../../packages/engine/src/item.ts';
import { itemFamilies } from '../../packages/engine/src/pool.ts';
import { moveOutcomes, type EmuMove } from '../../packages/engine/src/emulate.ts';
import type { ItemState, PlacedMod } from '../../packages/engine/src/types.ts';
import { listMods } from '../lib/engine.ts';
import { toTierTargets } from '../lib/engineMap.ts';
import type { EnginePolicyNode } from '../lib/engineTypes.ts';
import { runSolve, type SolveRequest } from '../lib/solve.ts';
import { cardsAgainstDice } from '../test/cardDice.ts';
import { cardSentences, leftEnglish } from '../test/leftEnglish.ts';
import { readCards } from '../test/readCards.ts';
import { withPrices } from '../test/simplePage.tsx';
import { desecrationBoneFor } from '../../packages/engine/src/probability.ts';
import { setBoneKind } from './words.ts';
import { landedTexts, removedTexts, type Did } from './cardFacts.ts';
import { withTwins } from './essenceTwins.ts';
import { withOrbOptions } from './orbOptions.ts';

// THE CARDS AGAINST THE SIMULATOR'S DICE. The item on a card is made for real and the card's orb is used on it (emulate.ts lists every
// result with its chance): what the card says lands or comes off, and how often, must be what the dice say. An orb that adds a mod is
// checked where the item holds nothing but wanted mods: which junk is on an item changes the odds a little, and the plan doesn't track it.
const engine = withPrices({});
const effort = { maxMillis: 120_000, maxNodes: 50, stepRoutes: false } as const;
const targets = (base: string, ...mods: [string, number][]) => mods.map(([m, tierDisplay]) => ({ modId: `${base}/${m}`, tierDisplay }));
const from = (baseId: string, ...mods: [string, number][]): SolveRequest => ({ kind: 'lab', from: { baseId, level: 82 }, targets: targets(baseId, ...mods), runes: [], baseCost: 200, effort });
const CRAFTS: Record<string, SolveRequest> = {
  boots: from('Boots_dex', ['MovementVelocity', 4], ['FireResistance', 4]),
  wand: from('Wands', ['WandMoreSpellDamage', 6], ['IncreasedCastSpeed', 5]),
  ring: from('Rings', ['IncreasedLife', 4], ['FireResistance', 4], ['ColdResistance', 4]),
};
const ADDS = { Transmute: 'transmute', Augment: 'augment', Regal: 'regal', Exalt: 'exalt' } as const;

/** The card's orb as the dice know it; undefined for a move with an omen, or none of these. */
function moveOf(label: string): EmuMove | undefined {
  const m = /^(Transmute|Augment|Regal|Exalt|Annul)(?: \((Greater|Perfect)\))?$/.exec(label);
  if (!m) return undefined;
  return m[1] === 'Annul' ? { kind: 'annul' } : { kind: ADDS[m[1] as keyof typeof ADDS], tier: m[2] === 'Greater' ? 'greater' : m[2] === 'Perfect' ? 'perfect' : 'base' };
}
const plain = (n: EnginePolicyNode): boolean => !n.obstacles?.length && !n.blocked.length && !n.fracturedTarget && !n.fracturedJunk && !n.desecratedTarget && !n.desecratedJunk
  && !n.craftedTarget && !n.craftedJunk && !n.allowedMod && !n.abyssMark && !n.present.some((x) => x.essence);

describe('what a card says an orb does is what the simulator’s dice do', () => {
  it.each(Object.entries(CRAFTS))('%s', (_, req) => {
    const base = engine.data.bases.get((req as { from: { baseId: string } }).from.baseId)!;
    const wanted = toTierTargets(engine.data, req.targets).map((t) => ({ modId: t.modId, min: t.minTierIndex ?? 0, mod: engine.data.mods.get(t.modId)!, text: engine.data.mods.get(t.modId)!.text ?? '' }));
    const byText = new Map(wanted.map((t) => [t.text, t]));
    const mine = new Set(wanted.flatMap((t) => [...itemFamilies(engine.data, { base, level: 82, rarity: 'rare', prefixes: [], suffixes: [{ modId: t.modId, tierName: t.mod.tiers[0]!.name }] })]));
    /** Real mods to stand for the junk: none of a wanted mod's family, one of each family. */
    const junk = (side: 'prefix' | 'suffix', n: number): PlacedMod[] => {
      const used = new Set(mine), out: PlacedMod[] = [];
      for (const id of base.pools.normal[side === 'prefix' ? 'prefixes' : 'suffixes']) {
        const x = engine.data.mods.get(id)!;
        const placed = { modId: x.id, tierName: x.tiers[0]!.name };
        const fam = [...itemFamilies(engine.data, { base, level: 82, rarity: 'rare', prefixes: [placed], suffixes: [] })];
        if (out.length === n || fam.some((f) => used.has(f))) continue;
        fam.forEach((f) => used.add(f)); out.push(placed);
      }
      expect(out).toHaveLength(n);
      return out;
    };
    const real = (n: EnginePolicyNode): ItemState => {
      const on = (side: 'prefix' | 'suffix') => n.present.filter((x) => x.type === side).map((x) => { const t = byText.get(x.text)!; return { modId: t.modId, tierName: t.mod.tiers.at(-1)!.name }; });
      return { base, level: 82, rarity: n.rarity, prefixes: [...on('prefix'), ...junk('prefix', n.junkPrefixes)], suffixes: [...on('suffix'), ...junk('suffix', n.junkSuffixes)] };
    };
    let adds = 0, takes = 0;
    for (const { spot, step: s, card } of readCards(engine, runSolve(engine, req).markov, { prefixes: 3, suffixes: 3 }).values()) {
      const move = moveOf(s.label);
      if (!move || !plain(s.node) || s.node.present.some((x) => !byText.has(x.text)) || (move.kind !== 'annul' && s.node.junkPrefixes + s.node.junkSuffixes > 0)) continue;
      const dice = moveOutcomes(engine.data, real(s.node), move);
      const said = (on: (d: Did) => readonly string[], text: string) => card.results.reduce((t, r) => t + (on(r.did).includes(text) ? r.p : 0), 0);
      const at = `card ${spot}, ${s.label}`;
      for (const t of wanted) {
        if (move.kind === 'annul') {
          expect(said((d) => removedTexts(d, 'want'), t.text), `${at}: ${t.text} comes off`).toBeCloseTo(dice.reduce((p, o) => p + (o.removed!.modId === t.modId ? o.p : 0), 0), 9);
          continue;
        }
        const good = (name: string): boolean => t.mod.tiers.findIndex((x) => x.name === name) >= t.min;
        const p = (ok: boolean) => dice.reduce((q, o) => q + (o.added!.modId === t.modId && good(o.added!.tierName) === ok ? o.p : 0), 0);
        expect(said((d) => landedTexts(d, 'want'), t.text), `${at}: ${t.text} lands`).toBeCloseTo(p(true), 9);
        // The item the result draws holds it as often as it lands.
        expect(card.results.reduce((q, r) => q + ((r.fin?.node ?? r.item).present.some((x) => x.text === t.text) && !s.node.present.some((x) => x.text === t.text) ? r.p : 0), 0), `${at}: ${t.text} is on the item drawn`).toBeCloseTo(p(true), 9);
        expect(said((d) => landedTexts(d, 'low'), t.text), `${at}: ${t.text} lands low`).toBeCloseTo(p(false), 9);
      }
      if (move.kind === 'annul') takes++; else adds++;
    }
    expect(adds, 'cards that add a mod').toBeGreaterThan(1);
    expect(takes, 'cards that take one off').toBeGreaterThan(0);
  }, 300_000);
});

// EVERY OTHER MOVE THE DICE KNOW, item by item: omens, Chaos, essences, bones, the Mark, Whittling, the marks, the Fracturing Orb and
// the Lock (cardDice.ts). A few cards of each move, on crafts small enough to solve in seconds; a wider run goes over every item kind.
type Lab = Extract<SolveRequest, { kind: 'lab' }>;
const craft = (baseId: string, level: number, baseCost: number, ...mods: [string, number][]): Lab =>
  ({ kind: 'lab', from: { baseId, level }, targets: targets(baseId, ...mods), runes: [], baseCost, effort: { ...effort, fractureOrb: true } });
/** The Essence copies beside the mods, and any other mods in the slots left, as the page asks for them. */
const loose = (r: Lab, prefixes: number, suffixes: number): Lab => {
  const pool = listMods(engine.data, (r.from as { baseId: string }).baseId, []);
  return { ...r, targets: withTwins(r.targets, [...pool.prefixes, ...pool.suffixes]), spare: { prefixes, suffixes } };
};
const body = craft('Body_Armours_int', 82, 1500, ['Intelligence', 3], ['LocalEnergyShield', 7]);
const jewel = (baseId: string, ...mods: [string, number][]): Lab => ({ ...craft(baseId, 80, 20), targets: targets('Jewels', ...mods) });
// Prices made up low, or no plan plays these.
const WIDER: Record<string, { req: Lab; prices?: Record<string, number>; omens?: Record<string, number>; on?: { fracture?: true; whittle?: true }; plays: readonly RegExp[] }> = {
  'boots with the Omen of Whittling': { req: loose(craft('Boots_dex', 82, 2000, ['MovementVelocity', 3], ['FireResistance', 3]), 2, 2), omens: { OmenofWhittling: 3 }, on: { whittle: true },
    plays: [/^essence$/, /^chaos.* whittle/, /^desecrate.* full$/, /^desecrate.* echoes$/] },
  'a wand with the Fracturing Orb': { req: craft('Wands', 82, 20, ['WandMoreSpellDamage', 6], ['IncreasedCastSpeed', 5]), prices: { fracturing: 20 }, on: { fracture: true }, plays: [/^fracture$/] },
  'a low wand with a Forgemark': { req: craft('Wands', 60, 20, ['WandMoreSpellDamage', 6], ['IncreasedCastSpeed', 5]), prices: { 'forgemark:iron': 0.01, 'forgemark:iron_greater': 0.01 }, on: { fracture: true }, plays: [/^forgemark/, /^desecrate.* gnawed/, /^annul/] },
  'a wand made Rare by an Orb of Alchemy': { req: craft('Wands', 82, 20, ['WandMoreSpellDamage', 6], ['IncreasedCastSpeed', 5]), prices: { alchemy: 0.01, regal: 500, regal_greater: 500, regal_perfect: 500 }, plays: [/^alchemy$/] },
  'a body armour with a Bloodvial': { req: loose({ ...body, targets: [{ modId: 'Body_Armours/Blood_BodyArmourManaRecoupFromEle1', tierDisplay: 1 }, ...body.targets] }, 2, 1),
    prices: { 'bloodmark:komaki': 30, 'bloodmark:eldra': 30, 'bloodmark:rithva': 30, 'bloodmark:sevira': 30 }, plays: [/^bloodmark$/, /^perfect-essence/] },
  // A jewel's own moves: an emotion lands one of two mods, and Contempt's moves a slot from one side to the other.
  'a jewel with a third suffix from Potent Liquid Contempt': { req: loose(jewel('Jewels_ruby', ['JewelWarcrySpeed', 1], ['JewelLifeCost', 1], ['JewelIncreasedDuration', 1]), 1, 0),
    prices: { 'emotion:Potent Liquid Contempt': 50 }, plays: [/Contempt$/, /^exalt suffix/] },
  'a jewel with Potent Liquid Ferocity': { req: loose(jewel('Jewels_ruby', ['CraftedJewelPrefixEffect', 1], ['JewelIncreasedDuration', 1]), 2, 0),
    prices: { 'emotion:Potent Liquid Ferocity': 60 }, plays: [/Ferocity$/] },
};

describe('every result of a move with an omen, a bone, an essence or a mark is what the dice give', () => {
  it.each(Object.entries(WIDER))('%s', (_, { req, prices, omens, on, plays }) => {
    const priced = withPrices(prices ?? {}), own = { ...priced, prices: { ...priced.prices, omens: { ...priced.prices.omens, ...omens } } };
    const full = withOrbOptions(req, { fracture: on?.fracture === true, whittle: on?.whittle === true });
    const m = runSolve(own, full).markov;
    setBoneKind(desecrationBoneFor(own.data.bases.get((req.from as { baseId: string }).baseId)!.category));
    if (full.kind !== 'lab') throw new Error('not a craft from white');
    const cards = [...readCards(own, m, limitsOf(own.data.bases.get((req.from as { baseId: string }).baseId))).values()];
    const r = cardsAgainstDice(own, full, m, cards, { perMove: 2 });
    expect([...r.wrong, ...r.said]).toEqual([]);
    // And no language leaves a word of them in English.
    expect(leftEnglish(cardSentences(cards))).toEqual([]);
    for (const move of plays) expect([...r.byMove.keys()].some((k) => move.test(k)), `${move} among ${[...r.byMove.keys()].join(', ')}`).toBe(true);
  }, 300_000);
});
