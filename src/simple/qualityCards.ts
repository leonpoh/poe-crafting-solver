// What a craft's cards say besides its mods, read off the plan and the game data. Pure: no React.
//
//  - When the plan plays an Exalt under the Omen of Catalysing Exaltation, the base is raised to that quality with that
//    catalyst first. The omen uses the quality up, so the plan puts it back before each such Exalt; the catalysts are
//    already in each move's cost (markovCatalyst.ts). Every other plan's quality is qualityPlan.ts's.
//  - A base that grants a skill, and the Perfect Flux that raises it after the mods.

import type { EngineMarkovResult } from '../lib/engineTypes.ts';
import grantedSkills from '../../data/bases/granted_skills.json' with { type: 'json' };
import { readCatalystPart } from '../lib/stateWords.ts';
import { mainLine } from '../lib/policyPath.ts';
import { usesUpQuality } from '../lib/qualityPlan.ts';
import { CATALYSTS, type Catalyst } from '../../packages/engine/src/quality.ts';

export interface QualityStart {
  readonly catalyst: Catalyst;
  readonly quality: number;
  /** About how many catalysts that takes from no quality (the label's count). */
  readonly uses: number;
}

/** The catalyst to raise the base with before any mods, where the plan uses the quality up (`usesUpQuality`): the one its route plays first, else its most played. */
export function qualityStart(m: EngineMarkovResult): QualityStart | undefined {
  if (!usesUpQuality(m)) return undefined;
  const of = (label: string | undefined): QualityStart | undefined => {
    for (const part of (label ?? '').split(' + ')) {
      const c = readCatalystPart(part);
      const catalyst = c ? CATALYSTS.find((k) => k.name === c.name) : undefined;
      if (c && catalyst) return { catalyst, quality: c.quality, uses: c.uses };
    }
    return undefined;
  };
  for (const st of mainLine(m).steps) {
    const q = of(st.node.action);
    if (q) return q;
  }
  const seen = new Map<string, { q: QualityStart; n: number }>();
  for (const n of m.nodes) {
    const q = of(n.action);
    if (!q) continue;
    const k = `${q.catalyst.id}:${q.quality}`;
    const at = seen.get(k);
    seen.set(k, { q, n: (at?.n ?? 0) + 1 });
  }
  return [...seen.values()].sort((a, b) => b.n - a.n)[0]?.q;
}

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
