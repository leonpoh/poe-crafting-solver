// A player's Shrine Sceptre (2026-12-03): the finished item pasted as a mod list prints it, each mod a tier RANGE
// ("+(150–164) to maximum ManaP1"). The page read none of it and had nothing to solve. Now every line is read, and
// pressing the button asks first, with a rough time for that many tier 1 mods (the maintainer's call, 2026-12-03).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadPrices } from '../../packages/optimizer/src/loadPrices.ts';
import { EN } from '../lib/i18n.ts';
import { I18nProvider } from './I18n.tsx';
import { SimpleApp } from './SimpleApp.tsx';
import { encodeCraft } from './share.ts';

const patch = 'data/patches/0.5.0';
const engine = { data: loadShippedPatch(patch), prices: loadPrices(patch) };
vi.mock('../lib/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

const PASTE = [
  '+(150–164) to maximum ManaP1',
  '(61–65)% increased SpiritP1',
  '(35–38)% increased Spirit',
  '+(42–45) to maximum ManaP1',
  '+(31–33) to IntelligenceS1',
  '(60–69)% increased Mana Regeneration RateS1',
  '(20–30)% increased effect of Socketed Augment Items',
].join('\n');

describe('a Shrine Sceptre pasted as tier ranges', () => {
  it('reads all six mods, and asks before solving with a rough time for that many tier 1 mods', async () => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    Element.prototype.scrollIntoView = () => undefined; // jsdom has none
    const craft = encodeCraft({ startMode: 'white', baseId: 'Sceptres', baseName: 'Shrine Sceptre', level: 82, startText: '',
      targets: [], runes: [], baseDiv: '', budgetDiv: '', spare: false, split: 'auto', fracture: true, whittle: true });
    window.history.replaceState(null, '', `/?c=${craft}`);
    const view = render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    await screen.findByRole('heading', { level: 1, name: EN['head.title'] }, { timeout: 20_000 });
    const boxes = view.container.querySelectorAll('textarea');
    fireEvent.change(boxes[boxes.length - 1]!, { target: { value: PASTE } });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: EN['s2.read'] }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Remove/ })).toHaveLength(6));
    expect(document.body.textContent).not.toContain('Not read, so left out');
    // Pressing the button asks first, with the rough time for six tier 1 mods, and Not now starts nothing.
    await user.click(screen.getByRole('button', { name: EN['run.go'] }));
    const ask = await screen.findByRole('alertdialog');
    expect(ask.textContent).toContain(EN['run.bigTitle']);
    expect(ask.textContent).toContain(EN['run.estimate']!.replace('{count}', '6').replace('{time}', EN['run.time.thirty']!));
    expect(ask.querySelector('input[type=checkbox]')).toBeNull(); // a big craft always asks
    await user.click(screen.getByRole('button', { name: EN['run.bigCancel'] }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByRole('button', { name: EN['run.stop'] })).toBeNull();
    // Five tier 1 mods: the smaller estimate, and the player may turn the popup off.
    await user.click(screen.getAllByRole('button', { name: /^Remove/ })[0]!);
    await user.click(screen.getByRole('button', { name: EN['run.go'] }));
    const ask5 = await screen.findByRole('alertdialog');
    expect(ask5.textContent).toContain(EN['run.askTitle']);
    expect(ask5.textContent).toContain(EN['run.estimate']!.replace('{count}', '5').replace('{time}', EN['run.time.twenty']!));
    expect(ask5.querySelector('input[type=checkbox]')).not.toBeNull();
    // The rough time is for a craft without the slow options: with the Fracturing Orb or Whittling weighed, it says
    // the craft can take longer (a boots craft read "a few seconds" and ran two minutes, 2026-12-21).
    const setOrbs = async (on: boolean): Promise<void> => {
      for (const id of ['extra-fracture', 'extra-whittle']) {
        const group = document.querySelector(`[aria-labelledby="${id}"]`)!;
        await user.click(group.querySelectorAll('button')[on ? 1 : 0]!);
      }
    };
    const askText = async (): Promise<string> => {
      await user.click(screen.getByRole('button', { name: EN['run.go'] }));
      const text = (await screen.findByRole('alertdialog')).textContent ?? '';
      await user.click(screen.getByRole('button', { name: EN['run.bigCancel'] }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      return text;
    };
    await user.click(screen.getByRole('button', { name: EN['run.bigCancel'] }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await setOrbs(false);
    expect(await askText()).not.toContain(EN['run.estimateOrbs']);
    await setOrbs(true);
    expect(await askText()).toContain(EN['run.estimateOrbs']);
  }, 120_000);
});
