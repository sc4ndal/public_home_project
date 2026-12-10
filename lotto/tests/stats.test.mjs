import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseDraws, frequency, gaps, longestGaps, pairMatrix, topPairs, features, acValue, band,
  matchProbabilities, EXPECTED_MATCHES, chiSquareUniform, quantile,
} from '../site/js/stats.js';

const doc = JSON.parse(readFileSync(new URL('../site/data/draws.json', import.meta.url)));
const draws = parseDraws(doc);
const official = JSON.parse(readFileSync(new URL('./fixtures/official-counts-1-1253.json', import.meta.url)));

test('회차가 1회부터 빠짐없이 이어지고 형식이 맞다', () => {
  assert.equal(draws[0].no, 1);
  draws.forEach((d, i) => {
    assert.equal(d.no, i + 1);
    assert.equal(new Set(d.nums).size, 6);
    assert.ok(d.nums.every((n) => n >= 1 && n <= 45));
    assert.deepEqual(d.nums, [...d.nums].sort((a, b) => a - b));
    assert.ok(!d.nums.includes(d.bonus));
  });
  assert.equal(doc.latest, draws.at(-1).no);
});

test('번호별 출현 횟수가 동행복권 통계 페이지와 같다 (1~1253회)', () => {
  const f = frequency(draws.slice(official.from - 1, official.to));
  for (let n = 1; n <= 45; n++) assert.equal(f[n], official.counts[String(n)], `${n}번`);
});

test('알려진 회차 값 (1회)', () => {
  assert.deepEqual(draws[0].nums, [10, 23, 29, 33, 37, 40]);
  assert.equal(draws[0].bonus, 16);
  assert.equal(draws[0].date, '2002-12-07');
});

test('보너스를 포함하면 회차마다 7개씩 센다', () => {
  const f = frequency(draws, { withBonus: true });
  assert.equal(f.reduce((a, b) => a + b, 0), draws.length * 7);
});

test('미출현 기간: 지난 회차 번호는 0', () => {
  const g = gaps(draws);
  for (const n of draws.at(-1).nums) assert.equal(g[n], 0);
  for (const n of draws.at(-2).nums) if (!draws.at(-1).nums.includes(n)) assert.equal(g[n], 1);
  const longest = longestGaps(draws);
  for (let n = 1; n <= 45; n++) assert.ok(longest[n] >= g[n]);
});

test('동반 출현 행렬은 대칭이고 합이 회차 x 15 쌍이다', () => {
  const m = pairMatrix(draws);
  let total = 0;
  for (let a = 1; a <= 45; a++) for (let b = a + 1; b <= 45; b++) {
    assert.equal(m[a][b], m[b][a]);
    total += m[a][b];
  }
  assert.equal(total, draws.length * 15);
  const top = topPairs(draws, 3);
  assert.ok(top[0].count >= top[1].count && top[1].count >= top[2].count);
});

test('AC값과 조합 특성', () => {
  assert.equal(acValue([1, 2, 3, 4, 5, 6]), 0);
  assert.equal(acValue([1, 2, 4, 8, 16, 32]), 10);
  const f = features([3, 4, 5, 20, 33, 45]);
  assert.equal(f.odd, 4);
  assert.equal(f.high, 2);
  assert.equal(f.sum, 110);
  assert.equal(f.consecutive, 2);
  assert.equal(f.span, 42);
  assert.deepEqual(f.bands, [3, 1, 0, 1, 1]);
  assert.equal(band(10), 0);
  assert.equal(band(11), 1);
  assert.equal(band(45), 4);
});

test('초기하분포 확률: 합 1, 1등 확률 1/8,145,060, 기대값 0.8', () => {
  const p = matchProbabilities();
  assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  assert.ok(Math.abs(p[6] - 1 / 8145060) < 1e-15);
  const mean = p.reduce((s, v, k) => s + v * k, 0);
  assert.ok(Math.abs(mean - EXPECTED_MATCHES) < 1e-12);
  assert.equal(EXPECTED_MATCHES, 0.8);
});

test('카이제곱 p값: 완전히 고르면 1, 한쪽으로 몰리면 0에 가깝다', () => {
  const even = Array.from({ length: 15 }, (_, i) => ({ nums: [1, 2, 3, 4, 5, 6].map((k) => ((i * 6 + k - 1) % 45) + 1).sort((a, b) => a - b) }));
  assert.ok(chiSquareUniform(even).p > 0.999);
  const skew = Array.from({ length: 200 }, () => ({ nums: [1, 2, 3, 4, 5, 6] }));
  assert.ok(chiSquareUniform(skew).p < 1e-10);
  const real = chiSquareUniform(draws);
  assert.ok(real.p > 0 && real.p < 1);
});

test('분위수', () => {
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(quantile([10, 20], 0.25), 12.5);
});
