import test from 'node:test';
import assert from 'node:assert/strict';
import { DICE, ORDER, deckKey, slotsFromKey, firstRoll, synergies } from '../site/js/dice.js';
import { DECKS } from '../site/js/decks.js';

test('주사위 확률의 합은 100%', () => {
  for (const [id, d] of Object.entries(DICE)) assert.ok(Math.abs(d.p.reduce((a, b) => a + b) - 100) < 1e-9, id);
});

test('특수 주사위 0~6개로 만든 모든 덱의 값이 있다', () => {
  let n = 0;
  for (let m = 0; m < 256; m++) {
    const key = [...ORDER].filter((_, i) => (m >> i) & 1).join('');
    if (key.length > 6) continue;
    n++;
    assert.equal(DECKS[key]?.length, 8, key);
    assert.equal(deckKey(slotsFromKey(key)), key);
    assert.ok(synergies(slotsFromKey(key)).length);
  }
  assert.equal(n, Object.keys(DECKS).length);
});

test('추천 1위 덱', () => {
  const best = Object.keys(DECKS).reduce((a, b) => (DECKS[b][0] > DECKS[a][0] ? b : a));
  assert.equal(best, 'mgernd');
});

test('첫 굴림: 확률의 합은 1, 일반 주사위 6개의 꽝은 1080/46656', () => {
  for (const key of ['', 'mgernd']) {
    const f = firstRoll(slotsFromKey(key));
    assert.ok(Math.abs(Object.values(f).reduce((a, b) => a + b) - 1) < 1e-9);
  }
  assert.ok(Math.abs(firstRoll(slotsFromKey('')).none - 1080 / 46656) < 1e-9);
});
