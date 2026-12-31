// A held Rare that can be set aside for a new white base: that base can take an Essence, so its plan weighs one, as the
// same craft from a white base does. Until 2026-12-29 it did not, and boots were priced at 299 ex and not 82.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import { openSimple, shippedEngine } from '../test/simplePage.tsx';
import type { SolveRequest } from '../lib/solve.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
const asked: SolveRequest[] = [];
const wait = (req: SolveRequest) => { asked.push(req); return { promise: new Promise<never>(() => undefined), cancel: () => undefined }; };
vi.mock('../lib/engineClient.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engineClient.ts')>()),
  solve: (req: SolveRequest) => wait(req), createSolver: () => ({ solve: wait, prewarm: () => undefined, dispose: () => undefined }), prewarm: () => undefined,
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); asked.length = 0; });

const BOOTS = ['Item Class: Boots', 'Rarity: Rare', 'Doom Track', 'Rawhide Boots', '--------', 'Item Level: 82', '--------',
  '25% increased Movement Speed', '+32% to Fire Resistance', '+30 to Dexterity'].join('\n');
const COLD = [['Boots_dex/ColdResistance', 4]];
const craft = (more: object): object => ({ v: 1, b: 'Boots_dex', lv: 82, t: [['Boots_dex/MovementVelocity', 3], ['Boots_dex/FireResistance', 4], ...COLD], sp: 1, o: 'a', fr: 0, wh: 0, ...more });
async function targetsOf(c: object): Promise<string[]> {
  asked.length = 0;
  await openSimple({ url: `/simple.html?c=${Buffer.from(JSON.stringify(c)).toString('base64url')}` });
  await waitFor(() => expect(asked.length).toBeGreaterThan(0), { timeout: 60_000 });
  const ids = asked.flatMap((r) => ('targets' in r ? r.targets.map((t) => t.modId) : []));
  cleanup();
  return [...new Set(ids)].sort();
}

describe('a held Rare', () => {
  it('weighs an Essence on the new base it can be set aside for, and none without a base price', async () => {
    const white = await targetsOf(craft({ m: 'w', bd: '0.01' }));
    expect(white).toContain('Boots_dex/Essence_FireResistance');
    expect(await targetsOf(craft({ m: 'p', st: BOOTS, bd: '0.01' }))).toEqual(white);
    expect(await targetsOf(craft({ m: 'p', st: BOOTS, bd: '' }))).not.toContain('Boots_dex/Essence_FireResistance');
  }, 200_000);

  // Until later that day it was not, to keep the Flux: a slot got none. The solve now weighs both (flux.ts `copies`).
  it('weighs it for a craft with one resistance too', async () => {
    const one = { t: [['Boots_dex/MovementVelocity', 3], ['Boots_dex/FireResistance', 4]] };
    expect(await targetsOf(craft({ m: 'p', st: BOOTS, bd: '0.01', ...one }))).toContain('Boots_dex/Essence_FireResistance');
  }, 200_000);
});
