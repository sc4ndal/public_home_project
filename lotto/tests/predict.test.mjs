import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseDraws } from '../site/js/stats.js';
import { STRATEGIES, buildContext, predict, passesFilters, filterFailures, rng, weeklySeed, explain, weights } from '../site/js/predict.js';
import { backtestAll, EXPECTED_AT_LEAST_3 } from '../site/js/backtest.js';

const draws = parseDraws(JSON.parse(readFileSync(new URL('../site/data/draws.json', import.meta.url))));
const ctx = buildContext(draws);

test('모든 방법이 1~45 사이 서로 다른 번호 6개와 겹치지 않는 보너스를 낸다', () => {
  for (const s of STRATEGIES) {
    for (let seed = 1; seed <= 30; seed++) {
      const p = predict(ctx, s.id, seed);
      assert.equal(p.numbers.length, 6, s.id);
      assert.equal(new Set(p.numbers).size, 6, s.id);
      assert.ok(p.numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= 45), s.id);
      assert.deepEqual(p.numbers, [...p.numbers].sort((a, b) => a - b), s.id);
      assert.ok(p.bonus >= 1 && p.bonus <= 45 && !p.numbers.includes(p.bonus), s.id);
    }
  }
});

test('같은 시드면 같은 번호, 다른 시드면 대개 다른 번호', () => {
  const a = predict(ctx, 'ensemble', 42);
  const b = predict(ctx, 'ensemble', 42);
  assert.deepEqual([a.numbers, a.bonus], [b.numbers, b.bonus]);
  const distinct = new Set(Array.from({ length: 20 }, (_, i) => predict(ctx, 'ensemble', i + 1).numbers.join('-')));
  assert.ok(distinct.size >= 15, `서로 다른 조합 ${distinct.size}개`);
});

test('무작위를 뺀 방법은 조합 모양 검사를 통과한 번호만 낸다', () => {
  for (const s of STRATEGIES.filter((x) => x.id !== 'random')) {
    for (let seed = 1; seed <= 20; seed++) {
      const p = predict(ctx, s.id, seed);
      assert.deepEqual(filterFailures(p.numbers, ctx), [], `${s.id} seed ${seed}: ${p.numbers}`);
    }
  }
});

test('조합 모양 검사가 걸러야 할 것을 거른다', () => {
  assert.ok(filterFailures([1, 3, 5, 7, 9, 11], ctx).includes('홀짝'));
  assert.ok(filterFailures([1, 2, 3, 4, 5, 6], ctx).includes('연속번호'));
  assert.ok(filterFailures(draws[100].nums, ctx).includes('지난 1등 조합'));
  assert.equal(passesFilters([1, 2, 3, 4, 5, 6], ctx), false);
});

test('가중치는 평균 1이고 전략마다 성격이 맞다', () => {
  for (const s of STRATEGIES) {
    const w = weights(ctx, s.id);
    const mean = w.slice(1).reduce((a, b) => a + b, 0) / 45;
    assert.ok(Math.abs(mean - 1) < 1e-9, s.id);
  }
  const freqW = weights(ctx, 'frequency');
  const most = ctx.freq.indexOf(Math.max(...ctx.freq.slice(1)));
  const least = ctx.freq.indexOf(Math.min(...ctx.freq.slice(1)));
  assert.ok(freqW[most] > freqW[least]);
  const gapW = weights(ctx, 'gap');
  const oldest = ctx.gap.indexOf(Math.max(...ctx.gap.slice(1)));
  for (const n of draws.at(-1).nums) assert.ok(gapW[oldest] > gapW[n]);
});

test('많이 나온 번호 방법은 실제로 출현이 많은 번호를 더 자주 고른다', () => {
  const picks = new Array(46).fill(0);
  for (let seed = 1; seed <= 400; seed++) for (const n of predict(ctx, 'frequency', seed).numbers) picks[n] += 1;
  const order = Array.from({ length: 45 }, (_, i) => i + 1).sort((a, b) => ctx.freq[b] - ctx.freq[a]);
  const top = order.slice(0, 10).reduce((s, n) => s + picks[n], 0);
  const bottom = order.slice(-10).reduce((s, n) => s + picks[n], 0);
  assert.ok(top > bottom, `상위 10개 ${top}회, 하위 10개 ${bottom}회`);
});

test('난수와 주간 시드는 결정적이다', () => {
  const r1 = rng(7);
  const r2 = rng(7);
  for (let i = 0; i < 5; i++) assert.equal(r1(), r2());
  assert.equal(weeklySeed(1254, 'ensemble'), weeklySeed(1254, 'ensemble'));
  assert.notEqual(weeklySeed(1254, 'ensemble'), weeklySeed(1255, 'ensemble'));
});

test('근거 표는 번호마다 통계를 낸다', () => {
  const p = predict(ctx, 'ensemble', 3);
  const rows = explain(ctx, p.numbers);
  assert.equal(rows.length, 6);
  for (const r of rows) {
    assert.equal(r.count, ctx.freq[r.n]);
    assert.ok(r.rank >= 1 && r.rank <= 45);
    assert.ok(p.numbers.includes(r.partner) && r.partner !== r.n);
  }
});

test('백테스트는 미래 회차를 보지 않고, 무작위의 평균 적중은 0.8 근처다', () => {
  const res = backtestAll(draws, 60);
  assert.equal(res.rounds, 60);
  assert.equal(res.to, draws.at(-1).no);
  for (const r of res.results) {
    assert.equal(r.dist.reduce((a, b) => a + b, 0), 60);
    assert.ok(r.avg >= 0.2 && r.avg <= 1.6, `${r.id} 평균 ${r.avg}`);
  }
  // (C(6,3)C(39,3) + C(6,4)C(39,2) + C(6,5)C(39,1) + 1) / C(45,6) = 194130 / 8145060
  assert.ok(Math.abs(EXPECTED_AT_LEAST_3 - 194130 / 8145060) < 1e-12);
});
