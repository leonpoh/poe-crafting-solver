// "Any 2 of Fire, Cold and Lightning Resistance" on a belt: the plan has an Essence for Fire, so its Fire ended the level most often
// and every card said "Aims for +(21–25)% to Fire Resistance", over an orb that lands each of the three as often. And an orb that
// landed a rolled Fire beside the Fire an Essence made was drawn taking the Essence's off (a scan of the cards, 2026-12-29).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { shippedEngine, openSimple, findIt, answered, settled, results } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const lines = (el: Element, k: string): string[] => [...el.querySelectorAll(`.mc-mods > li.mc-${k}`)].map((l) => l.querySelector('.mc-t, del')?.textContent ?? '');

describe('any 2 of three resistances, each rolled or from an Essence', () => {
  it('names every one of them that will do, and never draws one orb changing two mods', async () => {
    const user = await openSimple({ oneStep: true, url: `/simple.html?${SHARE_PARAM}=${encodeCraft({
      startMode: 'white', baseId: 'Belts', level: 82, startText: '',
      targets: [{ modId: 'Belts/IncreasedLife', tierDisplay: 5 }, ...['Fire', 'Cold', 'Lightning'].map((e) => ({ modId: `Belts/${e}Resistance`, tierDisplay: 5, slot: 1, need: 2 }))],
      runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'suffixes', fracture: false, whittle: false })}` });
    await findIt(user);
    await answered();
    await settled();
    const three = 'Aims for +(21–25)% to Fire Resistance or +(21–25)% to Cold Resistance or +(21–25)% to Lightning Resistance';
    const ladder = results().querySelector('ol.lv')!;
    expect(ladder.querySelector('.lv-title')).toHaveTextContent(three);
    await user.click(within(results()).getAllByRole('button', { name: /^Map of / })[0]!);
    const map = await screen.findByRole('dialog', { name: /^Map of / });
    expect(map.querySelector('.pm-aims')).toHaveTextContent(three);
    fireEvent.keyDown(window, { key: 'Escape' });
    await user.click(within(results()).getAllByRole('button', { name: 'Show the whole plan' })[0]!);
    expect(ladder.querySelector('.lv-title')).toHaveTextContent(three);
    // One orb adds one mod, or swaps one: an Exalted Orb takes none off.
    const exalts = [...ladder.querySelectorAll('.fl-step')].filter((c) => /Exalted Orb/.test(c.querySelector('.fl-orb b')?.textContent ?? ''));
    expect(exalts.length).toBeGreaterThan(0);
    expect(exalts.flatMap((c) => [...c.querySelectorAll('.fl-outs > li.fl-out')].flatMap((o) => lines(o, 'removed')))).toEqual([]);
  }, 600_000);
});
