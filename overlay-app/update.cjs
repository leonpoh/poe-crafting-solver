// Keeps the overlay up to date by itself, from our own server (never GitHub releases).
//
// `npm run dist` writes `latest.yml` beside the installer (package.json `build.publish`, a "generic" server at
// https://poecraftingsolver.com/downloads/), and deploy/publish-overlay.sh puts both there. On start, and every few
// hours while it runs, the app reads latest.yml; a newer version downloads in the background (checked against the
// SHA-512 in latest.yml) and installs, silently, when the player next closes the overlay. Nothing is asked of the
// player and nothing changes while they play.
//
// The installer is not code-signed (the maintainer's call, 2026-12-04), so no publisher is named and electron-updater
// skips its signature check; the download comes over HTTPS from our own site and must match latest.yml's hash.
//
// Versions before 0.2.0 have no updater: the page tells those players to download once more (src/overlay/OldOverlayNote.tsx).

'use strict';

/** How often a running overlay looks for a new version. A play session can last all day. */
const EVERY_MS = 4 * 60 * 60 * 1000;

/**
 * Start looking for updates. `updater` is electron-updater's `autoUpdater` (a fake in tests). Only an installed app
 * updates: `npm start` and a build pointed at another site (OVERLAY_SITE) never do. Returns a stop function.
 */
function startUpdates({ updater, packaged, site = process.env.OVERLAY_SITE, every = EVERY_MS, timers = globalThis }) {
  if (!packaged || site) return () => {};
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  // An offline PC or a server hiccup is not worth a message: the next check tries again. Without a listener an
  // updater's 'error' would throw.
  updater.on('error', () => {});
  const check = () => {
    try {
      const p = updater.checkForUpdates();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* tried again at the next check */ }
  };
  check();
  const id = timers.setInterval(check, every);
  return () => timers.clearInterval(id);
}

module.exports = { startUpdates, EVERY_MS };
