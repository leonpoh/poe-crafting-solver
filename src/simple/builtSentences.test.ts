// Sentences with several mods in them, in every language, the mods' own words holding "and" and "or" (2026-12-31).
import { describe, expect, it } from 'vitest';
import { leftEnglish } from '../test/leftEnglish.ts';
import { inRow, phrase } from '../lib/gameText.ts';
import type { MiniLine } from './MiniCard.tsx';
import { boneResultWords, junkHere, rerollWhy } from './fullBone.tsx';
import { saidOf } from './words.ts';

const FIRE = '+(36–40)% to Fire Resistance', MANA = '(26–30)% increased Mana Regeneration Rate', TWO = '+(10–12) to Strength and Intelligence', ADDS = 'Adds (1–2) to (3–4) Fire damage to Attacks';

describe('built sentences', () => {
  it('say the roll of "Show every outcome" by the card\'s names, whole in every language', () => {
    const name = (t: string): string => ({ '#% Fire': inRow([FIRE, TWO], ' or '), Mana: MANA })[t] ?? t;
    const all = [
      saidOf({ changes: [{ on: 'lands', as: 'want', mods: ['#% Fire'] }] }, name),
      saidOf({ changes: [{ on: 'removed', as: 'want', mods: ['#% Fire'] }, { on: 'lands', as: 'junk', side: 'suffix', n: 1, level: { under: true, at: 60 } }] }, name),
      saidOf({ changes: [{ on: 'lands', as: 'inWay', side: 'prefix', mods: ['Mana'] }] }, name), saidOf({ changes: [{ on: 'removed', as: 'inWay', side: 'suffix', mods: ['Mana'] }] }, name),
      saidOf({ changes: [{ on: 'removed', as: 'inWay', side: 'suffix', bone: true, mods: ['Mana'] }] }, name),
    ];
    expect(all).toEqual([
      `${FIRE} or ${TWO} lands`, `${FIRE} or ${TWO} is removed · a suffix you did not ask for lands under modifier level 60`,
      `A prefix you did not ask for lands (${MANA})`, `A suffix you did not want is removed (${MANA})`, `The desecrated suffix is removed (${MANA})`,
    ]);
    expect(leftEnglish(all)).toEqual([]);
  });

  it('say a bone\'s results and which mods to reroll, whole in every language', () => {
    const line = (t: string): MiniLine => ({ t, k: 'want', side: 'suffix' }), before = [line(TWO), line(MANA), line(ADDS)];
    const lost = boneResultWords(before, { lines: [], done: false, left: 5 }, []);
    expect(lost).toBe(`You lost ${TWO}, ${MANA} and ${ADDS}. `);
    const all = [lost, rerollWhy([TWO, FIRE], [])!, rerollWhy([TWO], [ADDS, MANA])!, junkHere([TWO, FIRE], []), junkHere([FIRE], [TWO]), phrase('Turn off {omens} first.', { omens: inRow(['Omen of Whittling', 'Omen of Light'], ' and ') })];
    expect(all[1]).toBe(`Reroll even if it offers ${TWO} or ${FIRE}: going on from there costs more than the reroll.`);
    expect(all[2]).toBe(`Reroll even if it offers ${TWO}. An item can hold one mod from a bone, and ${ADDS} or ${MANA} needs that place.`);
    expect(leftEnglish(all.map((s) => s.trim()))).toEqual([]);
  });
});
