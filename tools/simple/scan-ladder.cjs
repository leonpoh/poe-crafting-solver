/* global document, HTMLSelectElement, HTMLTextAreaElement -- the page code below runs in the browser, through page.evaluate */
// Run with the dev server up:  NODE_PATH=node_modules node tools/simple/scan-ladder.cjs
// Consistency scan of the "How to do it" ladder: runs crafts in the page and checks every row and result
// against what its orb can do. Usage: node scan.cjs  (prints one block per craft)
const { chromium } = require('playwright');

const BOW = `Item Class: Bows
Rarity: Rare
Miracle Branch
Warmonger Bow
--------
Item Level: 82
--------
{ Prefix Modifier "Razor-sharp" (Tier: 3) — Damage, Physical, Attack }
Adds 16(16-24) to 30(28-42) Physical Damage
{ Desecrated Prefix Modifier "Conqueror's" (Tier: 3) — Damage, Physical, Attack }
56(55-64)% increased Physical Damage
+127(124-149) to Accuracy Rating
{ Fractured Crafted Suffix Modifier "of Renown" (Tier: 2) — Attack, Speed }
16(14-16)% increased Attack Speed
{ Crafted Suffix Modifier "of the Essence" — Attack }
+2 to Level of all Attack Skills`;

const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const CRAFTS_ALL = [
  { name: 'diamond jewel: spell damage + cast speed + crit', base: /^Diamond$/, text: `Item Class: Jewels
Rarity: Rare
X
Diamond
--------
Item Level: 82
--------
10% increased Spell Damage
3% increased Cast Speed
10% increased Critical Hit Chance` },
  { name: 'time-lost ruby: attack damage (Ancient Paranoia)', base: /^Time-Lost Ruby$/, text: `Item Class: Jewels
Rarity: Rare
X
Time-Lost Ruby
--------
Item Level: 82
--------
Small Passive Skills in Radius also grant 2% increased Attack Damage` },
  { name: 'time-lost sapphire: cast speed + spell damage', base: /^Time-Lost Sapphire$/, text: `Item Class: Jewels
Rarity: Rare
X
Time-Lost Sapphire
--------
Item Level: 82
--------
Notable Passive Skills in Radius also grant 2% increased Cast Speed
Small Passive Skills in Radius also grant 2% increased Spell Damage` },
  { name: 'ruby jewel: Melancholy crafted-only suffix', base: /^Ruby$/, text: `Item Class: Jewels
Rarity: Rare
X
Ruby
--------
Item Level: 82
--------
Debilitate Enemies on Hit while you have an Emerald and a Sapphire socketed in your tree` },
  { name: 'ruby jewel: Ferocity suffix (50/50)', base: /^Ruby$/, text: `Item Class: Jewels
Rarity: Rare
X
Ruby
--------
Item Level: 82
--------
50% increased Effect of Prefixes` },
  { name: 'sapphire jewel: carved spell damage + armour (Cranium)', base: /^Sapphire$/, text: `Item Class: Jewels
Rarity: Rare
X
Sapphire
--------
Item Level: 82
--------
8% increased Armour
6% increased Spell Damage` },
  { name: 'ruby jewel: three suffixes (needs Contempt)', base: /^Ruby$/, text: 'Item Class: Jewels\nRarity: Rare\nX\nRuby\n--------\nItem Level: 82\n--------\n15% increased Skill Effect Duration\n10% increased Knockback Distance\n8% increased Life Regeneration rate' },
  { name: 'ruby jewel: attack damage + life regeneration', base: /^Ruby$/, text: 'Item Class: Jewels\nRarity: Rare\nX\nRuby\n--------\nItem Level: 82\n--------\n12% increased Attack Damage\n8% increased Life Regeneration rate' },
  { name: 'boots: move speed + 2 resists', base: /^Boots/, text: 'Item Class: Boots\nRarity: Rare\nX\nDragonscale Boots\n--------\nItem Level: 82\n--------\n30% increased Movement Speed\n+40% to Fire Resistance\n+40% to Cold Resistance' },
  { name: 'wand: spell dmg + cast speed, open slots matter', base: /Acrid Wand/, spare: false, text: 'Item Class: Wands\nRarity: Rare\nX\nAcrid Wand\n--------\nItem Level: 82\n--------\n89% increased Spell Damage\n27% increased Cast Speed' },
  { name: 'held magic wand with spell dmg → add cast speed', base: /Acrid Wand/, held: 'Item Class: Wands\nRarity: Magic\nAcrid Wand\n--------\nItem Level: 82\n--------\n80% increased Spell Damage', text: 'Item Class: Wands\nRarity: Rare\nX\nAcrid Wand\n--------\nItem Level: 82\n--------\n80% increased Spell Damage\n27% increased Cast Speed' },
  { name: 'wand: spell dmg + cast speed', base: /Acrid Wand/, text: 'Item Class: Wands\nRarity: Rare\nX\nAcrid Wand\n--------\nItem Level: 82\n--------\n89% increased Spell Damage\n27% increased Cast Speed' },
  { name: 'bow: 2 prefixes + AS + essence suffix', base: /^Bows$/, text: BOW },
  { name: 'bow: phys% + accuracy + AS', base: /^Bows$/, text: 'Item Class: Bows\nRarity: Rare\nX\nWarmonger Bow\n--------\nItem Level: 82\n--------\n150% increased Physical Damage\n15% increased Attack Speed\n+180 to Accuracy Rating' },
  { name: 'wand: two prefixes only', base: /Acrid Wand/, text: 'Item Class: Wands\nRarity: Rare\nX\nAcrid Wand\n--------\nItem Level: 82\n--------\n89% increased Spell Damage\n+3 to Level of all Spell Skills' },
];

(async () => {
  const b = await chromium.launch();
  const CRAFTS = ONLY ? CRAFTS_ALL.filter((c) => ONLY.test(c.name)) : CRAFTS_ALL;
  for (const craft of CRAFTS) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    await p.goto('http://localhost:5173/simple.html'); await p.waitForSelector('select');
    await p.evaluate((src) => { const re = new RegExp(src); const sel = document.querySelector('select'); const o = [...sel.options].find((o) => re.test(o.text.trim()));
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, o.value); sel.dispatchEvent(new Event('change', { bubbles: true })); }, craft.base.source);
    await p.waitForTimeout(400);
    await p.evaluate((t) => { const ta = document.querySelector('textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, t); ta.dispatchEvent(new Event('input', { bubbles: true })); }, craft.text);
    await p.getByText('Read these mods').click(); await p.waitForTimeout(800);
    if (craft.spare === false) await p.getByLabel(/Other open slots/).uncheck();
    if (craft.held) {
      await p.getByRole('tab', { name: 'An item with mods' }).click(); await p.waitForTimeout(300);
      await p.evaluate((t) => { const ta = [...document.querySelectorAll('textarea')].find((x) => /Paste it from the game/.test(x.placeholder));
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, t); ta.dispatchEvent(new Event('input', { bubbles: true })); }, craft.held);
      await p.waitForTimeout(800);
    }
    const targets = await p.evaluate(() => [...document.querySelectorAll('.s-targets tr')].map((r) => r.innerText.split('\t')[0].trim()).filter(Boolean));
    await p.getByText('Find the paths').click();
    try { await p.waitForSelector('.fl-step', { timeout: 300000 }); } catch { console.log(`== ${craft.name}: no ladder`); await p.close(); continue; }
    await p.waitForTimeout(2500);
    const problems = await p.evaluate(() => {
      const out = [];
      const modsOf = (el) => (el?.querySelector('.mc-mods') ? [...el.querySelector('.mc-mods').children].map((l) => ({
        side: l.classList.contains('mc-prefix') ? 'P' : l.classList.contains('mc-suffix') ? 'S' : '?',
        kind: l.classList.contains('mc-want') ? 'want' : l.classList.contains('mc-low') ? 'low' : l.classList.contains('mc-none') ? 'none' : 'junk',
        text: l.innerText.replace(/^[PS]\n?/, '').trim(),
      })).filter((m) => m.kind !== 'none') : []);
      const rarityOf = (el) => (el?.querySelector('.mc')?.className.match(/mc-(normal|magic|rare)/)?.[1]);
      const key = (mods) => mods.map((m) => `${m.side}:${m.kind}:${m.kind === 'junk' ? '' : m.text}`).sort().join('|');
      const wantKey = (mods) => mods.filter((m) => m.kind !== 'junk').map((m) => m.text).sort().join('|');
      const count = (mods, side) => mods.filter((m) => !side || m.side === side).length;

      const ladders = [...document.querySelectorAll('.lv')];
      ladders.forEach((lv, part) => {
        const doneBand = lv.querySelector('.lv-done .lv-meta')?.innerText ?? '';
        const totalWanted = Number(/(\d+) of (\d+)/.exec(doneBand)?.[2] ?? NaN);
        const rows = new Map();
        for (const step of lv.querySelectorAll('.fl-step')) rows.set(step.querySelector('.fl-num').innerText.split(' ')[0], step);
        for (const [num, step] of rows) {
          const tag = `part ${part + 1} row ${num}`;
          const from = modsOf(step.querySelector('.fl-from'));
          const fromR = rarityOf(step.querySelector('.fl-from'));
          const folded = /or one like it/.test(step.querySelector('.fl-num').innerText);
          const move = step.querySelector('.fl-orb b').innerText;
          if (count(from, 'P') > 3 || count(from, 'S') > 3) out.push(`${tag}: item holds more than 3 on a side`);
          if (fromR === 'magic' && (count(from, 'P') > 1 || count(from, 'S') > 1)) out.push(`${tag}: magic item with 2 mods on a side`);
          let sum = 0;
          const outs = [...step.querySelectorAll(':scope > .fl-outs > .fl-out')];
          for (const o of outs) {
            const pct = parseFloat(o.querySelector('.fl-pct').innerText.replace(/[≈%]/g, ''));
            sum += pct;
            if (o.classList.contains('fl-rest')) continue;
            const next = o.querySelector('.fl-next')?.innerText ?? '';
            const to = modsOf(o);
            const toR = rarityOf(o);
            const otag = `${tag} → ${pct}% (${move}) [${to.map((m) => m.side + ' ' + m.text).join('; ')}] "${next}"`;
            if (/new base|Item lost/.test(next) || /^New white/.test(o.querySelector('.mc-head')?.innerText ?? '')) continue;
            if (count(to, 'P') > 3 || count(to, 'S') > 3) out.push(`${otag}: more than 3 on a side`);
            if (toR === 'magic' && (count(to, 'P') > 1 || count(to, 'S') > 1)) out.push(`${otag}: magic with 2 on a side`);
            // what the orb can do to the number of mods
            const d = to.length - from.length;
            const okDelta = /Transmut|Augment|Regal|Exalt|Desecrat/.test(move) ? [1]
              : /Annul/.test(move) ? [-1]
              : /Chaos/.test(move) ? [0]
              : /Liquid Contempt/.test(move) ? [0] : /Perfect Essence|Liquid /.test(move) ? [0, 1]
              : /Essence/.test(move) ? [1, 0] : null;
            if (okDelta && !okDelta.includes(d)) out.push(`${otag}: mod count changed by ${d}`);
            // an orb that only adds keeps every mod that was there
            if (/Transmut|Augment|Regal|Exalt|Desecrat/.test(move)) {
              const left = [...to];
              for (const m of from) { const i = left.findIndex((x) => x.side === m.side && x.kind === m.kind && (m.kind === 'junk' || x.text === m.text)); if (i < 0) out.push(`${otag}: lost "${m.text}" though ${move} only adds`); else left.splice(i, 1); }
              const added = left[0];
              if (added && /Sinistral/.test(move) && added.side === 'S') out.push(`${otag}: Sinistral omen added a suffix`);
              if (added && /Dextral/.test(move) && added.side === 'P') out.push(`${otag}: Dextral omen added a prefix`);
            }
            if (/Transmut/.test(move) && toR !== 'magic') out.push(`${otag}: Transmute result not magic`);
            if (/Regal/.test(move) && toR !== 'rare') out.push(`${otag}: Regal result not rare`);
            if (/Augment/.test(move) && toR !== 'magic') out.push(`${otag}: Augment result not magic`);
            // the link: the row it points at holds this item
            const m = /(?:go|continue) to (\d+\.\d+)/.exec(next);
            const viaMove = /Next, use|remove it|Remove a mod/.test(next);
            if (m && !viaMove) {
              const target = rows.get(m[1]) ?? [...document.querySelectorAll('.fl-step')].find((s) => s.querySelector('.fl-num').innerText.startsWith(m[1] + ' ') || s.querySelector('.fl-num').innerText === m[1]);
              if (!target) out.push(`${otag}: link to missing row ${m[1]}`);
              else {
                const tFrom = modsOf(target.querySelector('.fl-from'));
                const tFolded = /or one like it/.test(target.querySelector('.fl-num').innerText);
                if (!tFolded && key(tFrom) !== key(to)) out.push(`${otag}: linked row ${m[1]} holds [${tFrom.map((x) => x.side + ' ' + x.text).join('; ')}]`);
                if (tFolded && wantKey(tFrom) !== wantKey(to)) out.push(`${otag}: linked folded row ${m[1]} has other wanted mods [${wantKey(tFrom)}]`);
                if (rarityOf(target.querySelector('.fl-from')) !== toR) out.push(`${otag}: linked row ${m[1]} is ${rarityOf(target.querySelector('.fl-from'))}, result is ${toR}`);
              }
            }
            if (/same orb again/.test(next) && !/still a match/.test(next) && !viaMove && key(to) !== key(from) && !folded) out.push(`${otag}: "same orb again" but the item changed`);
            const lvl = /on to Level (\d+)/.exec(next);
            if (lvl && !viaMove) { const w = to.filter((x) => x.kind === 'want').length; if (w !== Number(lvl[1]) - 1) out.push(`${otag}: says Level ${lvl[1]} but holds ${w} wanted mods`); }
            if (/Done!|done!/.test(next) && !/Part done|part done/.test(next) && !viaMove && Number.isFinite(totalWanted)) { const w = to.filter((x) => x.kind === 'want').length; if (w < totalWanted) out.push(`${otag}: Done with ${w} of ${totalWanted} wanted mods`); }
          }
          if (Math.abs(sum - 100) > 2) out.push(`${tag} (${move}): results add to ${sum.toFixed(1)}% [${outs.map((o) => o.querySelector('.fl-pct').innerText).join(', ')}]`);
        }
      });
      return out;
    });
    console.log(`== ${craft.name}  targets: ${targets.join(' | ')}`);
    console.log(problems.length ? problems.map((x) => '  - ' + x).join('\n') : '  no problems found');
    await p.close();
  }
  await b.close();
})();
