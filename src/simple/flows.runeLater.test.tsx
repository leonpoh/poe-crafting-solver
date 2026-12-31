// A mod only a rune lets roll ("Can roll Chronomancy modifiers", Uhtred's Sidereus) can land in part 1, with the rune in from the
// start. Drawn "Prefix, for part 2", it had no link to go on with it: the page looked it up on the base without its runes (2026-12-30).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import { shippedEngine, openSimple, answered, settled, results } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('a mod only a rune lets roll, landed in part 1', () => {
  it('has a link to go on with it, which opens the finished item', async () => {
    const user = await openSimple({ url: `/simple.html?${SHARE_PARAM}=${encodeCraft({
      startMode: 'white', baseId: 'Boots_int', baseName: 'Sekhema Sandals', level: 82, startText: '',
      targets: [{ modId: 'Boots_int/Rune_chronomancy_MovementVelocity', tierDisplay: 3 }, { modId: 'Boots_int/ColdResistance', tierDisplay: 7 }],
      runes: ['uhtreds-sidereus'], baseDiv: '0.05', budgetDiv: '', spare: true, split: 'suffixes', fracture: false, whittle: false })}` });
    // A craft link starts by itself.
    await answered(500_000);
    await settled();
    const whole = [...results().querySelectorAll('button')].find((b) => /Show the whole plan/.test(b.textContent ?? ''));
    if (whole) await user.click(whole);
    const speed = /increased Movement Speed.*reduced Slowing Potency/s;
    const link = await waitFor(() => {
      const b = [...results().querySelectorAll('.fl-yours:not([data-low]) button')].find((x) => speed.test(x.textContent ?? ''));
      expect(b).toBeDefined();
      return b!;
    });
    await user.click(link);
    // With both mods on it the item is finished: before, the plan went on to roll for a mod it already had.
    const done = (): string => [...results().querySelectorAll('.lv-done')].at(-1)?.textContent ?? '';
    await waitFor(() => expect(done()).toMatch(/2 of 2 wanted mods/));
    expect(done()).toMatch(speed);
  }, 600_000);
});
