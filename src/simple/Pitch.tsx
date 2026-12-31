// The home page's site name and the ready crafts' costs. The pitch strip that used to sit above the form here was
// taken out on 2026-12-01 (the maintainer's call: it added nothing); the examples gallery below the form still
// reads these costs. Every claim a cost line makes has a row in docs/copy-audit.md.
import { useEffect, useState } from 'react';
import { useI18n } from './I18n.tsx';
import { EXAMPLES, type Example } from './examples.ts';
import { costOf, namedIn, type RecipeCost } from './recipes.ts';
import { fetchLiveCosts, withLive, type LiveCosts } from './recipePrices.ts';

/** The site's name: a name, so it is never translated. */
export const SITE_NAME = 'PoE Crafting Solver';
/** The page's own title, as simple.html writes it (a test holds them together). */
export const PAGE_TITLE = `${SITE_NAME} – PoE2 crafting calculator and planner`;

/**
 * The examples with today's library costs: asked of the server once; until it answers, and if it can't be reached,
 * each keeps what data/simple/recipes.json records (`withLive`).
 */
export function useExampleCosts(load: () => Promise<LiveCosts | null> = fetchLiveCosts): readonly Example[] {
  const [live, setLive] = useState<LiveCosts | null>(null);
  useEffect(() => {
    let on = true;
    void load().then((c) => { if (on) setLive(c); });
    return () => { on = false; };
  }, [load]);
  return withLive(EXAMPLES, live) as readonly Example[];
}

/** An example's cost at its own grade, or null when it has not been worked out. */
export const exampleCost = (ex: Example): RecipeCost | null => costOf(ex.grades[ex.example]);

/** The line under a cost: its grade, that the white base is left out, and the day its prices are from. */
export function CostLine({ ex, cost }: { ex: Example; cost: RecipeCost }) {
  const T = useI18n();
  return (
    <span className="s-fine">
      {T.t('pitch.costLine', { grade: namedIn(T, `grade.${ex.example}`, ex.example), date: cost.pricesOf })}
    </span>
  );
}
