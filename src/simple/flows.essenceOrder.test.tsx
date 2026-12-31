// "Suffixes first", picked by hand, for a wand with a prefix only a regular Essence adds: part 1 was priced and drawn, its last cards said
// "Go on to part 2", and part 2 said "no route reaches it", since it starts from a Rare and a regular Essence needs a Magic item (2026-12-31).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import { shippedEngine, openSimple, findIt, answered, settled, results } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('an order whose part 2 would need a regular Essence', () => {
  it('is planned the other way round, with a plan for both parts', async () => {
    const user = await openSimple({ oneStep: true, url: `/simple.html?${SHARE_PARAM}=${encodeCraft({
      startMode: 'white', baseId: 'Wands_fire', level: 82, startText: '', runes: [], baseDiv: '0.1', budgetDiv: '', spare: true, split: 'suffixes', fracture: false, whittle: false,
      targets: [{ modId: 'Wands/Intelligence', tierDisplay: 2 }, { modId: 'Wands/IncreasedMana', tierDisplay: 3 }, { modId: 'Wands_fire/Essence_WeaponCasterDamagePrefix', tierDisplay: 1 }] })}` });
    await findIt(user);
    await answered();
    await settled();
    await waitFor(() => expect(document.querySelectorAll('ol.lv').length).toBe(2));
    expect(results().textContent).toContain('Get the prefixes');
    expect(results().textContent).not.toMatch(/no route reaches/);
  }, 600_000);
});
