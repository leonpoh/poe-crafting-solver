// A craft that wants Chaos Resistance can also finish on an elemental one a Void Flux turns. Its cards said "+X% to Fire
// Resistance", with no number: a Void Flux moves the tier, so a low one is not good enough (a scan of the cards, 2026-12-29).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { shippedEngine, openSimple, findIt, answered, settled, results } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('a resistance a Void Flux turns', () => {
  it('is drawn with the lowest numbers that still turn into the Chaos Resistance asked for', async () => {
    const user = await openSimple({ url: `/simple.html?${SHARE_PARAM}=${encodeCraft({
      startMode: 'white', baseId: 'Boots_str', level: 82, startText: '', targets: [{ modId: 'Boots_str/ChaosResistance', tierDisplay: 2 }],
      runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false })}` });
    await findIt(user);
    await answered();
    await settled();
    const cards = [...results().querySelectorAll('ol.lv')].map((c) => c.textContent).join(' ');
    // Tier 3 is the lowest a Void Flux raises to tier 2 (data/flux/flux.json `voidTier`): 3 and 4 go up one.
    const tier3 = /\+\(31–35\)% to (Fire|Cold|Lightning) Resistance/;
    expect(cards).toMatch(tier3);
    expect(cards).not.toContain('+X%');
  }, 600_000);
});
