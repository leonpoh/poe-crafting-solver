// What the old Profit crafts address (`#profit-crafts`) shows since 2026-12-29 (the maintainer's call): profit crafts are
// posted in the Discord's #profit-crafts channel, so more players join. The menu and the footer open the channel
// themselves; this page is for links already out there. The list it replaced is still RecipeLibrary's `profitView`.
import { useI18n } from './I18n.tsx';
import { DISCORD_ICON } from './DiscordBanner.tsx';
import { PROFIT_CRAFTS_URL } from './community.ts';

const icon = (size: number) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{DISCORD_ICON}</svg>;

export function ProfitOnDiscord() {
  const { t } = useI18n();
  return (
    <section className="lib" aria-labelledby="profit-title">
      <div className="lib-head"><h1 id="profit-title">{t('nav.profit')}</h1></div>
      <section className="s-discord" aria-labelledby="profit-moved">
        <div className="s-discord-main">
          <span className="s-discord-icon">{icon(36)}</span>
          <div className="s-discord-text">
            <h2 id="profit-moved">{t('profit.onDiscord')}</h2>
            <p>{t('profit.onDiscordLede')}</p>
          </div>
        </div>
        <a className="s-discord-join" href={PROFIT_CRAFTS_URL} target="_blank" rel="noopener noreferrer">{icon(22)}{t('profit.openChannel')}</a>
      </section>
    </section>
  );
}
