// Plays the demos on the crafting guide pages (public/guides/, written from src/guides/). Without this file every
// step of a demo shows in a list with its result; with it, one step shows at a time on one stage: the currency bobs,
// flies at the item, a removal spins over the mods and lands, then the new item shows with its new lines lit.
// A "play" demo loops while it is on screen; a "pick" demo shows the step its button names. Reduced motion: no
// autoplay and no movement, the buttons step through.
(function () {
  'use strict';
  document.documentElement.classList.add('g-js');
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var FLY = 900, BOB = 800, HOLD = 2800, SPIN = 110, HIT = 900;

  Array.prototype.forEach.call(document.querySelectorAll('.g-demo'), function (demo) {
    var frames = Array.prototype.slice.call(demo.querySelectorAll('.g-frame'));
    if (frames.length === 0) return;
    var pick = demo.getAttribute('data-mode') === 'pick';
    var run = 0, seen = false, timers = [];
    var wake = null;

    var pills = document.createElement('div');
    pills.className = 'g-pills';
    pills.setAttribute('role', 'group');
    pills.setAttribute('aria-label', pick ? 'Choose one' : 'Steps');
    var buttons = frames.map(function (f, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'g-pill';
      var label = f.getAttribute('data-label');
      b.innerHTML = label ? '' : '<span class="g-n">' + (i + 1) + '</span>';
      if (label) b.textContent = label;
      else b.setAttribute('aria-label', 'Step ' + (i + 1));
      b.addEventListener('click', function () { go(i, !pick); });
      pills.appendChild(b);
      return b;
    });
    if (frames.length > 1) demo.querySelector('.g-frames').insertAdjacentElement('afterend', pills);
    if (!pick && !still) {
      var replay = document.createElement('button');
      replay.type = 'button';
      replay.className = 'btn ghost small';
      replay.textContent = 'Replay';
      replay.addEventListener('click', function () { go(0, true); });
      demo.querySelector('.g-demo-head').appendChild(replay);
    }

    function clear() {
      timers.forEach(clearTimeout);
      timers = [];
    }
    function wait(ms, token) {
      return new Promise(function (ok) { timers.push(setTimeout(function () { ok(token === run); }, ms)); });
    }
    function visible(token) {
      if (seen) return Promise.resolve(token === run);
      return new Promise(function (ok) { wake = function () { wake = null; ok(token === run); }; });
    }
    function reset(f) {
      f.classList.remove('on', 'pre', 'fly', 'landed', 'done', 'hit-strike', 'hit-lock');
      Array.prototype.forEach.call(f.querySelectorAll('.g-pick'), function (l) { l.classList.remove('g-pick'); });
    }
    function mark(i) {
      buttons.forEach(function (b, j) { b.setAttribute('aria-pressed', j === i ? 'true' : 'false'); });
    }
    function final(i) {
      frames.forEach(reset);
      mark(i);
      frames[i].classList.add('on', 'done');
      var before = frames[i].querySelector('.g-before[data-hit]');
      if (before) frames[i].classList.add('hit-' + before.getAttribute('data-hit'));
    }

    // One step, animated. Resolves false when a newer run took over.
    function step(i, token) {
      var f = frames[i];
      frames.forEach(reset);
      mark(i);
      var before = f.querySelector('.g-before');
      f.classList.add('on');
      if (before) f.classList.add('pre');
      var hasOrb = !!f.querySelector('.g-orb');
      var p = Promise.resolve(true);
      if (hasOrb) {
        p = p.then(function (ok) { return ok && wait(BOB, token); })
          .then(function (ok) { if (ok) f.classList.add('fly'); return ok && wait(FLY, token); })
          .then(function (ok) { if (ok) { f.classList.remove('fly'); f.classList.add('landed'); } return ok; });
      }
      var how = before && before.getAttribute('data-hit');
      if (how) {
        p = p.then(function (ok) {
          if (!ok) return false;
          var lines = Array.prototype.slice.call(before.querySelectorAll('.ic-mod.ic-explicit'));
          var target = before.querySelector('.g-target');
          var at0 = lines.indexOf(target);
          var turns = before.getAttribute('data-pick') === 'random' ? lines.length * 2 + at0 + 1 : 1;
          var k = 0;
          function spin(ok2) {
            if (!ok2) return false;
            lines.forEach(function (l) { l.classList.remove('g-pick'); });
            var l = turns === 1 ? target : lines[k % lines.length];
            l.classList.add('g-pick');
            k += 1;
            if (k >= turns) return wait(turns === 1 ? 500 : SPIN * 3, token);
            return wait(SPIN, token).then(spin);
          }
          return spin(true).then(function (ok3) {
            if (ok3) f.classList.add('hit-' + how);
            return ok3 && wait(HIT, token);
          });
        });
      } else if (before && !hasOrb) {
        p = p.then(function (ok) { return ok && wait(BOB, token); });
      }
      return p.then(function (ok) {
        if (!ok) return false;
        f.classList.remove('pre');
        f.classList.add('done');
        return wait(HOLD + Math.min(2500, (f.querySelector('.g-say') || { textContent: '' }).textContent.length * 12), token);
      });
    }

    function loop(i, token) {
      return visible(token).then(function (ok) {
        if (!ok) return;
        return step(i, token).then(function (ok2) {
          if (!ok2) return;
          if (i + 1 < frames.length) return loop(i + 1, token);
          return wait(600, token).then(function (ok3) { if (ok3) return loop(0, token); });
        });
      });
    }

    // Show step i: animated (and, in a play demo, carrying on from there), or at once.
    function go(i, carryOn) {
      clear();
      run += 1;
      if (wake) wake();
      if (still) { final(i); return; }
      var token = run;
      if (pick || !carryOn) step(i, token);
      else loop(i, token);
    }

    if (pick || still) final(0);
    else {
      final(0);
      var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
        seen = es.some(function (e) { return e.isIntersecting; });
        if (seen && wake) wake();
      }, { threshold: 0.35 }) : null;
      if (io) io.observe(demo); else seen = true;
      go(0, true);
    }
  });
})();
