// The modifier chance pages' own script (public/mods/, written from src/modChances/). The page reads in full without
// it; this shows and hides what is already there, sorts it, and re-works the normal chances at the item level a player
// picks from the tier weights the page prints: a modifier's allowed weight over the whole pool's (src/modChances/data.ts
// `chanceAt`, which mods.test.ts checks against the engine at every item level). Desecrated chances come from the
// levels the page lists (`data-steps`), worked out by the engine.
(function () {
  'use strict';
  var NB = '\u00a0';
  var fmt = function (n) { return Math.round(n).toLocaleString('en-US'); };
  var oneIn = function (p) { return p >= 0.0001 ? '1' + NB + 'in' + NB + fmt(1 / p) : 'under 1 in 10,000'; };
  var pct = function (p) { var v = p * 100; return (v < 1 ? v.toFixed(2) : v.toFixed(1)) + '%'; };
  var all = function (root, sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); };
  var esc = function (t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var store = {
    get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  };

  // ── The list page: find an item kind ─────────────────────────────────────────
  var kq = document.getElementById('kq');
  if (kq) {
    kq.addEventListener('input', function () {
      var q = kq.value.trim().toLowerCase();
      all(document, '.klist > li').forEach(function (li) { li.hidden = !!q && li.dataset.q.indexOf(q) < 0; });
      // A heading with nothing left under it goes too.
      all(document, '.klist').forEach(function (ul) {
        ul.hidden = !ul.querySelector('li:not([hidden])');
        ul.previousElementSibling.hidden = ul.hidden;
      });
      document.querySelector('.knone').hidden = !!document.querySelector('.klist:not([hidden])');
    });
  }

  // The strip of kinds is one row that scrolls sideways: bring this page's kind into it.
  var here = document.querySelector('.kinds a[aria-current]');
  if (here) here.parentNode.scrollLeft = here.offsetLeft - here.parentNode.offsetLeft - (here.parentNode.clientWidth - here.offsetWidth) / 2;
  /** How much of the window's top the site's menu keeps while scrolling (none on a phone, where it scrolls away). */
  var navH = function () {
    var nav = document.querySelector('.nav-bar');
    return nav && window.getComputedStyle(nav).position === 'sticky' ? nav.offsetHeight : 0;
  };

  var bar = document.querySelector('.bar');
  if (!bar) return;
  var state = { level: 82, tag: '', q: '', pool: null, genesis: '', sort: 'p' };
  var datasets = all(document, '.ds');
  state.pool = datasets[0].dataset.pool;
  var active = function () { return document.querySelector('.ds[data-pool="' + (state.genesis || state.pool) + '"]') || datasets[0]; };

  // ── Item level ───────────────────────────────────────────────────────────────
  function rework(ds, L) {
    var rows = all(ds, 'li.m');
    var weights = rows.map(function (li) { return all(li, '.tt tbody tr').map(function (tr) { return { il: +tr.dataset.il, w: +tr.dataset.w, tr: tr }; }); });
    var allowed = function (ts) { return ts.reduce(function (s, t) { return s + (t.il <= L ? t.w : 0); }, 0); };
    var total = weights.reduce(function (s, ts) { return s + allowed(ts); }, 0);
    var ps = weights.map(function (ts) { return total > 0 ? allowed(ts) / total : 0; });
    var max = Math.max.apply(null, ps.concat([1e-9]));
    var locked = 0;
    rows.forEach(function (li, i) {
      var ts = weights[i], p = ps[i], best = ts[0];
      li.dataset.p = String(p);
      li.dataset.w = String(allowed(ts));
      li.classList.toggle('locked', p === 0);
      var low = Math.min.apply(null, ts.map(function (t) { return t.il; }));
      li.querySelector('.cc b').textContent = p > 0 ? oneIn(p) : 'needs item level ' + low;
      li.querySelector('.cc small').textContent = p > 0 ? pct(p) : '';
      li.querySelector('.cb i').style.width = (p > 0 ? Math.max(2, Math.round(100 * p / max)) : 0) + '%';
      all(li, '.ws').forEach(function (e) { e.textContent = fmt(allowed(ts)); });
      var bl = li.querySelector('.sub .bl');
      if (best.il > L) { locked += 1; bl.textContent = 'needs item level' + NB + best.il; bl.classList.add('need'); }
      else { bl.textContent = 'at item level' + NB + best.il + '+'; bl.classList.remove('need'); }
      var bp = li.querySelector('.bp');
      if (bp && total > 0) bp.textContent = oneIn(best.w / total);
      li.querySelector('.btl .can').hidden = best.il > L;
      li.querySelector('.btl .cant').hidden = best.il <= L;
      li.querySelector('.tl').classList.toggle('need', best.il > L);
      ts.forEach(function (t) {
        t.tr.classList.toggle('gated', t.il > L);
        t.tr.querySelector('.tc').textContent = t.il > L ? 'locked until ' + t.il : total > 0 ? oneIn(t.w / total) : '';
      });
    });
    all(ds, '.col').forEach(function (col) {
      var mine = all(col, 'li.m');
      var share = mine.reduce(function (s, li) { return s + (+li.dataset.p); }, 0);
      var w = mine.reduce(function (s, li) { return s + (+li.dataset.w); }, 0);
      col.querySelector('.share').textContent = Math.round(share * 100) + '%';
      col.querySelector('.tw').textContent = fmt(w);
    });
    var des = all(ds, '.dl li');
    var dps = des.map(function (li) {
      var p = 0;
      li.dataset.steps.split(',').forEach(function (s) { var lp = s.split(':'); if (+lp[0] <= L) p = +lp[1]; });
      li.querySelector('.dc').textContent = p > 0 ? oneIn(p) : 'needs item level ' + li.dataset.il;
      return p;
    });
    var big = ds.querySelector('.big1');
    if (big) {
      var same = dps.length > 0 && dps[0] > 0 && dps.every(function (p) { return p === dps[0]; });
      big.hidden = !same;
      if (same) big.querySelector('.dall').textContent = oneIn(dps[0]);
    }
    return locked;
  }

  /** Every planner link opens on the picked base and item level: a craft's link is its JSON in base64url (src/simple/share.ts). */
  function relink() {
    var picked = document.querySelector('.bc[aria-pressed=true]');
    all(document, '.ds:not([hidden]) .plan, .plan-any').forEach(function (a) {
      var row = a.closest('li.m');
      var w = JSON.parse(decodeURIComponent(escape(atob(a.getAttribute('href').split('c=')[1].replace(/-/g, '+').replace(/_/g, '/')))));
      w.lv = state.level;
      if (state.genesis || !picked) { w.b = active().dataset.pool; delete w.n; }
      else { w.b = picked.dataset.b; w.n = picked.dataset.n; }
      if (row && w.t.length) {
        // The best tier this item level can roll; where it can roll none, the modifier's first one and its level.
        var ts = all(row, '.tt tbody tr').map(function (tr) { return +tr.dataset.il; });
        var i = ts.findIndex(function (il) { return il <= state.level; });
        if (i < 0) { i = ts.length - 1; w.lv = ts[i]; }
        w.t[0][1] = i + 1;
      }
      a.setAttribute('href', '/?c=' + btoa(unescape(encodeURIComponent(JSON.stringify(w)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    });
  }

  function setLevel(L, typed) {
    state.level = L;
    all(bar, '[data-set]').forEach(function (b) { b.setAttribute('aria-pressed', String(+b.dataset.set === L && !typed)); });
    var locked = 0;
    datasets.forEach(function (ds) { var k = rework(ds, L); if (ds === active()) locked = k; });
    bar.querySelector('.ilnote').textContent = locked
      ? 'At ' + L + ', ' + locked + (locked === 1 ? ' modifier can’t reach its' : ' modifiers can’t reach their') + ' best tier yet'
      : 'At ' + L + ' every best tier can roll';
    if (state.sort === 'p' || state.sort === 'w') sortRows();
    filter();
    relink();
  }
  bar.addEventListener('click', function (e) {
    var b = e.target.closest('[data-set]');
    if (!b) return;
    bar.querySelector('.ilnum').value = '';
    setLevel(+b.dataset.set, false);
  });
  bar.querySelector('.ilnum').addEventListener('change', function (e) {
    var n = parseInt(e.target.value, 10);
    if (!(n >= 1)) { e.target.value = ''; return; }
    n = Math.min(100, n);
    e.target.value = String(n);
    setLevel(n, true);
  });

  // ── Search and tags ──────────────────────────────────────────────────────────
  function mark(el, q) {
    var t = el.getAttribute('title') || el.textContent;
    var i = q ? t.toLowerCase().indexOf(q) : -1;
    el.innerHTML = i < 0 ? esc(t) : esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + q.length)) + '</mark>' + esc(t.slice(i + q.length));
  }
  var jumpTo = function (a) { return all(document, a.dataset.jump).filter(function (x) { return !x.closest('[hidden]'); })[0]; };
  function filter() {
    var ds = active(), q = state.q, tag = state.tag, shown = 0, count = 0;
    all(ds, '.col').forEach(function (col) {
      var n = 0, mine = all(col, 'li.m');
      mine.forEach(function (li) {
        var hit = (!q || li.dataset.q.indexOf(q) >= 0) && (!tag || (' ' + li.dataset.t + ' ').indexOf(' ' + tag + ' ') >= 0);
        li.hidden = !hit;
        if (hit) n += 1;
        mark(li.querySelector('.mn'), q);
      });
      col.querySelector('.cnt').textContent = n === mine.length ? n + ' modifiers' : n + ' of ' + mine.length + ' shown';
      col.classList.toggle('empty', n === 0);
      col.querySelector('.none').hidden = n > 0;
      shown += n; count += mine.length;
    });
    all(ds, '.dl li, .el li').forEach(function (li) { li.hidden = !!q && li.dataset.q.indexOf(q) < 0; });
    // Their game data mostly has no tags, so a tag leaves both lists whole.
    all(ds, '.dsec, .esec').forEach(function (s) { s.hidden = !!q && !s.querySelector('li:not([hidden])'); });
    all(ds, '.tagnote').forEach(function (n) { n.hidden = !tag; });
    // A link to a list the search has hidden goes too.
    all(document, '.jump span').forEach(function (s) { s.hidden = !jumpTo(s.querySelector('[data-jump]')); });
    bar.querySelector('.qcount').textContent = shown === count ? '' : shown + ' of ' + count + ' modifiers';
  }
  var q = document.getElementById('q');
  q.addEventListener('input', function () { state.q = q.value.trim().toLowerCase(); filter(); });
  document.addEventListener('click', function (e) {
    var t = e.target.closest('.tf');
    if (!t) return;
    all(document, '.tf').forEach(function (b) { b.setAttribute('aria-pressed', String(b === t)); });
    state.tag = t.dataset.tag;
    filter();
  });

  // ── View and sort ────────────────────────────────────────────────────────────
  function setView(v) {
    document.body.classList.toggle('compact', v === 'compact');
    all(document, '[data-view]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.view === v)); });
  }
  document.addEventListener('click', function (e) {
    var v = e.target.closest('[data-view]');
    if (!v) return;
    setView(v.dataset.view);
    store.set('mods.view', v.dataset.view);
  });
  // The page opens as a table; a player who last chose the details keeps them.
  if (store.get('mods.view') === '') setView('');

  function sortRows() {
    var k = state.sort;
    all(document, '.ml').forEach(function (ul) {
      var lis = all(ul, ':scope > li');
      lis.sort(function (a, b) {
        if (k === 'n') return a.dataset.sn.localeCompare(b.dataset.sn);
        if (k === 'i') return (+b.dataset.si) - (+a.dataset.si) || (+b.dataset.p) - (+a.dataset.p);
        if (k === 'w') return (+b.dataset.w) - (+a.dataset.w);
        return (+b.dataset.p) - (+a.dataset.p) || a.dataset.sn.localeCompare(b.dataset.sn);
      });
      lis.forEach(function (li) { ul.appendChild(li); });
    });
  }
  document.querySelector('.srt').addEventListener('change', function (e) { state.sort = e.target.value; sortRows(); });

  // ── Bases and the Genesis Tree ───────────────────────────────────────────────
  function showData() {
    var ds = active();
    datasets.forEach(function (d) { d.hidden = d !== ds; });
    setLevel(state.level, !bar.querySelector('[data-set][aria-pressed=true]'));
  }
  document.addEventListener('click', function (e) {
    var c = e.target.closest('.bc');
    if (!c) return;
    all(document, '.bc').forEach(function (b) { b.setAttribute('aria-pressed', String(b === c)); });
    var sel = document.querySelector('.bsel');
    sel.querySelector('b').textContent = c.dataset.n;
    sel.querySelector('.bimp').textContent = c.dataset.imp || 'no implicit';
    sel.querySelector('.bslots').textContent = c.dataset.p + (c.dataset.p === '1' ? ' prefix, ' : ' prefixes, ') + c.dataset.s + (c.dataset.s === '1' ? ' suffix' : ' suffixes');
    sel.querySelector('.bdrop').textContent = 'drops from item level ' + c.dataset.d;
    state.pool = c.dataset.pool;
    showData();
  });
  document.addEventListener('click', function (e) {
    var g = e.target.closest('[data-gen]');
    if (!g) return;
    all(document, '[data-gen]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === g)); });
    state.genesis = g.dataset.gen;
    showData();
  });

  // ── Rows, jump links, the bar that stays on screen ───────────────────────────
  document.addEventListener('click', function (e) {
    var row = e.target.closest('.mrow');
    if (row) {
      var open = row.getAttribute('aria-expanded') !== 'true';
      row.setAttribute('aria-expanded', String(open));
      row.parentNode.querySelector('.tiers').hidden = !open;
      return;
    }
    var j = e.target.closest('[data-jump]');
    if (j) {
      var target = jumpTo(j);
      if (!target) return;
      e.preventDefault();
      window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY - navH() - (window.getComputedStyle(bar).position === 'sticky' ? 82 : 12), behavior: 'smooth' });
    }
  });
  var sent = document.querySelector('.sent');
  // Read on scroll, not by an IntersectionObserver: Chromium missed the crossing after a short scroll (2026-12-28).
  // The bar shrinks while it sticks: the space it gives up stays below it, so nothing under it jumps.
  var stick = function () {
    var on = sent.getBoundingClientRect().top < navH();
    if (on === bar.classList.contains('stuck')) return;
    var high = bar.offsetHeight;
    bar.style.marginBottom = '';
    bar.classList.toggle('stuck', on);
    if (on) bar.style.marginBottom = parseFloat(window.getComputedStyle(bar).marginBottom) + high - bar.offsetHeight + 'px';
  };
  window.addEventListener('scroll', stick, { passive: true });
  stick();
  setLevel(82, false);
})();
