// A ring the Breach Genesis Tree grew, copied whole from the game (a player's, 2026-12-25). Nothing on it says the tree
// grew it, so it was read as a plain ring and its three caster mods were left out.
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { readPastedItem } from '../lib/pasteItem.ts';
import { holdItem, HELD_RING, openSimple, shippedEngine } from '../test/simplePage.tsx';
import { readAgainst } from './readAgainst.ts';

const engine = shippedEngine();
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));

const RING = `Item Class: Rings
Rarity: Rare
Rune Knuckle
Gold Ring
--------
Requires: Level 64
--------
Item Level: 80
--------
{ Implicit Modifier }
9(6-15)% increased Rarity of Items found
--------
{ Prefix Modifier "Glyphic" (Tier: 1) — Damage, Caster }
31(30-34)% increased Spell Damage
{ Suffix Modifier "of Destruction" (Tier: 1) — Caster, Critical }
29(26-29)% increased Critical Spell Damage Bonus
{ Suffix Modifier "of Disaster" (Tier: 1) — Caster, Critical }
14(13-15)% increased Critical Hit Chance for Spells
{ Suffix Modifier "of the Savant" (Tier: 2) — Attribute }
+30(28-30) to Intelligence`;
/** The same ring as the game's plain Ctrl+C prints it. */
const PLAIN = RING.replace(/^\{.*\}\n/gm, '').replace(/\(\d+-\d+\)/g, '').replace('Items found', 'Items found (implicit)');
const READ = [
  ['Rings_genesis_caster/SpellDamage', 'Glyphic', 'prefix'],
  ['Rings_genesis_caster/SpellCriticalStrikeMultiplier', 'of Destruction', 'suffix'],
  ['Rings_genesis_caster/SpellCriticalStrikeChance', 'of Disaster', 'suffix'],
  ['Rings/Intelligence', 'of the Savant', 'suffix'],
];
const boxText = (): string => document.querySelector('#plan-start .s-cardwrap')?.textContent ?? '';
const wanted = async (text: string): Promise<string> => {
  fireEvent.change(document.querySelector('#plan-want textarea')!, { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: /^Read/ }));
  await act(() => Promise.resolve());
  return document.querySelector('#plan-want')!.textContent ?? '';
};

describe('a ring the Genesis Tree grew', () => {
  it('is read whole, whichever base was picked, copied with Ctrl+Alt+C or Ctrl+C', () => {
    for (const text of [RING, PLAIN]) {
      for (const r of [readPastedItem(engine.data, text)!, readAgainst(engine.data, text, 'Rings', 82)!, readAgainst(engine.data, text, 'Bows', 82)!]) {
        expect(r).toMatchObject({ baseId: 'Rings_genesis_caster', baseName: 'Gold Ring', level: 80, rarity: 'rare', unresolved: [], problems: [] });
        expect(r.rows.map((x) => [x.modId, x.tiers.map((t) => t.name).join(), x.side])).toEqual(READ);
        expect(r.skipped).toEqual([{ kind: 'implicit', lines: ['9% increased Rarity of Items found'] }]);
      }
    }
  });

  it('stays a plain ring when the plain ring has every mod, and when no tree row reads more', () => {
    expect(readPastedItem(engine.data, HELD_RING)!.baseId).toBe('Rings');
    expect(readPastedItem(engine.data, `${HELD_RING}\n+5 to nonsense`)).toMatchObject({ baseId: 'Rings', unresolved: ['+5 to nonsense'] });
  });

  // Two tree mods are worded as a boss's desecrated mod on a plain row: mana regeneration on a belt (Kurgal's), Remnant
  // range on a ring (Amanamu's). The plain row then left nothing unread, and the item read as already desecrated.
  it('is not read as desecrated when its tree mod is worded like a boss’s and the copy does not mark it', () => {
    const copy = (cls: string, base: string, mods: string): string => `Item Class: ${cls}\nRarity: Rare\nDoom Coil\n${base}\n--------\nItem Level: 80\n--------\n${mods}`;
    const same = (t: string): string => t.replace(/^\{.*\}\n/gm, '');
    const belt = (tier: string, roll: number, flag = '') => copy('Belts', 'Heavy Belt', `{ ${flag}Suffix Modifier "${tier}" (Tier: 1) — Mana }\n${roll}% increased Mana Regeneration Rate`);
    const ring = (tier: string, roll: number, flag = '') => copy('Rings', 'Gold Ring', `{ ${flag}Suffix Modifier "${tier}" (Tier: 1) }\nRemnants can be collected from ${roll}% further away`);
    const read = (t: string) => { const r = readPastedItem(engine.data, t)!; return [r.baseId, ...r.rows.map((x) => `${x.assumed?.modId} ${x.assumed?.tierDisplay}`), ...r.unresolved]; };
    const MANA = 'Belts_genesis_caster/ManaRegeneration', REACH = 'Rings_genesis_caster/RemnantPickupRadiusIncrease';
    for (const as of [(t: string) => t, same]) {
      // Inside the boss mod's own range (30 to 40, 20 to 30), and past it.
      expect(read(as(belt('of Elation', 35)))).toEqual(['Belts_genesis_caster', `${MANA} 4`]);
      expect(read(as(belt('of Nirvana', 65)))).toEqual(['Belts_genesis_caster', `${MANA} 1`]);
      expect(read(as(ring('of Collecting', 25)))).toEqual(['Rings_genesis_caster', `${REACH} 4`]);
      expect(read(as(ring('of Engulfing', 48)))).toEqual(['Rings_genesis_caster', `${REACH} 1`]);
    }
    // Marked, it is the boss's, on the plain item.
    expect(read(belt('of Kurgal', 35, 'Desecrated '))).toEqual(['Belts', 'Belts/Desecrated_ManaRegeneration 1']);
    expect(read(`${same(belt('', 35))} (desecrated)`)).toEqual(['Belts', 'Belts/Desecrated_ManaRegeneration 1']);
    expect(read(`${same(ring('', 25))} (desecrated)`)).toEqual(['Rings', 'Rings/Desecrated_RemnantPickupRadius 1']);
    // A line typed on a plain belt carries no mark either way: it stays on the belt picked.
    expect(readAgainst(engine.data, '35% increased Mana Regeneration Rate', 'Belts', 80)!.baseId).toBe('Belts');
  });

  it('shows all four mods as the item you have and as the item you want', async () => {
    const user = await openSimple();
    const want = await wanted(RING);
    for (const m of [/Spell Damage/, /Critical Spell Damage Bonus/, /Critical Hit Chance for Spells/, /Intelligence/]) expect(want).toMatch(m);
    expect(document.querySelectorAll('#plan-want tbody tr')).toHaveLength(4);
    await holdItem(user, RING);
    await waitFor(() => expect(boxText()).toMatch(/Spell Damage/));
    for (const m of [/Critical Spell Damage Bonus/, /Critical Hit Chance for Spells/, /Intelligence/]) expect(boxText()).toMatch(m);
  }, 60_000);

  it('never asks a plain ring in hand for mods only the tree gives', async () => {
    const user = await openSimple();
    await holdItem(user, HELD_RING);
    await waitFor(() => expect(boxText()).toMatch(/maximum Life/));
    const want = await wanted(RING);
    expect(document.querySelectorAll('#plan-want tbody tr')).toHaveLength(1);
    expect(want).toMatch(/31% increased Spell Damage/); // said to be unread
  }, 60_000);
});
