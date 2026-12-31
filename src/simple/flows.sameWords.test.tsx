// "increased Rarity of Items found" is a ring's prefix and its suffix. An owned ring with the suffix fractured, aiming for both: the
// finished item drew the prefix with the suffix's own roll (17% where a prefix rolls 12 to 15%), and fractured (2026-12-29).
import { it, expect, vi, afterEach } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import { shippedEngine, openSimple, findIt, answered, settled, results } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const RING = ['Item Class: Rings', 'Rarity: Rare', 'Doom Loop', 'Gold Ring', '--------', 'Item Level: 82', '--------',
  '{ Fractured Suffix Modifier "of Archaeology" (Tier: 1) }', '17% increased Rarity of Items found', '{ Prefix Modifier "Hale" (Tier: 8) }', '+15 to maximum Life'].join('\n');

it('a fractured suffix lends neither its roll nor its lock to the prefix with the same words', async () => {
  const user = await openSimple({ oneStep: true, url: `/simple.html?${SHARE_PARAM}=${encodeCraft({
    startMode: 'paste', baseId: 'Rings', level: 82, startText: RING, targets: ['Rings/ItemFoundRarityIncreasePrefix', 'Rings/ItemFoundRarityIncrease'].map((modId) => ({ modId, tierDisplay: 2 })),
    runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false })}` });
  await findIt(user);
  await answered();
  await settled();
  // The first card may not finish the item: the last result of each leads on to one that can.
  const last = (): HTMLElement => { const outs = [...results().querySelectorAll<HTMLElement>('li.fl-out')]; return outs.find((o) => /Done!/.test(o.textContent ?? '')) ?? outs.at(-1)!; };
  for (let i = 0; i < 5 && !results().querySelector('.lv-done'); i++) await user.click(last().querySelector<HTMLElement>('.fl-next button') ?? last());
  await waitFor(() => expect(results().querySelector('.lv-done')).not.toBeNull());
  const lines = [...results().querySelectorAll('.lv-done .ic-explicit')].map((l) => [/ic-(prefix|suffix)/.exec(l.className)![1], l.querySelector('.ic-line')!.textContent, l.querySelector('.ic-flag')?.textContent ?? 'plain']);
  // The plan may put the prefix on with a bone, and the line then says so: what it must not say is "fractured".
  expect(lines).toEqual([['prefix', '(12–15)% increased Rarity of Items found', expect.toBeOneOf(['plain', 'desecrated'])], ['suffix', '17% increased Rarity of Items found', 'fractured']]);
}, 300_000);
