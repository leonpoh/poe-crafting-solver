// The move that ends part 1 can leave two different items: a Transcendent Alloy on a wand with a prefix and a suffix takes
// either off. The card drew one, at 100%, and never said to go on with the prefix kept, one of yours maybe (2026-12-29).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, waitFor, within } from '@testing-library/react';
import { shippedEngine, openSimple, findIt, answered, settled, results } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('a part that ends on a swap', () => {
  it('shows each item the swap can leave, with its own chance', async () => {
    const user = await openSimple({ oneStep: true, url: `/simple.html?${SHARE_PARAM}=${encodeCraft({
      startMode: 'white', baseId: 'Wands', level: 82, startText: '', runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'suffixes', fracture: false, whittle: false,
      targets: [{ modId: 'Wands/WandMoreSpellDamageManaHybrid', tierDisplay: 4 }, { modId: 'Wands/PerfectEssence_IncreasedCastSpeed', tierDisplay: 1 }] })}` });
    await findIt(user);
    await answered();
    await settled();
    await waitFor(() => expect(document.querySelectorAll('ol.lv').length).toBe(2));
    await user.click(within(results()).getAllByRole('button', { name: 'Show the whole plan' })[0]!);
    const sides = (el: Element, s: string) => el.querySelectorAll(`.mc-mods > .mc-${s}:not(.mc-removed)`).length;
    // Part 1's cards holding one prefix and one suffix, both unasked for, that the Alloy finishes.
    const cards = [...document.querySelectorAll('ol.lv')[0]!.querySelectorAll('.fl-step')].filter((c) => /Transcendent Alloy/.test(c.querySelector('.fl-orb b')?.textContent ?? '')
      && sides(c.querySelector('.fl-from')!, 'prefix') === 1 && sides(c.querySelector('.fl-from')!, 'suffix') === 1);
    expect(cards.length).toBeGreaterThan(0);
    for (const c of cards) {
      const outs = [...c.querySelectorAll('li.fl-out')];
      expect(outs.map((o) => [sides(o, 'prefix'), sides(o, 'suffix')].join()).sort()).toEqual(['0,2', '1,1']);
      expect(outs.map((o) => /^\D*(\d+)%/.exec(o.querySelector('.fl-pct')?.textContent ?? '')?.[1])).toEqual(['50', '50']);
      expect(outs.filter((o) => /marked “for part 2” is one you want/.test(o.textContent ?? ''))).toHaveLength(1);
    }
  }, 600_000);
});
