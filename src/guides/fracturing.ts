// Fracturing Orb and Forgemarks. Rules: the glossary (a fractured mod is locked for good, once per item), the engine
// (`fractureAxisMove`: a Rare with at least four mods; each mod equally likely, an assumption the page discloses) and
// docs/engineering-notes.md "Forgemarks: the Reforging Bench" (which mark goes where, the item level 64 cap, the 35/50
// floors, the mark removes the marked mod and rolls a new one over both sides that is locked; Rares with no crafted,
// desecrated or fractured mod). The marks table is read from data/reforge/forgemarks.json.
import forgemarks from '../../data/reforge/forgemarks.json';
import { demoHtml, fractured, item, mod, orbArt, type Guide } from './kit.tsx';

const RING = 'Prismatic Ring';
const rLife = mod('Rings/IncreasedLife', 3);
const rAcc = mod('Rings/IncreasedAccuracy', 5);
const rFire = mod('Rings/FireResistance', 3);
const rCold = mod('Rings/ColdResistance', 4);
const ringBefore = item({ rarity: 'rare', base: RING, lines: [rLife, rAcc, rFire, rCold] });
const ringAfter = item({ rarity: 'rare', base: RING, lines: [fractured(rLife), rAcc, rFire, rCold] });

const AM = 'Stellar Amulet';
const aLife = mod('Amulets/IncreasedLife', 4);
const aRegen = mod('Amulets/ManaRegeneration', 5);
const aCold = mod('Amulets/ColdResistance', 4);
const aFire = mod('Amulets/FireResistance', 3);
const aStr = mod('Amulets/Strength', 4);
const amBefore = item({ rarity: 'rare', base: AM, lines: [aLife, aRegen, aCold, aFire] });
const amAfter = item({ rarity: 'rare', base: AM, lines: [aLife, aCold, aFire, fractured(aStr)] });

const fracDemo = demoHtml({
  title: 'Watch a Fracturing Orb',
  mode: 'play',
  frames: [
    { use: ['Fracturing Orb'], card: ringAfter, added: [rLife.lines[0]!],
      say: 'It picks one of the item’s mods at random and <b>locks</b> it. This time it locked the Life, the mod we wanted. It could have been the Accuracy.',
      hit: { before: ringBefore, line: rLife.lines[0]!, how: 'lock', pick: 'random' } },
  ],
});

const markDemo = demoHtml({
  title: 'Watch a Forgemark',
  mode: 'play',
  frames: [
    { use: ['Vermilion Gold'], card: amAfter, added: [aStr.lines[0]!],
      say: 'At the Reforging Bench you mark a mod you don’t want, here the Mana Regeneration. The mark removes it, a new random mod rolls (it can land on either side), and the new mod is <b>locked</b>.',
      hit: { before: amBefore, line: aRegen.lines[0]!, how: 'strike', pick: 'direct' } },
  ],
});

const CAT: Record<string, string> = { Body_Armours: 'body armour', OneHand_Maces: 'one-hand maces', TwoHand_Maces: 'two-hand maces', OneHand_Swords: 'one-hand swords', TwoHand_Swords: 'two-hand swords' };
const catName = (c: string): string => CAT[c] ?? c.toLowerCase().replace(/_/g, ' ');
const groups = [...new Set(forgemarks.forgemarks.map((f) => f.group))];
const markRows = groups.map((g) => {
  const ms = forgemarks.forgemarks.filter((f) => f.group === g);
  const by = (s: string): string => ms.find((f) => f.strength === s)?.name ?? '–';
  const icon = ms[0]!;
  return `<tr><td><img src="${orbArt(icon.name)}" alt="" width="32" height="32" loading="lazy" /> ${by('base')}</td><td>${by('greater')}</td><td>${by('perfect')}</td><td>${ms[0]!.categories.map(catName).join(', ')}</td></tr>`;
}).join('\n            ');
const cap = forgemarks.forgemarks.find((f) => f.strength === 'base' && 'maxItemLevel' in f && f.maxItemLevel !== null);
const floor = (s: string): number => forgemarks.forgemarks.find((f) => f.strength === s)!.minModLevel;

export const fracturing: Guide = {
  slug: 'fracturing',
  title: 'PoE2 Fracturing Orb and Forgemarks explained: lock a mod – PoE Crafting Solver',
  description: 'How to lock a mod in Path of Exile 2, shown on a real item: the Fracturing Orb’s odds, when to fracture first, and the Reforging Bench’s Forgemarks (Iron, Hide, Gold and Bloodstone) with their item level and modifier level rules.',
  h1: 'Fracturing and Forgemarks: lock a mod for good',
  lede: 'A <b>fractured</b> mod can never be removed or changed. Lock the one mod that is hard to get, and you can Chaos, Annul and reroll the rest of the item as much as you like without losing it.',
  minutes: 5,
  icon: 'Fracturing Orb',
  blurb: 'Lock one mod forever: Fracturing Orb odds, fracture-first crafts, and the Reforging Bench’s marks.',
  body: () => `
      ${fracDemo}
      <section>
        <h2>The Fracturing Orb in 30 seconds</h2>
        <ul>
          <li>Use it on a <b>Rare</b> item with at least <b>four</b> mods.</li>
          <li>It locks <b>one</b> of them at random. This site draws a fractured mod <span class="g-frac">gold</span>.</li>
          <li>An item can be fractured once.</li>
          <li>Orbs of Annulment and Chaos Orbs never remove a fractured mod.</li>
        </ul>
        <p class="fine">The game doesn’t publish the odds of which mod gets locked. This site assumes each mod is equally likely: with four mods, one in four.</p>
      </section>
      <section>
        <h2>Fracture first</h2>
        <p>Fewer mods means better odds. A common craft rolls the mod you want plus three others (four is the minimum), fractures, and hopes the lock lands on the right one. If it does, you clear the other three and build the rest of the item around your locked mod. If it doesn’t, the item is usually done for: a locked mod you don’t want can’t be removed.</p>
        <p>That is why it pays on expensive mods only. The <a href="/">planner</a> weighs a fracture-first route against every other route and only offers it when it is cheaper on average.</p>
      </section>
      ${markDemo}
      <section>
        <h2>Forgemarks at the Reforging Bench</h2>
        <p>Forgemarks came with 1.0. Each kind goes on certain items:</p>
        <table class="g-table">
          <thead><tr><th>Basic</th><th>Greater</th><th>Perfect</th><th>Items</th></tr></thead>
          <tbody>
            ${markRows}
          </tbody>
        </table>
        <ul>
          <li>Basic marks work on items of item level ${cap?.maxItemLevel ?? 64} or lower.</li>
          <li>A Greater mark’s new mod has modifier level ${floor('greater')} or more, a Perfect mark’s ${floor('perfect')} or more. A mod whose best tier is lower comes at its best tier.</li>
          <li>Marks only go on a Rare item with no crafted, desecrated or fractured mod.</li>
        </ul>
        <p class="fine">Nobody publishes the odds of what a mark rolls. This site treats the new mod like an Exalted Orb’s roll over both sides, at the mark’s minimum level.</p>
      </section>`,
};
