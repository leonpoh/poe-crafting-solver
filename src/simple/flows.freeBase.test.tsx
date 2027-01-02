// A base price of 0 typed in: the page says the bases are free, and the quality is the finished ring's alone, however many of them the
// plan throws away (2027-01-02; until then it was most of this cost, and the page said so).
import { it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { withPrices, openSimple, findIt, answered, settled, pickBase, want } from '../test/simplePage.tsx';
import { EN } from '../lib/i18n.ts';

const engine = withPrices({ 'catalyst:flesh': 1 });
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

it('a base price of 0 is a free base, and only the finished ring takes quality', async () => {
  const user = await openSimple();
  await pickBase(user, 'Ruby Ring');
  await want(user, 'maximum life');
  await want(user, 'fire resistance', /\+?X% to Fire Resistance/);
  const base = screen.getByRole('textbox', { name: 'A new base costs' });
  await user.clear(base);
  await user.type(base, '0');
  await findIt(user);
  await answered();
  await settled();
  const card = document.querySelector('.s-headline');
  expect(card).toHaveTextContent(EN['total.freeBase']!);
  expect(card).not.toHaveTextContent(EN['total.noBase']!);
  expect(card).toHaveTextContent(/After the mods · Raise the quality12 exabout 12 × Flesh Catalyst/);
}, 300_000);
