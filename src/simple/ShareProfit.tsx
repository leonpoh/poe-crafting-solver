// "Share it in #profit-crafts" on the "Sell it?" card (the maintainer's call, 2026-12-29), once a saved price beats the
// cost: it opens the Discord channel in a new tab. Discord can't be handed the craft, so the click first copies it.
import { useState } from 'react';
import { useI18n } from './I18n.tsx';
import { DISCORD_ICON } from './DiscordBanner.tsx';
import { PROFIT_CRAFTS_URL } from './community.ts';

/** The craft as a Discord message, in English as the channel is. `what`: the base and its mods, a line each. */
export function profitText({ what, link, cost, atMost, price, profit, often }: {
  what: string; link: string; cost: string; atMost: boolean; price: string; profit: string;
  /** How many crafts in ten come out at least as good as the result priced; absent when they all land it. */
  often?: number | undefined;
}): string {
  return [
    what,
    `Costs ${atMost ? 'at most' : 'about'} ${cost} to craft`,
    `Sells for about ${price} (cheapest on trade)`,
    `Profit: ${atMost ? 'at least' : 'about'} ${profit}`,
    ...(often !== undefined && often < 10 ? [`About ${often} in 10 crafts come out at least this good`] : []),
    `Plan: ${link}`,
  ].join('\n');
}

export function ShareProfit({ text }: { text: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const copy = (): void => {
    // The link opens whatever happens here: a browser that refuses the clipboard still reaches the channel.
    try {
      void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => { /* not copied: the note stays as it was */ });
    } catch { /* no clipboard in this browser */ }
  };
  return (
    <div className="s-pc-share">
      <a className="s-discord-join" href={PROFIT_CRAFTS_URL} target="_blank" rel="noopener noreferrer" onClick={copy}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{DISCORD_ICON}</svg>{t('pc.shareCraft')}
      </a>
      <p role="status">{t(copied ? 'pc.shareCopied' : 'pc.shareNote')}</p>
    </div>
  );
}
