import { describe, it, expect } from 'vitest';
import type { EnginePolicyEdge, EnginePolicyNode, PolicyMod } from './engineTypes';
import { describeItem, forgemarkPlace, forgemarkPlaces, isReforge, outcomeWords, whittleWords } from './stateWords';

const mod = (text: string, type: 'prefix' | 'suffix' = 'prefix'): PolicyMod => ({ text, type });
const node = (over: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key: 'k', present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare',
  isStart: false, isGoal: false, depth: 1, visitRate: 0, expectedCost: 10, ...over,
});
const edge = (to: string): EnginePolicyEdge => ({ from: 'k', to, action: 'Exalted Orb', prob: 0.5, regress: false });

describe('what the item is, in words', () => {
  it('names a bare start, and otherwise its rarity, the mods wanted and the ones not', () => {
    expect(describeItem(node({ isStart: true, rarity: 'normal' }), 'A white base')).toBe('A white base');
    expect(describeItem(node({ present: [mod('Spell Damage')], junkSuffixes: 1 }), 'x'))
      .toBe('Rare · Spell Damage, and one suffix you did not ask for');
    expect(describeItem(node({ rarity: 'magic', junkPrefixes: 1 }), 'x')).toBe('Magic · one prefix, none of them wanted');
  });

  it('says what has to come off first — unless asked not to, as the Tablets tab does', () => {
    const stuck = node({ blocked: [mod('Cast Speed', 'suffix')], desecratedJunk: 'prefix', junkPrefixes: 1 });
    expect(describeItem(stuck, 'x')).toBe(
      'Rare · one prefix, none of them wanted; Cast Speed is below the tier you asked; the unwanted prefix came from a Desecration');
    expect(describeItem(stuck, 'x', false)).toBe('Rare · one prefix, none of them wanted');
  });

  // "Magic · nothing on it; Life is below the tier you asked" said both of one item (2026-12-31).
  it('never calls an item empty that holds a mod in the way', () => {
    expect(describeItem(node({ rarity: 'magic', blocked: [mod('Life')] }), 'x')).toBe('Magic · Life is below the tier you asked');
    expect(describeItem(node({ blocked: [mod('Life')], obstacles: [mod('Rarity')] }), 'x')).toBe('Rare · Life is below the tier you asked; Rarity blocks a mod you want');
    expect(describeItem(node(), 'x')).toBe('Rare · nothing on it');
  });

  // An essence's mod shares no family with a rolled one, so it blocks nothing: only a rolled one is said to.
  it('says an unwanted mod blocks a wanted one only where it does', () => {
    expect(describeItem(node({ present: [mod('Life')], obstacles: [mod('Rarity')] }), 'x')).toBe('Rare · Life; Rarity blocks a mod you want');
    expect(describeItem(node({ present: [mod('Life')], obstacles: [{ ...mod('Runic Ward'), essence: true }] }), 'x'))
      .toBe('Rare · Life; Runic Ward is not one you asked for');
  });
});

describe('what an outcome did, in words', () => {
  const here = node({ present: [mod('Spell Damage')] });
  // Counted against the item before, three suffixes on one that had a suffix read as two (2026-12-31).
  it('counts every mod an Orb of Alchemy rolls, whatever the item held', () => {
    const magic = node({ rarity: 'magic', blocked: [mod('Life')], junkSuffixes: 1 }), alch = { ...edge('n'), action: 'Alchemy' };
    expect(outcomeWords(magic, node({ key: 'n', junkPrefixes: 1, junkSuffixes: 3 }), alch)).toBe('A prefix you did not ask for lands · three suffixes you did not ask for land');
    expect(outcomeWords(magic, node({ key: 'n', blocked: [mod('Life')], junkPrefixes: 1, junkSuffixes: 2 }), alch))
      .toBe('Life lands below the tier you asked · a prefix you did not ask for lands · two suffixes you did not ask for land');
    expect(outcomeWords(node({ rarity: 'magic', present: [mod('Life')] }), node({ key: 'n', junkPrefixes: 2, junkSuffixes: 2 }), alch)).toMatch(/Life is removed/);
  });

  it('says what landed, what was removed and what landed too low', () => {
    expect(outcomeWords(here, node({ key: 'n', present: [mod('Spell Damage'), mod('Cast Speed', 'suffix')] }), edge('n')))
      .toBe('Cast Speed lands');
    expect(outcomeWords(here, node({ key: 'n', present: [mod('Spell Damage')], junkSuffixes: 1 }), edge('n')))
      .toBe('A suffix you did not ask for lands');
    expect(outcomeWords(here, node({ key: 'n', present: [] }), edge('n'))).toBe('Spell Damage is removed');
    expect(outcomeWords(here, node({ key: 'n', present: [mod('Spell Damage')], blocked: [mod('Cast Speed', 'suffix')] }), edge('n')))
      .toBe('Cast Speed lands below the tier you asked');
    const junky = node({ present: [mod('Spell Damage')], junkPrefixes: 1 });
    expect(outcomeWords(junky, node({ key: 'n', present: [mod('Spell Damage')], junkSuffixes: 1 }), edge('n')))
      .toBe('A prefix you did not want is removed · a suffix you did not ask for lands');
  });

  // "Keep this part's goal is reached, finished" was said of a bone's offer that lands the last okay suffix (2026-12-29).
  it('counts okay mods, which all read alike', () => {
    const okay: PolicyMod = { text: 'Any okay suffix', type: 'suffix', okay: true };
    const one = node({ present: [okay] }), two = node({ key: 'g', present: [okay, { ...okay }] });
    expect(outcomeWords(one, { ...two, isGoal: true }, edge('g'))).toBe('Any okay suffix lands — finished');
    expect(outcomeWords(two, { ...one, key: 'o' }, edge('o'))).toBe('Any okay suffix is removed');
  });

  it('calls the goal finished, and an outcome that changes nothing the plan counts what it is', () => {
    expect(outcomeWords(here, node({ key: 'g', isGoal: true, present: [mod('Spell Damage'), mod('Cast Speed')] }), edge('g')))
      .toBe('Cast Speed lands — finished');
    expect(outcomeWords(here, here, edge('k'))).toBe('Nothing that helps — the item counts the same as before');
  });
});

describe('an outcome that takes off, or lands, what is in the way', () => {
  // It read "Nothing that helps", though freeing the mod is why the plan played the orb (2026-12-27).
  const life = mod('Life'), str = mod('Strength', 'suffix'), rarity = mod('Rarity');
  const lands = (from: EnginePolicyNode, to: Partial<EnginePolicyNode>): string => outcomeWords(from, node({ key: 'n', ...to }), edge('n'));

  it('names the low roll taken off, each its own result', () => {
    const low = node({ blocked: [life, str] });
    expect(lands(low, { blocked: [str] })).toBe('The low roll of Life is removed');
    expect(lands(low, { blocked: [life] })).toBe('The low roll of Strength is removed');
    // A Chaos Orb on it: one low roll goes and the same junk lands, on two different items.
    expect(lands(low, { blocked: [str], junkPrefixes: 1 })).toBe('The low roll of Life is removed · a prefix you did not ask for lands');
    expect(lands(low, { blocked: [life], junkPrefixes: 1 })).toBe('The low roll of Strength is removed · a prefix you did not ask for lands');
  });

  it('says only that the mod lands where the better roll takes the low one\'s place', () => {
    expect(lands(node({ blocked: [life] }), { present: [life] })).toBe('Life lands');
  });

  it('names a mod in the way, with its side, as it lands and as it goes', () => {
    expect(lands(node(), { obstacles: [rarity] })).toBe('A prefix you did not ask for lands (Rarity)');
    expect(lands(node({ obstacles: [rarity] }), {})).toBe('A prefix you did not want is removed (Rarity)');
    // The same words on the other side are another mod.
    expect(lands(node({ obstacles: [rarity] }), { obstacles: [mod('Rarity', 'suffix')] }))
      .toBe('A suffix you did not ask for lands (Rarity) · a prefix you did not want is removed (Rarity)');
  });

  it('says nothing of them into the goal, which is drawn clean', () => {
    expect(lands(node({ blocked: [str], obstacles: [rarity] }), { isGoal: true, present: [life] })).toBe('Life lands — finished');
  });
});

describe('what a Fracturing Orb did, in words', () => {
  // It adds and removes nothing, so the counts alone read "Nothing that helps" for the lock on a wanted mod, and a
  // lock on junk moved it off the Whittling lines and read "an unwanted prefix is swapped". A card then merged the
  // good lock with a bad one under the same words, and showed the merged chance.
  const lo = { prefixes: 1, suffixes: 0, below: 76, under: [{ level: 76, prefixes: 1, suffixes: 0 }], lines: [76] };
  const before = node({ present: [mod('Spell Damage'), mod('Cast Speed', 'suffix')], junkPrefixes: 1, junkSuffixes: 1, lowJunk: lo });
  const frac = { ...edge('n'), action: 'Fracturing Orb', prob: 0.25 };
  it('names the mod it locked, wanted or not', () => {
    expect(outcomeWords(before, node({ ...before, key: 'n', fracturedTarget: 'Spell Damage' }), frac))
      .toBe('The Fracturing Orb locks Spell Damage');
    expect(outcomeWords(before, node({ ...before, key: 'n', fracturedJunk: 'prefix', lowJunk: { ...lo, prefixes: 0, under: [] } }), frac))
      .toBe('The Fracturing Orb locks an unwanted prefix');
    expect(outcomeWords(before, node({ ...before, key: 'n', fracturedJunk: 'suffix' }), frac))
      .toBe('The Fracturing Orb locks an unwanted suffix');
  });
  it('says so when what it locked is the low roll of a wanted mod, or a mod in the way', () => {
    const low = node({ present: [mod('Fire')], blocked: [mod('Cold', 'suffix')], junkPrefixes: 2 });
    expect(outcomeWords(low, node({ ...low, key: 'n', fracturedTarget: 'Cold' }), frac)).toBe('The Fracturing Orb locks the low roll of Cold');
    expect(outcomeWords(low, node({ ...low, key: 'n', fracturedTarget: 'Fire' }), frac)).toBe('The Fracturing Orb locks Fire');
    const inWay = node({ present: [mod('Fire')], obstacles: [mod('Rarity', 'suffix')], junkPrefixes: 2 });
    expect(outcomeWords(inWay, node({ ...inWay, key: 'n', fracturedTarget: 'Rarity' }), frac)).toBe('The Fracturing Orb locks an unwanted suffix (Rarity)');
  });
});

describe('what a Forgemark or a Bloodvial did, in words', () => {
  // Its new mod comes out fractured, so the lock showed up as the state's lock, and its results read "The Fracturing
  // Orb locks Life" though no Fracturing Orb was used: the reforge itself locks the mod it makes.
  const before = node({ present: [mod('Spell Damage')], junkPrefixes: 1, junkSuffixes: 1 });
  const mark = { ...edge('n'), action: 'Sovereign Iron (on a junk suffix)' };
  it('says the reforge locked the mod it made, never the Fracturing Orb', () => {
    const wanted = outcomeWords(before, node({ key: 'n', present: [mod('Spell Damage'), mod('Cast Speed', 'suffix')], junkPrefixes: 1, fracturedTarget: 'Cast Speed' }), mark);
    expect(wanted).toBe('The mod the reforge makes is fractured · Cast Speed lands · a suffix you did not want is removed');
    const junk = outcomeWords(before, node({ key: 'n', present: [mod('Spell Damage')], junkPrefixes: 2, fracturedJunk: 'prefix' }), mark);
    expect(junk).not.toMatch(/Fracturing Orb/);
    expect(junk).toMatch(/^The mod the reforge makes is fractured/);
    const vial = { ...edge('n'), action: 'Bloodvial of Komaki (on a mod below its tier)' };
    expect(outcomeWords(before, node({ key: 'n', present: [mod('Spell Damage')], junkPrefixes: 1, junkSuffixes: 1, fracturedJunk: 'suffix' }), vial))
      .toMatch(/^The mod the reforge makes is fractured/);
    const two = { ...edge('n'), action: 'Sovereign Iron ×2 (on a junk prefix, on a junk suffix)' };
    expect(outcomeWords(before, node({ key: 'n', present: [mod('Spell Damage'), mod('Life'), mod('Cast Speed', 'suffix')], fracturedTarget: 'Life', fracturedAlso: ['Cast Speed'] }), two))
      .toMatch(/^Every mod the reforge makes is fractured/);
  });

  it('tells a reforge by the places its label names, as actionLabel spells them', () => {
    for (const on of ['prefix', 'suffix', 3] as const) expect(isReforge(`Undying Hide (${forgemarkPlace(on)})`)).toBe(true);
    expect(isReforge(`Undying Hide ×3 (${forgemarkPlaces(['prefix', 'suffix', 3])})`)).toBe(true);
    expect(isReforge(`Undying Hide ×4 (${forgemarkPlaces(['prefix', 'prefix', 2, 5])})`)).toBe(true);
    for (const other of ['Fracturing Orb', "Fracturing Orb + Hinekora's Lock", 'Exalt (Sinistral, Greater)', 'Desecrate (Ancient, on the Mark)', 'Chaos (Whittling)'])
      expect(isReforge(other)).toBe(false);
  });

  it('still names the Fracturing Orb for the orb itself, a Lock\'s preview of it included', () => {
    const orb = { ...edge('n'), action: "Fracturing Orb + Hinekora's Lock" };
    expect(outcomeWords(before, node({ ...before, key: 'n', fracturedTarget: 'Spell Damage' }), orb)).toBe('The Fracturing Orb locks Spell Damage');
  });
});

describe('the junk against the Whittling level lines', () => {
  const lines = [76, 80];
  const lo = (under: { level: number; prefixes: number; suffixes: number }[]) => ({
    prefixes: under.reduce((a, u) => a + u.prefixes, 0), suffixes: under.reduce((a, u) => a + u.suffixes, 0), below: 76, under, lines,
  });
  it('says which line each unwanted mod sits under, and that the rest are above them all', () => {
    expect(whittleWords(node({ junkPrefixes: 1, junkSuffixes: 1, lowJunk: lo([{ level: 76, prefixes: 1, suffixes: 0 }, { level: 80, prefixes: 0, suffixes: 1 }]) })))
      .toBe('a prefix under modifier level 76, a suffix under modifier level 80');
    expect(whittleWords(node({ junkSuffixes: 2, lowJunk: lo([{ level: 80, prefixes: 0, suffixes: 1 }]) })))
      .toBe('a suffix under modifier level 80, the other at modifier level 80 or above');
    expect(whittleWords(node({ junkSuffixes: 1, lowJunk: lo([]) }))).toBe('the unwanted mod is at modifier level 80 or above');
    expect(whittleWords(node({ lowJunk: lo([]) }))).toBe('');
  });
  it('names the line a landed unwanted mod rolled under', () => {
    const here = node({ present: [mod('Spell Damage')], lowJunk: lo([]) });
    expect(outcomeWords(here, node({ key: 'n', present: [mod('Spell Damage')], junkSuffixes: 1, lowJunk: lo([{ level: 80, prefixes: 0, suffixes: 1 }]) }), edge('n')))
      .toBe('A suffix you did not ask for lands under item level 80');
    expect(outcomeWords(here, node({ key: 'n', present: [mod('Spell Damage')], junkSuffixes: 1, lowJunk: lo([]) }), edge('n')))
      .toBe('A suffix you did not ask for lands at item level 80 or above');
  });
});

// Beside a mod's Essence copy its low roll is another mod: an Orb of Annulment that took it off read "Nothing that helps" (2026-12-30).
describe('a low roll beside the same mod from an Essence', () => {
  const made: PolicyMod = { ...mod('Fire Resistance', 'suffix'), essence: true }, low = mod('Fire Resistance', 'suffix');
  const before = node({ present: [made], blocked: [low] });
  it('says it came off, and says nothing of it where a good roll takes its place', () => {
    expect(outcomeWords(before, node({ key: 'n', present: [made] }), edge('n'))).toBe('The low roll of Fire Resistance is removed');
    expect(outcomeWords(before, node({ key: 'n', present: [mod('Fire Resistance', 'suffix'), made] }), edge('n'))).not.toMatch(/low roll/);
  });
});

// The goal is drawn as one item, holding one mod of an "any of" group: a Regal Orb that finished an item with another of them read
// "Attribute Requirements and Spirit land" (2026-12-30).
describe('a finish on an item with another mod of the group than the one the goal is drawn with', () => {
  const goal = node({ key: 'goal', isGoal: true, present: [mod('Attribute Requirements', 'suffix'), mod('Spirit'), mod('Evasion')] });
  const end = (landed: string[], gone: string[] = [], prob = 0.5) => ({ landed, gone, prob });
  const to = (...ends: ReturnType<typeof end>[]) => ({ ...edge('goal'), action: 'Chaos', ends });
  const held = node({ present: [mod('Life Regeneration', 'suffix'), mod('Evasion')] });
  it('names the mods that landed and came off, as the solver has them', () => {
    expect(outcomeWords(held, goal, to(end(['Spirit'])))).toBe('Spirit lands — finished');
    expect(outcomeWords(held, goal, to(end(['Spirit', 'Evasion'])))).toBe('Spirit and Evasion land — finished');
    expect(outcomeWords(held, goal, to(end(['Spirit'], ['Life'])))).toBe('Spirit lands · Life is removed — finished');
    expect(outcomeWords(held, goal, to(end([])))).toBe('This part’s goal is reached');
  });
  it('says either where one of several mods finishes it, and only what every finish shares otherwise', () => {
    expect(outcomeWords(held, goal, to(end(['Spirit']), end(['Mana'], ['Life'])))).toBe('Spirit or Mana lands — finished');
    expect(outcomeWords(held, goal, to(end(['Spirit', 'Mana']), end(['Spirit'])))).toBe('Spirit lands — finished');
    expect(outcomeWords(held, goal, to(end(['Spirit'], ['Life']), end(['Spirit'])))).toBe('Spirit lands — finished');
    expect(outcomeWords(held, goal, to(end(['Spirit', 'Mana']), end(['Cast Speed'])))).toBe('This part’s goal is reached');
  });
  it('names none on a plan saved before its finishes were kept, where the goal drawn is another item', () => {
    expect(outcomeWords(held, goal, edge('goal'))).toBe('This part’s goal is reached');
    expect(outcomeWords(node({ present: [mod('Evasion')] }), goal, edge('goal'))).toBe('Attribute Requirements and Spirit land — finished');
  });
});
