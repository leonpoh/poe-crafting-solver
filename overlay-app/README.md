# PoE Crafting Overlay (Windows)

A small always-on-top window that shows a plan's step cards from the website over Path of Exile 2. The player uses
an orb, hovers the item and presses **Alt+S**: the overlay presses the game's own copy key (Ctrl+Alt+C) once, the
game copies the item's text, and the overlay moves to the card that item is on. Pressing Ctrl+Alt+C (or Ctrl+C) by
hand works the same. The window shows while the game is in front and hides in other programs; Esc goes back to the
game; the tray icon has Settings (both keys, the game's window title) and Quit.

**What it never does**: it reads no game memory, network traffic or screen, clicks nothing and plays no move. The
only key it presses is the game's copy key, once per press of Alt+S, and only while the game is in front.

How it works and why: `docs/engineering-notes.md`, "The in-game overlay and the Tools page".

- `main.cjs` — the window (always on top, over Windowed Fullscreen), the
  `poe-crafting-overlay://` link, the keys, the tray and Settings, the saved window size and last plan.
- `clip.cjs` — the clipboard watch (every 250 ms): each new text once, awaiting the read (a promise in Electron 45).
- `keys.cjs` — the keys (Alt+S check, Ctrl+Shift+O show/hide) and the saved settings, each field checked.
- `copy.cjs` — the check key: lets go of its modifiers, then one Ctrl+Alt+C (uiohook-napi).
- `game.cjs` — which window is in front (user32 through koffi): show/hide and arm the check key; Esc back to the game.
- `settings.html` / `settings.cjs` / `preload-settings.cjs` — the Settings window.
- `rules.cjs` — what it accepts: item text, plan links on our site only. Tested by `npm test` without a window.
- `update.cjs` — updates the app from our server (`/downloads/latest.yml`): checks on start and every 4 hours,
  installs when the player closes it. Only an installed build updates; `npm start` never does. Tested by `npm test`.
- `preload.cjs` — tells the page the app's version, and hands a copied item to the page (`overlay:copy`, read by `src/overlay/OverlayBridge.tsx`).
- `start.html` — the first screen, before a plan is opened.

## Build the installer (on Windows)

```bash
cd overlay-app
npm ci
npm test
npm run dist        # release/: poe-crafting-overlay-setup-<version>.exe, its .blockmap, and latest.yml
```

Raise `version` in `package.json` for each release: the file name carries it, the server caches each file for a
year, and installed overlays update only to a HIGHER version. Try it against a local site with `set OVERLAY_SITE=http://localhost:4173` then `npm start`.

## Publish

Copy the `.exe`, its `.exe.blockmap` and `latest.yml` from `release/` into one folder on the server and run
`deploy/publish-overlay.sh <the .exe>` (see `deploy/README.md`). The Tools page shows the new download within 5
minutes, and every installed overlay from 0.2.0 on picks it up within about 4 hours and installs it when the player
next closes it. Players still on 0.1.0 (no updater) see a note in the overlay asking them to download once more.

The installer is not code-signed (the maintainer's call, 2026-12-04): Windows SmartScreen says "Windows protected
your PC" the first time; "More info", then "Run anyway". The Tools page says so.

## Check it in Electron first (any PC, before each release)

`npm test` runs without Electron, and 0.1.0 shipped unable to read the clipboard because of it. Start the app itself
(`npm start`; on Linux `xvfb-run -a npx electron --no-sandbox .`), open a plan, put an item's text on the clipboard and
see the strip say "Your item is on this card".

## Manual check on a Windows PC (before each release)

The cloud can't run Windows or the game, so these are checked by hand:

1. Run the installer. SmartScreen warns: "More info" → "Run anyway" works. The overlay opens on its start screen.
2. Start Path of Exile 2 in **Windowed Fullscreen**. The overlay stays on top of the game.
3. On the website (desktop), open a plan. The step cards say "Sick of alt-tabbing?"; after downloading, "Open this
   plan in the overlay" appears. Press it: the browser asks to open PoE Crafting Overlay; allow it. The plan opens
   in the overlay showing only the step cards.
4. In the game, hover the white base and press **Alt+S**: the strip says your item is on this card. The game must
   not open anything else (no chat, no skill): only the copy happens.
5. Use the step's orb, hover the item, press Alt+S: the cards move to the card the item is now on. Try one
   outcome off the plan: the strip says so and offers to plan from this item.
6. Press **Ctrl+Alt+C** yourself, then plain **Ctrl+C**: both still follow (plain Ctrl+C may say it isn't sure on
   items with shared stats).
7. Copy another item (a ring on a wand plan): the strip says it isn't your item, the cards don't move.
8. **Ctrl+Shift+O** hides and shows the overlay. Drag it by its thin top bar, resize it, close it, reopen it: same
   place, same plan. The minimise and close buttons sit at the bar's right end. A first start of 0.3.0 opens small
   (760x300), not at 0.2.0's saved size.
15. Use the step's orb, then click the tile of the result you got: the card moves to that result's step. **Back**
    goes back one. A tile with a picture shows the item's sockets and runes.
16. In the overlay, click "How to use it (guide)" in the footer, plan a craft there, press "Open this plan in the
    overlay": the same window shows that plan as the small card. Then, with the overlay open, press the same button in
    the browser: the open overlay shows the plan over the browser (no second overlay starts).
9. Click a trade link on a card: it opens in your browser, not in the overlay.
10. Copy a plan link from the website (Share this craft) while the overlay runs: it opens that plan.
11. Alt-tab to the browser: the overlay hides, and Alt+S does what it normally does there. Back in the game, the
    overlay comes back and Alt+S checks again.
12. Click into the overlay (a card), press **Esc**: the game gets the focus back (you can move and use skills).
13. Tray icon → Settings: set the check key to Alt+Q, Save. Alt+Q checks; Alt+S no longer does. The strip says
    "press Alt+Q". Set it back. Try the same key for both: it refuses.
14. Run the game as administrator: note whether Alt+S still reaches it (Windows may block key presses from a
    program with fewer rights) and what the overlay shows.
11. **Updates** (once, when releasing a version after 0.2.0): with the previous version installed and running,
    publish the new one, restart the overlay, wait a minute, close it, wait ten seconds, reopen it. Windows' Apps
    list (Settings, Apps) shows the new version. With 0.1.0 installed, opening a plan shows the "new version" note.
