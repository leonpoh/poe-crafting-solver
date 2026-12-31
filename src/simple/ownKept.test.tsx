// A mod of the player's own item is drawn with its real roll on every card it is still that mod on, and with the range
// asked for wherever it may have been rolled again (2026-12-29: "+105 to maximum Life" on the first card, "+(80–99)" on the next).
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { EngineMarkovResult, EnginePolicyEdge, EnginePolicyNode } from '../lib/engineTypes.ts';
import { FLAG_NONE, encodeState, withBlockedLow } from '../../packages/optimizer/src/markovState.ts';
import { PLAN_GOTO } from '../overlay/overlayEvents.ts';
import { RecipeContext, type RecipeLevel } from './recipeContext.ts';
import { LevelLadder } from './LevelLadder.tsx';
import { alikeIn, keptAfter, neverLost, type KeptRules } from './ownKept.ts';
import { levelsOf, modWords, walkthrough, LADDER_CARDS } from './words.ts';

beforeAll(() => { Element.prototype.scrollIntoView = () => {}; });
afterEach(cleanup);

const node = (key: string, o: Partial<EnginePolicyNode> = {}): EnginePolicyNode => ({
  key, present: [], blocked: [], junkPrefixes: 0, junkSuffixes: 0, rarity: 'rare', isStart: false, isGoal: false, depth: 0, visitRate: 1, expectedCost: 1, ...o,
});
const edge = (from: string, to: string, prob: number): EnginePolicyEdge => ({ from, to, prob, action: 'x', regress: false });
const life = { text: '+# to maximum Life', tier: 1, type: 'prefix' } as never;
const fire = { text: '+#% to Fire Resistance', tier: 1, type: 'suffix' } as never;
const cold = { text: '+#% to Cold Resistance', tier: 1, type: 'suffix' } as never;
const L = '+# to maximum Life', F = '+#% to Fire Resistance';
const rules: KeptRules = { fixed: () => false, alike: () => false };
const after = (from: Partial<EnginePolicyNode>, to: Partial<EnginePolicyNode> | undefined, label: string, r = rules) =>
  [...keptAfter('all', node('a', from), to && node('b', to), label, r)];

describe('what one move leaves of the pasted item', () => {
  it('keeps the desecrated mod after a Chaos Orb that leaves the item looking the same, and not after a bone', () => {
    const n = { present: [{ text: L, type: 'prefix' }, { text: F, type: 'suffix' }], junkSuffixes: 1, desecratedTarget: F } as Partial<EnginePolicyNode>;
    expect(after(n, n, 'Chaos')).toEqual([F]);
    expect(after(n, n, 'Desecrate (Ancient)')).toEqual([]);
  });
  it('does not give the pasted desecrated mod\'s roll to a fresh one of the same words (2026-12-30)', () => {
    // A Tiara pasted with a desecrated 16% Rarity: a Chaos Orb rolled a new one, and the card it opened still said 16%.
    const R = '#% increased Rarity of Items found', prefix = { text: R, type: 'prefix' } as never, suffix = { text: R, type: 'suffix' } as never;
    const was = { present: [prefix], junkSuffixes: 1, desecratedTarget: R };
    expect(after(was, { present: [prefix] }, 'Chaos')).toEqual([]);
    expect(after(was, { present: [prefix], isGoal: true }, 'Chaos')).toEqual([R]);
    expect(after(was, { present: [prefix] }, 'Annul')).toEqual([R]);
    expect(after({ present: [prefix] }, { present: [suffix] }, 'Chaos')).toEqual([]);
  });
  it('keeps a mod the move did not touch', () => {
    expect(after({ present: [life] }, { present: [life], junkPrefixes: 1 }, 'Exalt')).toEqual([L]);
    expect(after({ present: [life], junkPrefixes: 1 }, { present: [life], junkSuffixes: 1 }, 'Chaos')).toEqual([L]);
    expect(after({ present: [life, fire] }, { present: [life] }, 'Annul')).toEqual([L]);
  });
  it('can’t say after a swap that left the item looking the same: Life may have gone and another Life landed', () => {
    expect(after({ present: [life], junkPrefixes: 1 }, { present: [life], junkPrefixes: 1 }, 'Chaos')).toEqual([]);
    expect(after({ present: [life] }, undefined, 'Chaos')).toEqual([]);
  });
  it('keeps it where the swap changed a junk mod\'s level: Whittling took the low one, not yours (2026-12-31)', () => {
    // A pasted bow: the Omen of Whittling took a low Physical Damage under modifier level 37 and landed one above it. The item reads
    // the same but for that level, and the bow's own "Adds 32 to 55" turned into "Adds (26–39) to (44–66)" on every card after.
    const low = { text: '#% increased Physical Damage', type: 'prefix' } as never, W = 'Chaos + Omen of Whittling';
    const lowJunk = (prefixes: number) => ({ prefixes, suffixes: 0, below: 37, lines: [37], under: prefixes ? [{ level: 37, prefixes, suffixes: 0 }] : [] });
    // How low a low roll sits is in the state's key alone (keyLevels.ts); `lowJunk` counts the junk nobody asked for.
    const held = (b: number) => node(encodeState(1, 2, 0, 0, FLAG_NONE, 'rare', 0, withBlockedLow(0, 1, 1, b)), { present: [life], blocked: [low], lowJunk: lowJunk(0) });
    expect([...keptAfter('all', held(0), held(-1), W, rules)]).toEqual([L]);
    expect([...keptAfter('all', held(0), held(0), W, rules)]).toEqual([]);
    const junk = (n: number) => ({ present: [life], junkPrefixes: 1, lowJunk: lowJunk(n) });
    expect(after(junk(1), junk(0), W)).toEqual([L]);
    expect(after(junk(1), junk(1), W)).toEqual([]);
  });
  it('does not keep a mod the move made itself', () => {
    expect(after({ present: [life], junkPrefixes: 1 }, { present: [life], junkPrefixes: 1, desecratedTarget: L }, 'Desecrate')).toEqual([]);
    expect(after({ rarity: 'magic', present: [life] }, { present: [life], junkSuffixes: 3 }, 'Alchemy')).toEqual([]);
  });
  it('keeps the pasted roll beside a second copy of it, one of the two an Essence\'s', () => {
    const essence = { text: '+#% to Cold Resistance', type: 'suffix', essence: true } as never;
    const C = '+#% to Cold Resistance', both = { present: [essence, cold] };
    expect(after({ present: [essence] }, both, 'Exalt')).toEqual([C]);
    expect(after({ present: [cold] }, both, 'Essence')).toEqual([C]);
    expect(after(both, { ...both, junkPrefixes: 1 }, 'Exalt')).toEqual([C]);
    // Which of the two an Annulment left is not known, nor what a swap that looks the same swapped; a green one is the new one.
    expect(after(both, { present: [cold] }, 'Annul')).toEqual([]);
    expect(after(both, { present: [cold] }, 'Annul', { ...rules, made: () => false })).toEqual([C]);
    expect(after(both, { present: [essence] }, 'Annul', { ...rules, made: () => false })).toEqual([]);
    expect(after(both, { present: [essence], junkSuffixes: 1 }, 'Chaos', { ...rules, made: () => true })).toEqual([C]);
    expect(after(both, both, 'Chaos')).toEqual([]);
    expect(after({ present: [essence] }, { ...both, desecratedTarget: C }, 'Desecrate')).toEqual([]);
  });
  it('keeps an Essence\'s mod after an orb that makes none and leaves the item looking the same', () => {
    const essence = { text: L, type: 'prefix', essence: true } as never, n = { present: [essence], junkPrefixes: 1 };
    expect(after(n, n, 'Chaos + Omen of Whittling')).toEqual([L]);
    expect(after(n, n, 'Desecrate (Sinistral, on full prefixes)')).toEqual([L]);
    // An Essence may have made it again, and beside a rolled one the two are not told apart unless the pasted one's kind is known.
    expect(after(n, n, 'Perfect Essence of the Body')).toEqual([]);
    const both = { present: [essence, life] };
    expect(after(both, both, 'Chaos')).toEqual([]);
    expect(after(both, both, 'Chaos', { ...rules, made: () => true })).toEqual([L]);
    expect(after(both, both, 'Chaos', { ...rules, made: () => false })).toEqual([]);
  });
  it('keeps a fractured mod whatever the move', () => {
    const same = { present: [life], junkPrefixes: 1 };
    expect(after(same, same, 'Chaos', { ...rules, fixed: (t) => t === L })).toEqual([L]);
    expect(after({ ...same, fracturedTarget: L }, { ...same, fracturedTarget: L }, 'Chaos')).toEqual([L]);
  });
  it('can’t say which of two mods the solver names alike was taken off', () => {
    const [f, c] = [modWords(F), modWords('+#% to Cold Resistance')];
    const twins = new Map([[f, [f, c] as const]]);
    expect(after({ present: [fire, cold] }, { present: [fire] }, 'Annul', { ...rules, alike: alikeIn({}, undefined) })).toEqual([]);
    expect(after({ present: [fire, cold] }, { present: [cold] }, 'Annul', { ...rules, alike: alikeIn({}, { twins }) })).toEqual([]);
    expect(after({ present: [fire, cold] }, { present: [fire] }, 'Annul', { ...rules, alike: alikeIn({}, { twins: new Map() }) })).toEqual([F]);
    expect(after({ present: [fire, cold] }, { present: [fire] }, 'Annul', { ...rules, alike: alikeIn({ slotOf: () => ({ slot: 1, need: 1 }) }, { twins: new Map() }) })).toEqual([]);
  });
});

/** Life held at +105. S exalts (A: junk on); A annuls: the junk goes (S), or Life does (B); B rolls Life again (A). */
const nodes = [
  node('S', { isStart: true, present: [life], action: 'Exalt' }), node('A', { present: [life], junkSuffixes: 1, action: 'Annul' }),
  node('B', { junkSuffixes: 1, action: 'Exalt' }), node('G', { isGoal: true, present: [life, fire] }),
];
const edges = [edge('S', 'A', 0.7), edge('S', 'G', 0.3), edge('A', 'S', 0.6), edge('A', 'B', 0.4), edge('B', 'A', 1)];
const plan = (ns = nodes, es = edges) => ({ applicable: true, feasible: true, expectedCost: 5, bound: 'exact', nodes: ns, edges: es }) as unknown as EngineMarkovResult;
const ladder = (m: EngineMarkovResult, o: Partial<Parameters<typeof LevelLadder>[0]> = {}, later?: (t: string) => boolean) => (
  <LevelLadder {...o} levels={levelsOf(m)} steps={walkthrough(m, (n) => n.key, LADDER_CARDS)} goal={m.nodes.find((n) => n.isGoal)} caps={{ prefixes: 3, suffixes: 3 }}
    look={{ base: 'Ruby Ring', wanted: (t) => [/Life/.test(t) ? '+(80–99) to maximum Life' : /Cold/.test(t) ? '+(36–40)% to Cold Resistance' : '+(36–40)% to Fire Resistance'], own: (t) => (/Life/.test(t) ? { t: '+105 to maximum Life', tier: 2 } : undefined), ...(later ? { ownLater: later } : {}) }}
    icons={() => null} money={(x) => `${x} ex`} estimate={false} />);
const draw = (m: EngineMarkovResult) => render(ladder(m));
const item = () => document.querySelector('.fl-from .mc')!.textContent;
/** Click the result whose item reads `has` and not `not`. */
const take = (has: RegExp, not = /^$/) => fireEvent.click([...document.querySelectorAll('li.fl-out')].find((o) => {
  const t = [...o.querySelectorAll('.mc-mods > li:not(.mc-removed)')].map((x) => x.textContent).join(); return has.test(t) && !not.test(t);
})!.querySelector('button.sc-link')!);

describe('the cards of an owned item', () => {
  it('draw the real roll along the path that kept the mod, and the range once it was lost and rolled again', () => {
    draw(plan());
    expect(item()).toContain('+105 to maximum Life');
    take(/Junk suffix/);
    expect(item()).toContain('+105 to maximum Life');
    expect(item()).toContain('Junk suffix');
    // The Annulment takes Life off (its line, struck out, is still the real one), and an Exalt lands another.
    expect(document.querySelector('.fl-outs .mc-removed')).not.toBeNull();
    take(/Junk suffix/, /Life/);
    expect(item()).not.toContain('Life');
    take(/Life/);
    expect(item()).toContain('+(80–99) to maximum Life');
    // Back on the first card by a result: "your item" is no longer the pasted one either.
    take(/Life/, /Junk/);
    expect(item()).toContain('+(80–99) to maximum Life');
    fireEvent(window, new Event('plan:restart'));
    expect(item()).toContain('+105 to maximum Life');
  });
  it('draw the range on an item bought for the card, and after a new plan', () => {
    const m = plan(), { rerender } = draw(m);
    take(/Junk suffix/);
    expect(item()).toContain('+105 to maximum Life');
    fireEvent(window, new CustomEvent(PLAN_GOTO, { detail: { stage: 0, plan: 0, key: 'A' } }));
    expect(item()).toContain('+(80–99) to maximum Life');
    fireEvent.click(screen.getAllByRole('button', { name: /Back/ })[0]!);
    take(/Junk suffix/);
    expect(item()).toContain('+105 to maximum Life');
    rerender(ladder(plan()));
    expect(item()).toContain('Junk suffix');
    expect(item()).toContain('+(80–99) to maximum Life');
  });
  it('keep the real roll when "Open step" on the map goes to a card already walked (2026-12-30)', () => {
    draw(plan());
    const map = (key: string) => fireEvent(window, new CustomEvent(PLAN_GOTO, { detail: { stage: 0, plan: 0, key, goal: false, look: true } }));
    take(/Junk suffix/);
    map('S');
    expect(item()).toContain('+105 to maximum Life');
    expect(item()).not.toContain('Junk');
    // The card ahead is still there, as Forward has it; and the card on screen, opened again, stays as it was.
    map('A');
    expect(item()).toContain('Junk suffix');
    expect(item()).toContain('+105 to maximum Life');
    map('A');
    expect(item()).toContain('+105 to maximum Life');
    // A card never walked to: how its Life was rolled is not known.
    cleanup();
    draw(plan());
    map('A');
    expect(item()).toContain('+(80–99) to maximum Life');
  });
  it('draw the real roll of a mod a Fracturing Orb locked, also after the same orb is used again', () => {
    // The orb locks Life (A) or the junk (C), where Life can still be lost: so no plan-wide "never lost" says it.
    const locking = (fracturedTarget?: string) => plan([
      node('S', { isStart: true, present: [life], action: 'Fracturing Orb', junkSuffixes: 1 }), node('A', { present: [life], action: 'Chaos', junkSuffixes: 1, ...(fracturedTarget ? { fracturedTarget } : {}) }),
      node('C', { present: [life], action: 'Annul', junkSuffixes: 1, fracturedJunk: 'suffix' }), node('B', { action: 'Exalt', junkSuffixes: 1, fracturedJunk: 'suffix' }), node('G', { isGoal: true, present: [life, fire] }),
    ], [edge('S', 'A', 0.6), edge('S', 'C', 0.4), edge('A', 'A', 0.7), edge('A', 'G', 0.3), edge('C', 'B', 1), edge('B', 'C', 1)]);
    const again = () => fireEvent.click([...document.querySelectorAll('li.fl-out')].find((o) => /same orb again/.test(o.textContent))!.querySelector('button.sc-link')!);
    const onA = () => fireEvent.click(document.querySelector('li.fl-out button.sc-link')!);
    draw(locking(L));
    onA();
    expect(item()).toContain('+105 to maximum Life');
    again();
    expect(item()).toContain('+105 to maximum Life');
    cleanup();
    draw(locking());
    onA();
    again();
    expect(item()).toContain('+(80–99) to maximum Life');
  });
  it('draw it on the finished item', () => {
    draw(plan());
    take(/\(36/);
    expect(document.querySelector('.lv-goal')).toHaveTextContent('+105 to maximum Life');
    expect(document.querySelector('.lv-goal')).toHaveTextContent('+(36–40)% to Fire Resistance');
  });
  it('with every card on the page, draw it only where no move of the plan ever takes the mod off', () => {
    const m = plan();
    expect([...neverLost(walkthrough(m, (n) => n.key, LADDER_CARDS), rules)]).toEqual([]);
    draw(m);
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole plan' }));
    const lines = () => [...document.querySelectorAll('.fl-from .mc')].map((c) => /\+105/.test(c.textContent ?? ''));
    expect(lines().filter(Boolean)).toHaveLength(1);
    cleanup();
    draw(plan(nodes.filter((n) => n.key !== 'B'), [edge('S', 'A', 0.7), edge('S', 'G', 0.3), edge('A', 'S', 1)]));
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole plan' }));
    expect(lines()).toEqual([true, true]);
  });
  it('in the recipe view too: the item panel reads the first card’s real roll', () => {
    const seen = new Map<string, RecipeLevel | null>();
    render(<RecipeContext.Provider value={{ on: true, report: (k, l) => { seen.set(k, l); }, ticked: new Set(), tick: () => {}, here: undefined, moved: () => {} }}>{ladder(plan())}</RecipeContext.Provider>);
    const rows = [...seen.values()].flatMap((l) => l?.rows ?? []);
    expect(rows[0]!.item.lines.map((l) => l.t)).toEqual(['+105 to maximum Life']);
    expect(rows.slice(1).flatMap((r) => r.item.lines.map((l) => l.t)).filter((t) => /Life/.test(t))).toEqual(['+(80–99) to maximum Life']);
  });
  it('part 2 goes on with the real roll of a mod part 1 kept, and starts on the range without that', () => {
    // Part 1 keeps Life as it lands a suffix; part 2 opens on both.
    const one = plan([node('S', { isStart: true, present: [life], action: 'Exalt' }), node('G', { isGoal: true, present: [life, fire] })], [edge('S', 'G', 1)]);
    const two = plan([node('T', { isStart: true, present: [life, fire], action: 'Exalt' }), node('U', { present: [life, fire], junkPrefixes: 1, action: 'Annul' }), node('H', { isGoal: true, present: [life, fire, cold] })],
      [edge('T', 'U', 0.5), edge('T', 'H', 0.5), edge('U', 'T', 1)]);
    render(<>{ladder(one, { stage: 0, more: true })}{ladder(two, { stage: 1, idPrefix: 'lw' }, () => false)}</>);
    const second = () => document.querySelectorAll('.fl-from .mc')[1]!.textContent;
    expect(second()).toContain('+(80–99) to maximum Life');
    fireEvent.click(screen.getByRole('button', { name: 'Go on to part 2' }));
    expect(second()).toContain('+105 to maximum Life');
    expect(second()).toContain('+(36–40)% to Fire Resistance');
    fireEvent(window, new Event('plan:restart'));
    expect(second()).toContain('+(80–99) to maximum Life');
  });
  it('in the overlay, draw the real roll where the item copied in game still shows it', () => {
    draw(plan());
    const copy = (key: string, text: string) => fireEvent(window, new CustomEvent(PLAN_GOTO, { detail: { stage: 0, plan: 0, key, goal: false, text } }));
    copy('A', 'Item Class: Rings\n--------\n+105 to maximum Life\n+30 to Strength');
    expect(item()).toContain('+105 to maximum Life');
    copy('A', 'Item Class: Rings\n--------\n+83 to maximum Life\n+30 to Strength');
    expect(item()).toContain('+(80–99) to maximum Life');
    copy('A', '{ Prefix Modifier "Rotund" (Tier: 2) }\n+105(100-119) to maximum Life');
    expect(item()).toContain('+105 to maximum Life');
    // The first card again, with another Life on the item.
    fireEvent(window, new Event('plan:restart'));
    copy('S', 'Item Class: Rings\n--------\n+83 to maximum Life');
    expect(item()).toContain('+(80–99) to maximum Life');
  });
});

// A plan that can finish with a Flux names a Cold Resistance on its items too. Beside the Fire already on it is one mod more, and no
// wanted mod more: the card's heading stays "1 of 2", and the chance's words said "one more than before" (2026-12-29).
describe('a result’s words count the wanted mods as the heading does', () => {
  it('a second resistance beside the wanted one is no mod won, and losing it none lost', () => {
    const L1 = { present: [fire] }, both = { present: [fire, cold] };
    const m = plan([node('S', { ...L1, isStart: true, action: 'Chaos' }), node('T', { ...both, action: 'Chaos' }), node('B', { action: 'Chaos' }), node('G', { isGoal: true, present: [life, fire] })],
      [edge('S', 'T', 0.4), edge('S', 'B', 0.3), edge('S', 'G', 0.3), edge('T', 'S', 0.6), edge('T', 'G', 0.4), edge('B', 'S', 0.5), edge('B', 'T', 0.5)]);
    draw(m);
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole plan' }));
    const said = [...document.querySelectorAll('.fl-step')].map((c) => {
      const holds = [...c.querySelectorAll('.fl-from .mc-want')].map((x) => /Fire|Cold/.exec(x.textContent ?? '')?.[0]).join('+');
      const outs = [...c.querySelectorAll('li.fl-out')].map((o) => {
        const t = o.querySelector('.fl-pct')!.textContent ?? '';
        return [...o.querySelectorAll('.mc-want:not(.mc-removed)')].map((x) => /Life|Fire|Cold/.exec(x.textContent ?? '')?.[0]).join('+') + (/one more than before/.test(t) ? ' won' : /costs you a wanted mod/.test(t) ? ' lost' : '');
      });
      return `${holds}: ${outs.sort().join(', ')}`;
    });
    expect(said.sort()).toEqual([': Fire won, Fire+Cold won', 'Fire+Cold: Fire, Life+Fire', 'Fire:  lost, Fire+Cold, Life+Fire']);
  });
});
