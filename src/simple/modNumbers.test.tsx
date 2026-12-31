// A mod with two numbers says both everywhere it is named (2026-12-29): the form read "Adds X to 3 Fire damage to
// Attacks", "Tier 1 or better (25–29)" for a tier that rolls 25–29 to 37–45. The texts themselves stay the keys.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { withPrices, openSimple } from '../test/simplePage.tsx';
import { SHARE_PARAM, encodeCraft, type SharedCraft } from './share.ts';
import { modName, modWords, namesIn } from './words.ts';
import { tierNumbers } from '../lib/modTemplate.ts';
import { makeTextTranslator } from '../lib/gameText.ts';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { mod as guideLine, modText } from '../guides/kit.tsx';
import { pickEntry } from './libraryBrowse.ts';
import { RECIPES, recipeView } from './recipes.ts';
import de from '../../data/i18n/game/de.json';
import dePhrases from '../../data/i18n/phrases/de.json';

const engine = withPrices({});
vi.mock('../lib/engine.ts', async (orig) => ({
  ...(await orig<typeof import('../lib/engine.ts')>()),
  loadEngine: () => Promise.resolve(engine),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

const data = loadShippedPatch('data/patches/0.5.0');
const name = (id: string): string => modName(data.mods.get(id)!);

describe('a mod with two numbers', () => {
  it('is named with both, and a mod whose one number never changes keeps it', () => {
    expect(name('Rings/FireDamage')).toBe('Adds X to Y Fire damage to Attacks');
    expect(name('Rings/ColdDamage')).toBe('Adds X to Y Cold damage to Attacks');
    expect(modName({ text: 'Allies in your Presence deal 1 to # added Attack Lightning Damage', tiers: [{ values: ['1', '5–7'] }] })).toBe('Allies in your Presence deal X to Y added Attack Lightning Damage');
    expect(modName({ text: '5% increased Light Radius\n+# to Accuracy Rating', tiers: [{ values: ['5', '10–20'] }] })).toBe('X% increased Light Radius and +X to Accuracy Rating');
    expect(modName({ text: '+1 to Level of all Spell Skills', tiers: [{ values: ['1'] }] })).toBe('+1 to Level of all Spell Skills');
  });

  it('reads the same inside a sentence as on its own, for every mod in the data', () => {
    const wrong = [...data.mods.values()].filter((m) => m.text && !(/^Adds 1 to #/.test(m.text) && m.tiers.every((t) => t.ranges.length === 1)) && namesIn(`${modWords(m.text)} lands`) !== `${modName(m)} lands`).map((m) => m.id);
    expect(wrong).toEqual([]);
  });

  it('says a tier with both: "a to b" for damage, each with its per cent for two lines', () => {
    expect(tierNumbers('Adds # to 3 Fire damage to Attacks', ['25–29', '37–45'])).toBe('25–29 to 37–45');
    expect(tierNumbers('#% increased Armour\n+# to maximum Life', ['39–42', '42–49'])).toBe('39–42% / 42–49');
    expect(tierNumbers('+# to maximum Life', ['120–139'])).toBe('120–139');
    // Values the text says nothing of: the first one, as before.
    expect(tierNumbers('Upgrades Radius to Medium', ['150', '1'])).toBe('150');
  });

  it('reads right in the guides and on a library card, whose filter key stays', () => {
    expect(guideLine('Rings/FireDamage', 1).lines).toEqual(['Adds (25–29) to (37–45) Fire damage to Attacks']);
    expect(modText('Rings/FireDamage')).toBe('Adds # to # Fire damage to Attacks');
    const r = RECIPES.find((x) => x.mods.some((id) => /^Adds # to 3 /.test(data.mods.get(id)?.text ?? '')))!;
    const m = pickEntry(data, recipeView(data, r)).mods.find((x) => x.text.startsWith('Adds X to Y'))!;
    expect(m.key).toMatch(/^adds x to 3 /);
  });

  it('is said in the player\'s language too', () => {
    const plain = (s: string): string => s.replace(/⁠/g, '');
    const tr = makeTextTranslator(de, dePhrases);
    expect(plain(tr.say('Adds X to Y Fire damage to Attacks'))).toBe('Fügt Angriffen X bis Y Feuerschaden hinzu');
    expect(plain(tr.say('Aims for Adds X to Y Fire damage to Attacks'))).toBe('Ziel: Fügt Angriffen X bis Y Feuerschaden hinzu');
  });

  it('shows both in the form: the name, the tiers, and with the quality on', async () => {
    const craft: SharedCraft = {
      startMode: 'white', baseId: 'Rings', baseName: 'Ruby Ring', level: 82, startText: '', targets: [{ modId: 'Rings/FireDamage', tierDisplay: 1 }],
      runes: [], baseDiv: '1', budgetDiv: '', spare: true, split: 'auto', fracture: false, whittle: false,
    };
    await openSimple({ url: `/simple.html?${SHARE_PARAM}=${encodeCraft(craft)}` });
    const table = document.querySelector<HTMLElement>('.s-targets')!;
    expect(table).toHaveTextContent('Adds X to Y Fire damage to Attacks');
    expect(table).not.toHaveTextContent('to 3 Fire');
    expect(screen.getByRole('option', { name: /^Tier 1 .*\(25–29 to 37–45\)$/ })).toBeInTheDocument();
  }, 60_000);
});
