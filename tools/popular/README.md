# Popular rare items

What the most popular builds wear in each gear slot, and which prefixes and suffixes they look for: the list the
solver can then price, one craft per build and slot.

1. **Read** (in Chrome, on the maintainer's machine): open `https://poe.ninja/poe2/builds/<league>`, paste
   `collect.js` into the DevTools console, then run `popularReads({ classes: 6, skillsPerClass: 2, perBuild: 20 })`.
   It walks the league's most popular ascendancies, each one's most used skills on poe.ninja's own Skills filter, and
   the top characters of each (one request every 4 s), then downloads `popular-reads-<league>-<date>.json`.
   poe.ninja's pages sit behind a Cloudflare human check, so this can't run from a server or the cloud.
2. **Summarise**: `npx tsx tools/popular/run.mjs popular-reads-….json --md report.md` writes
   `data/popular/<league>.json` and a readable report: per build and slot, how many wear a rare or a unique, the bases,
   the **must-have** mods (on 70% or more of the rares there) and the **optional** pool (10% or more), with median tiers
   and a solver link for the slot's craft (1 div placeholder base price: a blank one counts new bases as free).

Known limits: poe.ninja's "Skills" filter counts every skill a character uses, so a build's "skill" can be a buff
(Engage, Herald of Chayula) rather than the one doing the damage, and the same character can sit in two builds of its
class. The answers read are undocumented and have changed shape before (2026-12-06, 2026-12-18).
