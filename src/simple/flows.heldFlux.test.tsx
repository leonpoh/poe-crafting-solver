// A pasted item that holds everything but the resistance's kind: a Flux is the whole craft. Until 2026-12-30 its page showed
// no step, said "a Flux, only if needed", and its Start crafting button did nothing.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { withPrices, openSimple, answered, results } from '../test/simplePage.tsx';

// Cheap Life catalysts: the plan counts every new base's quality, and the Absent Amulet below is set aside for a new one.
const engine = withPrices({ 'catalyst:flesh': 0.01 });
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const AMULET = ['Item Class: Amulets', 'Rarity: Rare', 'Doom Loop', 'Azure Amulet', '--------', 'Item Level: 82', '--------',
  '+89 to maximum Life', '+84 to maximum Mana', '+33% to Lightning Resistance'].join('\n');

describe('a pasted item that only needs a Flux', () => {
  it('says so as the one step, and Start crafting goes there', async () => {
    const craft = { v: 1, m: 'p', b: 'Amulets', lv: 82, st: AMULET, t: [['Amulets/IncreasedLife', 4], ['Amulets/ChaosResistance', 4]], sp: 1, o: 'a', fr: 0, wh: 0, bd: '1' };
    const user = await openSimple({ url: `/simple.html?c=${Buffer.from(JSON.stringify(craft)).toString('base64url')}` });
    await answered();
    const step = await waitFor(() => screen.getByTestId('flux-finish'));
    expect(step).toHaveTextContent(/Use a Void Flux on your item: it turns its Lightning Resistance into Chaos Resistance/);
    expect(step).not.toHaveTextContent(/only if needed|If it landed/);
    // Its Life is raised with catalysts too, so the Flux is not the only step.
    expect(screen.getByTestId('quality-first')).toBeInTheDocument();
    expect(step).not.toHaveTextContent(/only step/);
    const at: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { at.push(this); };
    const go = await waitFor(() => { const b = results().querySelector<HTMLButtonElement>('button.s-start')!; expect(b).toBeEnabled(); return b; });
    await user.click(go);
    await waitFor(() => expect(at).toContain(screen.getByTestId('flux-finish')));
  }, 300_000);

  it('is the only step on a belt, which takes no catalyst', async () => {
    const belt = ['Item Class: Belts', 'Rarity: Rare', 'Doom Loop', 'Heavy Belt', '--------', 'Item Level: 82', '--------', '+80 to maximum Life', '+33% to Fire Resistance'].join('\n');
    const craft = { v: 1, m: 'p', b: 'Belts', lv: 82, st: belt, t: [['Belts/ColdResistance', 4]], sp: 1, o: 'a', fr: 0, wh: 0, bd: '1' };
    await openSimple({ url: `/simple.html?c=${Buffer.from(JSON.stringify(craft)).toString('base64url')}` });
    await answered();
    expect(await waitFor(() => screen.getByTestId('flux-finish'))).toHaveTextContent(/This is the only step/);
  }, 300_000);
});

describe('a pasted Absent Amulet the plan sets aside at once', () => {
  it('says to get a new one, never to use the pasted one', async () => {
    const own = ['Item Class: Amulets', 'Rarity: Rare', 'Doom Loop', 'Absent Amulet', '--------', 'Item Level: 82', '--------', '+85 to maximum Life', '+20 to Strength'].join('\n');
    const craft = { v: 1, m: 'p', b: 'Amulets_2p2s', lv: 82, st: own, t: [['Amulets/IncreasedLife', 3]], sp: 1, o: 'a', fr: 0, wh: 0, bd: '0.01' };
    await openSimple({ url: `/simple.html?c=${Buffer.from(JSON.stringify(craft)).toString('base64url')}` });
    await answered();
    expect(results()).toHaveTextContent(/Your own item is set aside/);
    expect(screen.getByTestId('base-step')).toHaveTextContent(/Get an Absent Amulet, item level 82 or higher/);
    expect(screen.getByTestId('base-step')).not.toHaveTextContent(/Your Absent Amulet/);
  }, 300_000);
});
