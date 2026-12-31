// Hinekora's Lock. Rules: the glossary (preview for every orb you hover; a Divine Orb ends the preview without
// changing the mods) and docs/PRODUCT-RULES.md (the planner weighs a Lock only on an item worth more than one).
import { demoHtml, item, mod, type Guide } from './kit.tsx';

const AM = 'Stellar Amulet';
const life = mod('Amulets/IncreasedLife', 2);
const rar = mod('Amulets/ItemFoundRarityIncreasePrefix', 1);
const cold = mod('Amulets/ColdResistance', 2);
const fire = mod('Amulets/FireResistance', 2);
const str = mod('Amulets/Strength', 1);
const acc = mod('Amulets/IncreasedAccuracy', 6);
const pct = mod('Amulets/MaximumLifeIncreasePercent', 1);

const now = item({ rarity: 'rare', base: AM, lines: [life, rar, cold, fire, str] });
const chaosSeen = item({ rarity: 'rare', base: AM, lines: [rar, acc, cold, fire, str] });
const exaltSeen = item({ rarity: 'rare', base: AM, lines: [life, rar, pct, cold, fire, str] });

const demo = demoHtml({
  title: 'Watch Hinekora’s Lock show the future',
  mode: 'play',
  frames: [
    { use: ['Hinekora\'s Lock'], say: 'A good amulet with one prefix slot left. Use <b>Hinekora’s Lock</b> on it before you risk anything.', card: now },
    { use: ['Chaos Orb'], badge: 'Preview', from: now, card: chaosSeen, added: [acc.lines[0]!],
      say: '<b>Hover</b> a Chaos Orb: the item shows what it would do. Here it would remove your Life for a weak Accuracy roll. Don’t use it.' },
    { use: ['Exalted Orb'], badge: 'Preview', from: now, card: exaltSeen, added: [pct.lines[0]!],
      say: '<b>Hover</b> an Exalted Orb: this time the preview adds increased maximum Life. That is the one you want.' },
    { use: ['Exalted Orb'], from: now, card: exaltSeen, added: [pct.lines[0]!],
      say: 'Use the Exalted Orb. You get exactly what the preview showed.' },
  ],
});

export const lock: Guide = {
  slug: 'hinekoras-lock',
  title: 'Hinekora’s Lock explained: see your craft before you use it (PoE2) – PoE Crafting Solver',
  description: 'How Hinekora’s Lock works in Path of Exile 2 crafting, shown on a real item: preview what any orb would do before you use it, end a bad preview with a Divine Orb, and when the Lock is worth its price.',
  h1: 'Hinekora’s Lock: see the result before you craft',
  lede: 'Hinekora’s Lock lets you see what the next currency would do to your item before you use it. You can hover every orb you have and only use the one whose result you like.',
  minutes: 3,
  icon: 'Hinekora\'s Lock',
  blurb: 'Preview what every orb would do, then use only the good one.',
  body: () => `
      ${demo}
      <section>
        <h2>The rules in 30 seconds</h2>
        <ul>
          <li>Use the Lock on the item. From then on, <b>hovering</b> a currency over it shows what that currency would do.</li>
          <li>You can hover as many orbs as you like: Chaos, Exalted, Annulment, their Greater and Perfect versions, with or without an omen. Each shows its own result.</li>
          <li>Using one of them gives exactly the result it showed, and the preview ends.</li>
          <li>If nothing on offer is good, use a <b>Divine Orb</b>. It ends the preview without changing which mods the item has. A new Lock starts a new preview.</li>
        </ul>
      </section>
      <section>
        <h2>When it is worth it</h2>
        <p>The Lock is very expensive, so it only pays on an item that is already worth more than the Lock itself: the last mod of a near-perfect item, where one bad Chaos Orb would cost you far more.</p>
        <p>The <a href="/">planner</a> only weighs a Lock on items worth more than one, and puts it in a plan only where it lowers the average cost.</p>
      </section>`,
};
