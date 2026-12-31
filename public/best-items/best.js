// The Best items pages (public/best-items/, written from src/best/). The list: search, item group chips, build, sort,
// and the Cards / Table views; a table row opens to show its six modifiers. One kind's page: the version picker shows
// one version at a time, a grade tile picks the plan the main button opens (and shows that plan's figures, steps and
// finished item), Copy link, and on a phone a bar with the main button once it has scrolled away. Without this file
// every card and version shows, each grade is a link, and the steps shown are the Best version's.
(function () {
  'use strict';
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var press = function (group, on) { $$('button', group).forEach(function (b) { b.setAttribute('aria-pressed', String(b === on)); }); };

  // ── The list ──
  var grid = $('.bi-grid');
  if (grid) {
    var table = $('.bi-table');
    var wrap = $('.bi-tablewrap');
    var count = $('.bi-count');
    var state = { q: '', group: '', build: '', sort: 'worn' };
    var cards = $$('.bi-card', grid);
    var rows = $$('.bi-tb', table);
    var cost = function (el) { var c = el.getAttribute('data-cost'); return c === '' ? Infinity : Number(c); };
    var order = function (a, b) {
      if (state.sort === 'cheap') return cost(a) - cost(b);
      if (state.sort === 'dear') return (cost(b) === Infinity ? -1 : cost(b)) - (cost(a) === Infinity ? -1 : cost(a));
      return Number(b.getAttribute('data-worn')) - Number(a.getAttribute('data-worn'));
    };
    var shows = function (el) {
      return (!state.group || el.getAttribute('data-group') === state.group)
        && (!state.build || el.getAttribute('data-builds').split('|').indexOf(state.build) >= 0)
        && (!state.q || el.getAttribute('data-text').indexOf(state.q) >= 0);
    };
    var draw = function () {
      var n = 0;
      cards.slice().sort(order).forEach(function (c) { var on = shows(c); c.hidden = !on; if (on) n++; grid.appendChild(c); });
      rows.slice().sort(order).forEach(function (r) { r.hidden = !shows(r); table.appendChild(r); });
      count.textContent = n === cards.length ? n + ' items · tap one to see how to craft it' : n + ' of ' + cards.length + ' items';
    };
    $('.bi-search input').addEventListener('input', function (e) { state.q = e.target.value.trim().toLowerCase(); draw(); });
    $('.bi-build').addEventListener('change', function (e) { state.build = e.target.value; draw(); });
    var chips = $('.bi-chips');
    chips.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      state.group = b.getAttribute('data-group'); press(chips, b); draw();
    });
    var sort = $('[data-sort]').parentNode;
    sort.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      state.sort = b.getAttribute('data-sort'); press(sort, b); draw();
    });
    var view = $('.bi-view');
    view.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var t = b.getAttribute('data-view') === 'table';
      press(view, b); grid.hidden = t; wrap.hidden = !t;
    });
    var fbtn = $('.bi-fbtn');
    fbtn.addEventListener('click', function () {
      var open = $('.bi-filters').classList.toggle('open');
      fbtn.setAttribute('aria-expanded', String(open));
    });
    table.addEventListener('click', function (e) {
      var b = e.target.closest('.bi-exp');
      if (b) {
        var mods = b.closest('.bi-tb').querySelector('.bi-mods');
        mods.hidden = !mods.hidden;
        b.setAttribute('aria-expanded', String(!mods.hidden));
        b.textContent = mods.hidden ? '▾' : '▴';
        return;
      }
      // The whole row opens the item, not only its name.
      var tr = e.target.closest('tr');
      if (tr && !tr.classList.contains('bi-mods') && !e.target.closest('a')) { var a = tr.querySelector('a'); if (a) a.click(); }
    });
    draw();
  }

  // ── One kind ──
  var variants = $$('.bi-variant');
  if (variants.length) {
    document.documentElement.classList.add('js-bi');
    var picker = $('.bi-builds');
    var stick = $('.bi-stick');
    var current = function () { return $('.bi-variant.on') || variants[0]; };
    var syncStick = function () {
      var v = current(); var g = $('.bi-grade[aria-current]', v);
      if (stick && g) { $('a', stick).href = g.getAttribute('data-plan'); $('span', stick).textContent = $('span', g).textContent; }
    };
    var showVariant = function (id) {
      var hit = variants.filter(function (v) { return v.id === id; })[0] || variants[0];
      variants.forEach(function (v) { v.classList.toggle('on', v === hit); });
      if (picker) $$('a', picker).forEach(function (a) { if (a.getAttribute('href') === '#' + hit.id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
      syncStick();
    };
    if (picker) picker.addEventListener('click', function (e) {
      var a = e.target.closest('a'); if (!a) return;
      e.preventDefault();
      var id = a.getAttribute('href').slice(1);
      history.replaceState(null, '', '#' + id);
      showVariant(id);
    });
    showVariant(location.hash.slice(1));
    // A grade tile picks the plan the main button opens; the button says which.
    variants.forEach(function (v) {
      var start = $('.bi-start', v);
      $('.bi-grades', v).addEventListener('click', function (e) {
        var g = e.target.closest('.bi-grade'); if (!g) return;
        e.preventDefault();
        var tiles = $$('.bi-grade', v);
        tiles.forEach(function (x) { if (x === g) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); });
        start.href = g.getAttribute('data-plan');
        start.textContent = g.getAttribute('data-cta') || start.textContent;
        // The picked version's figures, steps, step list and finished item.
        var at = String(tiles.indexOf(g));
        $$('[data-grade]', v).forEach(function (el) { el.hidden = el.getAttribute('data-grade') !== at; });
        syncStick();
      });
    });
    var copy = $('.bi-copy');
    if (copy && navigator.clipboard) copy.addEventListener('click', function () {
      navigator.clipboard.writeText(location.href.split('#')[0]).then(function () { copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy link'; }, 1800); });
    });
    // The phone's bar shows once the main button has scrolled up out of view.
    if (stick && 'IntersectionObserver' in window) {
      stick.hidden = true;
      new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.target.closest('.bi-variant') === current()) stick.hidden = e.isIntersecting || e.boundingClientRect.top > 0; });
      }).observe(current().querySelector('.bi-start'));
    }
  }
})();
