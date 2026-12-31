// "Is the mod you got okay?": what a new roll is read against, on a craft of mods to avoid.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { EngineMod } from '../lib/engineTypes.ts';
import { OkayCheck } from './AvoidMods.tsx';
import { I18nProvider } from './I18n.tsx';
import { EN } from '../lib/i18n.ts';

afterEach(cleanup);
const mod = (id: string, text: string): EngineMod => ({ id, text, source: 'normal', tiers: [{ display: 1, values: ['41–45'] }, { display: 2, values: ['36–40'] }, { display: 3, values: ['6–10'] }] }) as unknown as EngineMod;

describe('the list of okay mods', () => {
  it('names the mods you must have too: it says anything else is unwanted (2026-12-30)', () => {
    const fire = mod('Belts/FireResistance', '+#% to Fire Resistance'), cold = mod('Belts/ColdResistance', '+#% to Cold Resistance');
    const { container } = render(<I18nProvider initial="en" catalog={EN}>
      <OkayCheck view={{ rows: [{ mod: cold, side: 'suffix', okay: true, tier: 3 }], free: { prefix: true, suffix: false } } as never} open={{ prefix: 3, suffix: 2 }}
        must={[{ mod: fire, side: 'suffix', tier: 2 }, { mod: mod('Belts/IncreasedLife', '+# to maximum Life'), side: 'prefix', tier: 1 }]} />
    </I18nProvider>);
    // The prefix side takes anything, so its must-have is not on a list.
    expect([...container.querySelectorAll('li')].map((x) => x.textContent)).toEqual([`+(36–40)% to Fire Resistance ${EN['card.orBetter']}`, `+(6–10)% to Cold Resistance ${EN['card.anyTier']}`]);
  });
});
