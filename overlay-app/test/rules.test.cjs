'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { isItemText, onSite, planUrl, planFromDeepLink } = require('../rules.cjs');

const SITE = 'https://poecraftingsolver.com';

test('an item the game copied is read; anything else is not', () => {
  assert.equal(isItemText('Item Class: Wands\nRarity: Rare\nDoom Song\nAcrid Wand'), true);
  assert.equal(isItemText('  Item Class: Rings\n'), true);
  assert.equal(isItemText('hello'), false);
  assert.equal(isItemText(''), false);
  assert.equal(isItemText(`Item Class: ${'x'.repeat(30000)}`), false);
});

test('an item copied from a game client in another language is read too', () => {
  assert.equal(isItemText('Gegenstandsklasse: Zauberstäbe\nSeltenheit: Selten\nDoom Song\nScharfer Zauberstab\n--------\nGegenstandsstufe: 82'), true);
  assert.equal(isItemText('アイテムクラス: ワンド\r\nレアリティ: レア\r\nDoom Song\r\n--------\r\n'), true);
  // Two labelled lines with no item after them, or a separator with no labels before it, are not an item.
  assert.equal(isItemText('Name: Ann\nAge: 30'), false);
  assert.equal(isItemText('notes\n--------\nmore'), false);
  assert.equal(isItemText(`Gegenstandsklasse: Helme\nSeltenheit: Selten\n${'x'.repeat(30000)}\n--------`), false);
});

test('only the website loads in the window', () => {
  assert.equal(onSite('https://poecraftingsolver.com/?c=abc', SITE), true);
  assert.equal(onSite('https://evil.example/?c=abc', SITE), false);
  assert.equal(onSite('http://poecraftingsolver.com/', SITE), false);
  assert.equal(onSite('https://poecraftingsolver.com.evil.example/', SITE), false);
  assert.equal(onSite('not a url', SITE), false);
});

test('a share link opens in overlay mode; other links do not open', () => {
  assert.equal(planUrl('https://poecraftingsolver.com/?c=abc&p=123', SITE), 'https://poecraftingsolver.com/?c=abc&p=123&overlay=1');
  assert.equal(planUrl('  https://poecraftingsolver.com/simple.html?c=abc#x  ', SITE), 'https://poecraftingsolver.com/simple.html?c=abc&overlay=1');
  assert.equal(planUrl('https://poecraftingsolver.com/?p=123', SITE), null);
  assert.equal(planUrl('https://evil.example/?c=abc', SITE), null);
  assert.equal(planUrl('Item Class: Wands', SITE), null);
});

test('the website button\'s link carries the plan', () => {
  const plan = encodeURIComponent('https://poecraftingsolver.com/?c=abc&p=9');
  assert.equal(planFromDeepLink(`poe-crafting-overlay://open?plan=${plan}`, SITE), 'https://poecraftingsolver.com/?c=abc&p=9&overlay=1');
  assert.equal(planFromDeepLink(`poe-crafting-overlay://open?plan=${encodeURIComponent('https://evil.example/?c=1')}`, SITE), null);
  assert.equal(planFromDeepLink('https://poecraftingsolver.com/?c=abc', SITE), null);
});
