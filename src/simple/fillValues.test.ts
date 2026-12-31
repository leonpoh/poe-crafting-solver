import { describe, expect, it } from 'vitest';
import { fillValues } from './ItemCard.tsx';
import { modName } from './words.ts';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';

describe('fillValues', () => {
  it('fills a template number that higher tiers roll as a range', () => {
    // The shipped text is "Adds 1 to # Lightning Damage", but the top tier rolls (1–19) to (310–358).
    expect(fillValues('Adds 1 to # Lightning Damage', ['1–19', '310–358'])).toEqual(['Adds (1–19) to (310–358) Lightning Damage']);
    expect(fillValues('Adds # to 3 Fire damage to Attacks', ['2–3', '4–6'])).toEqual(['Adds (2–3) to (4–6) Fire damage to Attacks']);
  });
  it('keeps the number when the tier has no value for it', () => {
    expect(fillValues('Adds 1 to # Lightning Damage', ['7–10'])).toEqual(['Adds 1 to (7–10) Lightning Damage']);
    expect(fillValues('+# to Level of all Melee Skills', ['5'])).toEqual(['+5 to Level of all Melee Skills']);
  });
  // Not only "Adds": any number the template kept from its worst tier, beside a placeholder (2026-12-11). A helmet's
  // T1 Light Radius and Accuracy read "5% increased Light Radius, +15 to Accuracy Rating" (the Light Radius's 15 in
  // the Accuracy's place) for a T1 that rolls 15% and +(41–60).
  it('fills any kept number the tier rolls, in reading order', () => {
    expect(fillValues('5% increased Light Radius\n+# to Accuracy Rating', ['15', '41–60']))
      .toEqual(['15% increased Light Radius', '+(41–60) to Accuracy Rating']);
    expect(fillValues('Allies in your Presence deal 1 to # added Attack Lightning Damage', ['1–4', '60–71']))
      .toEqual(['Allies in your Presence deal (1–4) to (60–71) added Attack Lightning Damage']);
    expect(fillValues('15% increased chance to Poison\n#% increased Magnitude of Poison you inflict', ['15', '5–10']))
      .toEqual(['15% increased chance to Poison', '(5–10)% increased Magnitude of Poison you inflict']);
  });
  // The game breaks some long sentences over two lines, and the cards put a comma between a mod's lines: patch 1.0.1's
  // Bloodbound Essence read "inflicts Corrupted Blood on, Hit equal to (21–27)% of Damage Dealt" (2026-12-30).
  it('puts one sentence broken over two lines back together, in values and in names, on every shipped mod', () => {
    expect(fillValues('Critical Hits with this weapon inflicts Corrupted Blood on\nHit equal to #% of Damage Dealt', ['21–27']))
      .toEqual(['Critical Hits with this weapon inflicts Corrupted Blood on Hit equal to (21–27)% of Damage Dealt']);
    const { mods } = loadShippedPatch('data/patches/0.5.0');
    let broken = 0;
    for (const m of mods.values()) {
      if (/\b(?:on|an|to|can|of|the|a|with|and|by|for|in|from|as|your)\n/.test(m.text ?? '')) broken++;
      for (const line of fillValues(m.text ?? '', (m.tiers[0]?.ranges ?? []).map(() => '5'))) expect(line, m.id).not.toMatch(/\b(?:on|an|to|can|of|the|a|with|and|by|for|in|from|as|your)$/);
      expect(modName(m), m.id).not.toMatch(/\b(?:on|an|to|can|of|the|a|with|by|for|in|from|as) and\b/);
    }
    expect(broken).toBeGreaterThan(20);
  });
});
