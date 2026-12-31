// The Atlas crafting page (the maintainer's call, 2026-12-07): it took the Waystones page's place in the menu and holds
// the things a player rolls for map loot. Two parts, picked at the top: the waystone guide (WaystonesView.tsx, a fixed
// guide) and the Precursor Tablet planner (TabletsView.tsx, the full planner's Tablets tab in this page's look). The
// address says which part shows (waystoneView.ts); the tablet planner loads on first use, in its own chunk.
import { useEffect, useState, type ComponentType } from 'react';
import type { Engine } from '../lib/engine.ts';
import type { Rates } from '../lib/currency.ts';
import { servesNewerBuild } from '../lib/engineClient.ts';
import { baseArtUrl } from './art.ts';
import { tierArtUrl } from './waystones.ts';
import { WaystonesView } from './WaystonesView.tsx';
import { ATLAS_PARTS, showAtlasPart, useAtlasPart, type AtlasPart } from './waystoneView.ts';
import { useI18n } from './I18n.tsx';
import type { TabletsViewProps } from './TabletsView.tsx';

/** The tablet planner, fetched the first time its part is shown. A failed fetch says so: after a redeploy, reload. */
function useTabletsView(wanted: boolean): { View: ComponentType<TabletsViewProps> | null; failed: boolean } {
  const [View, setView] = useState<ComponentType<TabletsViewProps> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!wanted || View || failed) return;
    let live = true;
    import('./TabletsView.tsx')
      .then((m) => { if (live) setView(() => m.TabletsView); })
      // The site redeploys daily and renames every chunk: an open tab asks for one that is gone. Either way the cure
      // is a reload; asking the site first keeps a real failure apart from a stale tab in the error reports.
      .catch(async () => { await servesNewerBuild().catch(() => false); if (live) setFailed(true); });
    return () => { live = false; };
  }, [wanted, View, failed]);
  return { View, failed };
}

const PART_ART: Record<AtlasPart, string | undefined> = {
  waystones: tierArtUrl(15),
  tablets: baseArtUrl('Ritual Tablet'),
};

export function AtlasView({ eng, rates, open }: { eng: Engine; rates: Rates; open: boolean }) {
  const T = useI18n();
  const part = useAtlasPart();
  // Once opened, the tablet planner stays mounted, so switching parts keeps what was picked and solved.
  const [tabletsSeen, setTabletsSeen] = useState(false);
  // Set while drawing, not in an effect: React redraws at once with it, and nothing flashes.
  if (open && part === 'tablets' && !tabletsSeen) setTabletsSeen(true);
  const { View, failed } = useTabletsView(tabletsSeen);
  const showTablets = open && part === 'tablets';
  // The one main heading (h1) is the shown page's: a page kept mounted but hidden drops to h2, so search sees one h1.
  const Heading = open ? 'h1' : 'h2';
  return (
    <div className="s-atlas" hidden={!open}>
      <Heading className="s-atlas-title">{T.t('way.tab')}</Heading>
      <p className="s-muted">{T.t('atlas.lede')}</p>
      <div className="s-atlas-switch" role="group" aria-label={T.t('atlas.pick')}>
        {ATLAS_PARTS.map((p) => (
          <button key={p} type="button" className={part === p ? 'on' : ''} aria-pressed={part === p} onClick={() => showAtlasPart(p)}>
            {PART_ART[p] && <img src={PART_ART[p]} alt="" width={44} height={44} loading="lazy" />}
            <span><strong>{T.t(p === 'waystones' ? 'atlas.way' : 'atlas.tab')}</strong><span>{T.t(p === 'waystones' ? 'atlas.way.what' : 'atlas.tab.what')}</span></span>
          </button>
        ))}
      </div>
      <WaystonesView eng={eng} rates={rates} open={open && part === 'waystones'} />
      {tabletsSeen && (
        <div hidden={!showTablets}>
          {T.lang !== 'en' && <p className="s-fine">{T.t('atlas.english')}</p>}
          {View ? <View eng={eng} /> : failed ? <p className="s-error">{T.t('atlas.failed')}</p> : <p className="s-muted">{T.t('atlas.loading')}</p>}
        </div>
      )}
    </div>
  );
}
