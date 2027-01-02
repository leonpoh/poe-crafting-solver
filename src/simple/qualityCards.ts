// What a craft's cards say besides its mods, read off the plan and the game data. Pure: no React.
//
//  - The item's quality is qualityPlan.ts's; an omen's plan raises none first, its cards say when (2027-01-01).
//  - A base that grants a skill, and the Perfect Flux that raises it after the mods.

import grantedSkills from '../../data/bases/granted_skills.json' with { type: 'json' };

export interface SkillStart {
  /** The skills the base can grant, one fixed when it drops, and the level it grants it at. */
  readonly skills: readonly string[];
  readonly level: number;
  /** The Perfect Flux that raises it, the level it raises it to, and its price (undefined: the sheet has none). */
  readonly flux: { readonly name: string; readonly level: number; readonly price?: number };
}

/** A base that grants a skill (the Absent Amulet): the card before any mods, naming it and the Perfect Flux. */
export function skillStart(baseId: string, prices: Readonly<Record<string, number | undefined>>): SkillStart | undefined {
  const b = (grantedSkills.bases as Record<string, { level: number; skills: string[] } | undefined>)[baseId];
  if (!b) return undefined;
  const f = grantedSkills.perfectFlux;
  const price = prices[f.key];
  return { skills: b.skills, level: b.level, flux: { name: f.name, level: f.level, ...(price !== undefined ? { price } : {}) } };
}
