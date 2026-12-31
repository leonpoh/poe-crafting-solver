// What changed for crafting: the two small things the pages do with a script. Without it every row and both tabs
// simply show. Written by hand; the pages are written by src/craftingChanges/changes.test.ts.
(function () {
  document.documentElement.classList.add('js');

  // The before / now table's filter chips: show the rows of one kind of item.
  document.querySelectorAll('[data-filter]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      var want = chip.getAttribute('data-filter');
      document.querySelectorAll('[data-filter]').forEach(function (c) { c.setAttribute('aria-pressed', String(c === chip)); });
      document.querySelectorAll('.trow[data-cat]').forEach(function (row) {
        row.hidden = want !== 'All' && row.getAttribute('data-cat') !== want;
      });
    });
  });

  // The patch list's tabs: game changes or the site's own changelog.
  var tabs = document.querySelectorAll('.tabs a[data-tab]');
  function show(id) {
    tabs.forEach(function (t) {
      var on = t.getAttribute('data-tab') === id;
      if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
      var panel = document.getElementById(t.getAttribute('data-tab'));
      if (panel) panel.hidden = !on;
    });
  }
  tabs.forEach(function (t) {
    t.addEventListener('click', function (e) { e.preventDefault(); show(t.getAttribute('data-tab')); history.replaceState(null, '', '#' + t.getAttribute('data-tab')); });
  });
  if (tabs.length) show(location.hash === '#site' ? 'site' : 'game');

  // An item tile marks itself picked when its list is open.
  function mark() {
    document.querySelectorAll('.picker .tile[href^="#item-"]').forEach(function (t) {
      if (t.getAttribute('href') === location.hash) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current');
    });
  }
  window.addEventListener('hashchange', mark);
  mark();
})();
