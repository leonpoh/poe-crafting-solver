// Part 2's note said "this part can't desecrate after that" once part 1 had used the Desecration. It can: when a Chaos Orb
// takes the desecrated mod off, the item may be desecrated again, and four of the cards under that note did it (2026-12-30).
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

describe('part 2 after a part 1 that used the Desecration', () => {
  it('never says the part can’t desecrate over cards that do', async () => {
    const user = await openSimple({ oneStep: true, url: `/simple.html?${SHARE_PARAM}=${encodeCraft({
      startMode: 'white', baseId: 'Talismans', level: 82, startText: '', runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'suffixes', fracture: false, whittle: false,
      targets: [{ modId: 'Talismans/LocalPhysicalDamagePercent', tierDisplay: 4 }, { modId: 'Talismans/LocalIncreasedAttackSpeed', tierDisplay: 4 }, { modId: 'Talismans/Desecrated_RageOnHit', tierDisplay: 1 }] })}` });
    await findIt(user);
    await answered();
    await settled();
    await waitFor(() => expect(document.querySelectorAll('ol.lv').length).toBe(2));
    await user.click(within(results()).getAllByRole('button', { name: 'Show the whole plan' }).at(-1)!);
    const bones = [...document.querySelectorAll('ol.lv')[1]!.querySelectorAll('.fl-orb b')].filter((b) => /^Desecrate/.test(b.textContent ?? ''));
    expect(bones.length).toBeGreaterThan(0);
    expect(results().textContent).toContain('An item can only hold one desecrated mod');
    expect(results().textContent).not.toMatch(/can’t desecrate/);
  }, 600_000);
});
