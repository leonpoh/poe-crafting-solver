import { describe, it, expect } from 'vitest';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { currencyArtPath } from './art.ts';
import { itemsOf, setBoneKind } from './words.ts';

// EVERY MOVE THE PLAN CAN SHOW HAS ITS PICTURE.
//
// A move's pictures come from `itemsOf(label)`, which turns the engine's move label into the names of the
// things it uses, looked up in base_art.json. A name that misses the list shows no picture, silently:
// that is how a Perfect Essence's omen ("Omen of Dextral" with no family) went blank. This builds every
// label the engine's `actionLabel` (src/lib/engineMap.ts) can produce — each orb at each strength, each
// omen, each bone and boss omen, every essence the data holds — and checks each name has a picture.

/** Not a currency: starting over buys a new base, which is drawn as the item itself, not as an icon. */
const NOT_CURRENCY = new Set(['New white base']);

const SIDES = [null, 'Sinistral', 'Dextral'] as const;
const STRENGTHS = [null, 'Greater', 'Perfect'] as const;
const inner = (...parts: (string | null)[]) => { const p = parts.filter((x): x is string => x !== null); return p.length ? ` (${p.join(', ')})` : ''; };

/** Every label `actionLabel` can return, written the way it writes them. */
function allLabels(bone = ''): string[] {
  const out: string[] = ['Chaos', 'Chaos (Sinistral)', 'Chaos (Dextral)', 'Start over with a new base', 'Annul', 'Annul (Sinistral)', 'Annul (Dextral)', 'Annul (Omen of Light)'];
  for (const side of SIDES) for (const strength of STRENGTHS) out.push(`Exalt${inner(side, strength)}`);
  for (const name of ['Transmute', 'Augment', 'Regal']) for (const strength of STRENGTHS) out.push(`${name}${inner(strength)}`);
  // A Cranium comes Preserved only (no Ancient one), and takes no boss omen: a jewel is not Jewellery.
  const grades = bone === 'cranium' ? [null] : [null, 'Ancient'];
  const bosses = bone === 'cranium' ? [null] : [null, 'Omen of the Blackblooded', 'Omen of the Liege', 'Omen of the Sovereign'];
  for (const grade of grades) for (const boss of bosses)
    for (const side of SIDES) for (const echoes of [null, 'Omen of Abyssal Echoes']) for (const mark of [null, 'on the Mark']) out.push(`Desecrate${inner(grade, boss, side, echoes, mark)}`);
  // An Altered Collarbone (jewellery only) takes no boss omen.
  if (bone === 'collarbone') for (const side of SIDES) for (const echoes of [null, 'Omen of Abyssal Echoes']) out.push(`Desecrate${inner('Altered', side, echoes)}`);
  for (const side of SIDES) out.push(`Perfect Essence${inner(side)}`, `Essence of the Abyss${inner(side)}`);
  // Hinekora's Lock goes before an orb as its own currency (engineMap's `actionLabel`), and is billed alone.
  out.push(...out.filter((l) => /^(Exalt|Chaos|Annul|Perfect Essence)/.test(l)).map((l) => `${l} + Hinekora's Lock`), 'Fracturing Orb + Hinekora\'s Lock', "Hinekora's Lock");
  return out;
}

describe('every move has its pictures', () => {
  const data = loadShippedPatch('data/patches/0.5.0');

  for (const bone of ['jawbone', 'rib', 'collarbone', 'cranium']) {
    it(`for every orb, omen and ${bone}`, () => {
      setBoneKind(bone);
      const missing = new Set<string>();
      for (const label of allLabels(bone)) {
        for (const name of itemsOf(label)) {
          // The page swaps a bare "Perfect Essence" for the craft's own one (checked below).
          if (name === 'Perfect Essence' || NOT_CURRENCY.has(name)) continue;
          if (!currencyArtPath(name)) missing.add(`${name}  ← "${label}"`);
        }
      }
      setBoneKind(undefined);
      expect([...missing]).toEqual([]);
    });
  }

  it('for every liquid emotion a jewel can use', () => {
    const missing = new Set<string>();
    for (const b of data.bases.values()) for (const name of [...Object.values(b.emotions ?? {}), ...(b.contempt ? [b.contempt] : [])]) {
      for (const n of itemsOf(name)) if (!currencyArtPath(n)) missing.add(n);
    }
    expect([...missing]).toEqual([]);
  });

  it('for every essence the data holds, regular and perfect', () => {
    const missing = new Set<string>();
    for (const mod of data.mods.values()) {
      if (mod.source !== 'essence' && mod.source !== 'perfect_essence') continue;
      for (const t of mod.tiers) if (t.name && !currencyArtPath(t.name)) missing.add(t.name);
    }
    expect([...missing]).toEqual([]);
  });
});
