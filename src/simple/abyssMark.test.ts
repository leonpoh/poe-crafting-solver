import { describe, it, expect } from 'vitest';
import { mapMarkov } from '../lib/engineMap.ts';
import { actionWords, effectOf, itemsOf, MARK_LINE } from './words.ts';
import { cardOf } from './StateStrip.tsx';

// Essence of the Abyss, then a bone (markovAbyss.ts), as the step cards say it: the essence by its own name,
// never as the craft's Perfect Essence; the bone "on the Mark", with the estimated floor said; the Mark on
// the item card.
const data = {
  mods: new Map([
    ['W/Mark', { id: 'W/Mark', text: 'Mark of the Abyssal Lord', type: 'prefix', family: 'EssenceAbyss', source: 'perfect_essence' }],
    ['W/Hyst', { id: 'W/Hyst', text: 'Hysteria', type: 'prefix', family: 'EssenceHysteria', source: 'perfect_essence' }],
  ]),
} as unknown as Parameters<typeof mapMarkov>[0];
const node = (key: string, action: unknown, extra: object = {}) => ({
  key, present: [], blocked: [], junkPrefixes: 1, junkSuffixes: 0, isStart: key === 's', isGoal: false,
  expectedCost: 1, rarity: 'rare', visitRate: 1, depth: 1, action, ...extra,
});
const res = {
  expectedCost: 1, feasible: true, converged: true, bound: 'exact', edges: [], policy: new Map(),
  nodes: [
    node('s', { currency: 'perfect-essence', target: 'W/Mark', side: 'prefix' }),
    node('!m', { currency: 'desecrate', boss: 'liege', side: 'suffix', mark: true }, { abyssMark: true }),
    node('h', { currency: 'perfect-essence', target: 'W/Hyst' }),
  ],
} as unknown as Parameters<typeof mapMarkov>[1];
const out = mapMarkov(data, res);

describe('Essence of the Abyss on the step cards', () => {
  it('names the essence and the bone on the Mark', () => {
    expect(out.nodes[0]!.action).toBe('Essence of the Abyss (Sinistral)');
    expect(out.nodes[1]!.action).toBe('Desecrate (Omen of the Liege, Dextral, on the Mark)');
    // Any other Perfect Essence keeps the generic name the page swaps for the craft's own.
    expect(out.nodes[2]!.action).toBe('Perfect Essence');
    expect(out.nodes[1]!.abyssMark).toBe(true);
    expect(out.nodes[0]!.abyssMark).toBeUndefined();
  });

  it('buys what each move uses, and nothing called "on the Mark"', () => {
    expect(itemsOf(out.nodes[0]!.action!)).toEqual(['Essence of the Abyss', 'Omen of Sinistral Crystallisation']);
    expect(itemsOf(out.nodes[1]!.action!)).toEqual(['Preserved bone', 'Omen of the Liege', 'Omen of Dextral Necromancy']);
  });

  it('says what each move does, the floor as an estimate', () => {
    expect(effectOf(out.nodes[0]!.action!)).toBe('Swaps a random mod (prefixes only) for the Mark of the Abyssal Lord, for the next Desecration to replace');
    expect(effectOf(out.nodes[1]!.action!)).toMatch(/^Replaces the Mark with a hidden mod \(suffixes only\), of modifier level at least 40% of the item level \(an estimate\)/);
    expect(actionWords(out.nodes[1]!.action!)).toMatch(/^Desecrate with a Preserved bone on the Mark of the Abyssal Lord, with /);
  });

  it('draws the Mark on the item card', () => {
    const look = { base: 'Wand', wanted: (t: string) => [t] };
    const card = cardOf(out.nodes[1]!, { prefixes: 3, suffixes: 3 }, look);
    expect(card.lines.map((l) => l.lines[0])).toContain(MARK_LINE);
    expect(card.properties?.[0]).toMatch(/less the one the Mark sits in$/);
    expect(cardOf(out.nodes[0]!, { prefixes: 3, suffixes: 3 }, look).lines.map((l) => l.lines[0])).not.toContain(MARK_LINE);
  });
});
