// Desecration and bones. Rules: docs/engineering-notes.md "Game mechanics: desecration and bones" (Rare only, bone by
// item class, three offers kept one, no declining, Ancient floor 40, Abyssal Echoes, boss omens weapon/jewellery only)
// and the glossary (one desecrated mod per item). Desecrated weights are an estimate, and the page says so.
import { demoHtml, item, mod, type Guide } from './kit.tsx';

const PL = 'Full Plate';
const life = mod('Body_Armours_str/IncreasedLife', 4);
const arm = mod('Body_Armours_str/LocalPhysicalDamageReductionRatingPercent', 4);
const fire = mod('Body_Armours_str/FireResistance', 4);
const fc = mod('Body_Armours_str/Desecrated_FireAndChaosDamageResistance', 1);
const mana = mod('Body_Armours_str/Desecrated_PercentDamageGoesToMana', 1);
const str = mod('Body_Armours_str/Strength', 4);
const hidden = { lines: ['Unrevealed desecrated modifier'], desecrated: true } as const;

const start = item({ rarity: 'rare', base: PL, lines: [life, arm, fire], room: false });
const marked = item({ rarity: 'rare', base: PL, lines: [life, arm, fire, hidden], room: false });
const done = item({ rarity: 'rare', base: PL, lines: [life, arm, fire, fc], room: false });

const offer = (keep: number): string => `<ol class="g-offer" aria-label="The Well of Souls offers three">${
  [fc, str, mana].map((m, i) => `<li${i === keep ? ' class="g-keep"' : ''}><span class="${m.desecrated ? 'g-des' : 'g-suf'}">${m.lines.join(', ')}</span>${i === keep ? ' <b>Keep</b>' : ''}</li>`).join('')
}</ol>`;

const demo = demoHtml({
  title: 'Watch a bone and the Well of Souls',
  mode: 'play',
  frames: [
    { say: 'A Rare body armour with room for more mods.', card: start },
    { use: ['Preserved Rib'], say: 'A rib is the bone for armour. It adds a <b>hidden</b> desecrated mod: you don’t know yet what it is.', card: marked, added: [hidden.lines[0]], from: start },
    { say: 'Reveal it at the <b>Well of Souls</b>. It offers three different mods. You keep one, and you can’t say no to all three.', card: done, added: [fc.lines[0]!], extra: offer(0), from: marked },
  ],
});

export const desecration: Guide = {
  slug: 'desecration',
  title: 'PoE2 desecration and bones explained: pick 1 of 3 mods – PoE Crafting Solver',
  description: 'How Desecration works in Path of Exile 2, shown on a real item: which bone goes on which item, the hidden mod, the Well of Souls offer of three, Ancient bones, Necromancy and Abyssal Echoes omens, and the Omen of Light.',
  h1: 'Desecration and bones: pick one of three',
  lede: 'Desecration adds a hidden mod that you reveal later, and the reveal lets you <b>choose one of three</b>. Choosing is much better odds than one random roll, which is why most strong crafts end with a bone.',
  minutes: 4,
  icon: 'Preserved Rib',
  blurb: 'Bones, the hidden mod, the Well of Souls’ three offers, and the omens that steer them.',
  body: () => `
      ${demo}
      <section>
        <h2>Which bone goes on which item</h2>
        <table class="g-table">
          <thead><tr><th>Bone</th><th>Items</th></tr></thead>
          <tbody>
            <tr><td>Jawbone</td><td>Weapons and quivers</td></tr>
            <tr><td>Rib</td><td>Armour</td></tr>
            <tr><td>Collarbone</td><td>Amulets, rings and belts</td></tr>
          </tbody>
        </table>
        <p>The item must be <b>Rare</b>. Leave room for the new mod, or the bone takes a random one off. An <b>Ancient</b> bone works the same way, but its ordinary mods come at modifier level 40 or more, which cuts out weak tiers. A mod whose best tier is lower comes at its best tier.</p>
      </section>
      <section>
        <h2>The rules in 30 seconds</h2>
        <ul>
          <li>The bone adds one hidden desecrated mod. With room for it, nothing is removed; on a <b>full</b> item the bone takes a random mod off first.</li>
          <li>At the Well of Souls you see <b>three different mods</b> and keep one. You can’t decline: if all three are bad, you still take one.</li>
          <li>The offer can hold ordinary mods and desecrated-only mods. Desecrated-only mods are drawn <span class="g-des">green</span> on this site.</li>
          <li>An item can hold <b>one</b> desecrated mod. An <b>Omen of Light</b> used with the next Orb of Annulment removes it, so you can try again.</li>
        </ul>
      </section>
      <section>
        <h2>Omens that steer a Desecration</h2>
        <ul>
          <li><b>Omen of Sinistral Necromancy</b> and <b>Omen of Dextral Necromancy</b>: the new mod is a prefix, or a suffix. Use one when the other side is already full of mods you want. If the side you name is full, the bone takes a random mod off that side.</li>
          <li><b>Omen of Abyssal Echoes</b>: throws the whole offer of three back once and shows three new ones.</li>
          <li><b>Omens of the Sovereign, the Liege and the Blackblooded</b>: aim the offer at one Abyssal lord’s mods. They only work on weapons and jewellery.</li>
        </ul>
      </section>
      <section>
        <h2>When to use a bone</h2>
        <p>Because you pick one of three, a bone is the best way to land a mod that is rare on its own, and it is usually the <b>last</b> step of a craft: you finish the mods you can roll cheaply first, leave one slot open, then desecrate it.</p>
        <p class="fine">Nobody publishes the weights of desecrated-only mods. This site uses an estimate for them and labels any plan that depends on it.</p>
        <p>The <a href="/">planner</a> weighs every bone, grade and omen against the price of rolling the mod some other way, and only uses a bone where it pays.</p>
      </section>`,
};
