// The Essence of the Breach's "+20% to Maximum Quality" lands as a Fractured Modifier (comesFractured.ts): nothing takes it
// off, and the odds of every card know it. Its line was drawn like any other mod (a scan of the cards, 2026-12-29).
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

describe('the mod the Essence of the Breach makes', () => {
  it('is drawn locked on every card it is on, and the other wanted mod is not', async () => {
    const user = await openSimple({ url: `/simple.html?${SHARE_PARAM}=${encodeCraft({
      startMode: 'white', baseId: 'Rings', level: 82, startText: '', targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 7 }, { modId: 'Rings/PerfectEssence_LocalMaximumQuality', tierDisplay: 1 }],
      runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false })}` });
    await findIt(user);
    await answered(500_000);
    await settled();
    const whole = [...results().querySelectorAll('button')].find((b) => /Show the whole plan/.test(b.textContent ?? ''));
    if (whole) await user.click(whole);
    const lines = [...results().querySelectorAll('.fl-step .mc-mods > li, .lv-one .mc-mods > li, li.fl-out .mc-mods > li')];
    const quality = lines.filter((l) => /to Maximum Quality/.test(l.textContent ?? ''));
    expect(quality.length).toBeGreaterThan(3);
    expect(quality.filter((l) => !/mc-frac/.test(l.className)).map((l) => l.className)).toEqual([]);
    const life = lines.filter((l) => /to maximum Life/.test(l.textContent ?? ''));
    expect(life.length).toBeGreaterThan(3);
    expect(life.filter((l) => /mc-frac/.test(l.className))).toEqual([]);
    // One to buy holds it fractured, so "skip any with a fractured mod" would turn every one away.
    expect(results().textContent).toMatch(/\+20% to Maximum Quality is always fractured\. Skip any with another fractured mod/);
    expect(results().querySelector('.bi .mc-prefix.mc-fractured')).not.toBeNull();
  }, 600_000);
});
