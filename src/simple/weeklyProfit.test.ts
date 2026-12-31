import { describe, expect, it } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import type { SellSummary } from '../lib/sellPrice.ts';
import { readLibrary } from './libraryData.ts';
import { sellKey } from './libraryProfit.ts';
import { RECIPES, type Recipe } from './recipes.ts';
import { encodeCraft, type SharedCraft } from './share.ts';
import { MAX_AGE_MS, TOP, modLines, weeklyEntries, weeklyMessage, weeklyTop } from './weeklyProfit.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const unfilled: Recipe[] = RECIPES.map((r) => ({ ...r, grades: {} }));
const NOW = Date.parse('2026-12-21T12:00:00Z');
const DAY = 24 * 3600 * 1000;
const DIV = 100;

const wand = (over: Partial<SharedCraft> = {}): string => encodeCraft({
  startMode: 'white', baseId: 'Wands', baseName: 'Acrid Wand', level: 82, startText: '', runes: [], baseDiv: '1', budgetDiv: '', spare: true,
  split: 'auto', fracture: false, whittle: false,
  targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 1 }, { modId: 'Wands/GlobalIncreaseSpellSkillGemLevelWeapon', tierDisplay: 2 }],
  ...over,
});
/** A player's craft costing `div` divine, its sell check `sell` divine `daysAgo` days ago. */
interface Case { id: string; craft: string; div: number; bound?: 'exact' | 'lower' | 'upper'; sell?: number; daysAgo?: number }
function setUp(cases: readonly Case[]) {
  const lib = readLibrary({
    patch: '1.0', resetAt: null, recipes: {},
    crafts: cases.map((c) => ({ id: c.id, craft: c.craft, cost: { cost: c.div * DIV, bound: c.bound ?? 'exact', pricesOf: '2026-12-21', divine: DIV }, opens: 3, first: '2026-12-20', history: [] })),
  });
  const entries = weeklyEntries(data, unfilled, lib);
  const sells = new Map<string, SellSummary>();
  for (const c of cases) {
    if (c.sell !== undefined) sells.set(sellKey(entries.find((e) => e.key === `player:${c.id}`)!, 'asked'), { price: c.sell * DIV, at: NOW - (c.daysAgo ?? 1) * DAY, players: 2 });
  }
  return { entries, sells };
}

describe('the weekly profit post', () => {
  it('lists the crafts that pay most first, at most five', () => {
    const cases = Array.from({ length: 7 }, (_, i): Case => ({ id: `w${i}`, craft: wand({ level: 75 + i }), div: 10, sell: 11 + i }));
    const { entries, sells } = setUp(cases);
    const rows = weeklyTop(data, entries, sells, NOW, DIV);
    expect(rows).toHaveLength(TOP);
    // Each pays its 1 div base on top of the library's cost.
    expect(rows.map((r) => r.profit.profit / DIV)).toEqual([6, 5, 4, 3, 2]);
  });

  it('leaves out a craft whose link has no base price: its bases counted as free (2026-12-16)', () => {
    const { entries, sells } = setUp([
      { id: 'free', craft: wand({ baseDiv: '' }), div: 5, sell: 50 },
      { id: 'zero', craft: wand({ baseDiv: '0', level: 80 }), div: 5, sell: 50 },
      { id: 'paid', craft: wand({ baseDiv: '0,5', level: 81 }), div: 10, sell: 20 },
    ]);
    const rows = weeklyTop(data, entries, sells, NOW, DIV);
    expect(rows.map((r) => r.entry.key)).toEqual(['player:paid']);
    expect(rows[0]!.baseDiv).toBe(0.5);
    expect(rows[0]!.cost / DIV).toBe(10.5);
  });

  it('pays for the first base, which the library\'s cost leaves out', () => {
    const { entries, sells } = setUp([{ id: 'thin', craft: wand({ baseDiv: '2' }), div: 10, sell: 11.5 }]);
    expect(weeklyTop(data, entries, sells, NOW, DIV)).toEqual([]);
  });

  it('leaves out a loss, an "at most" profit and a sell price older than a week', () => {
    const { entries, sells } = setUp([
      { id: 'loss', craft: wand(), div: 30, sell: 20 },
      // A cost of "at least 10": the profit is at most +10, never sure.
      { id: 'atmost', craft: wand({ level: 80 }), div: 10, bound: 'lower', sell: 20 },
      { id: 'old', craft: wand({ level: 79 }), div: 10, sell: 20, daysAgo: MAX_AGE_MS / DAY + 1 },
      { id: 'unpriced', craft: wand({ level: 78 }), div: 10 },
      // A cost of "at most 10": at least +10, sure to pay.
      { id: 'atleast', craft: wand({ level: 77 }), div: 10, bound: 'upper', sell: 20 },
    ]);
    expect(weeklyTop(data, entries, sells, NOW, DIV).map((r) => r.entry.key)).toEqual(['player:atleast']);
  });

  it('posts a short note in a week with nothing sure to pay, or nothing when that is off', () => {
    const note = weeklyMessage([], { origin: 'https://example.com', divine: DIV, now: NOW })!;
    expect(note.embeds).toEqual([]);
    expect(note.content).toContain('No sure profit craft in the library this week.');
    expect(note.content).toContain('Help find one: https://example.com/');
    expect(weeklyMessage([], { origin: 'https://example.com', divine: DIV, now: NOW, emptyNote: false })).toBeNull();
  });

  // The note sent players to "the price check extension" after the extension was taken off the site (2026-12-18):
  // a price is typed on the plan's "Sell it?" card (PriceCheck.tsx) now.
  it('sends players to the plan\'s "Sell it?" card, never to the removed extension', () => {
    const note = weeklyMessage([], { origin: 'https://example.com', divine: DIV, now: NOW })!;
    expect(note.content).not.toMatch(/extension/i);
    expect(note.content).toContain('"Sell it?"');
  });

  it('says what each craft costs with its base, sells for and makes, and links the craft', () => {
    const craft = wand();
    const { entries, sells } = setUp([{ id: 'w', craft, div: 12, bound: 'upper', sell: 20, daysAgo: 2 }]);
    const msg = weeklyMessage(weeklyTop(data, entries, sells, NOW, DIV), { origin: 'https://example.com', divine: DIV, now: NOW })!;
    expect(msg.allowed_mentions.parse).toEqual([]);
    expect(msg.embeds).toHaveLength(1);
    const e = msg.embeds[0]!;
    expect(e.title).toBe('1. Acrid Wand');
    expect(e.url).toBe(`https://example.com/?c=${craft}`);
    expect(e.description).toContain('Profit: at least +7 div');
    expect(e.description).toContain('Costs at most 13 div to craft, the white base (1 div) included');
    expect(e.description).toContain('Sells for 20 div: checked by 2 players on trade, 2 days ago');
    expect(e.description).toMatch(/to Level of all Spell Skills \(tier 2 or better\)/);
  });

  it('writes a group of mods as "Any N of"', () => {
    const lines = modLines(data, [
      { modId: 'Rings/FireResistance', tierDisplay: 2, slot: 1, need: 2 },
      { modId: 'Rings/ColdResistance', tierDisplay: 2, slot: 1, need: 2 },
      { modId: 'Rings/LightningResistance', tierDisplay: 2, slot: 1, need: 2 },
    ], 82);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Any 2 of: .*Fire Resistance; .*Cold Resistance; .*Lightning Resistance$/);
  });
});
