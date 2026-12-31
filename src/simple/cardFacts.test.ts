import { describe, it, expect } from 'vitest';
import { afterWords, didOfMods, touchesJunk, landedTexts, landsLow, landsOrLoses, removedTexts, rollWords, swappedSide, unlevelledDid, type After, type Did } from './cardFacts.ts';

// THE FACTS A STEP CARD IS MADE FROM. Every sentence on a card is made from these, and nothing reads a sentence back.

const step = (n: number) => ({ k: 'step', n } as const);
const name = (t: string) => t.toUpperCase();

describe('what the plan does with a result, in words', () => {
  const said: [After, string][] = [
    [{ end: { k: 'done' } }, 'you are done'],
    [{ end: { k: 'again' } }, 'do this step again'],
    [{ end: { k: 'restart' } }, 'start over from step 1 with a new base'],
    [{ end: { k: 'restart' }, white: true }, 'start over on a new white base'],
    [{ end: step(3) }, 'go to step 3'],
    [{ end: { k: 'keep' } }, 'keep going the same way'],
    [{ move: 'Orb of Annulment', end: step(6) }, 'Orb of Annulment, then go to step 6'],
    [{ move: 'Orb of Annulment', end: step(6), far: true, newBase: 0.12 }, 'Orb of Annulment, then more moves, then go to step 6 (12% of the time: a new base)'],
    [{ move: 'Chaos Orb', end: { k: 'done' } }, 'Chaos Orb, and you are done'],
    [{ move: 'Chaos Orb', end: { k: 'done' }, far: true }, 'Chaos Orb, then more moves until you are done'],
    [{ move: 'Chaos Orb', end: { k: 'restart' }, newBase: 0.6, or: { end: { k: 'done' } } }, 'Chaos Orb, then start over from step 1 (60%; otherwise the item is finished)'],
    [{ move: 'Chaos Orb', end: { k: 'restart' }, newBase: 0.6, or: { end: { k: 'done' }, far: true } }, 'Chaos Orb, then start over from step 1 (60%; otherwise more moves until you are done)'],
    [{ move: 'Chaos Orb', end: { k: 'restart' }, newBase: 0.6, or: { end: step(4) } }, 'Chaos Orb, then start over from step 1 (60%; otherwise go to step 4)'],
  ];
  it.each(said)('%j', (after, words) => { expect(afterWords(after)).toBe(words); });
});

describe('what a result did to the item', () => {
  const low: Did = { changes: [{ on: 'lands', as: 'low', mods: ['Life'] }, { on: 'removed', as: 'junk', side: 'suffix', n: 1 }] };
  const swap: Did = { changes: [{ on: 'swapped', as: 'junk', side: 'suffix', n: 1, level: { under: true, at: 44 } }] };
  const bones: Did = { changes: [{ on: 'swapped', as: 'junk', side: 'prefix', n: 1, bone: true }] };
  const none: Did = { changes: [] };

  it('answers each question from the changes', () => {
    expect([low, swap, bones, none].map(landsLow)).toEqual([true, false, false, false]);
    expect([low, swap, bones, none].map(landsOrLoses)).toEqual([true, false, false, false]);
    expect([low, swap, bones, none].map(touchesJunk)).toEqual([true, true, true, false]);
    expect([low, swap, bones, none].map(swappedSide)).toEqual([undefined, 'suffix', undefined, undefined]);
    expect([landedTexts(low, 'low'), landedTexts(low, 'want'), removedTexts(low, 'low')]).toEqual([['Life'], [], []]);
  });

  it('names the mod a Fracturing Orb locks like any other, with the numbers asked for', () => {
    const lock = (c: Partial<Did['changes'][number]>): Did => ({ changes: [{ on: 'locked', as: 'want', ...c }] });
    expect(rollWords(lock({ mods: ['#% Fire'] }), () => '(5–9)% Fire', false)).toBe('the Fracturing Orb locks (5–9)% Fire');
    expect(rollWords(lock({ as: 'low', mods: ['#% Fire'] }), () => '(5–9)% Fire', false)).toBe('the Fracturing Orb locks the low roll of (5–9)% Fire');
    expect(rollWords(lock({ as: 'junk', side: 'suffix' }), name, false)).toBe('the Fracturing Orb locks an unwanted suffix');
    expect(rollWords(lock({ as: 'inWay', side: 'suffix', mods: ['Cold'] }), name, false)).toBe('the Fracturing Orb locks an unwanted suffix (COLD)');
  });

  it('asks for a low roll to be taken off only where one landed', () => {
    expect(landsLow({ changes: [{ on: 'lands', as: 'low', mods: ['Life', 'Mana'] }] })).toBe(false);
  });

  it('says a roll in the card\'s short words, its levels only for the Omen of Whittling', () => {
    expect(rollWords(low, name, false)).toBe('LIFE lands, but below your tier, unwanted suffix removed');
    expect(rollWords(swap, name, true)).toContain('under modifier level 44');
    expect(rollWords(swap, name, false)).not.toMatch(/level/);
    expect(rollWords(none, name, false)).toBe('nothing you need');
    expect(rollWords({ changes: [], done: true }, name, false)).toBe('this part’s goal is reached');
    expect(unlevelledDid(swap).changes[0]).not.toHaveProperty('level');
    expect(unlevelledDid(low)).toBe(low);
  });

  // A mod whose own words hold "lands", "removed" or a comma was read as a change of its own.
  it('is never misled by a mod\'s own words', () => {
    const odd = didOfMods(['Enemies are removed, then start over'], ['Life lands below the tier you asked']);
    expect([landsLow(odd), touchesJunk(odd), landedTexts(odd, 'want'), removedTexts(odd, 'want')]).toEqual([false, false, ['Enemies are removed, then start over'], ['Life lands below the tier you asked']]);
  });
});
