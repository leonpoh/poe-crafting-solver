// A held jewel with Potent Liquid Contempt's "+1 Suffix Modifier allowed", pasted and planned on a real solve.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { withPrices, openSimple, want, holdItem, findIt, answered, settled, results, pageErrors } from '../test/simplePage.tsx';

const engine = withPrices({ 'emotion:Potent Liquid Contempt': 1_800 });
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const HELD_RUBY = `Item Class: Jewels
Rarity: Rare
Doom Song
Ruby
--------
Item Level: 82
--------
+1 Suffix Modifier allowed (fractured)
12% increased Critical Damage Bonus
12% increased Armour Break Duration`;

describe('a held jewel with room for a third suffix', () => {
  it('keeps its "+1 Suffix Modifier allowed" and plans the third suffix without buying another Contempt', async () => {
    const errors = pageErrors();
    const user = await openSimple();
    await holdItem(user, HELD_RUBY);
    for (const m of ['critical damage bonus', 'armour break duration', 'skill effect duration']) await want(user, m);
    await findIt(user);
    await answered();
    await settled();
    const said = results().textContent ?? '';
    expect(said).toMatch(/Suffix Modifier allowed/);
    expect(said).not.toMatch(/Liquid Contempt/);
    expect(errors).toEqual([]);
  }, 400_000);
});
