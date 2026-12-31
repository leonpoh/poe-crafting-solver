// Omens. Each effect is the step cards' own wording (src/simple/words.ts: the omen notes and `effectOf`), and the
// Whittling rule is the glossary's (removes the mod with the lowest item level requirement).
import { demoHtml, item, mod, modLevel, orbArt, type Guide } from './kit.tsx';

const AM = 'Stellar Amulet';
const life = mod('Amulets/IncreasedLife', 4);
const cold = mod('Amulets/ColdResistance', 4);
const fire = mod('Amulets/FireResistance', 3);
const pct = mod('Amulets/MaximumLifeIncreasePercent', 2);
const regen = mod('Amulets/ManaRegeneration', 5);
const light = mod('Amulets/LightningResistance', 3);

const a1 = item({ rarity: 'rare', base: AM, lines: [life, cold, fire] });
const a2 = item({ rarity: 'rare', base: AM, lines: [life, pct, cold, fire] });
const b1 = item({ rarity: 'rare', base: AM, lines: [life, pct, regen, cold, fire] });
const b2 = item({ rarity: 'rare', base: AM, lines: [life, pct, cold, fire, light] });

const exaltDemo = demoHtml({
  title: 'An omen steers the next orb',
  mode: 'play',
  frames: [
    { say: 'You want one more prefix. A plain Exalted Orb could add a prefix or a suffix.', card: a1 },
    { use: ['Exalted Orb', 'Omen of Sinistral Exaltation'], say: 'With an <b>Omen of Sinistral Exaltation</b> the Exalted Orb adds a <b>prefix</b>, never a suffix.',
      card: a2, added: [pct.lines[0]!], from: a1 },
  ],
});

const whittleDemo = demoHtml({
  title: 'Whittling picks the mod to remove',
  mode: 'play',
  frames: [
    { use: ['Chaos Orb', 'Omen of Whittling'], card: b2, added: [light.lines[0]!],
      say: `A plain Chaos Orb removes a random mod. With an <b>Omen of Whittling</b> it removes the mod with the <b>lowest item level requirement</b>: here the Mana Regeneration (level ${modLevel('Amulets/ManaRegeneration', 5)}; the others are ${modLevel('Amulets/IncreasedLife', 4)} or more). The mod it adds is still random.`,
      hit: { before: b1, line: regen.lines[0]!, how: 'strike', pick: 'direct' } },
  ],
});

const OMENS: readonly (readonly [string, string, string])[] = [
  ['Omen of Sinistral Exaltation', 'Exalted Orb', 'Adds a prefix only.'],
  ['Omen of Dextral Exaltation', 'Exalted Orb', 'Adds a suffix only.'],
  ['Omen of Greater Exaltation', 'Exalted Orb', 'Adds two random mods.'],
  ['Omen of Catalysing Exaltation', 'Exalted Orb', 'Uses up the item’s catalyst quality to make mods of that type likelier.'],
  ['Omen of Sinistral Annulment', 'Orb of Annulment', 'Removes a prefix only.'],
  ['Omen of Dextral Annulment', 'Orb of Annulment', 'Removes a suffix only.'],
  ['Omen of Light', 'Orb of Annulment', 'Removes the desecrated mod.'],
  ['Omen of Sinistral Erasure', 'Chaos Orb', 'Removes a prefix; the new mod can land on either side.'],
  ['Omen of Dextral Erasure', 'Chaos Orb', 'Removes a suffix; the new mod can land on either side.'],
  ['Omen of Whittling', 'Chaos Orb', 'Removes the mod with the lowest item level requirement.'],
  ['Omen of Sinistral Crystallisation', 'Perfect Essence', 'The mod it removes is a prefix.'],
  ['Omen of Dextral Crystallisation', 'Perfect Essence', 'The mod it removes is a suffix.'],
  ['Omen of Sinistral Necromancy', 'Bone (Desecration)', 'The new mod is a prefix.'],
  ['Omen of Dextral Necromancy', 'Bone (Desecration)', 'The new mod is a suffix.'],
  ['Omen of Abyssal Echoes', 'Well of Souls', 'Rerolls the offer of three once.'],
];
const rows = OMENS.map(([n, with_, does]) => `<tr><td><img src="${orbArt(n)}" alt="" width="32" height="32" loading="lazy" /> ${n}</td><td>${with_}</td><td>${does}</td></tr>`).join('\n            ');

export const omens: Guide = {
  slug: 'omens',
  title: 'PoE2 omens explained: control what your orbs do – PoE Crafting Solver',
  description: 'How omens work in Path of Exile 2 crafting, shown on a real item: Sinistral and Dextral Exaltation, Annulment and Erasure, Greater Exaltation, Whittling, Light, Crystallisation and Necromancy, and when an omen is worth its price.',
  h1: 'Omens: control what your next orb does',
  lede: 'An omen changes what your next use of a currency does, then it is used up. Omens turn a coin flip into a sure thing: “add a mod” becomes “add a <b>prefix</b>”, “remove a mod” becomes “remove the <b>weakest</b> mod”.',
  minutes: 4,
  icon: 'Omen of Sinistral Exaltation',
  blurb: 'Choose prefix or suffix, remove the weakest mod, double an Exalt. Every crafting omen in one table.',
  body: () => `
      ${exaltDemo}
      <section>
        <h2>Sinistral and Dextral</h2>
        <p>Most omens come in pairs. <b>Sinistral</b> means prefixes, <b>Dextral</b> means suffixes. Use them when one side of your item already holds the mods you want and you must not touch it, or when the mod you are after is on one side.</p>
      </section>
      ${whittleDemo}
      <section>
        <h2>Every crafting omen</h2>
        <table class="g-table">
          <thead><tr><th>Omen</th><th>Changes your next</th><th>What it does then</th></tr></thead>
          <tbody>
            ${rows}
          </tbody>
        </table>
      </section>
      <section>
        <h2>Is an omen worth it?</h2>
        <p>An omen costs more than the orb it steers, and sometimes much more. It pays when the mistake it prevents would cost you more: removing a mod you spent a lot to land, or filling the last open slot on the wrong side.</p>
        <p>The <a href="/">planner</a> only puts an omen in a plan where it pays for itself on average at today’s prices.</p>
      </section>`,
};
