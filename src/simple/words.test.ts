import { describe, it, expect } from 'vitest';
import type { EngineMarkovResult, EnginePlan, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes';
import { EN } from '../lib/i18n.ts';
import { LADDER_CARDS, actionWords, chanceWords, itemsOf, lowerFirst, matchesSearch, playsFracturingOrb, recipeLines, shoppingList, walkthrough, aimsIn, modWords, wordLines } from './words.ts';

describe('the mod search', () => {
  it('matches every word, in any order', () => {
    expect(matchesSearch('#% increased Physical Damage', 'phys damage')).toBe(true);
    expect(matchesSearch('#% increased Physical Damage', 'damage increased')).toBe(true);
    expect(matchesSearch('#% increased Physical Damage', 'cold damage')).toBe(false);
  });

  it('reads a line copied off an item, numbers and all', () => {
    expect(matchesSearch('+#% to Critical Hit Chance', '+5% to Critical Hit Chance')).toBe(true);
    expect(matchesSearch('#% increased Physical Damage\n+# to Accuracy Rating', '254% increased physical')).toBe(true);
  });

  it('finds nothing for an empty query', () => {
    expect(matchesSearch('+# to maximum Life', '  ')).toBe(false);
  });
});


describe('a fixed recipe', () => {
  // It read "Aims for +X to maximum Life" under a part that aims for +(200–224) (2026-12-30).
  it('names each mod it aims for by its own numbers', () => {
    const tiers: Record<string, string> = { '+X to maximum Life': '+(200–224) to maximum Life', '+X% to Fire Resistance': '+(36–40)% to Fire Resistance' };
    const aims = (target: string) => recipeLines({ steps: [{ n: 1, currency: 'exalt', label: 'Exalted Orb', target, prob: 0.1 }] } as unknown as EnginePlan, (w) => tiers[w] ?? w)[0]!.aims;
    expect(aims('+# to maximum Life')).toBe('+(200–224) to maximum Life');
    expect(aims('++# to maximum Life  ++#% to Fire Resistance')).toBe('+(200–224) to maximum Life and +(36–40)% to Fire Resistance');
    expect(aims('+# to maximum Life + +#% to Fire Resistance')).toBe('+(200–224) to maximum Life + +(36–40)% to Fire Resistance');
    // A mod rolled only to be taken off, and the steps that take one off: "Aims for removes the throwaway" (2026-12-31).
    expect(aims('any prefix — a throwaway for the next step to remove')).toBe('any prefix, to take off later');
    expect(aims('any modifier — a throwaway, annulled off below')).toBe('any mod, to take off later');
    expect(aims('removes the throwaway')).toBe('removing that mod');
    expect(aims('removes the throwaway suffix')).toBe('removing that mod');
    expect(aims('removes +# to maximum Life')).toBe('removing +X to maximum Life');
    expect(aims('++# to maximum Life  −the throwaway prefix (random)')).toBe('+(200–224) to maximum Life and removing that mod (random)');
  });
});

describe('the ladder numbers every state a result leads to', () => {
  // A long route (200 Exalts in a row, each 90% junk-free progress) where every step can also land the wanted mod
  // low, which takes one Annulment to put right. Past a cap of 120 cards those results had no card: they read
  // "Orb of Annulment, then …", the likeliest end of a move the ladder never showed.
  const n = 200;
  const node = (key: string, over: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
    key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: false, isGoal: false,
    depth: 1, visitRate: 1, expectedCost: 10, action: 'Exalted Orb', actionCost: 1, ...over,
  });
  const nodes: EnginePolicyNode[] = [];
  const edges: EnginePolicyEdge[] = [];
  const e = (from: string, to: string, prob: number, action = 'Exalted Orb'): EnginePolicyEdge => ({ from, to, prob, action, regress: false });
  for (let i = 0; i < n; i++) {
    nodes.push(node(`s${i}`, { isStart: i === 0, junkPrefixes: i % 3, expectedCost: 1000 - i }));
    nodes.push(node(`low${i}`, { blocked: [{ text: `Mod ${i}`, type: 'prefix' }], action: 'Orb of Annulment', expectedCost: 1001 - i }));
    edges.push(e(`s${i}`, i + 1 < n ? `s${i + 1}` : 'goal', 0.9), e(`s${i}`, `low${i}`, 0.1));
    edges.push(e(`low${i}`, `s${i}`, 1, 'Orb of Annulment'));
  }
  nodes.push(node('goal', { isGoal: true, action: undefined, actionCost: undefined, expectedCost: 0, present: [{ text: 'Wanted', type: 'prefix' }] }));
  const m = { nodes, edges, expectedCost: 1000, feasible: true, applicable: true, converged: true, bound: 'exact', assumedOdds: false } as unknown as EngineMarkovResult;

  it('gives every result a card to go to', () => {
    const walk = walkthrough(m, (x) => x.key, LADDER_CARDS);
    const loose = walk.flatMap((st) => [st.next, ...st.otherwise.map((o) => o.then)])
      .filter((t) => !/^(go to step \d+|you are done|do this step again)$/.test(t));
    expect(loose).toEqual([]);
  });
});

describe('a result that lands a wanted mod is listed however rare', () => {
  // A Chaos Orb on a Rare whose wanted mod sits below its tier: 0.45% of the time it lands at the tier and the item
  // is done. Results under 0.5% were dropped from the step, the finish with them, and the card said "rarer rolls".
  const at = (key: string, over: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
    key, present: [], blocked: [], junkPrefixes: 1, junkSuffixes: 1, rarity: 'rare', isStart: false, isGoal: false,
    depth: 1, visitRate: 1, expectedCost: 10, action: 'Chaos Orb', actionCost: 1, ...over,
  });
  const nodes = [
    at('start', { isStart: true, rarity: 'normal', junkPrefixes: 0, junkSuffixes: 0, action: 'Regal Orb' }),
    at('low', { blocked: [{ text: 'Life', type: 'prefix' }] }),
    at('low2', { blocked: [{ text: 'Life', type: 'prefix' }], junkSuffixes: 0, junkPrefixes: 2 }),
    at('goal', { isGoal: true, action: undefined, actionCost: undefined, expectedCost: 0, present: [{ text: 'Life', type: 'prefix' }] }),
  ];
  const e = (from: string, to: string, prob: number, action = 'Chaos Orb'): EnginePolicyEdge => ({ from, to, prob, action, regress: false });
  const edges = [e('start', 'low', 1, 'Regal Orb'), e('low', 'low', 0.6), e('low', 'low2', 0.3955), e('low', 'goal', 0.0045),
    e('low2', 'low', 0.5), e('low2', 'goal', 0.0045), e('low2', 'low2', 0.4955)];
  const m = { nodes, edges, expectedCost: 10, feasible: true, applicable: true, converged: true, bound: 'exact', assumedOdds: false } as unknown as EngineMarkovResult;

  it('keeps the 0.45% finish on the step', () => {
    const walk = walkthrough(m, (x) => x.key, LADDER_CARDS);
    const chaos = walk.filter((st) => st.node.key === 'low' || st.node.key === 'low2');
    expect(chaos.length).toBeGreaterThan(0);
    for (const st of chaos) {
      const all = [{ what: st.hope, chance: st.chance }, ...st.otherwise];
      expect(all.some((o) => /finished/.test(o.what) && Math.abs(o.chance - 0.0045) < 1e-9)).toBe(true);
    }
  });
});

describe('chances in plain words', () => {
  it('reads 100% only for a sure thing: a likely result just under it is rounded down, never up', () => {
    // A step card listed "100%" beside its 0.4% junk outcome, and "Works 100% of the time" for a plan that can
    // fail: 0.996 was rounded up to the whole percent.
    expect(chanceWords(1)).toBe('100%');
    expect(chanceWords(0.996)).toBe('99.6%');
    expect(chanceWords(0.9995)).toBe('99.9%');
    expect(chanceWords(1 - 1e-6)).toBe('99.9%');
    // A sure thing summed from its parts can land a rounding error under 1: still a sure thing.
    expect(chanceWords(0.1 + 0.2 + 0.7 - 1e-15)).toBe('100%');
    expect(chanceWords(0.995)).toBe('99.5%');
  });

  it('keeps the usual rounding everywhere else', () => {
    expect(chanceWords(0.994)).toBe('99%');
    expect(chanceWords(0.5)).toBe('50%');
    expect(chanceWords(0.067)).toBe('6.7%');
    expect(chanceWords(0.0028)).toBe('0.28%');
    expect(chanceWords(0)).toBe('0%');
  });

  it('writes a chance a hair under a boundary like the chance at it', () => {
    // Each form was picked from the unrounded chance, so the printed number ran past its own form.
    expect(chanceWords(0.0996)).toBe('10%');
    expect(chanceWords(0.1)).toBe('10%');
    expect(chanceWords(0.00996)).toBe('1.0%');
    expect(chanceWords(0.01)).toBe('1.0%');
    expect(chanceWords(1 / 999_999.6)).toBe('1 in 1.0 million');
    expect(chanceWords(1 / 1e6)).toBe('1 in 1.0 million');
    expect(chanceWords(1 / 999_960_000)).toBe('1 in 1.0 billion');
    expect(chanceWords(1 / 1e9)).toBe('1 in 1.0 billion');
    // Just inside each band, unchanged.
    expect(chanceWords(0.0994)).toBe('9.9%');
    expect(chanceWords(0.00994)).toBe('0.99%');
    expect(chanceWords(1 / 999_999.4)).toBe('1 in 999,999');
    expect(chanceWords(1 / 999_940_000)).toBe('1 in 999.9 million');
  });
});

describe('a Forgemark step', () => {
  it('pictures the mark itself, not an omen, and says what the bench does', async () => {
    const { effectOf, itemsOf } = await import('./words');
    expect(itemsOf('Sovereign Iron (on a junk suffix)')).toEqual(['Sovereign Iron']);
    expect(itemsOf('Crimson Iron (on a mod below its tier)')).toEqual(['Crimson Iron']);
    expect(effectOf('Sovereign Iron (on a junk suffix)')).toMatch(/modifier level 50 or more, locked for good \(fractured\), as a prefix or suffix/);
    expect(effectOf('Crimson Iron (on a junk prefix)')).not.toMatch(/modifier level/);
    // The minimum level never rules out a mod, only its low tiers (floorFor, pool.ts): Rarity of Items found stops at level 40 (2026-12-30).
    const tail = /\. A mod whose best tier is lower comes at that tier$/;
    expect(effectOf('Sovereign Iron (on a junk suffix)')).toMatch(tail);
    expect(effectOf('Desecrate (Preserved, on the Mark)')).toMatch(tail);
    expect(effectOf('Crimson Iron (on a junk prefix)')).not.toMatch(tail);
  });

  it('says what an essence does at every level, a Greater one too (2026-12-29)', async () => {
    const { effectOf } = await import('./words');
    for (const e of ['Essence of Insulation', 'Lesser Essence of Insulation', 'Greater Essence of Insulation']) expect(effectOf(e)).toBe('Adds its mod for certain and makes the item Rare');
    expect(effectOf('Perfect Essence')).toMatch(/^Swaps a random mod/);
  });

  // Even odds hold only while both sides have room after the removal (markovActions.ts `contemptOutcomes`, `pairOutcomes`).
  it('Liquid Contempt and Ferocity add one of two mods where there is room, with no odds of their own, in every language (2026-12-29)', async () => {
    const { effectOf } = await import('./words');
    for (const e of ['Potent Liquid Contempt', 'Ancient Potent Liquid Contempt', 'Potent Liquid Ferocity']) {
      const said = effectOf(e);
      expect(said).toMatch(/^Removes a random mod, then adds ".+" as a prefix or ".+" as a suffix, wherever there is room$/);
      expect(said).not.toMatch(/50/);
      for (const [file, phrases] of Object.entries(import.meta.glob<Record<string, string>>('../../data/i18n/phrases/*.json', { eager: true, import: 'default' }))) {
        for (const line of [said, `${said}.`]) expect(phrases[line], file).toBeTruthy();
      }
    }
  });

  it('a Bloodvial: pictures the vial, and says it makes a locked Bloodforged suffix with assumed even odds', async () => {
    const { effectOf, itemsOf } = await import('./words');
    expect(itemsOf('Bloodvial of Rithva (on a junk suffix)')).toEqual(['Bloodvial of Rithva']);
    expect(effectOf('Bloodvial of Rithva (on a junk suffix)')).toMatch(/random Bloodforged suffix, locked for good \(fractured\) \(each one assumed equally likely\)/);
  });
});

describe('a roll that takes the desecrated mod off says so (2026-12-29)', () => {
  // The next move depends on which unwanted suffix went, and both read "a suffix you did not want is removed".
  const at = (key: string, over: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
    key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 1, rarity: 'rare', isStart: false, isGoal: false,
    depth: 1, visitRate: 1, expectedCost: 10, action: 'Annul', actionCost: 1, ...over,
  });
  const said = (from: Partial<EnginePolicyNode>, outs: EnginePolicyNode[]) => {
    const nodes = [at('s', { isStart: true, junkSuffixes: 2, desecratedJunk: 'suffix', ...from }), ...outs, at('g', { isGoal: true, junkSuffixes: 0, action: undefined })];
    const edges = [...outs.map((o) => ({ from: 's', to: o.key, prob: 1 / outs.length, action: 'Annul', regress: false })), ...outs.map((o) => ({ from: o.key, to: 'g', prob: 1, action: 'Annul', regress: false }))];
    const st = walkthrough({ nodes, edges, expectedCost: 1, feasible: true, applicable: true, converged: true, bound: 'exact' } as unknown as EngineMarkovResult, (n) => n.key)[0]!;
    return [st.hope, ...st.otherwise.map((o) => o.what)].sort();
  };
  it('on an Annulment', () => {
    expect(said({}, [at('plain'), at('green', { desecratedJunk: 'suffix' })])).toEqual(['A suffix you did not want is removed', 'The desecrated suffix is removed']);
  });
  it('on a Chaos Orb that lands junk on the same side', () => {
    expect(said({}, [at('swap', { junkSuffixes: 2 })])).toEqual(['The desecrated suffix is swapped for another unwanted suffix']);
  });
  it('two results that read alike but leave different marks stay two', () => {
    const life = { text: 'Life', type: 'prefix' as const };
    expect(said({ desecratedJunk: undefined, present: [life], desecratedTarget: 'Life' }, [at('x', { present: [life], junkPrefixes: 1 }), at('a', { present: [life] }), at('b', { present: [life], desecratedTarget: 'Life' })])).toHaveLength(3);
  });
  it('and a level it names is a modifier level', () => {
    const lo = (under: { level: number; prefixes: number; suffixes: number }[]) => ({ prefixes: 0, suffixes: 0, below: 38, under, lines: [38] });
    expect(said({ desecratedJunk: undefined, junkSuffixes: 0, lowJunk: lo([]) }, [at('a', { lowJunk: lo([{ level: 38, prefixes: 0, suffixes: 1 }]) })])).toEqual(['A suffix you did not ask for lands under modifier level 38']);
  });
  // 2026-12-29: boots with an essence's Life and a low Life roll: a Chaos that made the low roll a good one read as "again".
  it('a low roll swapped for the mod itself, beside an essence\'s copy, is a result of its own', () => {
    const life = { text: 'Life', type: 'prefix' as const };
    const made = { ...life, essence: true as const };
    const outs = [at('x', { present: [made], blocked: [life], junkPrefixes: 1 }), at('again', { present: [made], blocked: [life] }), at('landed', { present: [life, made] })];
    expect(said({ desecratedJunk: undefined, present: [made], blocked: [life] }, outs)).toHaveLength(3);
  });
  // 2026-12-29: an amulet with Rarity asked for on both sides: a Chaos that swapped the suffix for the prefix read as "again".
  it('a mod swapped for the same words on the other side is a result of its own', () => {
    const [p, x] = [{ text: 'Rarity', type: 'prefix' as const }, { text: 'Rarity', type: 'suffix' as const }];
    const outs = [at('x', { present: [x], junkPrefixes: 1 }), at('again', { present: [x] }), at('other', { present: [p] })];
    expect(said({ desecratedJunk: undefined, present: [x] }, outs)).toHaveLength(3);
  });
  // 2026-12-29: a jewel whose Energy Shield a liquid emotion made: a Chaos that swapped it for a rolled one read as "again".
  it('a rolled mod in place of the crafted one is a result of its own', () => {
    const es = { text: 'Energy Shield', type: 'prefix' as const };
    const outs = [at('x', { present: [es], craftedTarget: es, junkPrefixes: 1 }), at('again', { present: [es], craftedTarget: es }), at('rolled', { present: [es] })];
    expect(said({ desecratedJunk: undefined, present: [es], craftedTarget: es }, outs)).toHaveLength(3);
  });
  // 2026-12-29: a staff with a rolled Cast Speed and an essence's: a Chaos that took either off read as one result, 26%,
  // drawn with the rolled one left and opening its card, though half of those rolls leave the essence's.
  it('keeps apart which copy of a mod held twice is left', () => {
    const life = { text: 'Life', type: 'prefix' as const };
    const made = { ...life, essence: true as const };
    expect(said({ desecratedJunk: undefined, junkSuffixes: 0, present: [life, made] }, [at('x', { present: [life, made], junkPrefixes: 1 }), at('rolled', { present: [life], junkPrefixes: 1 }), at('made', { present: [made], junkPrefixes: 1 })])).toHaveLength(3);
  });
});

describe('a move by the names the game sells its currencies under (2026-12-29)', () => {
  it('names a one-sided omen in full: each orb has its own', () => {
    expect(actionWords('Exalt (Sinistral, Greater)')).toBe('Greater Exalted Orb, with Omen of Sinistral Exaltation (prefixes only)');
    expect(actionWords('Annul (Dextral)')).toContain('Omen of Dextral Annulment (suffixes only)');
    expect(actionWords('Desecrate (Dextral)')).toContain('Omen of Dextral Necromancy (suffixes only)');
  });
  it('keeps a normal essence’s own name', () => {
    expect(actionWords('Essence of the Body')).toBe('Essence of the Body');
    expect(actionWords('Essence')).toBe('Essence');
  });
  it('puts a Forgemark’s place in its name, and never takes it for a Fracturing Orb', () => {
    const uses = (action: string) => playsFracturingOrb({ nodes: [{ action }] } as unknown as EngineMarkovResult);
    expect(uses('Eternal Gold (on a junk suffix)')).toBe(false);
    expect(actionWords('Eternal Gold (on a junk suffix)')).toBe('Eternal Gold on a junk suffix');
    expect(uses('Fracturing Orb')).toBe(true);
  });
  it('says "the" before a quality currency, which may start with a vowel', () => {
    expect(EN['quality.how2']).toMatch(/^Right-click the \{currency\}/);
  });
});

// 2026-12-29: a plan that picked the normal level of an essence listed "1 Essence", on the cards too.
describe('an essence keeps its name', () => {
  it('at every level, on the cards and in what to buy', () => {
    for (const name of ['Essence of Insulation', 'Lesser Essence of the Body', 'Greater Essence of Insulation', 'Perfect Essence of the Body']) {
      expect(actionWords(name)).toBe(name);
      expect(itemsOf(name)).toEqual([name]);
      expect(shoppingList([{ label: name, count: 1 }])).toEqual([{ name, count: 1 }]);
    }
    expect(actionWords('Essence')).toBe('Essence');
  });
});

describe('what a level aims for (2026-12-29)', () => {
  const [fire, cold, bolt] = ['Fire', 'Cold', 'Lightning'].map((e) => modWords(`+#% to ${e} Resistance`));
  const slotOf = (w: string) => (/Resistance/.test(w) ? { slot: 1, need: 2, of: [fire!, cold!, bolt!] } : undefined);
  it('is every mod of the group that will do, where the plan mostly ends the level on one', () => {
    expect(aimsIn([fire!], [], slotOf)).toEqual([fire, cold, bolt]);
    expect(aimsIn([cold!], [{ text: '+#% to Fire Resistance', type: 'suffix' }], slotOf)).toEqual([cold, bolt]);
    // Nothing left of the ones it ends on: the group is not brought back in.
    expect(aimsIn([fire!], [{ text: '+#% to Fire Resistance', type: 'suffix' }], slotOf)).toEqual([]);
    expect(aimsIn(['+X to maximum Life', fire!], [], undefined)).toEqual(['+X to maximum Life', fire]);
  });
});

describe('a result after "If", in the list of every outcome', () => {
  it('starts small, and a mod keeps its capital (2026-12-30)', () => {
    // "If Two suffixes you did not ask for land".
    expect(['Two suffixes you did not ask for land', 'A prefix you did not ask for lands', 'The Fracturing Orb locks an unwanted suffix', 'The low roll of X is removed', 'This part’s goal is reached',
      'Nothing that helps — the item counts the same as before', 'Every mod the reforge makes is fractured'].map((t) => lowerFirst(t).slice(0, 4))).toEqual(['two ', 'a pr', 'the ', 'the ', 'this', 'noth', 'ever']);
    for (const t of ['The final bolt of Crossbow Attacks inflicts Bleeding on Hit lands', 'Adds X to Y Fire Damage lands', 'Life lands']) expect(lowerFirst(t)).toBe(t);
  });
});

// A bone's "+# to Strength and Intelligence" was split at its own "and" and drawn "+X to Strength, Intelligence" (2026-12-31).
it('a mod\'s words are split into its lines, never at an "and" of its own', () => {
  const mods = [{ text: '+# to Strength and Intelligence' }, { text: '#% more Spell Damage\nMinions deal #% increased Damage' }, {}];
  expect(wordLines(modWords(mods[0]!.text!), mods)).toEqual(['+X to Strength and Intelligence']);
  expect(wordLines(modWords(mods[1]!.text!), mods)).toEqual(['X% more Spell Damage', 'Minions deal X% increased Damage']);
  expect(wordLines('+X to Strength and Dexterity', mods)).toEqual(['+X to Strength and Dexterity']);
});
