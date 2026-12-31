// "Adds 1 to # Lightning Damage" rolled, "Adds # to # Lightning Damage" from an Essence of Electricity: one mod, two ways to print it.
// A bow asked for tier 2 took a Lesser Essence's 13–19 for it, and a quarterstaff asked for tier 4 never used the Greater
// Essence that adds it (a scan of the weapon cards, 2026-12-30).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, within } from '@testing-library/react';
import { withPrices, openSimple, findIt, answered, settled, results } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM } from './share.ts';

const engine = withPrices({ 'essence:greater:Quarterstaves/Essence_LightningDamage': 1, 'essence:lesser:Bows/Essence_LightningDamage': 1 });
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

/** The whole plan of a craft for one Lightning Damage: its text. */
const planOf = async (baseId: string, tierDisplay: number): Promise<string> => {
  const user = await openSimple({ oneStep: true, url: `/simple.html?${SHARE_PARAM}=${encodeCraft({
    startMode: 'white', baseId, level: 82, startText: '', targets: [{ modId: `${baseId}/LocalLightningDamage`, tierDisplay }],
    runes: [], baseDiv: '0.03', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false })}` });
  await findIt(user);
  await answered();
  await settled();
  await user.click(within(results()).getAllByRole('button', { name: 'Show the whole plan' })[0]!);
  return [...results().querySelectorAll('ol.lv')].map((x) => x.textContent ?? '').join(' ');
};

describe('Lightning Damage on a weapon, rolled or from an Essence of Electricity', () => {
  it('a Greater Essence that adds the tier asked for is used, in the numbers asked for', async () => {
    const plan = await planOf('Quarterstaves', 4);
    expect(plan).toContain('Greater Essence of Electricity');
    expect(plan).toContain('Adds (1–8) to (117–149) Lightning Damage (essence)');
    expect(plan).not.toMatch(/Adds X to X|Adds # to #/);
  }, 300_000);

  it('a tier two of the Essences reach reads as the one mod asked for', async () => {
    const plan = await planOf('Bows', 9);
    expect(plan).toContain('Essence of Electricity');
    expect(plan).toContain('Adds 1 to (13–19) Lightning Damage (essence)');
    expect(plan).not.toMatch(/Adds X to X|Lightning Damage or Adds/);
  }, 300_000);

  it('a Lesser Essence is no tier 2', async () => {
    expect(await planOf('Bows', 2)).not.toContain('Essence of Electricity');
  }, 300_000);
});
