import { describe, it, expect } from 'vitest';
import { catalystsToReach } from '../../packages/engine/src/quality.ts';
import { newBases, qualityPlan, qualitySource, usesUpQuality, usualQuality } from './qualityPlan.ts';

const PRICES = { 'catalyst:flesh': 17, 'catalyst:xophs': 20, whetstone: 2, vaal_catalysing_infuser: 700 };
const life = qualitySource('Rings', [['resource', 'life'], ['life'], ['fire']], PRICES)!;
const ask = { want: 40, baseLimit: 40, limit: 40, level: 82, omen: false };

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
  it('raises the finished item, once, however many bases the plan throws away', () => {
    const p = qualityPlan(life, ask, PRICES)!;
    expect(p.fill).toEqual({ from: 0, to: 40, uses: catalystsToReach(82, 0, 40), why: 'end' });
    expect(p.infuser).toBeUndefined();
    expect(p.cost).toBeCloseTo(17 * catalystsToReach(82, 0, 40), 9);
    expect(p.toAdd).toBe(p.cost);
  });
  it("takes off a total what an older plan's start overs paid for the bases they threw away", () => {
    const each = 17 * catalystsToReach(82, 0, 40);
    const p = qualityPlan(life, { ...ask, inSteps: { price: each, times: 1.5 } }, PRICES)!;
    expect(p.cost).toBeCloseTo(each, 9);
    expect(p.toAdd).toBeCloseTo(-0.5 * each, 9);
  });
  it("needs the Essence of the Breach's mod on first past the base's own limit", () => {
    const p = qualityPlan(life, { ...ask, want: 60, limit: 60 }, PRICES)!;
    expect(p.fill).toMatchObject({ from: 0, to: 60, why: 'essence' });
    expect(p.cost).toBeCloseTo(17 * catalystsToReach(82, 0, 60), 9);
  });
  it('uses an infuser last for the 10% past the limit, and goes no further', () => {
    const p = qualityPlan(life, { ...ask, want: 90, limit: 60 }, PRICES)!;
    expect(p.want).toBe(70);
    expect(p.fill!.to).toBe(60);
    expect(p.infuser).toEqual({ name: 'Vaal Catalysing Infuser', plus: 10, price: 700 });
    expect(p.cost).toBeCloseTo(17 * p.uses + 700, 9);
  });
  it('fills the finished item from 0% when an omen uses the quality up, whatever it had', () => {
    const p = qualityPlan(life, { ...ask, omen: true, held: 20 }, PRICES)!;
    expect(p.fill).toMatchObject({ from: 0, to: 40, why: 'omen' });
    expect(p.cost).toBeCloseTo(17 * catalystsToReach(82, 0, 40), 9);
  });
  it('counts a held item from the quality it has', () => {
    const p = qualityPlan(life, { ...ask, held: 20 }, PRICES)!;
    expect(p.fill).toMatchObject({ from: 20, to: 40 });
    expect(p.cost).toBeCloseTo(17 * catalystsToReach(82, 20, 40), 9);
    expect(qualityPlan(life, { ...ask, held: 40 }, PRICES)).toBeUndefined();
  });
  it('says what it takes with no price, and nothing at 0%', () => {
    const p = qualityPlan(life, ask, {})!;
    expect(p.each).toBeUndefined();
    expect(p.cost).toBe(0);
    expect(p.fill!.uses).toBeGreaterThan(20);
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
