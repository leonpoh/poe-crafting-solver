// A bone on a full item, on the page: the game takes a random mod off first ("If modifiers are full then a random
// modifier is also removed"), so the step card says so, and each result shows what came off and what the bone added.
import { describe, it, expect, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { answered, findIt, holdItem, openSimple, settled, shippedEngine, want } from '../test/simplePage.tsx';
import type { Engine } from '../lib/engine.ts';

const shipped = shippedEngine();
// The omens that make the move worth it, at next to nothing, so today's prices can't change what the plan plays.
const engine: Engine = { ...shipped, prices: { ...shipped.prices, omens: { ...shipped.prices.omens, OmenofDextralNecromancy: 0.1, OmenoftheSovereign: 0.1 } } };
vi.mock('../lib/engine.ts', async (orig) => ({ ...(await orig<typeof import('../lib/engine.ts')>()), loadEngine: () => Promise.resolve(engine) }));

/** Three prefixes and three suffixes: nowhere for a mod to go. */
const FULL_RING = `Item Class: Rings
Rarity: Rare
Doom Loop
Sapphire Ring
--------
Item Level: 82
--------
+105 to maximum Life
+80 to maximum Mana
+120 to Evasion Rating
+42% to Fire Resistance
+30 to Strength
+20 to Dexterity`;

describe('a bone on a full item', () => {
  it('says a random suffix comes off first, and every result shows what went and what came', async () => {
    const user = await openSimple({ oneStep: true });
    await holdItem(user, FULL_RING);
    await want(user, 'maximum life');
    await want(user, 'skill speed');
    await findIt(user);
    await answered();
    await settled();
    const card = document.querySelector('.fl-step')!;
    expect(card.querySelector('.fl-orb')!.textContent).toContain('Desecrate with a Preserved Collarbone + Omen of the Sovereign + Omen of Dextral Necromancy');
    expect(card.querySelector('.fl-effect')!.textContent).toMatch(/^Your suffixes are full, so the bone takes a random suffix off first\. Then it adds a hidden suffix/);
    const outs = [...card.querySelectorAll('.fl-out')];
    expect(outs.length).toBeGreaterThan(1);
    // Every result still holds three suffixes, one struck off and one new: it once drew "4 of 4" on the finished item.
    for (const o of outs) {
      expect(o.textContent).toContain('Suffixes 3 of 3');
      expect(o.querySelectorAll('.mc-removed.mc-suffix')).toHaveLength(1);
      expect(o.querySelectorAll('.mc-added.mc-suffix.mc-desecrated')).toHaveLength(1);
    }
    expect(outs[0]!.textContent).toContain('Done!');
    expect(outs[1]!.querySelector('.fl-next')!.textContent).toMatch(/^No \(3–6\)% increased Skill Speed on offer\. Next: |^No \(3–6\)% increased Skill Speed on offer\. /);
    expect(card.querySelector('.fl-keep')!.textContent).toBe('You can’t choose which suffix comes off: each of the three is equally likely. After that it shows three mods '
      + 'and you keep one. Pick the first one you’re offered:1. (3–6)% increased Skill Speed '
      + 'None of these on offer? Reroll all three once with the Omen of Abyssal Echoes, then go down this list again from the top.2. Any other suffix ');
  }, 280_000);

  // Four times in five the card said to set the item aside and gave no reason: nothing wanted came off, and no slot ran out (2026-12-30).
  it('says why a miss starts over, on a new white base too', async () => {
    const craft = { v: 1, m: 'w', b: 'Boots_dex', n: 'Rawhide Boots', lv: 82, t: [['Boots_dex/Desecrated_LifeRegenerationPlusPercentWhileMoving', 1]], bd: '0.05', sp: 1, o: 'a', fr: 0, wh: 0 };
    await openSimple({ oneStep: true, url: `/simple.html?c=${btoa(JSON.stringify(craft)).replace(/=+$/, '')}` });
    await answered();
    await settled();
    fireEvent.click(document.querySelector<HTMLElement>('.fl-out .sc-link')!);
    const card = document.querySelector('.fl-step')!;
    expect(card.querySelector('.fl-effect')!.textContent).toMatch(/^Your suffixes are full, so the bone takes a random suffix off first/);
    const over = [...card.querySelectorAll('.fl-over-why')].map((x) => x.textContent);
    expect(over).toEqual(['No (40–50)% increased Life Regeneration Rate while moving on offer. Set this item aside and take a new white Rawhide Boots.']);
  }, 280_000);
});
