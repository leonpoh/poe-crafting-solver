// A base price of 0 typed in: the page says the bases are free, and says so again where most of the cost is their quality. Out of
// flows.form.test.tsx for its own catalyst price: since 2026-12-30 the plan counts every new base's quality when it is chosen, so at
// the shipped price it spares bases and most of the cost is orbs.
import { it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { withPrices, openSimple, findIt, answered, settled, pickBase, want } from '../test/simplePage.tsx';
import { EN } from '../lib/i18n.ts';

const engine = withPrices({ 'catalyst:flesh': 1 });
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

it('a base price of 0 is a free base, and quality that is most of the cost is explained', async () => {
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
  expect(card).toHaveTextContent(/^.*Most of this is quality/);
}, 300_000);
