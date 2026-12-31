import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { modShape } from './modShape.mjs';
import { translated, withLeads } from './apply_radius_leads.mjs';

const load = (p) => JSON.parse(readFileSync(p, 'utf8'));
const leads = { small: ['A'], notable: ['B'] };

describe('a Time-Lost jewel modifier’s lead', () => {
  it('goes before the text once, however often it is run', () => {
    const once = withLeads([{ id: 'Jewels/A', text: '#% increased Trap Damage' }, { id: 'Jewels/C', text: 'x' }], leads);
    expect(once.mods.map((m) => m.text)).toEqual(['Small Passive Skills in Radius also grant #% increased Trap Damage', 'x']);
    expect(withLeads(once.mods, leads)).toEqual(once);
  });

  it('is put around the plain line in another language, also one that ends the line itself', () => {
    const of = (s) => modShape(s);
    const ja = { [of('#% increased Fire Damage')]: '火#%', [of('Small Passive Skills in Radius also grant #% increased Fire Damage')]: '範囲は火#%も付与', [of('#% increased Trap Damage')]: '罠#%' };
    expect(translated(ja, [{ kind: 'Small', plain: '#% increased Trap Damage' }])[of('Small Passive Skills in Radius also grant #% increased Trap Damage')]).toBe('範囲は罠#%も付与');
  });

  it('is on every Time-Lost jewel modifier shipped but the two that change the radius, in every language', () => {
    const shipped = load('data/patches/0.5.0/mods.json').mods.filter((m) => m.id.startsWith('Jewels/JewelRadius'));
    expect(shipped.filter((m) => !/^(?:Small|Notable) Passive Skills in Radius also grant /.test(m.text)).map((m) => m.text).filter((t) => !/Radius/.test(t))).toEqual([]);
    const { small, notable } = load('data/jewels/radius_leads.json');
    const texts = shipped.filter((m) => [...small, ...notable].includes(m.id.slice(7))).map((m) => m.text);
    expect(texts).toHaveLength(18);
    for (const f of readdirSync('data/i18n/game')) {
      const { mods } = load(`data/i18n/game/${f}`);
      expect(texts.filter((t) => !mods[modShape(t)]), f).toEqual([]);
    }
  });
});
