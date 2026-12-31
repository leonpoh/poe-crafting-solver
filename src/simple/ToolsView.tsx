// The Tools page (`#tools`, and `#price-check-extension` from before): the free add-ons that work with a plan, where
// to get them (the maintainer's call, 2026-12-04, design approved as drawn).
//
//  - The in-game overlay (overlay-app/): the plan's step cards over the game, moving on when the player copies the
//    item. Windows only. Its installer is served from the site (/downloads/, overlayDownload.ts); until one is
//    published the card says it is on its way. It is not code-signed at launch, so Windows SmartScreen warns the
//    first time: the card says what to press (the maintainer's call, 2026-12-04).
//  - The price add-on (extension/, back on 2026-12-26, the maintainer's call): "Fill in the price" beside every trade
//    link. It comes from the browsers' own stores only (data/simple/price-extension.json); until one lists it the card
//    says it is on its way.
import { useEffect, useRef, useState } from 'react';
import { useI18n } from './I18n.tsx';
import { hasCheckKey } from '../overlay/checkKey.ts';
import { STORE_LINKS } from './extensionStores.ts';
import { useFiller } from './FillPrice.tsx';
import { latestOverlay, markOverlayGot, onPhone, sendToolsLink, type OverlayRelease } from './overlayDownload.ts';

export function ToolsView({ open }: { open: boolean }) {
  const T = useI18n();
  const { t } = T;
  const [release, setRelease] = useState<OverlayRelease | null | undefined>(undefined);
  const [sent, setSent] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (open) title.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open || release !== undefined) return;
    let live = true;
    void latestOverlay().then((r) => { if (live) setRelease(r); });
    return () => { live = false; };
  }, [open, release]);
  const filler = useFiller();
  const phone = onPhone();
  // The steps name the check key only once the download is a version that has it (0.3.0 on).
  const keyed = release ? hasCheckKey(release.version) : false;

  // The one main heading (h1) is the shown page's: a page kept mounted but hidden drops to h2, so search sees one h1.
  const Heading = open ? 'h1' : 'h2';
  return (
    <section className="s-ext s-tools" hidden={!open} aria-labelledby="ext-title">
      <Heading id="ext-title" ref={title} tabIndex={-1}>{t('tools.title')}</Heading>
      <p className="s-muted">{t('tools.lede')}</p>

      <div className="s-tools-grid">
        <div className="s-card s-tool" id="tool-overlay">
          <h2>{t('tools.ovTitle')}</h2>
          <p><b>{t('tools.ovAsk')}</b> {t('tools.ovWhat')}</p>
          <ol className="s-ext-list">
            <li>{t('tools.ov1')}</li>
            <li>{t('tools.ov2')}</li>
            <li>{t(keyed ? 'tools.ov3Key' : 'tools.ov3')}</li>
          </ol>
          {phone ? (
            <div className="s-tool-get">
              <button type="button" className="s-primary" onClick={() => void sendToolsLink().then(setSent)}>{t('tools.ovSend')}</button>
              <p className="s-fine" role="status">{sent ? t('tools.ovSent') : t('tools.ovPhone')}</p>
            </div>
          ) : release ? (
            <div className="s-tool-get">
              <a className="s-primary" href={release.file} download onClick={markOverlayGot}>{t('tools.ovGet')}</a>
              <span className="s-fine">{t('tools.ovVersion', { version: release.version })}</span>
            </div>
          ) : (
            <p role="status">{release === null ? t('tools.ovSoon') : t('tools.ovLooking')}</p>
          )}
          <p className="s-tool-warn">{T.t('tools.ovWarn')}</p>
          <p className="s-fine">{t(keyed ? 'tools.ovReadsKey' : 'tools.ovReads')}</p>
        </div>

        <div className="s-card s-tool" id="tool-prices">
          <h2>{t('tools.fpTitle')}</h2>
          <p><b>{t('tools.fpAsk')}</b> {t('tools.fpWhat')}</p>
          <ol className="s-ext-list">
            <li>{t('tools.fp1')}</li>
            <li>{t('tools.fp2')}</li>
          </ol>
          {filler ? <p role="status">{t('tools.fpOn')}</p>
            : phone ? <p role="status">{t('tools.fpPhone')}</p>
              : STORE_LINKS.length > 0 ? (
                <div className="s-tool-get">
                  {STORE_LINKS.map((s) => <a key={s.k} className="s-primary" href={s.url} target="_blank" rel="noopener noreferrer">{t(s.k === 'chrome' ? 'tools.fpChrome' : 'tools.fpFirefox')} ↗</a>)}
                </div>
              ) : <p role="status">{t('tools.fpSoon')}</p>}
          <p className="s-fine">{t('tools.fpReads')}</p>
        </div>
      </div>
    </section>
  );
}
