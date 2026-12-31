# Store listing

Paste into the Chrome Web Store dashboard and addons.mozilla.org. One text for both.

- **Name:** PoE Crafting Solver: fill in trade prices
- **Summary:** the manifest's description.
- **Category:** Chrome: Tools. Firefox: Games & Entertainment.
- **Homepage and support:** https://poecraftingsolver.com/#tools
- **Privacy policy:** https://poecraftingsolver.com/privacy/
- **Language:** English

## Description

> poecraftingsolver.com works out the cheapest way to craft a Path of Exile 2 item. This add-on saves you copying
> prices from the trade site.
>
> Press "Fill in the price" beside a trade link on the site. The add-on makes that one search on the official trade
> site from your own browser, and the average of the 5 cheapest listings goes in the box. You can still change it.
>
> - It searches only when you press the button.
> - One search at a time, at least 4 seconds apart, and it waits whenever the trade site says to.
> - It works on poecraftingsolver.com only. It reads no other page, no tabs and no history.
> - It sends nothing about you anywhere. No account needed.
>
> This product isn't affiliated with or endorsed by Grinding Gear Games in any way.

## Chrome: privacy practices

- **Single purpose:** fill in the price boxes on poecraftingsolver.com from the search each box's trade link opens.
- **`storage`:** keeps when it last searched and any wait the trade site asked for, so it never searches too soon.
- **`https://www.pathofexile.com/*`:** runs the search the player pressed the button for (`/api/trade2/search`, `/api/trade2/fetch`).
- **Remote code:** no.
- **Data usage:** Website content only: public listings' prices, handed to the page the player is on. Tick the three certifications.

## Firefox: notes to reviewer

The package is the source as written. Open https://poecraftingsolver.com, pick any item, and press "Fill in the price"
under "A new base costs": background.js runs one search on www.pathofexile.com/api/trade2 (trade.js) and the page fills the box.
