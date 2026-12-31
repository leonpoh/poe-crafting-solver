// The in-game overlay on a craft of two parts (the scan of 2026-12-29): what its strip and both parts' cards say as copied
// items go through the plan. The address is set before the page's modules load, as in simple/flows.overlay.test.tsx.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, waitFor, cleanup, act, fireEvent } from '@testing-library/react';
import { withPrices, pageErrors } from '../test/simplePage.tsx';
import { encodeCraft, SHARE_PARAM, type SharedCraft } from '../simple/share.ts';
import { EN } from '../lib/i18n.ts';

// The plan counts every new base's quality since 2026-12-30, so a base that is given up often needs cheap catalysts too.
const engine = withPrices({ 'catalyst:flesh': 0.001 });
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Life, then Fire Resistance, on a Ruby Ring whose base costs next to nothing: many rolls are given up for a new one. */
const craft: SharedCraft = {
  startMode: 'white', baseId: 'Rings', baseName: 'Ruby Ring', level: 82, startText: '', runes: [], baseDiv: '0.001', budgetDiv: '', spare: true, split: 'prefixes', fracture: false, whittle: false,
  targets: [{ modId: 'Rings/IncreasedLife', tierDisplay: 3 }, { modId: 'Rings/FireResistance', tierDisplay: 3 }],
};
const ring = (rarity: 'Magic' | 'Rare', ...mods: string[]): string =>
  ['Item Class: Rings', `Rarity: ${rarity}`, ...(rarity === 'Rare' ? ['Doom Loop'] : []), 'Ruby Ring', '--------', 'Item Level: 82', '--------', ...mods].join('\n');
const LIFE = '{ Prefix Modifier "Rotund" (Tier: 2) }\n+100 to maximum Life';
const MANA = '{ Prefix Modifier "Chalybeous" (Tier: 4) }\n+120 to maximum Mana';
const ACCURACY = '{ Prefix Modifier "Marksman\'s" (Tier: 5) }\n+200 to Accuracy Rating';
const DEXTERITY = '{ Suffix Modifier "of the Leopard" (Tier: 3) }\n+25 to Dexterity';
const COLD = '{ Suffix Modifier "of the Seal" (Tier: 8) }\n+7% to Cold Resistance';

const strip = () => document.querySelector('.ov-strip')?.textContent ?? '';
const ladder = (i: number) => document.querySelectorAll('ol.lv')[i]!.querySelector('.lv-one')!;
const cardNo = (i: number) => ladder(i).querySelector('.ov-num')?.textContent;
/** The card's item: its mods' sides and kinds, in order. */
const holds = (i: number) => [...ladder(i).querySelectorAll('.ov-from ul.mc-mods > li')].filter((l) => /\bmc-(want|junk|low)\b/.test(l.className))
  .map((l) => `${l.classList.contains('mc-prefix') ? 'prefix' : 'suffix'} ${/\bmc-(want|junk|low)\b/.exec(l.className)![1]}`).sort();
const copy = (text: string): void => { act(() => { window.dispatchEvent(new CustomEvent('overlay:copy', { detail: text })); }); };

describe('the overlay on a craft of two parts', () => {
  it('follows copied items through both parts', async () => {
    const errors = pageErrors();
    localStorage.clear(); localStorage.setItem('simple-plan-view2', 'cards');
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); };
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    window.history.replaceState(null, '', `/simple.html?${SHARE_PARAM}=${encodeCraft(craft)}&overlay=1`);
    vi.resetModules();
    const [{ SimpleApp }, { I18nProvider }] = await Promise.all([import('../simple/SimpleApp.tsx'), import('../simple/I18n.tsx')]);
    render(<I18nProvider initial="en" catalog={EN}><SimpleApp /></I18nProvider>);
    await waitFor(() => expect(document.querySelectorAll('ol.lv .ov-step')).toHaveLength(2), { timeout: 280_000, interval: 200 });

    // An item the plan gives up has no card: the strip said "Your item is on this card" over whatever card was open.
    // (Copied again until it is read: the page may draw the plan once more as its last checks land.)
    await waitFor(() => { copy(ring('Magic', LIFE)); expect(strip()).toMatch(/^Your item is on this card\./); }, { timeout: 30_000, interval: 500 });
    expect(cardNo(0)).not.toBe('Step 1.1');
    copy(ring('Magic', MANA));
    expect(strip()).toMatch(/^Starting over is cheaper than fixing this item\. Take a new white Ruby Ring\./);
    expect(cardNo(0)).toBe('Step 1.1');

    // Part 1 is done with a junk prefix beside the Life: part 2's card, under it, holds this very item.
    copy(ring('Magic', LIFE));
    copy(ring('Rare', LIFE, MANA));
    expect(strip()).toMatch(/^Done:/);
    expect(ladder(0)).toHaveClass('lv-done');
    expect(holds(1)).toEqual(['prefix junk', 'prefix want']);
    // …and the next orb's result is on part 2's cards, not part 1's finished item again.
    copy(ring('Rare', LIFE, MANA, ACCURACY));
    expect(strip()).toMatch(/^Your item is on this card\./);
    expect(holds(1)).toEqual(['prefix junk', 'prefix junk', 'prefix want']);
    // Undo goes back to the finished item on part 2's cards as well: they stayed on the item undone.
    const undo = () => fireEvent.click(document.querySelector('.ov-undo')!);
    undo();
    expect(strip()).toMatch(/^Done:/);
    expect(holds(1)).toEqual(['prefix junk', 'prefix want']);

    // The same after clicking on instead of copying: the copy after a finish clicked is read as part 2's item.
    copy(ring('Magic', LIFE));
    fireEvent.click(ladder(0).querySelector('.ov-out.ov-done .ov-pick')!);
    expect(holds(1)).toEqual(['prefix want', 'suffix junk']);
    copy(ring('Rare', LIFE, MANA, DEXTERITY));
    expect(strip()).toMatch(/^Your item is on this card\./);
    expect(holds(1)).toEqual(['prefix junk', 'prefix want', 'suffix junk']);
    undo();
    expect(holds(1)).toEqual(['prefix want', 'suffix junk']);

    // A low roll part 1 left is named on part 2's card: a Flux could have made it the wanted resistance, and it stops one now. It was
    // drawn as plain junk, with the orb for plain junk (2026-12-30).
    copy('Item Class: Rings\nRarity: Normal\nRuby Ring\n--------\nItem Level: 82\n--------');
    copy(ring('Magic', LIFE, COLD));
    copy(ring('Rare', LIFE, COLD));
    expect(strip()).toMatch(/^Done:/);
    expect(holds(1)).toEqual(['prefix want', 'suffix low']);

    // Two orbs between copies: part 1 is done, and part 2 is on a later card than its first.
    copy(ring('Magic', LIFE));
    copy(ring('Rare', LIFE, MANA, DEXTERITY));
    expect(strip()).toMatch(/^Done:/);
    expect(holds(1)).toEqual(['prefix junk', 'prefix want', 'suffix junk']);
    // Its "Go on to part 2" opens that card, whichever it is: it looked for the part's first card, and did nothing.
    expect(cardNo(1)).not.toBe('Step 2.1');
    await new Promise((r) => setTimeout(r, 100));
    scrolled.length = 0;
    fireEvent.click([...ladder(0).querySelectorAll('button')].find((b) => /^Go on to part 2/.test(b.textContent))!);
    await waitFor(() => expect(scrolled.at(-1)).toBe(ladder(1)));
    expect(errors).toEqual([]);
  }, 300_000);
});
