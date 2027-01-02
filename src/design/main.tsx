import React from 'react';
import ReactDOM from 'react-dom/client';
import { I18nProvider } from '../simple/I18n.tsx';
import { DesignApp } from './DesignApp.tsx';
// The simple page's stylesheets, the same list in the same order as src/simple/main.tsx (design.test.ts holds them equal).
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
import './design.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider initial="en">
      <DesignApp />
    </I18nProvider>
  </React.StrictMode>,
);
