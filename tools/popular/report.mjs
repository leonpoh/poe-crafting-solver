// The popular-items summary (tools/popular/run.mjs) as a Markdown report a person can read. Pure.

const pct = (x) => `${Math.round(x * 100)}%`;
const modLine = (m) => `${m.text.replace(/#/g, 'N')} (${m.source ? `${m.source.replace('_', ' ')} ` : ''}${m.side}${m.count ? `, ${m.count} of them` : m.tier ? `, T${m.tier}` : ''}) ${pct(m.share)}`;

/** "2 fixed + any 1 of 6 prefixes + any 2 of 9 suffixes": a craft's fixed mods, then its "any N of" groups. */
function craftWords(mods) {
  const fixed = mods.filter((m) => !m.anyOf).length;
  const parts = [`${fixed} fixed`];
  for (const side of ['prefix', 'suffix']) {
    const g = mods.filter((m) => m.anyOf && m.side === side);
    if (g.length) parts.push(`any ${g[0].anyOf} of ${g.length} ${side}es`);
  }
  return parts.join(' + ');
}

export function toMarkdown(s) {
  const out = [`# Popular rare items — ${s.league || 'league'}`, ''];
  out.push(`Read ${s.readAt || 'on an unknown date'} from poe.ninja: ${s.characters} characters, game data ${s.patch}. ` +
    `A mod is **compulsory** when at least ${pct(s.rules.compulsory)} of the build's players wearing a rare in that slot hold it; ` +
    `the **pool** is the other mods held by ${pct(s.rules.minShare)} or more. Tiers are medians (T1 = best). ` +
    `Fire, cold and lightning resistance count as one. A craft fixes the compulsory mods, wants any one of the three most worn other mods on each side with room, and leaves the rest of the slots open to any mod. Craft links use a 1 div placeholder base price.`, '');
  for (const b of s.builds) {
    out.push(`## ${b.build} — ${b.characters} characters${b.share != null ? ` (${b.share.toFixed(1)}% of the league)` : ''}`, '');
    for (const sl of b.slots) {
      const total = sl.slot.includes(" — ") ? b.characters : sl.rare + sl.unique + sl.other;
      out.push(`### ${sl.slot}: rare on ${sl.rare} of ${total}${sl.unique ? `, unique on ${sl.unique}` : ''}`);
      out.push(`- Bases: ${sl.bases.map((x) => `${x.name} ${x.n}`).join(', ') || '—'}`);
      out.push(`- Compulsory: ${sl.compulsory.map(modLine).join('; ') || 'none'}`);
      out.push(`- Pool: ${sl.pool.map(modLine).join('; ') || 'none'}`);
      if (sl.craft) out.push(`- Craft: [${sl.craft.baseName}, ${craftWords(sl.craft.mods)}](${sl.craft.link})`);
      out.push('');
    }
  }
  if (s.leagueOnlyMods) {
    out.push(`${s.leagueOnlyMods} mod lines are league-only (Conquerors fractured mods, reforged mods): no orb can make them, so they are left out.`, '');
  }
  if (s.unresolvedTop?.length) {
    out.push('## Mod lines the game data could not place', '', `${s.unresolvedMods} lines in all; these mods are left out of the counts above.`, '');
    for (const u of s.unresolvedTop) out.push(`- ${u.line}: ${u.n}`);
    out.push('');
  }
  return `${out.join('\n')}\n`;
}
