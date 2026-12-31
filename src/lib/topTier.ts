// Mods a Profit crafts item always aims for at Tier 1 (the maintainer's call, 2026-12-07: "can relax the T1 if it's
// not skill level or spirit"). Every grade of a Profit crafts item lets its other mods sit lower (Tier 1 to 4 on the
// easiest), but a skill level or Spirit mod is what such an item is bought for, so a lower tier of it is a different,
// cheaper item. Read from the mod's own lines, so a hybrid ("#% increased Armour" + "+# to Spirit") counts too. A
// trap's level mod reads "+# to Level of all Trap Skill Gems" (Skill Gems, not Skills): it is a skill level too.
//
// Pure, no JSON imports: the solve server may import it as TypeScript.

const LINES = [/^\+(#|\d+) to Level of all .*Skill(?:s| Gems)$/, /^\+# to Spirit$/, /^#% increased Spirit$/];

/** Does this mod stay at Tier 1 in every grade of a Profit crafts item? */
export const isTopTierOnly = (mod: { readonly text?: string | null } | undefined): boolean =>
  (mod?.text ?? '').split('\n').some((line) => LINES.some((re) => re.test(line)));
