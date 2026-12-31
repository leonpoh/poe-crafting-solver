// "Sick of alt-tabbing?": the line on top of a plan's step cards (and in the Start crafting window) that offers the
// in-game overlay, right where a player follows the plan and would otherwise switch windows (the maintainer's call,
// 2026-12-04, design approved as drawn). "Open this plan in the overlay" shows once this browser has downloaded it.
// A phone can't run the overlay, so there the line sends the Tools page to the player's PC instead.
//
// It shows only once an installer is published (2026-12-05 review: every step card offered a download the Tools page
// called "coming soon"), and not on a phone, where it pushed the move to make below the fold for an app that can't
// run there.
import { useEffect, useState } from 'react';
import { useI18n } from './I18n.tsx';
import { openExtension } from './extensionView.ts';
import { hasOverlay, latestOverlay, onPhone, type OverlayRelease } from './overlayDownload.ts';

/** One look-up per page load, shared by every prompt. */
let released: Promise<OverlayRelease | null> | null = null;
function useReleased(): boolean {
  const [got, setGot] = useState(false);
  useEffect(() => {
    let live = true;
    (released ??= latestOverlay()).then((r) => { if (live) setGot(r !== null); }, () => undefined);
    return () => { live = false; };
  }, []);
  return got;
}

export function OverlayPrompt({ onOpen, inApp }: { onOpen?: (() => Promise<void>) | undefined; inApp?: boolean }) {
  const { t } = useI18n();
  // In the overlay app's own window, off the overlay view (overlay/inApp.ts): one button back to it, this plan on it.
  if (inApp && onOpen) {
    return (
      <div className="s-alttab s-alttab-app">
        <div className="s-alttab-do">
          <button type="button" className="s-secondary" onClick={() => void onOpen()}>{t('tools.stripOpen')}</button>
        </div>
      </div>
    );
  }
  return <WebPrompt onOpen={onOpen} />;
}

function WebPrompt({ onOpen }: { onOpen?: (() => Promise<void>) | undefined }) {
  const { t } = useI18n();
  const [said, setSaid] = useState<string | null>(null);
  const phone = onPhone();
  const got = hasOverlay();
  const out = useReleased();
  const toTools = () => {
    openExtension();
    requestAnimationFrame(() => document.getElementById('tool-overlay')?.scrollIntoView({ block: 'start' }));
  };
  if (phone || (!out && !got)) return null;
  return (
    <div className="s-alttab">
      <div className="s-alttab-say">
        <b>{t('tools.ovAsk')}</b>
        <span>{t('tools.strip')}</span>
      </div>
      <div className="s-alttab-do">
        {!got && <button type="button" className="s-secondary" onClick={toTools}>{t('tools.stripGet')}</button>}
        {got && onOpen && (
          <button type="button" className="s-secondary" onClick={() => void onOpen().then(() => setSaid(t('tools.stripOpened')))}>{t('tools.stripOpen')}</button>
        )}
        {got && <button type="button" className="sc-link" onClick={toTools}>{t('tools.stripAbout')}</button>}
      </div>
      {said && <p className="s-fine s-alttab-note" role="status">{said}</p>}
    </div>
  );
}
