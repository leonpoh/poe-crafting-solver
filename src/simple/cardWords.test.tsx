// What a step card says (2026-12-29): the catalysts in doing order, the offers to pick from as a numbered list above the
// results, what a roll back onto the same card changed, a group's mods counted once, and the player's own rolls.
import { beforeAll, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode, PolicyMod } from '../lib/engineTypes.ts';
import { againSaid, countedSlots, nextBestName, nextName, onOwnItem, orMore, shortUse, wantedCount } from './cardWords.tsx';
import { LevelLadder } from './LevelLadder.tsx';
import type { ItemLook } from './StateStrip.tsx';
import { actionWords, levelsOf, walkthrough, LADDER_CARDS } from './words.ts';

const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const edge = (from: string, to: string, prob: number): EnginePolicyEdge => ({ from, to, prob, action: 'x', regress: false });
const life = { text: '+# to maximum Life', tier: 1, type: 'prefix' } as never;
const fire = { text: '+#% to Fire Resistance', tier: 1, type: 'suffix' } as never;
const cold = { text: '+#% to Cold Resistance', tier: 1, type: 'suffix' } as never;
const CATALYSE = 'Exalted Orb (Omen of Dextral Exaltation) + Omen of Catalysing Exaltation + Flesh Catalyst to 20% (about 20)';

const draw = (nodes: EnginePolicyNode[], edges: EnginePolicyEdge[], look: Partial<ItemLook> = {}) => {
  const m = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes, edges } as unknown as EngineMarkovResult;
  return render(<LevelLadder levels={levelsOf(m)} steps={walkthrough(m, (n) => n.key, LADDER_CARDS)} goal={nodes.find((n) => n.isGoal)}
    caps={{ prefixes: 3, suffixes: 3 }} look={{ base: 'Ruby Ring', wanted: (t) => [t], ...look }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
};
beforeAll(() => { Element.prototype.scrollIntoView = () => {}; });

describe('the words of a step card', () => {
  it('says what a roll back onto the same card changed', () => {
    expect(againSaid('suffix', 'Chaos Orb', false)).toBe('One suffix you don’t need was swapped for another.');
    expect(againSaid(undefined, 'Chaos Orb', false)).toBe('One mod was swapped for another, and nothing you still need landed.');
    expect(againSaid(undefined, 'Orb of Annulment', false)).toBe('Nothing you still need landed.');
    expect(againSaid(undefined, 'Exalted Orb', true)).toBe('Your item changed, but the next move is the same.');
  });
  it('counts an "any 1 of" group once, and never more than it needs', () => {
    const slotOf = (t: string) => (/Resistance/.test(t) ? { slot: 1, need: 1 } : undefined);
    expect(wantedCount([fire, cold], { slotOf })).toBe(1);
    expect(wantedCount([life, fire, cold], { slotOf })).toBe(2);
    expect(wantedCount([fire, cold], {})).toBe(2);
  });
  it('draws the player’s own rolls, and "N or more" where the paste does not show one', () => {
    expect(orMore('+(60–79) to maximum Life')).toBe('+60 or more to maximum Life');
    expect(orMore('+(36–40)% to Fire Resistance')).toBe('+36% or more to Fire Resistance');
    const n = node('A', { present: [life, fire] });
    const named = (w: readonly string[]) => (/Life/.test(w[0]!) ? '+(60–79) to maximum Life' : '+(36–40)% to Fire Resistance');
    const lines = [{ t: named(['Life']), k: 'want' as const, tier: 4 }, { t: named(['Fire']), k: 'want' as const }];
    const own = (t: string) => (/Life/.test(t) ? { t: '+105 to maximum Life', tier: 2 } : undefined);
    expect(onOwnItem(lines, n, { own }, named).map((l) => [l.t, l.tier])).toEqual([['+105 to maximum Life', 2], ['+36% or more to Fire Resistance', undefined]]);
    // Beside an Essence's copy of the mod, only the pasted one has the pasted roll.
    const both = [lines[0]!, { ...lines[0]!, t: `${lines[0]!.t} (essence)`, mark: ' (essence)' as const, tier: 'essence' as const }];
    expect(onOwnItem(both, { present: [life] }, { own }, named).map((l) => l.t)).toEqual(['+105 to maximum Life', '+(60–79) to maximum Life (essence)']);
    expect(onOwnItem(both, { present: [{ ...(life as PolicyMod), essence: true }] }, { own }, named).map((l) => l.t)).toEqual(['+(60–79) to maximum Life', '+105 to maximum Life (essence)']);
    // What the move just added is not a roll of the player's.
    expect(onOwnItem([{ ...lines[0]!, added: true }], n, { own }, named)[0]!.t).toBe('+(60–79) to maximum Life');
  });
});

describe('a step card', () => {
  const nodes = [
    node('S', { isStart: true, action: CATALYSE }), node('A', { junkPrefixes: 1, action: 'Chaos Orb' }), node('G', { isGoal: true, present: [life] }),
  ];
  const edges = [edge('S', 'A', 0.7), edge('S', 'G', 0.3), edge('A', 'A', 0.5), edge('A', 'S', 0.2), edge('A', 'G', 0.3)];

  it('lists a catalysing Exalt in the order you do it, and names it catalysts first elsewhere', () => {
    draw(nodes, edges);
    const steps = [...document.querySelectorAll('.fl-do li')].map((x) => x.textContent);
    expect(steps).toHaveLength(3);
    expect(steps[0]).toBe('Raise the quality to 20% with Flesh Catalysts');
    expect(steps[1]).toMatch(/^Turn on Omen of .+ and Omen of Catalysing Exaltation$/);
    expect(steps[2]).toBe('Use the Exalted Orb');
    expect(shortUse(actionWords(CATALYSE))).toMatch(/^Flesh Catalysts to 20% quality, then Exalted Orb \+ /);
    expect(nextName({ use: actionWords(CATALYSE), label: CATALYSE }, {})).toBe('Flesh Catalysts, then Exalted Orb');
  });

  // A shield that asks for "+1% to all maximum Resistances", which has one tier: the Bloodvial was "on a mod below its tier" beside an
  // item with "a different mod that blocks" it and nothing under its tier (a scan of the cards, 2026-12-30).
  it('says a Bloodvial goes on the mod that blocks yours where every tier of yours is good enough', () => {
    const at = (blocked: string[]) => ({ use: actionWords('Bloodvial of Eldra (on a mod below its tier)'), label: 'Bloodvial of Eldra (on a mod below its tier)', node: node('A', { blocked: blocked.map((text) => ({ text, type: 'suffix' })) }) });
    const look = { anyTier: (text: string) => text === 'max' };
    expect(nextName(at(['max']), look)).toBe('Bloodvial of Eldra on the mod that blocks yours');
    expect(nextName(at(['fire']), look)).toBe('Bloodvial of Eldra on a mod below its tier');
    expect(nextName(at(['max', 'fire']), look)).toBe('Bloodvial of Eldra on a mod below its tier');
  });

  // Boots with a low Movement Speed and a low Cold Resistance: "Incurable Hide on a mod below its tier" left the player to guess which one,
  // and "Next best" was the same words (2026-12-30).
  it('names the low mod a Forgemark goes on where the item has two or more', () => {
    const label = 'Incurable Hide (on a mod below its tier)', use = actionWords(label);
    const low = (text: string, type: 'prefix' | 'suffix' = 'suffix') => ({ text, type });
    const at = (blocked: ReturnType<typeof low>[], ...off: string[][]) => ({
      use, label, node: node('A', { blocked }),
      did: { changes: [{ on: 'lands', as: 'junk', side: 'suffix', n: 1 } as const, ...(off[0] ?? []).map((t) => ({ on: 'removed', as: 'low', mods: [t] }) as const)] },
      otherwise: off.slice(1).map((o) => ({ did: { changes: o.map((t) => ({ on: 'removed', as: 'low', mods: [t] }) as const) } })) as never,
    });
    const wanted = (t: string) => [t.replace(/^X/, '(31–35)')];
    const speed = low('X% increased Movement Speed', 'prefix'), cold = low('X% to Cold Resistance'), fire = low('X% to Fire Resistance');
    expect(nextName(at([speed, cold], [cold.text], [cold.text]), { wanted })).toBe('Incurable Hide on the low Cold Resistance');
    expect(nextName(at([fire, speed, cold], [], [speed.text]), { wanted })).toBe('Incurable Hide on the low Movement Speed');
    expect(nextBestName(use, at([speed, cold], [cold.text]), { wanted })).toBe('Incurable Hide on another mod below its tier');
    // Another family's mod in the way of one whose every tier is good enough.
    expect(nextName(at([speed, cold], [cold.text]), { wanted, anyTier: (t) => t === cold.text })).toBe('Incurable Hide on the mod that blocks Cold Resistance');
    // One low mod is the one there is, and results that don't tell say nothing more.
    expect(nextName(at([cold], [cold.text]), { wanted })).toBe('Incurable Hide on a mod below its tier');
    expect(nextName(at([speed, cold]), { wanted })).toBe('Incurable Hide on a mod below its tier');
  });

  it('names the next move beside its card’s number, says its own number once, and whose tries and cost it shows', () => {
    draw(nodes, edges);
    const card = document.querySelector('.lv-one')!;
    expect([...card.querySelectorAll('.fl-next')].map((x) => x.textContent)).toContain('Next: Chaos Orb 1.2');
    expect(card.querySelector('.lv-stepno')!.textContent).toBe('Step 1.1');
    expect(card.querySelector('.lv-tag')).toBeNull();
    expect(card.querySelector('.fl-num')?.textContent ?? '').not.toMatch(/\d/);
    expect(card.querySelector('.lv-cost')!.textContent).toMatch(/^Steps 1\.1–1\.2 together: about /);
  });

  it('answers a roll back onto the same card with what changed and a button', async () => {
    draw(nodes, edges);
    fireEvent.click(screen.getByRole('button', { name: '1.2' }));
    await waitFor(() => expect(document.querySelector('.lv-stepno')!.textContent).toBe('Step 1.2'));
    const again = [...document.querySelectorAll('.fl-next')].find((x) => /same orb again/.test(x.textContent))!;
    expect(again.textContent).toMatch(/(swapped for another|changed).*Use the same orb again$/);
    expect(again.querySelector('button')!.textContent).toBe('Use the same orb again');
  });

  it('says what to pick of a Desecration’s three above the results, numbered, best first', () => {
    const des = [node('S', { isStart: true, action: 'Desecrate', keepsOne: true } as never), node('P', { junkPrefixes: 1, action: 'Orb of Annulment', expectedCost: 2 }),
      node('X', { junkSuffixes: 1, action: 'Orb of Annulment', expectedCost: 3 }), node('G', { isGoal: true, present: [life] })];
    draw(des, [edge('S', 'P', 0.5), edge('S', 'X', 0.3), edge('S', 'G', 0.2), edge('P', 'S', 1), edge('X', 'S', 1)]);
    const keep = document.querySelector('.fl-keep')!;
    expect(keep.textContent).toContain('Pick the first one you’re offered:');
    expect([...keep.querySelectorAll('.fl-pick li')].map((x) => x.textContent.trim())).toEqual(['1. +X to maximum Life', '2. Any other prefix', '3. Any other suffix']);
    expect(keep.compareDocumentPosition(document.querySelector('.fl-outs')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('says "one of the suffixes" when several are marked for the next part', () => {
    const marked = (n: number) => {
      const ns = [node('S', { isStart: true, junkSuffixes: n, action: 'Exalted Orb' }), node('G', { isGoal: true, present: [life] })];
      const m = { applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: ns, edges: [edge('S', 'G', 0.5), edge('S', 'S', 0.5)] } as unknown as EngineMarkovResult;
      const { container, unmount } = render(<LevelLadder more levels={levelsOf(m)} steps={walkthrough(m, (x) => x.key, LADDER_CARDS)} goal={ns[1]} caps={{ prefixes: 3, suffixes: 3 }}
        look={{ base: 'Ruby Ring', wanted: (t) => [t], later: 'suffix', laterMods: [{ id: 'f', text: '+#% to Fire Resistance', side: 'suffix' }] }} icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
      const said = container.querySelector('.fl-yours')?.textContent ?? '';
      unmount();
      return said;
    };
    expect(marked(1)).toContain('If the suffix marked “for part 2” is one you want');
    expect(marked(2)).toContain('If one of the suffixes marked “for part 2” is one you want');
  });

  it('counts a group once in its heading', () => {
    draw([node('S', { isStart: true, present: [fire, cold], action: 'Exalted Orb' }), node('G', { isGoal: true, present: [fire, life] })], [edge('S', 'G', 0.5), edge('S', 'S', 0.5)],
      { slotOf: (t) => (/Resistance/.test(t) ? { slot: 1, need: 1 } : undefined) });
    expect(document.querySelector('.lv-one .lv-meta')!.textContent).toContain('1 of 2 wanted mods');
  });

  it('counts the mods left okay up to the places they fill, an okay Essence\'s own mod too (2026-12-30)', () => {
    // The request names the real mods, the plan calls each "Any okay prefix". A Gold Ring with 3 of them where 2 count was card 6.17 over "4 of 6 wanted mods".
    const targets = [{ modId: 'Rings/Rarity' }, ...['Life', 'Mana'].map((x) => ({ modId: `Rings/${x}`, slot: 1, need: 2, okay: true as const })), { modId: 'Rings/Fire', slot: 2, need: 3, okay: true as const }];
    const slots = countedSlots(targets, targets, (id) => id, (id) => (id === 'Rings/Fire' ? 'suffix' : 'prefix'));
    const okay = { text: 'Any okay prefix', type: 'prefix', okay: true } as never, suffix = { text: 'Any okay suffix', type: 'suffix', okay: true } as never;
    const mana = { text: '+# to maximum Mana', type: 'prefix', essence: true, okay: true } as never;
    const count = (...x: never[]): number => wantedCount(x, { slotOf: (t) => slots.get(t) });
    expect(count(okay, okay, okay, suffix, suffix)).toBe(4);
    expect(count(okay, okay, mana, suffix)).toBe(3);
    expect(count(okay, mana, life)).toBe(3);
  });
});
