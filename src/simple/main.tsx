import React from 'react';
import ReactDOM from 'react-dom/client';
import { SimpleApp } from './SimpleApp';
import { I18nProvider } from './I18n.tsx';
import { GameTextLayer } from './GameTextLayer.tsx';
import { initialLang, loadCatalog } from '../lib/i18n.ts';
import { servesNewerBuild } from '../lib/engineClient.ts';
import { initSentry } from '../lib/sentry.ts';
import { installSiteErrors } from '../lib/siteErrors.ts';
import { installTranslateGuard } from '../lib/translateGuard.ts';
import { STEP, visitSteps } from './visitSteps.ts';
import { isLiveSite } from './visitId.ts';
import './simple.css';
import './library.css';
import './polish.css';
import './recipe.css';
import './tools.css';
import './planMap.css';
import './tips.css';
import './libraryFrame.css';
import './profitList.css';
import './atlas.css';
import './held.css';
import './stepcard.css';
import './average.css';
import './avoid.css';
import './fillPrice.css';
import './findBases.css';
import './startPicker.css';
import './startChoice.css';
import './stepZeroWays.css';
import './buyItem.css';

// Error reports (off unless the build had VITE_SENTRY_DSN: src/lib/sentry.ts). Loaded after the page, in its own chunk.
initSentry();

// Errors for the owner's page (src/lib/siteErrors.ts), on the real site only and not from a scripted browser.
if (isLiveSite(location.hostname) && !navigator.webdriver) {
  installSiteErrors({ doing: () => (/^#(?:library|my-crafts|profit-crafts)/.test(location.hash) ? 'library' : location.hash.length > 1 ? 'other' : visitSteps.at() >= STEP.plan ? 'plan' : 'form') });
}

// Before React draws anything: a page the browser translates must not go blank on React's next update.
installTranslateGuard();

// Visitor counts, for the site's owner only (Cloudflare Web Analytics: no cookies, nothing shown on the
// page). Only on the real site, so local development is never counted. The token is public by design.
const CF_BEACON_TOKEN = '5771f669bb1e4e549e331538d88fa2b4';
if (/(^|\.)poecraftingsolver\.com$/.test(location.hostname)) {
  const s = document.createElement('script');
  s.defer = true;
  s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  s.dataset.cfBeacon = JSON.stringify({ token: CF_BEACON_TOKEN });
  document.head.appendChild(s);
}

// The visit's language (?lang=, else this device's choice, else the browser's), its catalog fetched before the first
// draw so the page never flashes English first. A catalog that fails to load leaves the page in English, and says so.
const lang = initialLang();
void loadCatalog(lang, { newerBuild: () => servesNewerBuild() }).then((got) => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <I18nProvider initial={got.lang} catalog={got.catalog} failed={got.failed}>
        <SimpleApp />
        <GameTextLayer />
      </I18nProvider>
    </React.StrictMode>,
  );
});
