// The words of a craft after it was worked out: saved to My crafts, and changed above its results (2026-12-30).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { EN } from '../lib/i18n.ts';
import { openPage, settled, shippedEngine } from '../test/simplePage.tsx';
import { readSaved } from './libraryBrowse.ts';
import { encodeCraft } from './share.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); window.history.replaceState(null, '', '/'); });

const craft = encodeCraft({
  startMode: 'white', baseId: 'Boots_dex', level: 82, startText: '', runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto',
  fracture: false, whittle: false, targets: [{ modId: 'Boots_dex/MovementVelocity', tierDisplay: 4 }, { modId: 'Boots_dex/FireResistance', tierDisplay: 4 }],
});
const cards = (): string => [...document.querySelectorAll('ol.lv')].map((x) => x.textContent).join(' ');
/** Each card's items, as it draws them. */
const said = (): (string | null)[] => [...document.querySelectorAll('ol.lv .mc')].map((x) => x.textContent);

describe('a craft that was worked out', () => {
  it('is saved with its mods\' numbers, and keeps them on its cards when a mod is taken off above', async () => {
    const user = await openPage(`/simple.html?c=${craft}`, { routes: [] });
    await waitFor(() => expect(document.querySelector('ol.lv')).not.toBeNull(), { timeout: 240_000 });
    await settled();
    await user.click(screen.getAllByRole('button', { name: EN['mine.save'] })[0]!);
    // "X% increased Movement Speed, +X% to Fire Resistance": two crafts at other tiers read the same.
    expect(readSaved()[0]!.title).toMatch(/: 20% increased Movement Speed, \+\(\d+–\d+\)% to Fire Resistance$/);
    const was = said();
    expect(was.join(' ')).toMatch(/20% increased Movement Speed/);
    await user.click(screen.getAllByRole('button', { name: /^Remove .*Movement Speed/ })[0]!);
    await waitFor(() => expect(document.body.textContent).toContain(EN['res.stale']));
    expect(cards()).not.toMatch(/X%/);
    expect(cards()).toMatch(/20% increased Movement Speed/);
    // The offers to buy go with the change; what the cards say of the craft stays.
    expect(said()).toEqual(was);
  }, 300_000);
});
