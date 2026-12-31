// A Forgemark locks the mod it makes, and no Flux alters a locked mod: a Cold Resistance it makes on a craft for Fire is
// junk. Its result read "a wanted mod, one more than before" over "Start over" (a scan of the cards, 2026-12-29).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { withPrices, openSimple, findIt, answered, settled, results } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

// The shipped sheet prices no Forgemark yet.
const engine = withPrices({ 'forgemark:gold_greater': 2, 'forgemark:gold_perfect': 3, 'catalyst:xophs': 0.01 });
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('a resistance a Forgemark locks that only a Flux would have made yours', () => {
  it('is drawn as junk, and never said to be a wanted mod gained', async () => {
    const user = await openSimple({ url: `/simple.html?${SHARE_PARAM}=${encodeCraft({
      startMode: 'white', baseId: 'Rings', level: 82, startText: '', targets: [{ modId: 'Rings/FireResistance', tierDisplay: 2 }],
      runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: true, whittle: false })}` });
    await findIt(user);
    await answered();
    await settled();
    const whole = [...results().querySelectorAll('button')].find((b) => /Show the whole plan/.test(b.textContent ?? ''));
    if (whole) await user.click(whole);
    const marked = [...results().querySelectorAll<HTMLElement>('.lv-one, .fl-step')].filter((c) => /reforged at the Reforging Bench/.test(c.querySelector('.fl-effect')?.textContent ?? ''));
    expect(marked.length).toBeGreaterThan(0);
    const outs = marked.flatMap((c) => [...c.querySelectorAll('li.fl-out')]);
    const lines = outs.flatMap((o) => [...o.querySelectorAll('.mc-mods > li')]).filter((l) => /mc-frac/.test(l.className));
    expect(lines.length).toBeGreaterThan(0);
    const wanted = lines.filter((l) => /mc-want/.test(l.className)).map((l) => l.textContent);
    expect(wanted.some((t) => /Fire Resistance/.test(t ?? ''))).toBe(true);
    expect(wanted.filter((t) => /Cold|Lightning/.test(t ?? ''))).toEqual([]);
    const over = outs.filter((o) => /Start over/.test(o.textContent ?? '') && /one more than before/.test(o.textContent ?? ''));
    expect(over.map((o) => o.textContent)).toEqual([]);
    // The Cold and the Lightning read alike, so they are one result.
    for (const c of marked) {
      const seen = [...c.querySelectorAll('li.fl-out')].map((o) => o.querySelector('.mc-mods')?.innerHTML);
      expect(new Set(seen).size).toBe(seen.length);
    }
  }, 600_000);
});
