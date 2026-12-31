import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './apply_bloodforged.mjs';
import { cleanText } from './variants.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const shipped = JSON.parse(readFileSync(join(ROOT, 'data/patches/0.5.0/mods.json'), 'utf8')).mods;
const reforgeWords = JSON.parse(readFileSync(join(ROOT, 'data/reforge/words.json'), 'utf8')).words;

// RePoE's 1.0 export words the Bloodforged belt suffix ConquerorsBeltMagebloodLegacy1 (and the unique Mageblood's
// lines) "Legacy of Legacy of &lt;Utility Flask&gt;": HTML escapes, and its phrase twice. Shipped as it stood until
// 2026-12-19, so the mod browser and a wanted mod's line printed the escapes as they are.
const legacy = {
  domain: 'conquerors', generation_type: 'suffix', type: 'UniqueMagesLegacy01', groups: ['MagesLegacy'], name: 'of Blood',
  required_level: 65, stats: [{ id: 'local_unique_mages_legacy_1', min: 1, max: 14 }],
  text: 'Legacy of Legacy of &lt;Utility Flask&gt;', implicit_tags: ['conquerors_vampire_mod'],
  spawn_weights: [{ tag: 'belt', weight: 1 }, { tag: 'default', weight: 0 }],
};
const belts = [{ id: 'Belts', category: 'Belts', bases: ['Plate Belt'] }];
const bloodmarks = [{ faction: 'sevira', tag: 'conquerors_vampire_mod', categories: ['Belts'] }];
const baseItems = { b: { name: 'Plate Belt', tags: ['belt', 'default'] } };

describe('Bloodforged mod words', () => {
  it('reads HTML escapes in RePoE text as the characters they stand for', () => {
    expect(cleanText('&lt;Keystone Passive Skill&gt;')).toBe('<Keystone Passive Skill>');
    expect(cleanText('Rare &lt;random item class&gt; &amp; more')).toBe('Rare <random item class> & more');
    // `&amp;lt;` is an ampersand followed by "lt;", not a "<".
    expect(cleanText('a &amp;lt; b')).toBe('a &lt; b');
  });

  it('words the Mageblood legacy suffix as the game does, never as RePoE garbles it', () => {
    const { mods } = build({ ConquerorsBeltMagebloodLegacy1: legacy }, baseItems, belts, bloodmarks);
    expect(mods).toHaveLength(1);
    expect(mods[0].id).toBe('Belts/Blood_BeltMagebloodLegacy1');
    expect(mods[0].text).toBe(reforgeWords.local_unique_mages_legacy_1);
    expect(mods[0].text).toMatch(/^Legacy of Amethyst, .* or Topaz$/);
    // No digit: the page would take it for the roll's placeholder (modTemplate.ts) and print the roll there.
    expect(mods[0].text).not.toMatch(/\d/);
  });

  it('fits a two-hand sword by the names only two-hand swords have: "Energy Blade" is a one-hand sword too', () => {
    const disks = { ...legacy, groups: ['SandDisks'], type: 'VampiricSandDisks', stats: [{ id: 'x', min: 1, max: 1 }], text: 'Your Sand Disks are Vampiric', implicit_tags: ['conquerors_karui_mod'],
      spawn_weights: [{ tag: 'one_hand_weapon', weight: 0 }, { tag: 'sword', weight: 1 }, { tag: 'default', weight: 0 }] };
    const names = [['Claymore', 'two_hand_weapon'], ['Energy Blade', 'two_hand_weapon'], ['Energy Blade', 'one_hand_weapon'], ['Kopis', 'one_hand_weapon']];
    const items = Object.fromEntries(names.map(([name, tag], i) => [i, { name, tags: ['sword', tag, 'default'] }]));
    const swords = [{ id: 'OneHand_Swords', category: 'OneHand_Swords', bases: ['Energy Blade', 'Kopis'] }, { id: 'TwoHand_Swords', category: 'TwoHand_Swords', bases: ['Claymore', 'Energy Blade'] }];
    const { pools } = build({ ConquerorsSwordVampiricSandDisks1: disks }, items, swords, [{ faction: 'komaki', tag: 'conquerors_karui_mod', categories: ['OneHand_Swords', 'TwoHand_Swords'] }]);
    expect([...pools.keys()]).toEqual(['TwoHand_Swords']);
  });

  it('ships no mod text with an HTML escape or a phrase said twice', () => {
    const bad = shipped.filter((m) => /&(?:lt|gt|amp|quot|#\d+);/.test(m.text ?? '') || /\b(\w+ of) \1\b/.test(m.text ?? ''));
    expect(bad.map((m) => `${m.id}: ${m.text}`)).toEqual([]);
    expect(shipped.find((m) => m.id === 'Belts/Blood_BeltMagebloodLegacy1')?.text).toBe(reforgeWords.local_unique_mages_legacy_1);
  });
});
