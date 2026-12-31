// Essences and Perfect Essences. Rules: docs/engineering-notes.md "Game mechanics: essences" (one essence mod per
// item, regular on Magic -> Rare, Perfect on Rare as a swap removing a uniformly random mod, ilvl 72); the table is
// read from data/patches/0.5.0/essences.json, so it changes with the data.
import essences from '../../data/patches/0.5.0/essences.json';
import { demoHtml, item, mod, modText, orbArt, type Guide } from './kit.tsx';

const AM = 'Stellar Amulet';
const cold = mod('Amulets/ColdResistance', 4);
const magic = item({ rarity: 'magic', base: AM, lines: [cold] });
const GRADES = [['Lesser', 3], ['Normal', 2], ['Greater', 1]] as const;
const grades = GRADES.map(([label, t]) => {
  const life = mod('Amulets/Essence_IncreasedLife', t);
  const name = `${label === 'Normal' ? '' : `${label} `}Essence of the Body`;
  return {
    use: [name], label: `${label}: ${life.lines[0]!.replace(' to maximum Life', ' Life')}`,
    say: `<b>${name}</b> on a Magic item: it turns Rare and gains ${life.lines[0]}. Nothing is removed.`,
    card: item({ rarity: 'rare', base: AM, lines: [life, cold] }), added: [life.lines[0]!],
  };
});

const PL = 'Full Plate';
const pLife = mod('Body_Armours_str/IncreasedLife', 4);
const pArm = mod('Body_Armours_str/LocalPhysicalDamageReductionRatingPercent', 4);
const pFire = mod('Body_Armours_str/FireResistance', 4);
const pStr = mod('Body_Armours_str/Strength', 4);
const pPerfect = mod('Body_Armours_str/PerfectEssence_MaximumLifeIncreasePercent', 1);
const plBefore = item({ rarity: 'rare', base: PL, lines: [pLife, pArm, pFire, pStr] });
const plAfter = item({ rarity: 'rare', base: PL, lines: [pLife, pPerfect, pFire, pStr] });

const gradeDemo = demoHtml({
  title: 'Watch an essence work',
  mode: 'pick',
  ask: 'Pick a grade: a better grade gives a higher roll of the same mod.',
  frames: grades.map((g) => ({ ...g, from: magic })),
});

const perfectDemo = demoHtml({
  title: 'A Perfect Essence swaps one mod',
  mode: 'play',
  frames: [
    { use: ['Perfect Essence of the Body'], card: plAfter, added: [pPerfect.lines[0]!],
      say: 'On a Rare item it removes one random mod, then adds its own. This time it took the Armour; it could have been any of the four.',
      hit: { before: plBefore, line: pArm.lines[0]!, how: 'strike', pick: 'random' } },
  ],
});

/** Item groups ("Body_Armours_str") as a player names them. */
const KIND: Record<string, string> = {
  Amulets: 'amulets', Rings: 'rings', Belts: 'belts', Body_Armours: 'body armour', Helmets: 'helmets', Gloves: 'gloves',
  Boots: 'boots', Shields: 'shields', Bucklers: 'bucklers', Foci: 'foci', Quivers: 'quivers', Bows: 'bows',
  Crossbows: 'crossbows', Daggers: 'daggers', OneHand_Maces: 'maces', TwoHand_Maces: 'maces', OneHand_Swords: 'swords',
  TwoHand_Swords: 'swords', Quarterstaves: 'quarterstaves', Sceptres: 'sceptres', Spears: 'spears', Staves: 'staves',
  Talismans: 'talismans', Traps: 'traps', Wands: 'wands',
};
const kindOf = (group: string): string => {
  const k = KIND[group] ?? KIND[group.replace(/_(str|dex|int|chaos|cold|fire|lightning|physical|cannon)(_.*)?$/, '')];
  if (!k) throw new Error(`guides: no name for item group ${group}`);
  return k;
};
const SHOWN = ['the Body', 'the Mind', 'Insulation', 'Thawing', 'Grounding', 'Ruin', 'Haste', 'Alacrity', 'Flames', 'Opulence'];
const rows = SHOWN.map((n) => {
  const e = essences.essences.find((x) => x.name === n);
  const ids = e?.tiers.NORMAL;
  if (!ids || ids.length === 0) throw new Error(`guides: no essence ${n}`);
  const texts = [...new Set(ids.map(modText))];
  const kinds = [...new Set(ids.map((id) => kindOf(id.split('/')[0]!)))];
  const name = `Essence of ${n}`;
  return `<tr><td><img src="${orbArt(name)}" alt="" width="32" height="32" loading="lazy" /> ${name}</td><td>${texts.join('; ')}</td><td>${kinds.join(', ')}</td></tr>`;
}).join('\n            ');

export const essencesGuide: Guide = {
  slug: 'essences',
  title: 'PoE2 essences explained: force the mod you want – PoE Crafting Solver',
  description: 'How essences work in Path of Exile 2, shown on a real item: Lesser, normal and Greater grades, Perfect Essences that swap a mod on a Rare, the one-essence-mod rule, and which essence goes on which item.',
  h1: 'Essences: force the mod you want',
  lede: 'An essence puts one mod you choose on your item, every time. Every other orb is a gamble on which mod you get. An essence is how you make sure of the one mod you can’t do without.',
  minutes: 4,
  icon: 'Essence of the Body',
  blurb: 'Guarantee one mod. Grades, Perfect Essences, and when an essence beats rolling.',
  body: () => `
      ${gradeDemo}
      <section>
        <h2>The rules in 30 seconds</h2>
        <ul>
          <li>A normal essence (Lesser, plain or Greater) is used on a <b>Magic</b> item. It makes the item <b>Rare</b> and adds its mod. Nothing is removed.</li>
          <li>A better grade gives a higher roll of the same mod. On an amulet, Essence of the Body gives +(20–29), +(80–99) or +(100–119) Life by grade. Not every essence has every grade on every item.</li>
          <li>An item can hold only <b>one essence mod</b>. Use the essence for the mod that is hardest to roll.</li>
          <li>Some essence mods can’t be rolled by any orb. The item box tags them <b>PE</b> or <b>SE</b> (prefix or suffix, essence only) instead of a tier.</li>
        </ul>
      </section>
      ${perfectDemo}
      <section>
        <h2>Perfect Essences</h2>
        <p>A Perfect Essence works on a <b>Rare</b> item instead. It removes one of the item’s mods at random, with equal odds for each, then adds its own. If the item is already full on the side of the essence’s mod, the one it removes comes from that side. Most need an item level of 72 or more.</p>
        <p>An Omen of Sinistral Crystallisation makes the removal take a prefix, and an Omen of Dextral Crystallisation a suffix. That matters when you have mods you want to keep on one side.</p>
        <p>The one-essence-mod rule counts both kinds together: an item with a normal essence mod can’t take a Perfect Essence mod as well.</p>
      </section>
      <section>
        <h2>Common essences and where they go</h2>
        <table class="g-table">
          <thead><tr><th>Essence</th><th>Mod</th><th>Items</th></tr></thead>
          <tbody>
            ${rows}
          </tbody>
        </table>
        <p class="fine">Read from the game data this site ships. # is the number, which depends on the grade and the item.</p>
      </section>
      <section>
        <h2>A simple essence craft</h2>
        <ol>
          <li><b>Orb of Transmutation</b> on a white base: it turns Magic with one random mod.</li>
          <li><b>The essence</b>: it turns Rare and adds the mod you picked.</li>
          <li><b>Exalted Orbs</b>: each adds a random mod until the item is full.</li>
          <li>Fix a bad roll with an Annulment or Chaos Orb, or start over.</li>
        </ol>
        <p>Whether a Lesser essence plus more tries beats a Greater essence depends on today’s prices. The <a href="/">planner</a> prices every grade and picks the cheapest way for you.</p>
      </section>`,
};
