import { describe, expect, it } from 'vitest';
import { catalystsFor, catalystsToReach, fillLevels, maxQualityOf, omenMultiplier, qualityPerUse, readQualityLine, takesCatalysts } from './quality.ts';

describe('catalyst quality', () => {
  it('adds what the wiki table says per use at an item level', () => {
    // PoE wiki Quality table: item level 82 adds 1% (34.99%) or 2% (65.01%); 75 adds 2% (83.75%) or 3% (16.25%).
    expect(qualityPerUse(82) - 1).toBeCloseTo(0.6501, 3);
    expect(qualityPerUse(75) - 2).toBeCloseTo(0.1625, 3);
    expect(qualityPerUse(1)).toBe(20);
    expect(qualityPerUse(200)).toBe(1);
  });

  it('counts the catalysts to reach a quality, last use overshooting', () => {
    // Every use adds exactly 20% at item level 1: one use to 20%, two to 40%.
    expect(catalystsToReach(1, 0, 20)).toBe(1);
    expect(catalystsToReach(1, 0, 40)).toBe(2);
    expect(catalystsToReach(82, 20, 20)).toBe(0);
    // 1.65 a use on average at 82: a little over 20 / 1.65 to reach 20%.
    const n = catalystsToReach(82, 0, 20);
    expect(n).toBeGreaterThan(20 / 1.66);
    expect(n).toBeLessThan(20 / 1.65 + 1);
    expect(catalystsToReach(82, 0, 40)).toBeGreaterThan(n);
  });

  it('reads the omen multiplier on the measured line, held above 40%', () => {
    expect(omenMultiplier(0)).toBe(1);
    expect(omenMultiplier(20)).toBe(5);
    expect(omenMultiplier(30)).toBeCloseTo(6.25);
    expect(omenMultiplier(40)).toBe(7.5);
    expect(omenMultiplier(60)).toBe(7.5);
  });

  it('knows the Breach Rings and the quality mod', () => {
    expect(maxQualityOf(undefined)).toBe(20);
    expect(maxQualityOf('Gold Ring')).toBe(20);
    expect(maxQualityOf('Breach Ring')).toBe(40);
    expect(maxQualityOf('Refined Breach Ring')).toBe(45);
    // Listed on trade, uncorrupted (2026-12-27): Breach Rings at 60%, Refined ones at 65%.
    expect(maxQualityOf('Breach Ring', ['Rings/PerfectEssence_LocalMaximumQuality'])).toBe(60);
    expect(maxQualityOf('Refined Breach Ring', ['Rings/PerfectEssence_LocalMaximumQuality'])).toBe(65);
    expect(maxQualityOf('Gold Ring', ['Rings/PerfectEssence_LocalMaximumQuality'])).toBe(40);
    expect(fillLevels(20)).toEqual([20]);
    expect(fillLevels(40)).toEqual([20, 40]);
    // The omen helps no more past 40%, and uses all of it up.
    expect(fillLevels(45)).toEqual([20, 40]);
    expect(fillLevels(60)).toEqual([20, 40]);
  });

  it('works on rings and amulets, by tag', () => {
    expect(takesCatalysts({ category: 'Rings' })).toBe(true);
    expect(takesCatalysts({ category: 'Amulets' })).toBe(true);
    expect(takesCatalysts({ category: 'Belts' })).toBe(false);
    expect(catalystsFor({ tags: ['resource', 'life'] }).map((c) => c.id)).toEqual(['flesh']);
    expect(catalystsFor({ tags: ['elemental', 'fire', 'resistance'] }).map((c) => c.id)).toEqual(['xophs']);
  });

  it('reads an item\'s quality line', () => {
    expect(readQualityLine('Quality (Life Modifiers): +20% (augmented)')).toEqual({ catalyst: expect.objectContaining({ id: 'flesh' }), quality: 20 });
    expect(readQualityLine('Quality (Attribute Modifiers): +7%')?.catalyst?.id).toBe('adaptive');
    expect(readQualityLine('Quality (Attack Modifiers): +7%')?.catalyst?.id).toBe('reaver');
    expect(readQualityLine('Quality: +12% (augmented)')).toEqual({ quality: 12 });
    expect(readQualityLine('Item Level: 82')).toBeUndefined();
  });
});
