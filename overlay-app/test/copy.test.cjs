'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { keysToRelease, makeCopier } = require('../copy.cjs');

const K = { C: 46, Ctrl: 29, CtrlRight: 3613, Alt: 56, AltRight: 3640, Shift: 42, ShiftRight: 54 };
function fakeHook() {
  const sent = [];
  return {
    sent,
    hook: {
      UiohookKey: K,
      uIOhook: {
        keyToggle: (k, dir) => sent.push(['toggle', k, dir]),
        keyTap: (k, mods) => sent.push(['tap', k, mods]),
      },
    },
  };
}

test('one press of the check key sends the game exactly one Ctrl+Alt+C, after letting go of the held Alt', () => {
  const { sent, hook } = fakeHook();
  const copy = makeCopier(hook, () => 'Alt+S');
  copy();
  assert.deepEqual(sent, [['toggle', K.Alt, 'up'], ['toggle', K.AltRight, 'up'], ['tap', K.C, [K.Ctrl, K.Alt]]]);
  assert.equal(sent.filter((s) => s[0] === 'tap').length, 1);
  assert.ok(sent.every((s) => s[0] === 'tap' || s[2] === 'up'), 'no key is pressed down and left down');
});

test('a changed check key lets go of its own modifiers', () => {
  const { sent, hook } = fakeHook();
  let key = 'Alt+S';
  const copy = makeCopier(hook, () => key);
  key = 'CommandOrControl+Shift+X';
  copy();
  assert.deepEqual(sent.slice(0, -1).map((s) => s[1]), [K.Ctrl, K.CtrlRight, K.Shift, K.ShiftRight]);
  assert.deepEqual(keysToRelease('F7'), []);
});

test('no key library, no copier: the player presses Ctrl+Alt+C as before', () => {
  assert.equal(makeCopier(null, () => 'Alt+S'), null);
  assert.equal(makeCopier({}, () => 'Alt+S'), null);
});
