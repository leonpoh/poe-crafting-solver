// Word a modifier from RePoE's stat translations, for a mod RePoE's own export left without `text`.
//
// RePoE's 1.0 dump (2026-12-12) files the Precursor Tablet modifiers under a domain number its domain table
// does not yet map to `tablet_stat_descriptions`, so it words none of them (`text: null`) — 15 of the 48 tablet
// modifiers we ship. The words are still in its stat_translations/tablet_stat_descriptions.json; this does the
// part of RePoE's wording a tablet line needs: for each translation entry that names one of the mod's stats, in
// file order, the first English variant whose conditions the rolled range meets, with each value written as
// RePoE writes it ("(10-15)", or "10" for a fixed roll). The result has RePoE's shape, so `cleanText` and
// `templateFixedRoll` read it as they read RePoE's own text. Pure: the caller loads the file.

const mid = (s) => (s.min + s.max) / 2;

function meets(cond, v) {
  if (!cond) return true;
  const inside = (cond.min == null || v >= cond.min) && (cond.max == null || v <= cond.max);
  return cond.negated ? !inside : inside;
}

function shown(s, handlers) {
  let { min, max } = s;
  if ((handlers || []).includes('negate')) [min, max] = [-max, -min];
  return min === max ? String(min) : `(${min}-${max})`;
}

/** The mod's text, worded from `translations` (a stat_translations file's array), or null if none names it. */
export function wordStats(stats, translations) {
  const byId = new Map(stats.map((s) => [s.id, s]));
  const lines = [];
  for (const entry of translations) {
    if (!entry.ids.some((id) => byId.has(id) && !(byId.get(id).min === 0 && byId.get(id).max === 0))) continue;
    const vals = entry.ids.map((id) => byId.get(id) ?? { id, min: 0, max: 0 });
    const variant = (entry.English || []).find((v) => vals.every((s, i) => meets(v.condition?.[i], mid(s))));
    if (!variant) continue;
    let line = variant.string;
    vals.forEach((s, i) => {
      line = line.replaceAll(`{${i}}`, variant.format?.[i] === 'ignore' ? '' : shown(s, variant.index_handlers?.[i]));
    });
    lines.push(line.trim());
  }
  return lines.length ? lines.join('\n') : null;
}
