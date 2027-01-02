import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { catalystPart, CATALYSING_OMEN_NAME } from '../lib/stateWords.ts';
import { skillStart } from './qualityCards.ts';
import { actionWords, effectOf, itemsOf, shoppingList } from './words.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const LABEL = `Exalt (Dextral, Greater) + ${CATALYSING_OMEN_NAME} + ${catalystPart("Xoph's Catalyst", 20, 23.6)}`;

describe('a catalysing Exalt, in words', () => {
  it('names the orb, the omen and the catalysts with their count', () => {
    expect(LABEL).toContain("Xoph's Catalyst to 20% (about 24)");
    const w = actionWords(LABEL);
    expect(w).toMatch(/^Greater Exalted Orb, with Omen of Dextral Exaltation/);
    expect(w).toContain("Xoph's Catalysts first, to raise the quality to 20% (about 24)");
  });

  it('buys the orb, both omens and the catalysts, the catalysts by the count', () => {
    expect(itemsOf(LABEL)).toEqual(['Greater Exalted Orb', 'Omen of Dextral Exaltation', CATALYSING_OMEN_NAME, "Xoph's Catalyst"]);
    const shop = shoppingList([{ label: LABEL, count: 2 }]);
    expect(shop.find((x) => x.name === "Xoph's Catalyst")!.count).toBe(48);
    expect(shop.find((x) => x.name === CATALYSING_OMEN_NAME)!.count).toBe(2);
  });

  it('says what the omen does, as an estimate', () => {
    expect(effectOf(LABEL)).toBe('Adds a random mod (suffixes only), Fire mods about 5x likelier at 20% quality (an estimate)');
  });
});

describe("the Absent Amulet's skill card (poe2db, read 2026-12-05)", () => {
  it('names its seven skills at level 12, and the Perfect Flux to 20 with its price', () => {
    expect(data.bases.get('Amulets_2p2s')?.name).toBe('Absent Amulet');
    const s = skillStart('Amulets_2p2s', { perfect_flux: 65_000 })!;
    expect(s.level).toBe(12);
    expect(s.skills).toHaveLength(7);
    expect(s.skills).toContain('Archmage');
    expect(s.flux).toEqual({ name: 'Perfect Flux', level: 20, price: 65_000 });
  });

  it('shows no price where the sheet has none, and no card on a base that grants no skill', () => {
    expect(skillStart('Amulets_2p2s', {})!.flux.price).toBeUndefined();
    expect(skillStart('Amulets', { perfect_flux: 1 })).toBeUndefined();
  });
});
