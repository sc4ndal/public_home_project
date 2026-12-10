// 지난 회차로 알고리즘을 시험한다 (walk-forward): t회를 예측할 때는 t-1회까지만 쓴다.

import { buildContext, predict, STRATEGIES, weeklySeed } from './predict.js';
import { PICK, matchProbabilities, EXPECTED_MATCHES } from './stats.js';

/** 아무렇게나 골랐을 때 3개 이상 맞힐 확률 (5등 이상) = 194130 / 8145060 ≈ 2.38% */
export const EXPECTED_AT_LEAST_3 = matchProbabilities().slice(3).reduce((a, b) => a + b, 0);

/**
 * 최근 lastN 회차에 대해 모든 전략을 돌려 본다.
 * @returns {{from:number,to:number,rounds:number,results:Array}} 전략별 평균 적중 개수와 분포
 */
export function backtestAll(draws, lastN = 100, onProgress = () => {}) {
  const start = Math.max(30, draws.length - lastN);
  const results = STRATEGIES.map((s) => ({ id: s.id, name: s.name, dist: new Array(PICK + 1).fill(0), bonusHits: 0, total: 0 }));
  for (let t = start; t < draws.length; t++) {
    const ctx = buildContext(draws.slice(0, t));
    const actual = new Set(draws[t].nums);
    for (const r of results) {
      // 그 주에 사이트가 보여 줬을 번호와 같은 시드 (전략마다 다른 시드라 서로 독립)
      const pick = predict(ctx, r.id, weeklySeed(draws[t].no, r.id));
      const m = pick.numbers.filter((n) => actual.has(n)).length;
      r.dist[m] += 1;
      r.total += m;
      if (pick.bonus === draws[t].bonus) r.bonusHits += 1;
    }
    onProgress((t - start + 1) / (draws.length - start));
  }
  const rounds = draws.length - start;
  return {
    from: draws[start]?.no,
    to: draws[draws.length - 1]?.no,
    rounds,
    expectedAvg: EXPECTED_MATCHES,
    expectedAtLeast3: EXPECTED_AT_LEAST_3,
    results: results.map((r) => ({
      id: r.id,
      name: r.name,
      avg: rounds ? r.total / rounds : 0,
      atLeast3: rounds ? (r.dist[3] + r.dist[4] + r.dist[5] + r.dist[6]) / rounds : 0,
      dist: r.dist,
      bonusHits: r.bonusHits,
    })),
  };
}
