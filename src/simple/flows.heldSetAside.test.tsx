// A pasted item the plan sets aside at once for a new white base. Drawn from the item, that plan is one move, so the page
// showed a cost and no step to follow, and asked for the item's quality to be raised first (2026-12-29).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { shippedEngine, openSimple, answered, settled, results } from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const RING = ['Item Class: Rings', 'Rarity: Rare', 'Doom Loop', 'Sapphire Ring', '--------', 'Item Level: 82', '--------',
  '+105 to maximum Life', '+32% to Fire Resistance', '+30 to Strength (fractured)'].join('\n');

describe('a pasted item set aside at once', () => {
  it('has its steps from the new white base, and raises no quality first', async () => {
    const craft = { v: 1, m: 'p', b: 'Rings', lv: 82, st: RING, t: [['Rings/IncreasedLife', 4], ['Rings/FireResistance', 3], ['Rings/ColdResistance', 4]], sp: 1, o: 'a', fr: 0, wh: 0, bd: '0.01' };
    const user = await openSimple({ oneStep: true, url: `/simple.html?c=${Buffer.from(JSON.stringify(craft)).toString('base64url')}` });
    await answered();
    await settled();
    expect(results()).toHaveTextContent(/the plan sets your item aside/);
    // The headline said "Starting from your own item" (2026-12-30).
    expect(results().querySelector('.s-total')).toHaveTextContent(/On average\. (Your own item is set aside|First white base)/);
    expect(results()).not.toHaveTextContent('Starting from your own item');
    expect(results().querySelectorAll('ol.lv > li').length).toBeGreaterThan(0);
    expect(results().querySelector('ol.lv .fl-from')).toHaveTextContent(/White/);
    // So said the chip above them, and the item they start with was the pasted ring.
    expect(results()).toHaveTextContent('Starts from a white base');
    expect(results()).not.toHaveTextContent('Starts from your item');
    expect([...results().querySelectorAll('.s-stop')][0]).not.toHaveTextContent(/Doom Loop|Strength/);
    // The finished ring is raised, and nothing before the mods (2027-01-02).
    expect(screen.getByTestId('quality-fill')).toHaveTextContent(/from 0% to 20%/);
    expect(results()).not.toHaveTextContent(/First: raise/);
    // The new base has none of the item's mods: its locked one was on every Rare card, past the side's last slot, and the
    // page broke on one of them. The recipe draws the plan's items one after another.
    await user.click(screen.getByRole('button', { name: 'Recipe' }));
    const steps = await waitFor(() => { const e = results().querySelector('.s-best'); expect(e).toHaveTextContent(/Rare/); return e; });
    expect(steps).not.toHaveTextContent(/Strength/);
  }, 600_000);
});
