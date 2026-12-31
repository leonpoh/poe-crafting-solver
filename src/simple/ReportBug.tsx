// The footer's big "Report a bug" button (the maintainer's call, 2026-12-17): it opens the site's Discord in its
// #bug-reports channel, in a new tab. Discord can't be handed the craft the way a GitHub issue link could, so the click
// first copies a short description of the craft on screen (`craft`), and the line under the button says so.
import { useState } from 'react';
import { useI18n } from './I18n.tsx';
import { BUG_REPORT_URL } from './community.ts';

const BUG_ICON = (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M8 7a4 4 0 0 1 8 0" /><rect x="7" y="7" width="10" height="12" rx="5" />
    <path d="M12 11v8M3 13h4M17 13h4M4 8l3 2M20 8l-3 2M4 19l3-2M20 19l-3-2" />
  </svg>
);

/** `craft`: read on click, so the text describes the craft as it is then. */
export function ReportBug({ craft }: { craft: () => string }) {
  const T = useI18n();
  const [copied, setCopied] = useState(false);
  const copy = (): void => {
    // The link opens whatever happens here: a browser that refuses the clipboard still reaches the channel.
    try {
      void navigator.clipboard?.writeText(craft()).then(() => setCopied(true), () => { /* not copied: the note stays as it was */ });
    } catch { /* no clipboard in this browser */ }
  };
  return (
    <div className="s-bug">
      <a className="s-bug-btn" href={BUG_REPORT_URL} target="_blank" rel="noopener noreferrer" onClick={copy}>
        {BUG_ICON}{T.t('bug.button')}
      </a>
      <p role="status">{copied ? T.t('bug.copied') : T.t('bug.note')}</p>
    </div>
  );
}
