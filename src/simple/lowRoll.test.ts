// What a step card calls a low roll, a second copy, and a mod two sides share (scan 6, 2026-12-29).
import { createElement } from 'react';
import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { familiesOf } from '../../packages/engine/src/pool.ts';
import type { EnginePolicyNode, PolicyMod } from '../lib/engineTypes.ts';
import { leftEnglish } from '../test/leftEnglish.ts';
import { rowWords } from './rowWords.ts';
import { lowTwin, aimWords, asDrawn, blocksWanted, isSpare, lineWords, lowLine } from './lowRoll.ts';
import { cardOf } from './StateStrip.tsx';
import { landedAgain, markedAlike } from './twinNames.ts';
import { changedLines } from './lineChanges.ts';
import { MiniCard, type MiniLine } from './MiniCard.tsx';
import { boneResultWords } from './fullBone.tsx';
import { modWords } from './words.ts';

const mods = [...loadShippedPatch('data/patches/0.5.0').mods.values()].filter((m) => m.id.startsWith('Rings/') && m.text);
/** The game's families of a ring mod, as the page looks them up (SimpleApp `itemLook.families`). */
const families = (t: string): string[] => mods.filter((m) => modWords(m.text!) === t).flatMap((m) => [...familiesOf(m)]);
const s = (text: string, x: Partial<PolicyMod> = {}): PolicyMod => ({ text, type: 'suffix', ...x });
const [fire, cold] = [s('+#% to Fire Resistance'), s('+#% to Cold Resistance')];

const n2 = { present: [fire, s('+#% to Fire Resistance', { essence: true })] };

describe('a low roll blocks a mod asked for', () => {
  it('while a mod of its own family is missing, and not because both are resistances', () => {
    expect(families('+X% to Fire Resistance')).not.toEqual([]);
    expect(blocksWanted(fire, [[fire]], families)).toBe(true);
    expect(blocksWanted(cold, [[fire]], families)).toBe(false);
    expect(blocksWanted(cold, [[fire, cold]], families)).toBe(true);
    expect(blocksWanted(cold, [], families)).toBe(false);
    // Another wording of the same family is blocked all the same.
    const of = (t: string) => (/Fire|Cold/.test(t) ? ['Element'] : ['Other']);
    expect(blocksWanted(cold, [[fire]], of)).toBe(true);
    // A plan that does not say what is missing keeps the words.
    expect(blocksWanted(cold, undefined, families)).toBe(true);
  });
});

describe('a low roll\'s short name', () => {
  it('reads whole where the number stood in the middle of the line', () => {
    const low = (w: string): string => lowLine({}, w, (x) => x.join(', '));
    expect(low('Gain Deflection Rating equal to (24–26)% of Evasion Rating')).toBe('Junk: low Deflection Rating from Evasion Rating');
    expect(low('+(38–43)% of Armour also applies to Elemental Damage')).toBe('Junk: low Armour also applies to Elemental Damage');
    expect(low('Gain (13–15)% of Damage as Extra Fire Damage')).not.toMatch(/ of of |equal to of/);
    expect(low('+(26–30)% to Fire Resistance')).toBe('Junk: low Fire Resistance');
  });
});

describe('a second copy of a mod', () => {
  const ess = s('+#% to Fire Resistance', { essence: true });
  it('is junk: the essence\'s one, beside the rolled one', () => {
    const n = { present: [fire, ess] };
    expect([isSpare(n, fire, {}, []), isSpare(n, ess, {}, ['+X% to Fire Resistance'])]).toEqual([false, true]);
    expect(isSpare({ present: [ess, cold] }, ess, {}, ['+X% to Fire Resistance'])).toBe(false);
    // The essence made another mod of the group than the state's words say (realFinish.ts `essences`).
    expect(isSpare(n, ess, {}, ['+X% to Lightning Resistance'])).toBe(false);
    // "Any 2 of": the plan counts both.
    expect(isSpare(n, ess, { slotOf: () => ({ slot: 1, need: 2 }) }, ['+X% to Fire Resistance'])).toBe(false);
  });
  // A dagger's fractured crafted Attack Speed was drawn as new, with other numbers, when a rolled one landed beside it (2026-12-30).
  it('is the rolled one where the pasted essence mod is fractured, which never leaves', () => {
    const look = { fractured: (t: string) => t === '+X% to Fire Resistance', own: () => ({ t: '+31% to Fire Resistance', made: true }) };
    const n = { present: [fire, ess] };
    expect([isSpare(n, fire, look, []), isSpare(n, ess, look, ['+X% to Fire Resistance'])]).toEqual([true, false]);
    expect(isSpare({ present: [ess] }, ess, look, ['+X% to Fire Resistance'])).toBe(false);
    // The rolled one is the fractured one: as ever.
    expect([isSpare(n, fire, { ...look, own: () => ({ t: '+31% to Fire Resistance', made: false }) }, []), isSpare(n, fire, { fractured: look.fractured }, [])]).toEqual([false, false]);
  });
  // "See your finished item" said Fire Resistance twice, both asked for, where the card before it said one is junk (2026-12-30).
  it('is a mod you didn\'t ask for on the finished item', () => {
    const goal: EnginePolicyNode = { key: 'g', rarity: 'rare', present: [ess, { ...fire, tier: 4 }], blocked: [], junkPrefixes: 0, junkSuffixes: 0, expectedCost: 0, visitRate: 1, isStart: false, depth: 1, isGoal: true };
    const drawn = (need: number) => cardOf(goal, { prefixes: 3, suffixes: 3 }, { base: 'Ring', wanted: (t) => [t], slotOf: () => ({ slot: 1, need }) }).lines.map((l) => l.lines[0]);
    expect(drawn(1)).toEqual(['+X% to Fire Resistance', 'A suffix you didn’t ask for']);
    expect(drawn(2)).toEqual(['+X% to Fire Resistance', '+X% to Fire Resistance']);
  });
  // Boots with both were drawn with Movement Speed wanted twice, on an item where one is in the way (2026-12-29).
  it('an essence\'s fixed number is the same mod as the rolled one', () => {
    const rolled = { text: '#% increased Movement Speed', type: 'prefix' as const }, made = { text: '30% increased Movement Speed', type: 'prefix' as const, essence: true as const };
    expect(isSpare({ present: [rolled, made] }, made, {}, ['30% increased Movement Speed'])).toBe(true);
  });
  it('an essence that prints two ways is that mod too, and "or" between two mods is not (2026-12-30)', () => {
    const rolled = { text: 'Adds 1 to # Lightning Damage', type: 'prefix' as const }, made = { text: 'Adds # to # Lightning Damage or Adds 1 to # Lightning Damage', type: 'prefix' as const, essence: true as const };
    expect(isSpare({ present: [rolled, made] }, made, {}, ['Adds X to X Lightning Damage or Adds 1 to X Lightning Damage'])).toBe(true);
    expect(isSpare(n2, ess, {}, ['+X% to Fire Resistance or +X% to Cold Resistance'])).toBe(false);
  });
});

describe('a mod asked for as a prefix and as a suffix', () => {
  const rarity = 'X% increased Rarity of Items found';
  const look = { bothSides: (t: string) => t === rarity, wanted: (t: string, side?: 'prefix' | 'suffix') => [t === rarity ? `(${side === 'prefix' ? '12–15' : '11–14'})% increased Rarity of Items found` : t] };
  const named = (w: readonly string[]) => w.map((x) => look.wanted(x).join(', ')).join(' or ');
  const mod = (type: 'prefix' | 'suffix'): PolicyMod => ({ text: '#% increased Rarity of Items found', type });
  it('is named with its side and that side\'s numbers in a title', () => {
    expect(aimWords([rarity], [[mod('prefix')]], look, named)).toBe('(12–15)% increased Rarity of Items found (prefix)');
    expect(aimWords([rarity], [[mod('suffix')]], look, named)).toBe('(11–14)% increased Rarity of Items found (suffix)');
    expect(aimWords(['X life'], [[s('# life')]], look, named)).toBe('X life');
  });
  it('and in a result\'s words', () => {
    const line: MiniLine = { t: '(12–15)% increased Rarity of Items found', k: 'want', side: 'prefix', added: true };
    const names = { name: (t: string) => named([modWords(t)]), look, cameOff: (t: string) => t, levels: false, nextPart: 2 };
    expect(rowWords({ changes: [{ on: 'lands', as: 'want', mods: ['#% increased Rarity of Items found'] }] }, [line], names)).toBe('(12–15)% increased Rarity of Items found lands');
  });
});

describe('a mod that blocks one you want at any tier, in the recipe view and on the map', () => {
  // A jewel's "Upgrades Radius to Large": the words took "A different mod that blocks …" for the mod that lands, in five languages (2026-12-31).
  it('is said in every language, alone and beside what came off', () => {
    const radius = 'Upgrades Radius to Large, 300% reduced Effect of Small Passive Skills in Radius';
    const names = { name: () => radius, look: { wanted: (t: string) => [t], anyTier: () => true }, cameOff: (t: string) => t, levels: false, nextPart: 2 };
    const lands = { on: 'lands', as: 'low', mods: ['Radius'] } as const;
    const said = [rowWords({ changes: [lands] }, [], names), rowWords({ changes: [lands, { on: 'removed', as: 'junk', side: 'prefix', n: 1 }] }, [], names)];
    expect(said).toEqual([`A different mod that blocks ${radius} lands`, `A different mod that blocks ${radius} lands, unwanted prefix removed`]);
    expect(leftEnglish(said)).toEqual([]);
  });
});

describe('a second copy of a mod that a Chaos Orb takes off, in the recipe view', () => {
  it('is said to come off once, whichever of the two the item shows gone', () => {
    // The bone's green one went, where the words count the second copy: "unwanted prefix removed (Life), …, Life removed" read as two mods.
    const gone: MiniLine = { t: 'Life', k: 'want', side: 'prefix', desecrated: true, removed: true }, junk: MiniLine = { t: 'Junk suffix', k: 'junk', side: 'suffix', added: true };
    const names = { name: (t: string) => t, look: { wanted: (t: string) => [t] }, cameOff: (t: string) => t, levels: false, nextPart: 2 };
    expect(rowWords({ changes: [{ on: 'removed', as: 'inWay', side: 'prefix', mods: ['Life'] }, { on: 'lands', as: 'junk', side: 'suffix', n: 1 }] }, [gone, junk], names)).toBe('Unwanted prefix removed (Life), unwanted suffix lands');
  });
});

describe('a flat mod and a percentage one of the same words, both asked for', () => {
  // An amulet wanting either Energy Shield: both low rolls read "Junk: low maximum Energy Shield" on cards with different moves (2026-12-30).
  const flat = '+(40–45) to maximum Energy Shield', pct = '(24–30)% increased maximum Energy Shield';
  // A card's words have X for a number, and `named` puts the numbers in.
  const said = (all: string[]) => all.map((w) => lowLine({ lowTwin: (x) => lowTwin(x, all.map(modWords)) }, modWords(w), () => w));
  it('are told apart by "increased", and only then', () => {
    expect(said([flat, pct])).toEqual(['Junk: low maximum Energy Shield', 'Junk: low increased maximum Energy Shield']);
    expect(said([pct])).toEqual(['Junk: low maximum Energy Shield']);
    expect(said([pct, flat])).toEqual(['Junk: low increased maximum Energy Shield', 'Junk: low maximum Energy Shield']);
  });
});

describe('two mods the solver can\'t tell apart, one of them green', () => {
  const n = (x: Partial<EnginePolicyNode>) => ({ present: [fire, cold], blocked: [], ...x }) as unknown as EnginePolicyNode;
  it('are not named apart: the plan may have the two names the other way round', () => {
    expect(markedAlike(n({}), [fire, cold])).toBe(true);
    expect(markedAlike(n({ desecratedTarget: cold.text }), [fire, cold])).toBe(false);
    expect(markedAlike(n({ fracturedTarget: fire.text }), [fire, cold])).toBe(false);
  });
  it('a Chaos Orb that lands the plain one again takes one off and adds one', () => {
    const line = (x: Partial<MiniLine>): MiniLine => ({ t: 'Fire or Cold', k: 'want', side: 'suffix', ...x });
    const got = landedAgain([line({ desecrated: true }), line({}), { t: 'Junk suffix', k: 'junk', side: 'suffix' }])!;
    expect(got.filter((l) => l.added)).toEqual([line({ added: true })]);
    expect(got.filter((l) => l.removed)).toEqual([line({ removed: true })]);
    expect(landedAgain([line({}), { ...line({}), t: 'Life' }])).toBeUndefined();
    // Two low rolls it can't tell apart were drawn with nothing new and nothing gone (2026-12-30).
    const low = (x: Partial<MiniLine>): MiniLine => line({ t: 'Junk: low Fire or Cold', k: 'low', blocks: true, ...x });
    const again = landedAgain([low({ desecrated: true }), low({})])!;
    expect([again.filter((l) => l.added), again.filter((l) => l.removed)]).toEqual([[low({ added: true })], [low({ removed: true })]]);
    // Two low rolls: boots with a green low Fire and a plain low Lightning went on to another card with nothing marked (2026-12-30).
    const plain = (x: Partial<MiniLine>): MiniLine => line({ t: 'Junk: low Fire or Lightning', k: 'low', ...x });
    const two = landedAgain([plain({ desecrated: true }), plain({}), line({ t: 'Junk suffix', k: 'junk' })])!;
    expect(two.filter((l) => l.added)).toEqual([plain({ added: true })]);
    expect(two.filter((l) => l.removed)).toEqual([plain({ removed: true })]);
  });
});

describe('a roll that lands or takes one of a mod and its essence\'s copy', () => {
  const ess: MiniLine = { id: 'made life', t: 'Life (essence)', mark: ' (essence)' as const, k: 'want', side: 'prefix', tier: 'essence' };
  const rolled: MiniLine = { t: 'Life', k: 'want', side: 'prefix', tier: 5 };
  const junk: MiniLine = { t: 'Junk prefix', k: 'junk', side: 'prefix' }, copy: MiniLine = { ...junk, id: 'made life', spare: 'Life' };
  const mana: MiniLine = { t: 'Mana', k: 'want', side: 'prefix' };
  const did = (was: MiniLine[], now: MiniLine[]) => {
    const lines = changedLines(was, now);
    return { added: lines.filter((l) => l.added).map((l) => l.t), removed: lines.filter((l) => l.removed).map((l) => l.t), item: lines.filter((l) => !l.removed).length };
  };
  it('is drawn as the one mod it adds, never as the essence\'s one gone and two landed (2026-12-29)', () => {
    expect(did([ess, junk], [rolled, junk, copy])).toEqual({ added: ['Junk prefix'], removed: [], item: 3 });
  });
  it('though the essence\'s has other numbers than the tier asked for (2026-12-29)', () => {
    const [made, speed]: MiniLine[] = [{ id: 'made speed', t: '30% increased Movement Speed (essence)', mark: ' (essence)' as const, k: 'want', side: 'prefix', tier: 'essence' }, { t: '20% increased Movement Speed', k: 'want', side: 'prefix' }];
    const second: MiniLine = { id: 'made speed', t: 'Junk: second Movement Speed', k: 'junk', side: 'prefix', spare: '30% increased Movement Speed' };
    expect(did([made!], [speed!, second])).toEqual({ added: ['20% increased Movement Speed'], removed: [], item: 2 });
    expect(did([speed!, second], [made!, mana])).toEqual({ added: ['Mana'], removed: ['20% increased Movement Speed'], item: 2 });
    // A Chaos Orb that lands the second one takes a junk mod off for it, and the essence's stays where it was.
    expect(did([made!, junk], [speed!, second])).toEqual({ added: ['20% increased Movement Speed'], removed: ['Junk prefix'], item: 2 });
    expect(did([made!, junk], [speed!, junk])).toEqual({ added: ['20% increased Movement Speed'], removed: ['30% increased Movement Speed (essence)'], item: 2 });
  });
  it('a Chaos Orb takes one off and adds one', () => {
    // Lands the second copy in place of a junk mod; takes the rolled one for a junk mod; takes it for another mod.
    expect(did([ess, junk], [rolled, copy])).toEqual({ added: ['Junk prefix'], removed: ['Junk prefix'], item: 2 });
    expect(did([rolled, copy], [ess, junk])).toEqual({ added: ['Junk prefix'], removed: ['Junk prefix'], item: 2 });
    expect(did([rolled, copy], [ess, mana])).toEqual({ added: ['Mana'], removed: ['Junk prefix'], item: 2 });
    // No second copy: the essence's mod really went, and a rolled one landed.
    expect(did([ess, junk], [rolled, junk])).toEqual({ added: ['Life'], removed: ['Life (essence)'], item: 2 });
  });
});

describe('a resistance past the one a Flux plan counts', () => {
  const line = (t: string, x: Partial<MiniLine> = {}): MiniLine => ({ t, k: 'want', side: 'suffix', ...x });
  const COLD = '+(21–25)% to Cold Resistance', TWINS = '+(21–25)% to Fire Resistance or +(21–25)% to Lightning Resistance';

  it('is drawn as junk, by name and with no tier (2026-12-30)', () => {
    expect(asDrawn(line(TWINS, { extra: true, tier: 5 }))).toEqual({ t: 'Junk: Fire Resistance or Lightning Resistance', k: 'junk', side: 'suffix' });
    expect(asDrawn(line(COLD, { tier: 5 }))).toEqual(line(COLD, { tier: 5 }));
    expect(lineWords(line('+(21–25)% to Fire Resistance', { extra: true }))).toBe('Junk: Fire Resistance');
    render(createElement(MiniCard, { rarity: 'rare', base: 'Ruby Ring', lines: [line(COLD), line(TWINS, { extra: true })] }));
    expect([...document.querySelectorAll('.mc-want')].map((x) => x.textContent)).toEqual([`S${COLD}`]);
    expect([...document.querySelectorAll('.mc-junk')].map((x) => x.textContent)).toEqual(['SJunk: Fire Resistance or Lightning Resistance']);
  });

  it('is the same mod once it counts: losing the Cold neither adds nor takes it', () => {
    const was = [line(COLD), line(TWINS, { extra: true })], now = [line(TWINS)];
    expect(changedLines(was, now).filter((l) => l.added || l.removed).map((l) => l.t)).toEqual([COLD]);
  });

  it('is no loss when a bone takes it off', () => {
    const end = (lines: MiniLine[]) => ({ lines, left: 1, done: false });
    expect(boneResultWords([line(COLD), line(TWINS, { extra: true })], end([line(COLD), line('Junk suffix', { k: 'junk', desecrated: true })]), [])).toBe('');
    expect(boneResultWords([line(COLD), line(TWINS, { extra: true })], end([line(TWINS), line('Junk suffix', { k: 'junk', desecrated: true })]), [])).toMatch(/^You lost .*Cold/);
  });
});
