// A pasted ring that holds "+20% to Maximum Quality", set aside for new white ones: those stop at 20%, and the plan is for them.
// Until 2027-01-02 the page read their limit off the pasted ring and said to raise a white Ruby Ring to 40%, which the game
// does not allow, with twice the catalysts in the cost. Its mod is a crafted one, locked on, so no Essence was weighed for the new rings either.
import { it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { withPrices, openSimple, answered, settled, results } from '../test/simplePage.tsx';

const engine = withPrices({ 'catalyst:flesh': 17 });
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const RING = ['Item Class: Rings', 'Rarity: Rare', 'Doom Loop', 'Ruby Ring', '--------', 'Item Level: 82', '--------', '+25% to Fire Resistance (implicit)', '--------',
  '+20% to Maximum Quality (fractured)', '+50 to maximum Mana', '+80 to Accuracy Rating', '+20 to Strength', '+20 to Dexterity', '+20 to Intelligence'].join('\n');
const craft = { v: 1, b: 'Rings', lv: 82, t: [['Rings/IncreasedLife', 6]], sp: 1, o: 'a', fr: 0, wh: 0, bd: '0.01' };

async function costOf(more: object): Promise<number> {
  await openSimple({ oneStep: true, url: `/simple.html?c=${Buffer.from(JSON.stringify({ ...craft, ...more })).toString('base64url')}` });
  await answered();
  await settled();
  const read = /about ([\d.,]+) (ex|div)/.exec(results().querySelector('.s-headline-cost')?.textContent ?? '')!;
  return Number(read[1]!.replace(/,/g, '')) * (read[2] === 'div' ? engine.prices.currency['divine']! : 1);
}

it('raises a new white ring to its own limit, at what the same craft from a white ring costs', async () => {
  const pasted = await costOf({ m: 'p', st: RING });
  expect(results()).toHaveTextContent(/the plan sets your item aside/);
  // The ring on the form itself does go to 40%.
  expect(screen.getByTestId('quality-box')).toHaveTextContent(/limit is 40%/);
  expect(results()).toHaveTextContent(/Quality \(Life Modifiers\): \+20%/);
  expect(results()).not.toHaveTextContent(/(to |\+)40%/);
  cleanup();
  const white = await costOf({ m: 'w' });
  expect(white).toBeGreaterThan(0);
  expect(pasted).toBeLessThanOrEqual(white * 1.001);
}, 300_000);

it('weighs an Essence for the new white ring, which the mod locked on the pasted one keeps out of its own plan', async () => {
  const dear = { t: [['Rings/IncreasedLife', 4]], bd: '1' };
  const pasted = await costOf({ m: 'p', st: RING, ...dear });
  expect(results()).toHaveTextContent(/the plan sets your item aside/);
  cleanup();
  const white = await costOf({ m: 'w', ...dear });
  expect(white).toBeGreaterThan(0);
  expect(pasted).toBeLessThanOrEqual(white * 1.001);
}, 300_000);
