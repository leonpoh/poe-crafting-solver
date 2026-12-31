# The price add-on

A browser extension (Chrome and Firefox) that puts trade prices in the site's price boxes. A player presses "Fill in
the price" beside a trade link; the add-on runs that link's own search once, from the player's browser, and hands the
listings' prices back; the page fills the box with the average of the cheapest five (`src/lib/listingPrice.ts`).

It never searches by itself (the maintainer's call, 2026-12-26). It works on poecraftingsolver.com only.

| File | What it does |
|---|---|
| `content.js` | On our site: says the add-on is there, passes a search on and its answer back (`src/lib/priceHelper.ts`) |
| `background.js` | Takes searches from our site only, keeps the trade site's limits across restarts |
| `trade.js` | The search and its listings, one at a time, 4 s apart, waiting whenever the trade site says so |

## Try it

Chrome: `chrome://extensions`, Developer mode, Load unpacked, this folder. Firefox: `about:debugging`, This Firefox,
Load Temporary Add-on, `manifest.json`. It also runs on `http://localhost` when loaded this way.

## Publish it

1. Raise `version` in `manifest.json`, then `npm run package-extension`: two zips in `extension-dist/`.
2. Upload the Chrome zip at the Chrome Web Store developer dashboard ($5 once) and the Firefox zip at
   addons.mozilla.org. The words for both are in `store/listing.md`. The Firefox package declares `websiteContent`
   (`data_collection_permissions`), since the page can send a price to our server when the player saves it.
3. Once a store lists it, put its address in `data/simple/price-extension.json`: the Tools page and the base price
   box then offer it. Empty links show "Coming soon" on the Tools page and nothing elsewhere.
