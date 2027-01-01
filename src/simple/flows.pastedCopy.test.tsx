// A finished item pasted from another base than the one picked brings its base along. An Essence's mod on it that also rolls is
// listed as the rolled one, which stands for both. It was looked for among the mods of the base picked before (2027-01-01).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';
import { shippedEngine, openSimple, pickBase } from '../test/simplePage.tsx';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const RING = `Item Class: Rings
Rarity: Rare
Doom Loop
Sapphire Ring
--------
Item Level: 82
--------
+90 to maximum Life (crafted)
+42% to Fire Resistance`;

/** Each wanted mod as its row reads: its words, where it comes from, and the tier asked for. */
function rows(): string[] {
  return [...document.querySelectorAll<HTMLTableRowElement>('.s-targets tr')].map((r) => {
    const tier = r.querySelector('select');
    return `${r.cells[0]!.textContent} | ${tier?.selectedOptions[0]?.textContent}`;
  });
}

async function readOn(picked: string): Promise<string[]> {
  const user = await openSimple();
  await pickBase(user, picked);
  await act(async () => { await user.click([...document.querySelectorAll('textarea')].at(-1)!); await user.paste(RING); });
  await user.click(screen.getByRole('button', { name: 'Read these mods' }));
  return rows();
}

describe('a pasted item whose mod came from an Essence', () => {
  it('is read the same whichever base was picked before', async () => {
    const same = await readOn('Sapphire Ring');
    expect(same).toHaveLength(2);
    expect(same[0]).toMatch(/maximum Life.*1 in \d+.*\| Tier 3 or better \(80–99\)/);
    cleanup();
    expect(await readOn('Warmonger Bow')).toEqual(same);
  });
});
