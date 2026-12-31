// The big "Join the Discord" banner under the planner's heading (the maintainer's call, 2026-12-16; it replaced the
// menu's small Discord button). Its × hides it for good in this browser; the footer's Report a bug button opens the server's #bug-reports.
import { useState } from 'react';
import { useI18n } from './I18n.tsx';
import { SITE_DISCORD_URL } from './community.ts';

const HIDDEN_KEY = 'simple-discord-banner-hidden';

/** Discord's own mark (its brand kit allows it on a link to a server), filled in the text's colour. */
export const DISCORD_ICON = <path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.4 18.4 0 0 0-5.6 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18a19.9 19.9 0 0 0 6 3l1.3-2a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2a19.8 19.8 0 0 0 6-3c.5-5.1-.8-9.6-3.6-13.6ZM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z" />;

function wasHidden(): boolean {
  try { return localStorage.getItem(HIDDEN_KEY) === '1'; } catch { return false; }
}

/** The server's channels named on the banner, as they are called on Discord. */
const CHANNELS = ['#help', '#profit-crafts', '#bug-reports', '#announcements'] as const;

export function DiscordBanner() {
  const T = useI18n();
  const [hidden, setHidden] = useState(wasHidden);
  if (hidden) return null;
  const hide = () => {
    setHidden(true);
    try { localStorage.setItem(HIDDEN_KEY, '1'); } catch { /* private mode: hidden for this visit only */ }
  };
  const icon = (size: number) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{DISCORD_ICON}</svg>;
  return (
    <section className="s-discord" aria-labelledby="s-discord-h">
      <button className="s-discord-x" onClick={hide} aria-label={T.t('discord.hide')} title={T.t('discord.hide')}>×</button>
      <div className="s-discord-main">
        <span className="s-discord-icon">{icon(36)}</span>
        <div className="s-discord-text">
          <h2 id="s-discord-h">{T.t('discord.title')}</h2>
          <p>{T.t('discord.lede')}</p>
          <ul className="s-discord-chips" aria-label={T.t('discord.channels')}>
            {CHANNELS.map((c) => <li key={c}>{c}</li>)}
          </ul>
        </div>
      </div>
      <a className="s-discord-join" href={SITE_DISCORD_URL} target="_blank" rel="noopener noreferrer">
        {icon(22)}{T.t('discord.join')}
      </a>
    </section>
  );
}
