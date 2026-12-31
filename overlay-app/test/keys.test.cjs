'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULTS, acceleratorFrom, isAccelerator, modifiersOf, keyLabel, cleanSettings } = require('../keys.cjs');

test('the defaults: Alt+S checks, Ctrl+Shift+O shows and hides, and neither is one of Awakened Trade\'s keys', () => {
  assert.equal(DEFAULTS.checkKey, 'Alt+S');
  assert.equal(DEFAULTS.toggleKey, 'CommandOrControl+Shift+O');
  for (const theirs of ['CommandOrControl+D', 'CommandOrControl+Alt+D', 'Alt+D', 'Alt+W', 'Shift+Space']) {
    assert.notEqual(DEFAULTS.checkKey, theirs);
    assert.notEqual(DEFAULTS.toggleKey, theirs);
  }
  assert.ok(isAccelerator(DEFAULTS.checkKey) && isAccelerator(DEFAULTS.toggleKey));
});

test('a key press becomes a shortcut only with Ctrl or Alt, or on an F key', () => {
  assert.equal(acceleratorFrom({ code: 'KeyS', alt: true }), 'Alt+S');
  assert.equal(acceleratorFrom({ code: 'KeyO', ctrl: true, shift: true }), 'CommandOrControl+Shift+O');
  assert.equal(acceleratorFrom({ code: 'Digit4', ctrl: true, alt: true }), 'CommandOrControl+Alt+4');
  assert.equal(acceleratorFrom({ key: 'F7' }), 'F7');
  assert.equal(acceleratorFrom({ code: 'KeyS' }), null, 'a plain letter would fire while typing in chat');
  assert.equal(acceleratorFrom({ code: 'KeyS', shift: true }), null);
  assert.equal(acceleratorFrom({ code: 'Space', alt: true }), null);
  assert.equal(acceleratorFrom(null), null);
});

test('saved settings are checked field by field', () => {
  assert.deepEqual(cleanSettings(undefined), { ...DEFAULTS });
  assert.deepEqual(cleanSettings({ checkKey: 'Alt+Q', toggleKey: 'F8', gameTitle: '  Path of Exile 2 ' }),
    { checkKey: 'Alt+Q', toggleKey: 'F8', gameTitle: 'Path of Exile 2' });
  assert.equal(cleanSettings({ checkKey: 'S' }).checkKey, 'Alt+S');
  assert.equal(cleanSettings({ checkKey: 'Alt+Alt+S' }).checkKey, 'Alt+S');
  assert.equal(cleanSettings({ checkKey: 'Super+S' }).checkKey, 'Alt+S');
  assert.equal(cleanSettings({ gameTitle: '' }).gameTitle, 'Path of Exile 2');
  assert.equal(cleanSettings({ gameTitle: 42 }).gameTitle, 'Path of Exile 2');
  // One key for both jobs would leave one dead: both go back to the defaults.
  assert.deepEqual(cleanSettings({ checkKey: 'Alt+Q', toggleKey: 'Alt+Q' }), { ...DEFAULTS });
});

test('modifiers and labels', () => {
  assert.deepEqual(modifiersOf('CommandOrControl+Alt+S'), ['Ctrl', 'Alt']);
  assert.deepEqual(modifiersOf('F7'), []);
  assert.equal(keyLabel('CommandOrControl+Shift+O'), 'Ctrl+Shift+O');
});
