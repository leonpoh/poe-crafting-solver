// Crafting basics: what each common orb does, shown on one amulet. Every rule here is the glossary's
// (public/glossary/, docs/copy-audit.md row 177) or the engine's (copy-audit row "Crafting guides").
import { demoHtml, item, mod, type Guide } from './kit.tsx';

const AM = 'Stellar Amulet';
const life = mod('Amulets/IncreasedLife', 4, [87]);
const cold = mod('Amulets/ColdResistance', 4, [28]);
const fire = mod('Amulets/FireResistance', 3, [33]);
const rarity = mod('Amulets/ItemFoundRarityIncreasePrefix', 1, [17]);
const str = mod('Amulets/Strength', 2, [29]);
const lifeB = mod('Amulets/IncreasedLife', 4, [96]);
const fireB = mod('Amulets/FireResistance', 3, [35]);
const strB = mod('Amulets/Strength', 2, [30]);
const w = (l: { lines: readonly string[] }): string => l.lines[0]!;

const white = item({ rarity: 'normal', base: AM, lines: [] });
const magic1 = item({ rarity: 'magic', base: AM, lines: [life] });
const magic2 = item({ rarity: 'magic', base: AM, lines: [life, cold] });
const rare3 = item({ rarity: 'rare', base: AM, lines: [life, cold, fire] });
const rare4 = item({ rarity: 'rare', base: AM, lines: [life, rarity, cold, fire] });
const chaosed = item({ rarity: 'rare', base: AM, lines: [life, rarity, fire, str] });
const annulled = item({ rarity: 'rare', base: AM, lines: [life, fire, str] });
const divined = item({ rarity: 'rare', base: AM, lines: [lifeB, fireB, strB] });

const demo = demoHtml({
  title: 'Watch one amulet go from white to rare',
  mode: 'play',
  frames: [
    { say: 'A white (Normal) amulet. It only has the line every Stellar Amulet has, its <b>implicit</b>.', card: white },
    { use: ['Orb of Transmutation'], say: 'Makes it <b>Magic</b> and adds one random mod.', card: magic1, added: [w(life)] },
    { use: ['Orb of Augmentation'], say: 'Adds one more random mod. A Magic item holds 1 prefix and 1 suffix, so it is now full.', card: magic2, added: [w(cold)] },
    { use: ['Regal Orb'], say: 'Makes it <b>Rare</b> (3 prefixes and 3 suffixes of room) and adds a random mod.', card: rare3, added: [w(fire)] },
    { use: ['Exalted Orb'], say: 'Adds one random mod to a Rare item with room left.', card: rare4, added: [w(rarity)] },
    { use: ['Chaos Orb'], say: 'Removes one random mod and adds one random mod. Here it took the Cold Resistance.', card: chaosed, added: [w(str)],
      hit: { before: rare4, line: w(cold), how: 'strike', pick: 'random' } },
    { use: ['Orb of Annulment'], say: 'Removes one random mod and adds nothing. Here it took the Rarity.', card: annulled,
      hit: { before: chaosed, line: w(rarity), how: 'strike', pick: 'random' } },
    { use: ['Divine Orb'], say: 'Rerolls the numbers inside each tier. The mods stay the same.', card: divined, added: [w(lifeB), w(fireB), w(strB)] },
  ],
});

export const basics: Guide = {
  slug: 'crafting-basics',
  title: 'PoE2 crafting basics: what every orb does – PoE Crafting Solver',
  description: 'Path of Exile 2 crafting for beginners, shown on a real item: Transmutation, Augmentation, Regal, Alchemy, Exalted, Chaos, Annulment and Divine Orbs, prefixes and suffixes, tiers, item level and weights.',
  h1: 'Crafting basics: what every orb does',
  lede: 'Crafting in Path of Exile 2 is adding and removing <b>modifiers</b> (mods) on an item with currency orbs. Each orb does one simple thing. The skill is in choosing which orb to use next.',
  minutes: 5,
  icon: 'Exalted Orb',
  blurb: 'White, Magic and Rare items, prefixes and suffixes, tiers, and what each common orb does.',
  body: () => `
      ${demo}
      <section>
        <h2>The item box, line by line</h2>
        <p>Every item box on this site is drawn the way the game shows an item. Under the picture:</p>
        <ul>
          <li><b>Implicit</b>: the line the base always has (here, all Attributes). Orbs never touch it.</li>
          <li><b>Prefixes</b> (blue, tagged <b>P</b>) and <b>suffixes</b> (purple, tagged <b>S</b>). A Magic item holds 1 of each, a Rare item 3 of each. A few bases change both: a Dusk Amulet holds 2 prefixes and no suffix while Magic, 4 and 2 when Rare.</li>
          <li><b>Tier</b>: the number after P or S. Tier 1 is the best roll of that mod. <b>P4</b> is a prefix at tier 4.</li>
          <li>Faint “any prefix” and “any suffix” rows are free room.</li>
        </ul>
      </section>
      <section>
        <h2>The orbs</h2>
        <table class="g-table">
          <thead><tr><th>Orb</th><th>Use it on</th><th>What it does</th></tr></thead>
          <tbody>
            <tr><td>Orb of Transmutation</td><td>White</td><td>Makes it Magic with one random mod.</td></tr>
            <tr><td>Orb of Augmentation</td><td>Magic with room</td><td>Adds one random mod.</td></tr>
            <tr><td>Regal Orb</td><td>Magic</td><td>Makes it Rare and adds one random mod.</td></tr>
            <tr><td>Orb of Alchemy</td><td>White or Magic</td><td>Makes it Rare with four random mods, replacing any it had.</td></tr>
            <tr><td>Exalted Orb</td><td>Rare with room</td><td>Adds one random mod.</td></tr>
            <tr><td>Chaos Orb</td><td>Rare</td><td>Removes one random mod, then adds one random mod.</td></tr>
            <tr><td>Orb of Annulment</td><td>Magic or Rare</td><td>Removes one random mod. A fractured mod is never removed.</td></tr>
            <tr><td>Divine Orb</td><td>Any with mods</td><td>Rerolls the numbers inside each mod’s tier. The mods stay.</td></tr>
          </tbody>
        </table>
        <p>When a craft goes wrong, the plans on this site remove mods one at a time (Annulment, Chaos) or start again on a new base.</p>
      </section>
      <section>
        <h2>Greater and Perfect orbs</h2>
        <p>Some orbs come in stronger versions. They do the same thing, but only roll mods of a higher <b>minimum modifier level</b>, which cuts out the weakest tiers. A mod whose best tier is lower than that can still roll, at its best tier.</p>
        <table class="g-table">
          <thead><tr><th>Orb</th><th>Greater: mod level at least</th><th>Perfect: mod level at least</th></tr></thead>
          <tbody>
            <tr><td>Regal Orb, Exalted Orb</td><td>35</td><td>50</td></tr>
            <tr><td>Orb of Transmutation, Orb of Augmentation</td><td>44</td><td>70</td></tr>
          </tbody>
        </table>
      </section>
      <section>
        <h2>Why “random” is not equal odds</h2>
        <p>Every mod that can roll on a base has a <b>weight</b>. When an orb adds a mod, the chance of each one is its weight divided by the total weight of every mod that could land. Common mods have big weights; the best tiers usually have small ones.</p>
        <p>Two more rules decide what can land:</p>
        <ul>
          <li><b>One per family.</b> An item can’t hold two mods of the same family, so an amulet that already has flat Life can’t roll a second flat Life line.</li>
          <li><b>Item level.</b> Each tier needs a minimum item level. An item that dropped in a level 60 area can’t roll tiers that need 75.</li>
        </ul>
        <p>This is why two plans for the same item can cost very different amounts, and why this site works the odds out from the game data instead of guessing.</p>
      </section>
      <section>
        <h2>Where to go next</h2>
        <p>Orbs alone are a gamble. The other guides cover the tools that take the gamble out: <a href="/guides/essences/">essences</a> force one mod, <a href="/guides/omens/">omens</a> steer an orb, <a href="/guides/desecration/">desecration</a> lets you pick from three, and <a href="/guides/fracturing/">fracturing</a> locks a mod in place.</p>
      </section>`,
};
