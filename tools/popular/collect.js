/* global window, document */
// Popular rare items, step 1: read the most popular builds' characters off poe.ninja, IN A REAL BROWSER.
//
// poe.ninja's builds pages and their /api/protected/ answers sit behind a Cloudflare human check that no script from a
// server passes (checked 2026-12-18: the cloud gets 403, Claude's own browser pane stays on "Just a moment..."). So this
// runs inside a poe.ninja builds page the maintainer has open in Chrome: paste it into the DevTools console (or run it
// through the browser tools) on https://poe.ninja/poe2/builds/<league>. It asks only what the page itself asks, one
// request every `gapMs`, and saves one JSON file (Downloads) for tools/popular/run.mjs.
//
// What it reads (poe.ninja's undocumented answers, as found 2026-12-18; they have changed before):
//  - the league's classes by share:            /poe2/api/data/build-index-state  (JSON)
//  - each class's most popular main skills:    the page's own "Skills" filter list (li[data-filter-dimension="skills"]),
//                                              read from the class's list page loaded in a hidden frame
//  - a build's characters, in the list order:  the page's own search address + &class=<ascendancy>&skills=<skill>
//                                              (protobuf: the "name" and "account" columns, decoded below)
//  - each character's gear:                    /api/protected/characters/poe2/builds/<hash>/character?account&name&overview
//
// One build = ascendancy + main skill (the maintainer's call, 2026-12-07). Options: popularReads({ classes: 6,
// skillsPerClass: 2, perBuild: 20, gapMs: 4000 }). Progress is on window.__popular; the result is downloaded and returned.
(function () {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // A schema-free protobuf reader: enough to find the search answer's string columns.
  function decode(b, s = 0, e = b.length, depth = 0) {
    const out = [];
    let i = s;
    const vint = () => { let x = 0; let m = 1; let c; do { c = b[i++]; x += (c & 127) * m; m *= 128; } while (c & 128); return x; };
    while (i < e) {
      const k = vint(); const f = Math.floor(k / 8); const w = k & 7;
      if (f === 0) throw new Error('field 0');
      if (w === 0) out.push([f, vint()]);
      else if (w === 2) {
        const l = vint(); if (i + l > e) throw new Error('overrun');
        const sub = b.subarray(i, i + l); i += l;
        let str = null; try { str = new TextDecoder('utf-8', { fatal: true }).decode(sub); } catch { /* bytes */ }
        let d = null; if (depth < 8) { try { d = decode(sub, 0, sub.length, depth + 1); } catch { /* not a message */ } }
        out.push([f, d && !(str !== null && /^[\x20-\x7e]+$/.test(str) && l < 60) ? d : (str ?? null)]);
      } else if (w === 5) { i += 4; out.push([f, null]); } else if (w === 1) { i += 8; out.push([f, null]); } else throw new Error(`wire type ${w}`);
    }
    if (i !== e) throw new Error('length');
    return out;
  }
  /** A search answer's characters, in the list's order: the string columns named "name" and "account" (field 12, values 7). */
  function charactersOfSearch(buf) {
    const top = decode(new Uint8Array(buf))[0][1];
    const col = (name) => (top.find(([f, v]) => f === 12 && Array.isArray(v) && v.some(([g, x]) => g === 1 && x === name))?.[1] ?? [])
      .filter(([g]) => g === 7).map(([, x]) => String(x ?? ''));
    const names = col('name'); const accounts = col('account');
    return names.map((name, i) => ({ name, account: accounts[i] ?? '' })).filter((c) => c.name && c.account);
  }

  async function skillsOf(league, cls) {
    const f = document.createElement('iframe');
    f.style.cssText = 'width:1200px;height:900px;position:fixed;left:-3000px;top:0';
    f.src = `/poe2/builds/${league}?class=${encodeURIComponent(cls).replace(/%20/g, '+')}`;
    document.body.appendChild(f);
    try {
      for (let k = 0; k < 40; k++) {
        await sleep(500);
        const li = [...(f.contentDocument?.querySelectorAll('li[data-filter-dimension="skills"]') ?? [])];
        if (li.length) {
          return li.map((x) => ({ skill: x.getAttribute('data-filter-key') ?? '', percent: Number.parseFloat(x.querySelector('.filter-percentage')?.textContent ?? '') }))
            .filter((x) => x.skill && Number.isFinite(x.percent)).sort((a, b) => b.percent - a.percent);
        }
      }
      return [];
    } finally { f.remove(); }
  }

  async function popularReads(opts = {}) {
    const { classes = 6, skillsPerClass = 2, perBuild = 20, gapMs = 4000, download = true } = opts;
    const league = /^\/poe2\/builds\/([^/?#]+)/.exec(window.location.pathname)?.[1];
    if (!league) throw new Error('open a poe.ninja builds list first (https://poe.ninja/poe2/builds/<league>)');
    const search = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/api\/protected\/poe2\/builds\/[0-9a-f]+\/search\?/.test(n));
    if (!search) throw new Error('the page has not loaded its builds list yet: reload it and try again');
    const hash = /builds\/([0-9a-f]+)\/search/.exec(search)[1];
    const overview = new URL(search).searchParams.get('overview');
    const st = (window.__popular = { league, phase: 'classes', done: 0, total: 0, errors: [] });

    const index = await (await fetch('/poe2/api/data/build-index-state')).json();
    const lb = index.leagueBuilds.find((x) => x.leagueUrl === league);
    const topClasses = [...(lb?.statistics ?? [])].sort((a, b) => b.percentage - a.percentage).slice(0, classes);
    const builds = [];
    for (const c of topClasses) {
      st.phase = `skills of ${c.class}`;
      const skills = (await skillsOf(league, c.class)).slice(0, skillsPerClass);
      for (const s of skills) builds.push({ className: c.class, classShare: c.percentage, skill: s.skill, skillPercent: s.percent });
      await sleep(gapMs);
    }
    const plan = [];
    for (const b of builds) {
      st.phase = `list of ${b.className} · ${b.skill}`;
      const q = `&class=${encodeURIComponent(b.className)}&skills=${encodeURIComponent(b.skill)}`;
      const res = await fetch(search.split('&class=')[0] + q);
      const chars = res.ok ? charactersOfSearch(await res.arrayBuffer()) : [];
      b.share = b.classShare * b.skillPercent / 100; // the build's share of the league: class share x skill share in it
      b.listed = chars.length;
      for (const ch of chars.slice(0, perBuild)) plan.push({ ...ch, className: b.className, skill: b.skill });
      await sleep(gapMs);
    }
    st.phase = 'characters'; st.total = plan.length;
    const characters = [];
    const seen = new Map();
    for (const p of plan) {
      const key = `${p.account}/${p.name}`;
      const had = seen.get(key);
      if (had) { characters.push({ ...had, skill: p.skill }); st.done++; continue; } // one character, two builds
      try {
        const u = `/api/protected/characters/poe2/builds/${hash}/character?account=${encodeURIComponent(p.account)}&name=${encodeURIComponent(p.name)}&overview=${encodeURIComponent(overview)}&timeMachine=`;
        const r = await fetch(u);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json();
        const keep = ['name', 'typeLine', 'baseType', 'ilvl', 'frameType', 'rarity', 'mods', 'implicitMods', 'explicitMods',
          'fracturedMods', 'desecratedMods', 'runeMods', 'craftedMods', 'corrupted', 'sanctified', 'inventoryId'];
        const items = (j.items ?? []).map((x) => x?.itemData).filter(Boolean).map((it) => {
          const o = {}; for (const k of keep) if (it[k] !== undefined) o[k] = it[k];
          if (Array.isArray(it.socketedItems)) o.socketedItems = it.socketedItems.map((x) => ({ name: x?.name, baseType: x?.baseType, typeLine: x?.typeLine }));
          return o;
        });
        const c = { who: key, className: j.class ?? p.className, skill: p.skill, level: j.level, items };
        seen.set(key, c);
        characters.push(c);
      } catch (e) { st.errors.push(`${key}: ${String(e)}`); }
      st.done++;
      await sleep(gapMs);
    }
    const out = { league, readAt: new Date().toISOString(), source: 'poe.ninja', options: { classes, skillsPerClass, perBuild }, builds, characters };
    st.phase = 'done'; st.result = out;
    if (download) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
      a.download = `popular-reads-${league}-${out.readAt.slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
    }
    return out;
  }

  window.popularReads = popularReads;
  window.popularReadsInternals = { decode, charactersOfSearch };
})();
