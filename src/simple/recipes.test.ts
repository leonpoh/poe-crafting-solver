import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { limitsOf } from '../../packages/engine/src/item.ts';
import { withRunes } from '../../packages/engine/src/runes.ts';
import file from '../../data/simple/recipes.json';
import {
  GRADES, RECIPES, costOf, costWords, filterRecipes, gradeStatus, gradeTargets, readRecipes, recipeCraft,
  recipeProblems, recipeView, shareLink, sortRecipes, NO_FILTERS, type Recipe, type RecipeView,
} from './recipes.ts';

// The browser reads the shipped data, so the recipes are checked against it (CLAUDE.md: loadShippedPatch).
const data = loadShippedPatch('data/patches/0.5.0');

const recipe = (over: Partial<Recipe>): Recipe => ({
  id: 'x', title: 'Test craft', base: 'Lapis Amulet', level: 82, slot: 'Jewellery', mods: [], runes: [], grades: {}, ...over,
});

describe('LIB-1: every seeded recipe is a craft the game data allows', () => {
  for (const r of RECIPES) {
    it(`${r.title} fits ${r.base} at item level ${r.level}`, () => {
      expect(recipeProblems(data, r)).toEqual([]);
    });
  }

  it('the 7-mod Quarterstaff fits only because its rune raises the suffix count (limitsOf)', () => {
    const staff = RECIPES.find((r) => r.mods.length === 7)!;
    expect(staff.base).toMatch(/Quarterstaff/);
    const base = data.bases.get(recipeCraft(data, staff, 't1').baseId)!;
    expect(limitsOf(withRunes(base, staff.runes)).suffixes).toBe(4);
    expect(recipeProblems(data, { ...staff, runes: [] }).join(' ')).toMatch(/suffix/i);
  });

  it('names an unknown base', () => {
    expect(recipeProblems(data, recipe({ base: 'Imaginary Amulet' })).join(' ')).toMatch(/base/i);
  });
  it('names a mod the base cannot carry', () => {
    expect(recipeProblems(data, recipe({ mods: ['Wands/WandMoreSpellDamage'] })).join(' ')).toMatch(/Wands\/WandMoreSpellDamage/);
  });
  it('names a prefix overflow', () => {
    const four = ['Amulets/IncreasedLife', 'Amulets/SpellDamage', 'Amulets/EnergyShield', 'Amulets/BaseSpirit'];
    expect(recipeProblems(data, recipe({ mods: four })).join(' ')).toMatch(/prefix/i);
  });
  it('names two mods of one family', () => {
    const clash = ['Amulets/GlobalIncreaseMeleeSkillGemLevel', 'Amulets/GlobalIncreaseSpellSkillGemLevel'];
    expect(recipeProblems(data, recipe({ mods: clash })).join(' ')).toMatch(/family/i);
  });
  it('names a mod the item level gates out entirely', () => {
    expect(recipeProblems(data, recipe({ level: 1, mods: ['Amulets/BaseSpirit'] })).join(' ')).toMatch(/item level/i);
  });
  it('names a rune the base cannot take', () => {
    expect(recipeProblems(data, recipe({ runes: ['uhtreds-sidereus'] })).join(' ')).toMatch(/rune/i);
  });
  it('names a slot outside the list', () => {
    expect(recipeProblems(data, recipe({ slot: 'Hat' })).join(' ')).toMatch(/slot/i);
  });
});

describe('the recipes file is read strictly', () => {
  it('reads the shipped file', () => {
    expect(readRecipes(file).recipes.length).toBeGreaterThanOrEqual(12);
    expect(GRADES.map((g) => g.label)).toEqual(['All tier 1', 'Tier 1 to 2', 'Tier 1 to 4']);
  });
  it('refuses a recipe missing its mods, a duplicate id, and a grade record with a bad bound', () => {
    const one = file.recipes[0]!;
    expect(() => readRecipes({ ...file, recipes: [{ ...one, mods: undefined }] })).toThrow(/mods/);
    expect(() => readRecipes({ ...file, recipes: [one, one] })).toThrow(/twice/);
    expect(() => readRecipes({ ...file, recipes: [{ ...one, grades: { t1: { cost: 5, bound: 'maybe' } } }] })).toThrow(/bound/);
    expect(() => readRecipes({ ...file, recipes: [{ ...one, grades: { t9: {} } }] })).toThrow(/grade/);
  });
  it('reads a Profit crafts ladder count, and refuses a bad one', () => {
    const one = file.recipes[0]!;
    const worn = { by: 312, of: 1000, read: '2026-12-06' };
    expect(readRecipes({ ...file, recipes: [{ ...one, worn }] }).recipes[0]!.worn).toEqual(worn);
    expect(readRecipes({ ...file, recipes: [one] }).recipes[0]!.worn).toBeUndefined();
    expect(() => readRecipes({ ...file, recipes: [{ ...one, worn: { ...worn, by: 1001 } }] })).toThrow(/worn/);
    expect(() => readRecipes({ ...file, recipes: [{ ...one, worn: { ...worn, by: 2.5 } }] })).toThrow(/worn/);
    expect(() => readRecipes({ ...file, recipes: [{ ...one, worn: { ...worn, read: 'yesterday' } }] })).toThrow(/worn/);
  });
});

describe('LIB-2: a grade asks every mod at its floor or better, capped where it must be', () => {
  it('asks the floor itself when the mod has the tiers and the level allows them', () => {
    const r = recipe({ base: 'Striking Quarterstaff', level: 81, runes: ['serles-triumph'], mods: ['Quarterstaves/GlobalIncreaseMeleeSkillGemLevelWeapon'] });
    for (const [grade, tier] of [['t1', 1], ['t12', 2], ['t14', 4]] as const) {
      const g = gradeTargets(data, r, grade);
      expect(g.targets).toEqual([{ modId: 'Quarterstaves/GlobalIncreaseMeleeSkillGemLevelWeapon', tierDisplay: tier }]);
      expect(g.capped).toEqual([]);
    }
  });
  it('a mod whose best tier the item level gates is asked at the best tier that level reaches, and said so', () => {
    // % increased Physical Damage's tier 1 needs item level 82; at 81 the best it reaches is tier 2.
    const r = recipe({ base: 'Striking Quarterstaff', level: 81, mods: ['Quarterstaves/LocalPhysicalDamagePercent'] });
    const t1 = gradeTargets(data, r, 't1');
    expect(t1.targets[0]!.tierDisplay).toBe(2);
    expect(t1.capped).toEqual([{ modId: 'Quarterstaves/LocalPhysicalDamagePercent', why: 'level', tierDisplay: 2 }]);
    expect(gradeTargets(data, r, 't12').capped).toEqual([]);
    expect(gradeTargets(data, { ...r, level: 82 }, 't1').targets[0]!.tierDisplay).toBe(1);
  });
  it('a mod with fewer tiers than the floor is asked at any tier, and said so', () => {
    const r = recipe({ base: 'Ruby', slot: 'Jewel', mods: ['Jewels/JewelFireDamage'] });
    const g = gradeTargets(data, r, 't14');
    expect(g.targets).toEqual([{ modId: 'Jewels/JewelFireDamage', tierDisplay: 1 }]);
    expect(g.capped).toEqual([{ modId: 'Jewels/JewelFireDamage', why: 'tiers', tierDisplay: 1 }]);
  });
  it('every seeded grade reads: one target per mod, each a tier the mod has and the level reaches', () => {
    for (const r of RECIPES) {
      for (const g of GRADES) {
        const { targets } = gradeTargets(data, r, g.id);
        expect(targets.map((t) => t.modId)).toEqual(r.mods);
        for (const t of targets) {
          const tiers = data.mods.get(t.modId)!.tiers;
          expect(t.tierDisplay).toBeGreaterThanOrEqual(1);
          expect(t.tierDisplay).toBeLessThanOrEqual(tiers.length);
          expect(tiers[tiers.length - t.tierDisplay]!.ilvl).toBeLessThanOrEqual(r.level);
        }
      }
    }
  });
});

describe('LIB-3: one list for the library and "Try an example"', () => {
  it('holds the four example crafts and a 7-mod Quarterstaff', () => {
    expect(RECIPES.filter((r) => r.example).map((r) => r.title)).toEqual(['Caster wand', 'Speed boots', 'Resistance ring', 'Life amulet']);
    expect(RECIPES.some((r) => r.mods.length === 7 && /Quarterstaff/.test(r.base))).toBe(true);
  });
  it('an example opens as its craft: base by name, item level, the grade’s tiers, runes', () => {
    const wand = RECIPES.find((r) => r.id === 'caster-wand')!;
    expect(recipeCraft(data, wand, wand.example!)).toEqual({
      baseId: 'Wands', baseName: 'Acrid Wand', level: 82, runes: [],
      targets: [{ modId: 'Wands/WandMoreSpellDamage', tierDisplay: 4 }, { modId: 'Wands/IncreasedCastSpeed', tierDisplay: 4 }],
    });
  });
});

describe('costs: LIB-6 and LIB-9', () => {
  it('a grade with no recorded cost has none', () => {
    expect(costOf({})).toBeNull();
    expect(costOf({ cost: 100, bound: 'exact' })).toBeNull(); // no rate, no date: not shown
  });
  it('an exact cost reads "about", in divine at the rate it was worked out at', () => {
    const c = costOf({ cost: 2000, bound: 'exact', divine: 200, pricesOf: '2026-11-20' })!;
    expect(c.div).toBe(10);
    expect(costWords(c)).toBe('about 10 div');
  });
  it('a bound never reads as exact (formatBoundedCost), and says which way in words', () => {
    const up = costWords(costOf({ cost: 2000, bound: 'upper', divine: 200, pricesOf: '2026-11-20' })!);
    const low = costWords(costOf({ cost: 2000, bound: 'lower', divine: 200, pricesOf: '2026-11-20' })!);
    expect(up).toBe('at most 10 div');
    expect(low).toBe('at least 10 div');
  });
  it('a share opens as a share link (?c=…&p=…); a malformed one does not', () => {
    const rec = { share: 'AbCdEfGhIjKlMnOpQrStUv', craft: 'eyJ2IjoxfQ' };
    expect(shareLink(rec, { origin: 'https://x.test', pathname: '/simple.html' })).toBe('https://x.test/simple.html?c=eyJ2IjoxfQ&p=AbCdEfGhIjKlMnOpQrStUv');
    expect(shareLink({ ...rec, share: 'short' }, { origin: 'https://x.test', pathname: '/' })).toBeNull();
    expect(shareLink({ ...rec, craft: 'a b' }, { origin: 'https://x.test', pathname: '/' })).toBeNull();
  });
});

describe('filters and sort: LIB-10, LIB-11', () => {
  const priced = (r: Recipe, costs: Record<string, number>): Recipe => ({
    ...r, grades: Object.fromEntries(Object.entries(costs).map(([g, div]) => [g, { cost: div * 100, bound: 'exact' as const, divine: 100, pricesOf: '2026-11-20' }])),
  });
  const base = RECIPES.map((r) => recipeView(data, r));
  // With no saved plans, so the costs are only the ones set here (the shipped file fills more as plans are saved).
  const byId = (id: string): Recipe => ({ ...RECIPES.find((r) => r.id === id)!, grades: {} });
  const views: RecipeView[] = [
    recipeView(data, priced(byId('speed-boots'), { t1: 200, t12: 40, t14: 6 })),
    recipeView(data, priced(byId('caster-wand'), { t12: 95, t14: 14 })),
    recipeView(data, priced(byId('life-amulet'), { t1: 900 })),
    recipeView(data, byId('resistance-ring')),
  ];
  const ids = (vs: readonly RecipeView[]): string[] => vs.map((v) => v.recipe.id);

  it('no filters keeps everything', () => {
    expect(filterRecipes(base, NO_FILTERS)).toHaveLength(base.length);
  });
  it('text matches the title, the base name and the mod text, every word', () => {
    // Every recipe on Bladed Shoes, and only those.
    expect(ids(filterRecipes(base, { ...NO_FILTERS, text: 'bladed' }))).toEqual(RECIPES.filter((r) => r.base === 'Bladed Shoes').map((r) => r.id));
    expect(ids(filterRecipes(base, { ...NO_FILTERS, text: 'bladed' }))).toContain('speed-boots');
    expect(ids(filterRecipes(base, { ...NO_FILTERS, text: 'cast speed' }))).toContain('caster-wand');
    expect(ids(filterRecipes(base, { ...NO_FILTERS, text: 'movement life fire' }))).toEqual(['speed-boots', 'armour-boots']);
    expect(filterRecipes(base, { ...NO_FILTERS, text: 'zzzz' })).toEqual([]);
  });
  it('slot, text and budget combine (AND)', () => {
    const f = { ...NO_FILTERS, slot: 'Jewellery', text: 'amulet', budget: '1000' };
    expect(ids(filterRecipes(views, f))).toEqual(['life-amulet']);
    expect(ids(filterRecipes(views, { ...f, budget: '500', grade: 't1' }))).toEqual([]);
  });
  it('a budget keeps a recipe with a grade in budget, or a grade whose cost is unknown', () => {
    const f = { ...NO_FILTERS, budget: '50' };
    // The amulet's tier 1 is over, but its other grades are not worked out yet: it stays, marked.
    expect(ids(filterRecipes(views, f))).toEqual(['speed-boots', 'caster-wand', 'life-amulet', 'resistance-ring']);
    expect(ids(filterRecipes(views.slice(0, 1), { ...f, budget: '5' }))).toEqual([]);
    expect(gradeStatus(views[0]!, 't1', 50)).toBe('over');
    expect(gradeStatus(views[0]!, 't12', 50)).toBe('within');
    expect(gradeStatus(views[3]!, 't1', 50)).toBe('unknown');
    expect(gradeStatus(views[3]!, 't1', undefined)).toBe('unknown');
  });
  it('a grade filter judges the budget on that grade alone', () => {
    // Under a 100 div budget, at tier 1 only: the boots' 200 is over, the wand's tier 1 is unknown.
    expect(ids(filterRecipes(views, { ...NO_FILTERS, grade: 't1', budget: '100' }))).toEqual(['caster-wand', 'resistance-ring']);
  });
  it('a budget that is not a number filters nothing (parsePrice), and "0,5" reads as a half', () => {
    expect(filterRecipes(views, { ...NO_FILTERS, budget: 'lots' })).toHaveLength(4);
    expect(ids(filterRecipes(views, { ...NO_FILTERS, budget: '0,5', grade: 't14' }))).toEqual(['life-amulet', 'resistance-ring']);
    expect(ids(filterRecipes(views, { ...NO_FILTERS, budget: '6,5', grade: 't14' }))).toEqual(['speed-boots', 'life-amulet', 'resistance-ring']);
  });
  it('cheapest first and dearest first both put the recipes with no cost last', () => {
    expect(ids(sortRecipes(views, { ...NO_FILTERS, sort: 'cheap' }))).toEqual(['speed-boots', 'caster-wand', 'life-amulet', 'resistance-ring']);
    expect(ids(sortRecipes(views, { ...NO_FILTERS, sort: 'dear' }))).toEqual(['life-amulet', 'caster-wand', 'speed-boots', 'resistance-ring']);
    expect(ids(sortRecipes(views, { ...NO_FILTERS, sort: 'dear', grade: 't14' }))).toEqual(['caster-wand', 'speed-boots', 'life-amulet', 'resistance-ring']);
  });
  it('A to Z sorts by title', () => {
    expect(ids(sortRecipes(views, { ...NO_FILTERS, sort: 'az' }))).toEqual(['caster-wand', 'life-amulet', 'resistance-ring', 'speed-boots']);
  });
});
