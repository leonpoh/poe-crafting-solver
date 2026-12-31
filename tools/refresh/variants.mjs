// How a base of ours maps onto RePoE's tag model, and what a mod's spawn weight is on it.
//
// Extracted from refresh.mjs so a SECOND script can ask the same questions and get the same answers.
// `apply_runes.mjs` needs every one of these — which RePoE class a category is, which variant of that
// class a base row stands for, and what weight a mod has on it — and a second copy of any of them is
// how two scripts come to disagree about what a base can roll. Same reason `modText.mjs` and
// `twins.mjs` are their own modules.
//
// Everything here is PURE: `pickVariant` takes the RePoE table rather than reading a module-level one,
// so importing this file loads no data and writes nothing.

import { poolKey } from './twins.mjs';

/** Our base category -> the class key RePoE files it under. Note the SPACES: "One Hand Maces", not
 *  "One_Hand_Maces". Getting that wrong yields no variant at all rather than a wrong one. */
export const CATEGORY_CLASS = {
  Wands: 'Wands', Sceptres: 'Sceptres', Bows: 'Bows', Crossbows: 'Crossbows',
  Quarterstaves: 'Quarterstaves', Staves: 'Staves', Spears: 'Spears',
  OneHand_Maces: 'One Hand Maces', TwoHand_Maces: 'Two Hand Maces',
  Foci: 'Foci', Quivers: 'Quivers', Bucklers: 'Bucklers',
  Amulets: 'Amulets', Rings: 'Rings', Belts: 'Belts',
  Body_Armours: 'Body Armours', Boots: 'Boots', Gloves: 'Gloves', Helmets: 'Helmets',
  Shields: 'Shields', Talismans: 'Talismans',
  // 1.0 (2026-12-11): the classes the 1.0 patch notes add. RePoE's dump already carries their pools.
  OneHand_Swords: 'One Hand Swords', TwoHand_Swords: 'Two Hand Swords', Daggers: 'Daggers', Traps: 'Traps',
};

// Tags that mark a NON-canonical (specialised) base variant; the generic base has none of them. A
// variant carrying nothing but these beyond a row's own tags, and rolling its pool, is that row's TWIN
// (twins.mjs): the row is still built from the plain variant, but it answers to the twin's base names.
export const SPECIALIZER = new Set([
  'ezomyte_basetype', 'maraketh_basetype', 'vaal_basetype', 'karui_basetype',
  'runeforged', 'not_for_sale', 'demigods',
  // 1.0 (2026-12-12): two more base families, on every gear class in RePoE's 1.0 dump.
  'oriath_basetype', 'thebeast_basetype',
]);
/**
 * The tags a base-type TWIN may add beyond them (twins.mjs): a base's built-in skill (`cold_implicit_skill`, …).
 * The Rattling, Clasped and Wrath Sceptres carry one and roll the plain sceptre pool, so they are its twins; they
 * were missing until 2026-12-12. Not a specializer: a wand or staff with a skill also rolls a narrower pool, and
 * `twinsOf` folds only a variant that rolls the row's own pool.
 */
export const TWIN_MARKERS = new Set([...SPECIALIZER, 'physical_implicit_skill', 'fire_implicit_skill', 'cold_implicit_skill',
  'lightning_implicit_skill', 'chaos_implicit_skill']);
export const isSpecializer = (t) => SPECIALIZER.has(t) || /^no_.*_spell_mods$/.test(t);

// 1.0 split Shields into three item classes, one per attribute pair (RePoE's 1.0 dump, 2026-12-12):
// Tower Shields (str), Targes (str/dex), Crest Shields (str/int). Our shield rows keep their ids.
export const SHIELD_CLASS = { Shields_str: 'Tower Shields', Shields_str_dex: 'Targes', Shields_str_int: 'Crest Shields' };

/**
 * RePoE's 1.0 dump (2026-12-12) has classes with NO plain variant: every Talisman and Trap base carries a
 * base-type family tag (ezomyte…thebeast), so `pickVariant` found nothing to build the row from. Where every
 * variant of a class, with its family tags removed, has the SAME tags and rolls the SAME pool, the plain
 * variant is that shared signature: add it (no bases of its own) so the row is built from it, and the family
 * variants become its twins (twins.mjs), which name its bases. A class whose families roll different pools
 * is left alone and still warns. Mutates and returns `repoeByBase`.
 */
export function withPlainVariants(repoeByBase) {
  for (const variants of Object.values(repoeByBase)) {
    const sigs = Object.keys(variants ?? {});
    if (!sigs.length || sigs.some((s) => !s.split(',').some(isSpecializer))) continue;
    const plain = new Set(sigs.map((s) => s.split(',').filter((t) => !isSpecializer(t)).join(',')));
    const pools = new Set(sigs.map((s) => poolKey(variants[s])));
    if (plain.size !== 1 || pools.size !== 1) continue;
    variants[[...plain][0]] = { bases: [], mods: variants[sigs[0]].mods };
  }
  return repoeByBase;
}

/** RePoE item class (a mods_by_base.json key) for one of our bases. */
export const classOf = (base) => (base.category === 'Shields' ? SHIELD_CLASS[base.id] : CATEGORY_CLASS[base.category]);

/** Attribute tag a base requires, from its id suffix (Body_Armours_str_int -> str_int_armour). */
export function attributeTag(baseId, cls) {
  const m = baseId.match(/_(str|dex|int)((?:_(?:str|dex|int))*)$/);
  if (!m) return null;
  const combo = (m[1] + m[2]).split('_').filter(Boolean);
  const order = ['str', 'dex', 'int'];
  const sorted = order.filter((a) => combo.includes(a));
  if (cls === 'Shields' || Object.values(SHIELD_CLASS).includes(cls)) return sorted.join('_') + '_shield'; // str_shield, str_dex_shield, ...
  return sorted.join('_') + '_armour'; // str_armour, str_int_armour, ...
}

/**
 * Pick the canonical variant of a class for a base: zero specializer tags, matching attribute tag,
 * most bases as tie-break. `repoeByBase` is RePoE's `mods_by_base.json`.
 */
export function pickVariant(repoeByBase, cls, attrTag) {
  const variants = repoeByBase[cls];
  if (!variants) throw new Error(`RePoE has no class "${cls}"`);
  // An attribute *discriminator* tag, e.g. str_armour / str_dex_armour / str_shield. Shields carry
  // BOTH a *_armour and a *_shield tag, so we only compare within the same suffix kind.
  const DISC = /^(?:str|dex|int)(?:_(?:str|dex|int))*_(armour|shield)$/;
  const kind = attrTag ? (attrTag.endsWith('_shield') ? 'shield' : 'armour') : null;
  const candidates = Object.entries(variants).filter(([sig]) => {
    const tags = sig.split(',');
    if (tags.some(isSpecializer)) return false;
    if (attrTag && !tags.includes(attrTag)) return false;
    // Reject a variant carrying a DIFFERENT attribute of the same kind (e.g. str_dex when we want str).
    if (attrTag && tags.some((t) => DISC.test(t) && t.endsWith('_' + kind) && t !== attrTag)) return false;
    return true;
  });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (b[1].bases?.length || 0) - (a[1].bases?.length || 0));
  return {
    sig: candidates[0][0], variant: candidates[0][1],
    ambiguous: candidates.length > 1,
    alt: candidates.slice(1).map(([s]) => s),
  };
}

/**
 * RePoE's display text, as our data spells it: wiki links unwrapped (`[A|B]` -> B, `[A]` -> A) and
 * numeric ranges collapsed to `#`, so "+(20-29) to maximum Life" reads "+# to maximum Life".
 *
 * Shared for the same reason the rest of this file is: two scripts writing mod `text` by two slightly
 * different rules is a difference a player sees, in a field the pickers search on.
 */
export function cleanText(t) {
  if (t == null) return null;
  return t
    // RePoE writes a few texts HTML-escaped ("&lt;Utility Flask&gt;", 2026-12-19): the characters, `&amp;` last so
    // an escaped escape stays one.
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\[([^\]|]+)\|([^\]]+)\]/g, '$2')
    .replace(/\[([^\]]+)\]/g, '$1')
    .replace(/\((?:[-+]?\d+(?:\.\d+)?)(?:-[-+]?\d+(?:\.\d+)?)?\)/g, '#');
}

/**
 * A mod's spawn weight on a base = the weight of the FIRST tag in the MOD's `spawn_weights` list that
 * the base carries (PoE's first-match convention). Order matters and the encoding is often negative: a
 * rune-pool mod lists the bases it must NOT roll on at weight 0 ahead of its pool tag at weight 1, so
 * `warstaff` appearing before `destruction` is what keeps that mod off a Quarterstaff.
 *
 * NOTE: in the 0.5 game dump these weights are uniformly 1 (or 0) — placeholders. Real NORMAL weights
 * come from community data via weights_overrides.json; the rune pools have none at all, which is why
 * `apply_runes.mjs` substitutes an assumed one and says so.
 */
export function resolveWeight(rm, baseTags) {
  for (const sw of rm.spawn_weights || []) {
    if (baseTags.includes(sw.tag)) return sw.weight;
  }
  return 0;
}
