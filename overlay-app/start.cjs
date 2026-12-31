// The start screen's one form: open a plan from its share link (the main process checks it is one).
'use strict';
document.getElementById('open').addEventListener('submit', (e) => {
  e.preventDefault();
  const link = document.getElementById('link').value.trim();
  if (!/^https:\/\/\S+[?&]c=/.test(link)) {
    document.getElementById('say').textContent = 'That is not a plan link. On the website, press "Share this craft" on a plan and paste the link here.';
    return;
  }
  window.overlayApp.openPlan(link);
});
