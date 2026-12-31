// Craft of Exile's PoE2 data (poec_data.json): our base -> its base name, and a tier's weight on it.
// Shared by apply_weights.mjs (a tier poe2db lists only as a placeholder) and apply_coe_weights.mjs (a tier whose
// weight is still an assumption).

const COE_CLASS = {
  Amulets: 'Amulet', Rings: 'Ring', Belts: 'Belt', Quivers: 'Quiver', Bows: 'Bow', Crossbows: 'Crossbow',
  Foci: 'Focus', Sceptres: 'Sceptre', Spears: 'Spear', Quarterstaves: 'Warstaff', Talismans: 'Talisman',
  OneHand_Maces: 'One Hand Mace', TwoHand_Maces: 'Two Hand Mace', Wands: 'Wand', Staves: 'Staff',
  Body_Armours: 'Body Armour', Boots: 'Boots', Gloves: 'Gloves', Helmets: 'Helmet', Shields: 'Shield',
};
const ELEMENT = { fire: 'Fire', cold: 'Ice', lightning: 'Lightning', chaos: 'Chaos', physical: 'Physical' };

/** Craft of Exile's name for our base ("Body Armour (STR/INT)", "Fire Wand", …), or null where it has none. */
export function coeBaseName(base) {
  const cls = COE_CLASS[base.category];
  if (!cls || base.id.endsWith('_cannon')) return null; // CoE has no Trarthan Cannon row
  const el = /_(fire|cold|lightning|chaos|physical)$/.exec(base.id);
  if (el && (base.category === 'Wands' || base.category === 'Staves')) return `${ELEMENT[el[1]]} ${cls}`;
  const attr = /_((?:str|dex|int)(?:_(?:str|dex|int))*)$/.exec(base.id);
  return attr ? `${cls} (${attr[1].toUpperCase().replace(/_/g, '/')})` : cls;
}

const words = (t) => String(t ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * `(base, mod, tier) => weight | undefined`: Craft of Exile's weight for the same side, wording and item level on
 * the matching base, where it has a real one (> 1). `coe` is the parsed file, or null (then never a weight).
 */
export function coeIndex(coe) {
  if (!coe) return () => undefined;
  const coeBaseId = new Map(coe.bases.seq.map((b) => [b.name_base, b.id_base]));
  const coeMods = coe.modifiers.seq.filter((m) => m.affix === 'prefix' || m.affix === 'suffix');
  return (base, mod, tier) => {
    const bid = coeBaseId.get(coeBaseName(base) ?? '');
    if (!bid) return undefined;
    for (const m of coeMods) {
      if (m.affix !== mod.type || words(m.name_modifier) !== words(mod.text)) continue;
      const t = coe.tiers[m.id_modifier]?.[bid]?.find((x) => Number(x.ilvl) === tier.ilvl);
      const w = Number(t?.weighting);
      if (w > 1) return w;
    }
    return undefined;
  };
}
