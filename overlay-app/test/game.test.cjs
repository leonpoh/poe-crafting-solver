'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { decide, addressOf } = require('../game.cjs');

const GAME = { hwnd: {}, address: 100n, title: 'Path of Exile 2' };
const BROWSER = { hwnd: {}, address: 200n, title: 'poecraftingsolver.com - Chrome' };
const OVERLAY = { hwnd: {}, address: 300n, title: 'PoE Crafting Overlay' };
const base = { gameTitle: 'Path of Exile 2', mine: [300n, 0n], seenGame: true, hiddenByPlayer: false };

test('over the game: shown, and the check key armed', () => {
  assert.deepEqual(decide({ ...base, front: GAME }), { isGame: true, arm: true, show: true });
});

test('in another program: hidden, and Alt+S left to that program', () => {
  assert.deepEqual(decide({ ...base, front: BROWSER }), { isGame: false, arm: false, show: false });
});

test('in the overlay itself (clicking a card): shown, check key off', () => {
  assert.deepEqual(decide({ ...base, front: OVERLAY }), { isGame: false, arm: false, show: true });
});

test('before the game has been in front, the window stays up so a plan can be opened from the browser', () => {
  assert.equal(decide({ ...base, seenGame: false, front: BROWSER }).show, true);
});

test('hidden by the player stays hidden, even over the game; the check key still works there', () => {
  assert.deepEqual(decide({ ...base, hiddenByPlayer: true, front: GAME }), { isGame: true, arm: true, show: false });
});

test('a game window under another title is not the game', () => {
  assert.equal(decide({ ...base, front: { ...GAME, title: 'Path of Exile' } }).isGame, false);
});

test('no window in front for a moment: nothing changes', () => {
  assert.equal(decide({ ...base, front: { hwnd: null, address: 0n, title: '' } }), null);
});

test('off Windows (no answer): shown and armed, as before 0.3.0', () => {
  assert.deepEqual(decide({ ...base, front: null }), { isGame: false, arm: true, show: true });
});

test('a window handle buffer reads as an address', () => {
  const b = Buffer.alloc(8); b.writeBigUInt64LE(300n);
  assert.equal(addressOf(b), 300n);
  assert.equal(addressOf(null), 0n);
});
