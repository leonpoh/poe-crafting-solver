// The crafting simulator page (/simulator/, its HTML is simulator/index.html): SimulatorApp.tsx draws the tool over
// the page's pre-drawn heading; the how-to, the comparison and the questions below it are plain HTML in the page.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { installSiteErrors } from '../lib/siteErrors.ts';
import { installTranslateGuard } from '../lib/translateGuard.ts';
import { isLiveSite } from '../simple/visitId.ts';
import { SimulatorPage } from './SimulatorApp.tsx';
// The simple page's whole stylesheet list, in its order (tokens.test.ts holds it equal): the item box (.ic) is drawn
// by its rules, and a page importing simple.css alone splits it into a file the simple page then loads out of order.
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
import './simulator.css';

// Errors for the owner's page, as on the home page (src/simple/main.tsx).
if (isLiveSite(location.hostname) && !navigator.webdriver) installSiteErrors({ doing: () => 'simulator' });

// Before React draws anything: a page the browser translates must not go blank on React's next update.
installTranslateGuard();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SimulatorPage />
  </React.StrictMode>,
);
