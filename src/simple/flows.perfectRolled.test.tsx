// A Perfect Essence's mod prints its number ("30% increased Movement Speed"); the rolled mod that stands in for it does not. Asked for
// the essence's, the cards named a rolled one "X% increased Movement Speed", and "30% … or X% …" where either would do (2026-12-30).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, within } from '@testing-library/react';
import { withPrices, openSimple, findIt, answered, settled, results } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

const engine = withPrices({});
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('a Perfect Essence’s mod that was rolled instead', () => {
  it('is named with its number, at the tier that reaches it', async () => {
    const user = await openSimple({ oneStep: true, url: `/simple.html?${SHARE_PARAM}=${encodeCraft({
      startMode: 'white', baseId: 'Boots_dex', level: 82, startText: '', targets: [{ modId: 'Boots_dex/PerfectEssence_MovementVelocity', tierDisplay: 1 }],
      runes: [], baseDiv: '0.03', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false })}` });
    await findIt(user);
    await answered();
    await settled();
    await user.click(within(results()).getAllByRole('button', { name: 'Show the whole plan' })[0]!);
    const plan = [...results().querySelectorAll('ol.lv')].map((x) => x.textContent ?? '').join(' ');
    expect(plan).toContain('30% increased Movement Speed');
    expect(plan).toContain('low Movement Speed');
    expect(plan).not.toMatch(/X% (increased )?Movement Speed/);
    expect(plan).not.toContain('Movement Speed or ');
  }, 300_000);
});
