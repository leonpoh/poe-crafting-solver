// The owner's returning-visitors page (VisitorsApp.tsx, served at /stats; its HTML is visitors.html). Hidden, the
// maintainer's call 2026-12-18: a browser that has no saved owner key is shown the site's own "Page not found" page
// at the same address, so nobody can tell the page is there. The owner enters the key once on a new device at
// /stats#setup; after that the page opens at /stats.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { installTranslateGuard } from '../lib/translateGuard.ts';
import { VisitorsApp, hasSavedKey } from './VisitorsApp.tsx';
// The simple page's whole stylesheet list, in its order (tokens.test.ts holds it equal): a page importing simple.css
// alone split it into a CSS file of its own that the simple page loaded after polish.css, undoing polish.css.
import '../simple/simple.css';
import '../simple/library.css';
import '../simple/polish.css';
import '../simple/recipe.css';
import '../simple/tools.css';
import '../simple/planMap.css';
import '../simple/tips.css';
import '../simple/libraryFrame.css';
import '../simple/profitList.css';
import '../simple/atlas.css';
import '../simple/held.css';
import '../simple/stepcard.css';
import '../simple/average.css';
import '../simple/avoid.css';
import '../simple/fillPrice.css';
import '../simple/findBases.css';
import '../simple/startPicker.css';
import '../simple/startChoice.css';
import '../simple/stepZeroWays.css';
import '../simple/buyItem.css';
import './visitors.css';

if (hasSavedKey() || window.location.hash === '#setup') {
  document.title = 'Returning visitors – PoE Crafting Solver';
  // Before React draws anything: a page the browser translates must not go blank on React's next update.
  installTranslateGuard();
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <VisitorsApp />
    </React.StrictMode>,
  );
} else {
  void showNotFound();
}

/** The site's own 404 page, drawn in place of this one (the address stays /stats). */
async function showNotFound(): Promise<void> {
  try {
    const html = await (await fetch('/404.html')).text();
    document.open();
    document.write(html);
    document.close();
  } catch {
    document.body.textContent = 'Page not found';
  }
}
