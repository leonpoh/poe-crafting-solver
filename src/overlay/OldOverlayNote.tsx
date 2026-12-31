// A note inside the in-game overlay for players on version 0.1.0, the one version with no updater.
//
// From 0.2.0 the overlay updates itself from our server (overlay-app/update.cjs), so a later release reaches every
// player with nothing to do. 0.1.0 can't: its players must download once more. The page they see is ours (the app
// loads the live site), so it can tell them. 0.1.0's preload hands the page `window.overlayApp` with no `version`;
// every later one names its version. The note shows only once a newer installer is actually published
// (/downloads/overlay.json), and sends the player to the Tools page in their own browser (the app opens every link
// that leaves the overlay there), which explains the Windows warning before the download.
import { useEffect, useState } from 'react';
import { useI18n } from '../simple/I18n.tsx';
import { latestOverlay } from '../simple/overlayDownload.ts';

/** The version with no updater. A page that sees the app but no version is running in it. */
export const NO_UPDATER = '0.1.0';

/** The version of the overlay app this page runs in, or null outside it. */
export function overlayVersion(w: unknown = typeof window === 'undefined' ? undefined : window): string | null {
  const app = (w as { overlayApp?: { version?: unknown } } | undefined)?.overlayApp;
  if (!app || typeof app !== 'object') return null;
  return typeof app.version === 'string' && app.version !== '' ? app.version : NO_UPDATER;
}

/** Is version `a` newer than `b`? Plain X.Y.Z; anything else is never newer. */
export function isNewer(a: string, b: string): boolean {
  const pa = /^(\d+)\.(\d+)\.(\d+)$/.exec(a);
  const pb = /^(\d+)\.(\d+)\.(\d+)$/.exec(b);
  if (!pa || !pb) return false;
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d !== 0) return d > 0;
  }
  return false;
}

export function OldOverlayNote({ fetcher }: { fetcher?: typeof fetch }) {
  const T = useI18n();
  const [latest, setLatest] = useState<string | null>(null);
  const [later, setLater] = useState(false);
  const mine = overlayVersion();

  useEffect(() => {
    if (mine !== NO_UPDATER) return;
    let live = true;
    void latestOverlay(fetcher).then((r) => { if (live && r && isNewer(r.version, mine)) setLatest(r.version); });
    return () => { live = false; };
  }, [mine, fetcher]);

  if (mine !== NO_UPDATER || latest === null || later) return null;
  return (
    <div className="ov-old" role="status">
      <p className="ov-say"><b>{T.t('ov.oldTitle', { version: latest })}</b></p>
      <p className="ov-fine">{T.t('ov.oldWhy')}</p>
      <div className="ov-choices">
        <a className="s-primary ov-choice" href={`${window.location.origin}/#tools`} target="_blank" rel="noreferrer">{T.t('ov.oldGet')}</a>
        <button type="button" className="ov-choice" onClick={() => setLater(true)}>{T.t('ov.oldLater')}</button>
      </div>
    </div>
  );
}
