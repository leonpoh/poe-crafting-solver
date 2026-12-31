'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { watchClipboard } = require('../clip.cjs');

/** A clipboard as Electron 45 has it: `readText` answers with a promise. */
function fake(text = '') {
  const heard = [];
  const c = { text, read: async () => c.text };
  return { c, heard, watch: watchClipboard({ read: () => c.read(), onText: (t) => heard.push(t) }) };
}

test('an item the game copies is heard once, though the clipboard answers with a promise', async () => {
  const { c, heard, watch } = fake('old');
  await watch.start();
  await watch.poll();
  assert.deepEqual(heard, [], 'what was there at launch is old');
  c.text = 'Item Class: Rings';
  await watch.poll();
  await watch.poll();
  assert.deepEqual(heard, ['Item Class: Rings']);
});

test('a clipboard that answers with plain text works too', async () => {
  const { c, heard, watch } = fake();
  c.read = () => 'Item Class: Rings';
  await watch.poll();
  assert.deepEqual(heard, ['Item Class: Rings']);
});

test('a read that fails is tried again, and only one read runs at a time', async () => {
  const { c, heard, watch } = fake();
  c.read = () => Promise.reject(new Error('busy'));
  await watch.start();
  await watch.poll();
  let reads = 0;
  let answer;
  c.read = () => { reads++; return new Promise((ok) => { answer = ok; }); };
  const first = watch.poll();
  await watch.poll();
  assert.equal(reads, 1);
  answer('Item Class: Rings');
  await first;
  assert.deepEqual(heard, ['Item Class: Rings']);
});
