import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { exaltsOf } from './feedValue.mjs';

// The sheet reads a price of 0 as "free on purpose" (stepIsPriced, cost.ts) and a JSON null as priced at 0, so a
// feed line that states no usable price must leave its key unpriced, never turn into one of those.
describe('exaltsOf', () => {
  it('converts a feed line to exalt-equivalents, to four significant figures', () => {
    expect(exaltsOf({ primaryValue: 0.064 }, 0.0019)).toBe(33.68);
  });

  it('gives no price for a line priced 0, a negative, a missing or a non-number value', () => {
    for (const primaryValue of [0, -0.5, null, undefined, Number.NaN, Number.POSITIVE_INFINITY, '0.1']) {
      expect(exaltsOf({ primaryValue }, 0.0019)).toBeUndefined();
    }
    expect(exaltsOf(undefined, 0.0019)).toBeUndefined();
  });

  it('gives no price when the Exalted Orb itself has none to divide by', () => {
    expect(exaltsOf({ primaryValue: 0.064 }, 0)).toBeUndefined();
  });
});

// prices.mjs runs its fetch on import, so it is read as text, as deployConfig.test.ts and runes.test.ts do.
describe('the price refresh prices orbs and bones through exaltsOf', () => {
  const script = readFileSync('tools/refresh/prices.mjs', 'utf8');

  it('reads every orb and every bone line through the guard, never by dividing it inline', () => {
    expect(script).toMatch(/const value = exaltsOf\(lines\.get\(id\), exalt\);\s+if \(value === undefined\)/);
    expect(script).toMatch(/const v = exaltsOf\(abyssLines\.get\(id\), exalt\);\s+if \(v === undefined\)/);
    expect(script).not.toMatch(/abyss\.lines\.map\(\(l\) => \[l\.id, l\.primaryValue \/ exalt\]\)/);
  });
});

// Forgemarks and Bloodvials sit on poe.ninja's own "Forgemarks & Bloodmarks" feed (type=Forgemarks, checked
// 2026-12-15), under the ids data/reforge/forgemarks.json names. Until that feed was fetched no mark had a price,
// so the live planner never offered one.
describe('the price refresh reads the Forgemarks feed', () => {
  const script = readFileSync('tools/refresh/prices.mjs', 'utf8');
  const reforge = JSON.parse(readFileSync('data/reforge/forgemarks.json', 'utf8'));

  it('fetches type=Forgemarks and searches its lines for the marks', () => {
    expect(script).toMatch(/const markFeed = await getJson\(`\$\{API\}\/exchange\/current\/overview\?league=\$\{encodeURIComponent\(league\)\}&type=Forgemarks`\)/);
    expect(script).toMatch(/const seenLines = new Map\(\[[^\n]*\.\.\.\(markFeed\.lines \?\? \[\]\)\.map\(\(l\) => \[l\.id, l\]\)/);
  });

  it('names every mark by the id poe.ninja lists it under', () => {
    // The ids poe.ninja's Forgemarks feed answered with on 2026-12-15 (Conquerors of Wraeclast).
    const listed = new Set(['sovereign-iron', 'sanguine-iron', 'crimson-iron', 'undying-hide', 'incurable-hide', 'scarlet-hide',
      'eternal-gold', 'auric-gold', 'vermilion-gold', 'raw-bloodstone', 'bloodvial-of-komaki', 'bloodvial-of-sevira',
      'bloodvial-of-eldra', 'bloodvial-of-rithva']);
    const ids = [...reforge.forgemarks, ...reforge.bloodmarks].map((m) => m.ninja);
    expect(ids).toHaveLength(14);
    for (const id of ids) expect(listed.has(id), id).toBe(true);
  });
});
