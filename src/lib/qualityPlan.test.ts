import { describe, it, expect } from 'vitest';
import { CATALYSTS, catalystsToReach } from '../../packages/engine/src/quality.ts';
import { basesOf, newBases, omenRaise, qualityPlan, qualitySource, usesUpQuality, usualQuality } from './qualityPlan.ts';

const PRICES = { 'catalyst:flesh': 17, 'catalyst:xophs': 20, whetstone: 2, vaal_catalysing_infuser: 700 };
const life = qualitySource('Rings', [['resource', 'life'], ['life'], ['fire']], PRICES)!;
const ask = { want: 40, baseLimit: 40, limit: 40, level: 82, again: 0, omen: false };

describe('what raises an item', () => {
  it('a Whetstone, a Scrap or an Etcher by the base, a catalyst by the wanted mods', () => {
    expect(qualitySource('Bows', [], PRICES)?.name).toBe("Blacksmith's Whetstone");
    expect(qualitySource('Foci', [], PRICES)?.name).toBe("Armourer's Scrap");
    expect(qualitySource('Wands', [], PRICES)?.name).toBe("Arcanist's Etcher");
    expect(life.name).toBe('Flesh Catalyst');
    // One mod each: the cheaper catalyst.
    expect(qualitySource('Rings', [['life'], ['fire']], PRICES)?.catalyst?.id).toBe('flesh');
  });
  it('nothing raises a belt, or a ring whose wanted mods no catalyst raises', () => {
    expect(qualitySource('Belts', [['life']], PRICES)).toBeUndefined();
    expect(qualitySource('Rings', [['drop']], PRICES)).toBeUndefined();
  });
  it("aims for a ring's limit and a weapon's normal 20%", () => {
    expect(usualQuality(life, 40)).toBe(40);
    expect(usualQuality(qualitySource('Bows', [], PRICES)!, 40)).toBe(20);
  });
});

describe('the quality step', () => {
  it('raises the base before the mods, and every new white base again', () => {
    const p = qualityPlan(life, { ...ask, again: 1.5 }, PRICES)!;
    expect(p.first).toEqual({ from: 0, to: 40, uses: catalystsToReach(82, 0, 40) });
    expect(p.rest).toBeUndefined();
    expect(p.infuser).toBeUndefined();
    expect(p.cost).toBeCloseTo(2.5 * 17 * catalystsToReach(82, 0, 40), 9);
  });
  it("leaves out of what a total adds what the steps' start overs already paid", () => {
    const each = 17 * catalystsToReach(82, 0, 40);
    const p = qualityPlan(life, { ...ask, again: 1.5, inSteps: { price: each, times: 1.5 } }, PRICES)!;
    expect(p.cost).toBeCloseTo(2.5 * each, 9);
    expect(p.toAdd).toBeCloseTo(each, 9);
    // A plan saved before the steps counted any: all of it.
    expect(qualityPlan(life, { ...ask, again: 1.5 }, PRICES)!.toAdd).toBeCloseTo(2.5 * each, 9);
  });
  it("waits for the Essence of the Breach's mod past the base's own limit", () => {
    const p = qualityPlan(life, { ...ask, want: 60, limit: 60, again: 1 }, PRICES)!;
    expect(p.first!.to).toBe(40);
    expect(p.rest).toMatchObject({ from: 40, to: 60, why: 'essence' });
    expect(p.cost).toBeCloseTo(17 * (2 * catalystsToReach(82, 0, 40) + catalystsToReach(82, 40, 60)), 9);
  });
  it('uses an infuser last for the 10% past the limit, and goes no further', () => {
    const p = qualityPlan(life, { ...ask, want: 90, limit: 60 }, PRICES)!;
    expect(p.want).toBe(70);
    expect(p.rest!.to).toBe(60);
    expect(p.infuser).toEqual({ name: 'Vaal Catalysing Infuser', plus: 10, price: 700 });
    expect(p.cost).toBeCloseTo(17 * p.uses + 700, 9);
  });
  it('only fills the finished item when an omen uses the quality up', () => {
    const p = qualityPlan(life, { ...ask, omen: true, again: 3 }, PRICES)!;
    expect(p.first).toBeUndefined();
    expect(p.rest).toMatchObject({ from: 0, to: 40, why: 'omen' });
    expect(p.cost).toBeCloseTo(17 * catalystsToReach(82, 0, 40), 9);
  });
  it("counts an omen's catalysts on every base thrown away before the omen, and none a move already has", () => {
    const twenty = catalystsToReach(82, 0, 20);
    const flesh = CATALYSTS.find((k) => k.id === 'flesh')!;
    const neural = CATALYSTS.find((k) => k.id === 'neural')!;
    // Nine bases, two of which come as far as the omen.
    const p = qualityPlan(life, { ...ask, again: 8, omen: { catalyst: neural, quality: 20, used: 2 } }, { 'catalyst:flesh': 17, 'catalyst:neural': 9 })!;
    expect(p.omen).toMatchObject({ first: twenty, fresh: twenty, again: 8, each: 9 });
    expect(p.omen!.all).toBeCloseTo(9 * twenty, 9);
    expect(p.omen!.extra).toBeCloseTo(7 * twenty, 9);
    expect(p.cost).toBeCloseTo(17 * catalystsToReach(82, 0, 40) + 9 * 7 * twenty, 9);
    // Every base uses it: the moves have them all.
    expect(qualityPlan(life, { ...ask, again: 8, omen: { catalyst: flesh, quality: 20, used: 9 } }, PRICES)!.omen!.extra).toBe(0);
    // A finished item wanted at no quality still raises its bases for the omen.
    expect(qualityPlan(life, { ...ask, want: 0, again: 8, omen: { catalyst: neural, quality: 20, used: 2 } }, { 'catalyst:neural': 9 })!.cost).toBeCloseTo(9 * 7 * twenty, 9);
    // A held item at that quality takes none for itself.
    expect(qualityPlan(life, { ...ask, again: 1, heldForOmen: 20, omen: { catalyst: neural, quality: 20, used: 0.5 } }, { 'catalyst:neural': 9 })!.omen!.extra).toBeCloseTo(0.5 * twenty, 9);
  });
  it('counts a held item from the quality it has, and a new white base from none', () => {
    const p = qualityPlan(life, { ...ask, held: 20, again: 0.5 }, PRICES)!;
    expect(p.cost).toBeCloseTo(17 * (catalystsToReach(82, 20, 40) + 0.5 * catalystsToReach(82, 0, 40)), 9);
    expect(qualityPlan(life, { ...ask, held: 40 }, PRICES)).toBeUndefined();
  });
  it('says what it takes with no price, and nothing at 0%', () => {
    const p = qualityPlan(life, ask, {})!;
    expect(p.each).toBeUndefined();
    expect(p.cost).toBe(0);
    expect(p.first!.uses).toBeGreaterThan(20);
    expect(qualityPlan(life, { ...ask, want: 0 }, PRICES)).toBeUndefined();
  });
});

describe('the white bases a plan starts over on', () => {
  /** `onto`: the item its start overs end on, where the plan draws one (a route from another item than that one). */
  const over = (restart: number, onto?: 'normal' | 'rare') => ({ replay: { movesPerCraft: { restart } }, nodes: onto ? [{ isRestart: true, rarity: onto }] : [{}] });
  it("a later step's start over makes the steps before it again", () => {
    expect(newBases([over(1), over(0.5)])).toBeCloseTo(2, 9);
    expect(newBases([{}, over(0)])).toBe(0);
  });
  it('a held item set aside for a white base makes nothing before it again', () => {
    expect(newBases([over(0.4, 'normal')])).toBeCloseTo(0.4, 9);
    expect(newBases([over(1), over(0.4, 'normal')])).toBeCloseTo(1.4, 9);
  });
  it("a step 2 drawn from where step 1 really ends starts over on step 1's Rare, so it makes step 1 again", () => {
    expect(newBases([over(1), over(0.5, 'rare')])).toBeCloseTo(2, 9);
  });
  it("leaves out the ones fracture first's step 0 throws away", () => {
    expect(newBases([over(9), over(0.5)], true)).toBeCloseTo(0.5, 9);
  });
  it('knows a plan that uses the quality up by its moves', () => {
    const label = "Exalt + Omen of Catalysing Exaltation + Flesh Catalyst to 20% (about 12)";
    expect(usesUpQuality({ replay: { spendByMove: [{ label }] } })).toBe(true);
    expect(usesUpQuality({ nodes: [{ action: 'Exalt' }] })).toBe(false);
  });
  it('but not one that plays it in one craft in two hundred: its quality is the finished item\'s', () => {
    const label = "Exalt + Omen of Catalysing Exaltation + Flesh Catalyst to 20% (about 12)";
    const plays = (count: number, restart: number) => usesUpQuality({ replay: { spendByMove: [{ label, count }], movesPerCraft: { restart } } });
    expect(plays(0.005, 0.36)).toBe(false);
    // Once a craft, at its end, however many bases it goes through before.
    expect(plays(1.03, 35)).toBe(true);
    expect(plays(3.02, 3.02)).toBe(true);
    expect(plays(1, 0)).toBe(true);
  });
});

describe("the bases an omen's plan uses its quality on", () => {
  const LABEL = 'Exalt + Omen of Catalysing Exaltation + Neural Catalyst to 20% (about 12)';
  const step = (restart: number, share?: number) => ({ replay: { movesPerCraft: { restart },
    ...(share === undefined ? {} : { spendByMove: [{ label: LABEL, count: 2 }], raised: [{ name: 'Neural Catalyst', quality: 20, share }] }) }, nodes: [{}] });
  it('counts a step\'s items, made again by a later step\'s start overs', () => {
    // Step 2 works on 1 + 1 items, half of which reach the omen; step 1's three start overs an item never do.
    expect(omenRaise([step(3), step(1, 0.5)])).toMatchObject({ quality: 20, used: 1, catalyst: { name: 'Neural Catalyst' } });
    // Step 1's items: two for each of step 2's two.
    expect(omenRaise([step(1, 0.5), step(1)])).toMatchObject({ used: 2 });
    expect(omenRaise([step(1), step(1)])).toBe(false);
  });
  it('is kept in a step\'s note, and an older note only says there is one', () => {
    const note = basesOf(step(1, 0.5));
    expect(omenRaise([{ bases: note }])).toMatchObject({ used: 1 });
    expect(omenRaise([{ bases: { again: 1, white: false, omen: true } }])).toBe(true);
  });
});
