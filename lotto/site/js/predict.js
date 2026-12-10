// 다음 회차 번호를 고르는 알고리즘들. 결과는 시드에 따라 정해진다 (같은 시드면 같은 번호).
//
// 참고한 공개 프로젝트
// - zhaoyangpp/LottoProphet: 번호별 확률 x 최근 가중치, 온도(1.2)를 준 비복원 추출
// - oahzxd/lottoery (Gail Howard 『Lottery Master Guide』): 홀짝, 고저, 합계, 미출현(遺漏), hot/cold 필터
// - 동행복권 통계 페이지: 동반 출현 번호

import { MAX, PICK, frequency, bonusFrequency, recentHits, gaps, pairMatrix, features, quantile } from './stats.js';

/** 시드 고정 난수 (mulberry32). 0 이상 1 미만을 돌려준다. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const STRATEGIES = [
  {
    id: 'ensemble',
    name: '종합 점수',
    summary: '장기 빈도, 최근 흐름, 미출현 기간, 동반 출현을 섞어 번호마다 점수를 매기고, 후보 조합 200개 중 지난 당첨 조합과 모양이 가장 비슷한 것을 골라요.',
    source: 'LottoProphet 기대값 모델 + Gail Howard 필터',
  },
  {
    id: 'frequency',
    name: '많이 나온 번호',
    summary: '1회부터 지금까지 자주 나온 번호일수록 잘 뽑혀요.',
    source: 'LottoProphet 번호별 확률',
  },
  {
    id: 'hot',
    name: '최근 흐름',
    summary: '최근 30회에 나온 번호일수록 잘 뽑혀요. 가까운 회차일수록 무게가 커요.',
    source: 'Gail Howard hot·cold (lottoery)',
  },
  {
    id: 'gap',
    name: '오래 안 나온 번호',
    summary: '마지막으로 나온 뒤 오래 지난 번호일수록 잘 뽑혀요.',
    source: 'lottoery 미출현 분석',
  },
  {
    id: 'pair',
    name: '같이 나온 번호',
    summary: '첫 번호를 뽑은 뒤, 이미 고른 번호와 같은 회차에 자주 나온 번호를 이어서 뽑아요.',
    source: '동행복권 동반 출현 통계',
  },
  {
    id: 'random',
    name: '완전 무작위',
    summary: '45개 번호를 똑같은 확률로 뽑아요. 다른 방법이 정말 나은지 비교하는 기준이에요.',
    source: '비교 기준',
  },
];

export const SAMPLE_TEMPERATURE = 1.2; // LottoProphet 과 같은 값. 1보다 크면 무작위성이 커진다.
const ENSEMBLE_CANDIDATES = 200;
const MAX_ATTEMPTS = 20000;

/** 지난 회차들로 알고리즘에 필요한 통계를 한 번에 계산해 둔다. draws 는 회차 오름차순. */
export function buildContext(draws) {
  const freq = frequency(draws);
  const meanFreq = (draws.length * PICK) / MAX;
  const gap = gaps(draws);
  const recent10 = recentHits(draws, 10);
  const pairs = pairMatrix(draws);
  const expectedPair = (draws.length * PICK * (PICK - 1)) / (MAX * (MAX - 1));

  // 최근 30회, 0.85^나이 로 줄어드는 가중 출현 점수
  const decay = new Array(MAX + 1).fill(0);
  const recent = draws.slice(-30);
  recent.forEach((d, i) => {
    const age = recent.length - 1 - i;
    for (const n of d.nums) decay[n] += 0.85 ** age;
  });

  const sums = draws.map((d) => features(d.nums).sum).sort((a, b) => a - b);
  const shapes = { odd: new Map(), high: new Map(), ac: new Map(), consecutive: new Map() };
  for (const d of draws) {
    const f = features(d.nums);
    for (const k of Object.keys(shapes)) shapes[k].set(f[k], (shapes[k].get(f[k]) || 0) + 1);
  }

  return {
    draws,
    size: draws.length,
    freq,
    meanFreq,
    bonusFreq: bonusFrequency(draws),
    gap,
    recent10,
    decay,
    pairs,
    expectedPair,
    sumLo: Math.round(quantile(sums, 0.1)),
    sumHi: Math.round(quantile(sums, 0.9)),
    shapes,
    past: new Set(draws.map((d) => d.nums.join('-'))),
  };
}

function normalize(w) {
  let sum = 0;
  for (let n = 1; n <= MAX; n++) sum += w[n];
  const mean = sum / MAX || 1;
  const out = new Array(MAX + 1).fill(0);
  for (let n = 1; n <= MAX; n++) out[n] = w[n] / mean;
  return out;
}

/** 전략별 번호 가중치 (평균 1). 인덱스가 번호. */
export function weights(ctx, strategyId) {
  const w = new Array(MAX + 1).fill(0);
  const decayMean = ctx.decay.slice(1).reduce((a, b) => a + b, 0) / MAX || 1;
  for (let n = 1; n <= MAX; n++) {
    const freqW = ctx.meanFreq ? ctx.freq[n] / ctx.meanFreq : 1;
    const hotW = 0.25 + ctx.decay[n] / decayMean;
    const gapW = Math.min(4, Math.max(0.2, (ctx.gap[n] + 1) / (MAX / PICK)));
    switch (strategyId) {
      case 'frequency':
      case 'pair':
        w[n] = freqW ** 3;
        break;
      case 'hot':
        w[n] = hotW;
        break;
      case 'gap':
        w[n] = gapW;
        break;
      case 'ensemble':
        w[n] = freqW ** 1.5 * hotW ** 0.6 * gapW ** 0.4;
        break;
      default:
        w[n] = 1;
    }
  }
  return normalize(w);
}

/** 가중치에 비례해 한 개를 고른다. exclude 에 든 번호는 건너뛴다. */
function pickOne(w, exclude, rand, temperature = 1) {
  let total = 0;
  const p = new Array(MAX + 1).fill(0);
  for (let n = 1; n <= MAX; n++) {
    if (exclude.has(n) || w[n] <= 0) continue;
    p[n] = w[n] ** (1 / temperature);
    total += p[n];
  }
  let r = rand() * total;
  for (let n = 1; n <= MAX; n++) {
    if (!p[n]) continue;
    r -= p[n];
    if (r < 0) return n;
  }
  for (let n = MAX; n >= 1; n--) if (p[n]) return n;
  throw new Error('고를 번호가 없음');
}

function sampleSet(ctx, strategyId, base, rand) {
  const chosen = new Set();
  while (chosen.size < PICK) {
    let w = base;
    if (strategyId === 'pair' && chosen.size > 0) {
      w = base.map((b, n) => {
        if (n === 0) return 0;
        let s = 0;
        for (const c of chosen) s += ctx.pairs[n][c];
        const ratio = ctx.expectedPair ? s / (chosen.size * ctx.expectedPair) : 1;
        return b * ratio ** 2;
      });
    }
    chosen.add(pickOne(w, chosen, rand, strategyId === 'random' ? 1 : SAMPLE_TEMPERATURE));
  }
  return [...chosen].sort((a, b) => a - b);
}

/**
 * 지난 당첨 조합의 모양 조건 (Gail Howard 필터). 통과하면 빈 배열, 아니면 걸린 조건 이름들.
 */
export function filterFailures(nums, ctx) {
  const f = features(nums);
  const fails = [];
  if (f.odd === 0 || f.odd === PICK) fails.push('홀짝');
  if (f.high === 0 || f.high === PICK) fails.push('고저');
  if (f.sum < ctx.sumLo || f.sum > ctx.sumHi) fails.push('합계');
  if (f.consecutive > 2) fails.push('연속번호');
  if (f.ac < 7) fails.push('AC값');
  if (f.maxBand > 3) fails.push('같은 색 공');
  if (ctx.past.has(nums.join('-'))) fails.push('지난 1등 조합');
  return fails;
}

export function passesFilters(nums, ctx) {
  return filterFailures(nums, ctx).length === 0;
}

function logShare(map, key, total) {
  return Math.log(((map.get(key) || 0) + 1) / (total + map.size + 1));
}

/** 종합 점수: 번호 가중치 + 지난 당첨 조합과 모양이 얼마나 흔한지 + 동반 출현. */
export function comboScore(nums, ctx, w) {
  const f = features(nums);
  let s = 0;
  for (const n of nums) s += Math.log(w[n]);
  for (const k of Object.keys(ctx.shapes)) s += logShare(ctx.shapes[k], f[k], ctx.size);
  if (ctx.expectedPair) {
    let pairSum = 0;
    for (let i = 0; i < nums.length; i++) for (let j = i + 1; j < nums.length; j++) pairSum += ctx.pairs[nums[i]][nums[j]];
    s += 0.5 * Math.log((pairSum / 15 + 1) / (ctx.expectedPair + 1));
  }
  return s;
}

function pickBonus(ctx, nums, mainWeights, rand, strategyId) {
  const exclude = new Set(nums);
  if (strategyId === 'random') return pickOne(new Array(MAX + 1).fill(1), exclude, rand);
  const meanBonus = ctx.size / MAX || 1;
  const w = new Array(MAX + 1).fill(0);
  for (let n = 1; n <= MAX; n++) w[n] = ((ctx.bonusFreq[n] + 1) / (meanBonus + 1)) * Math.sqrt(mainWeights[n]);
  return pickOne(w, exclude, rand, SAMPLE_TEMPERATURE);
}

/**
 * 다음 회차 번호 6개와 보너스 번호 1개를 고른다.
 * @param ctx buildContext() 결과
 * @param {string} strategyId STRATEGIES 의 id
 * @param {number} seed 같은 시드면 같은 결과
 * @param {{filters?: boolean}} options filters 기본값: random 만 false
 */
export function predict(ctx, strategyId = 'ensemble', seed = 1, options = {}) {
  if (!STRATEGIES.some((s) => s.id === strategyId)) throw new Error(`알 수 없는 전략: ${strategyId}`);
  const useFilters = options.filters ?? strategyId !== 'random';
  const rand = rng(seed);
  const w = weights(ctx, strategyId);

  let best = null;
  let bestScore = -Infinity;
  let valid = 0;
  let attempts = 0;
  const wanted = strategyId === 'ensemble' ? ENSEMBLE_CANDIDATES : 1;
  while (valid < wanted && attempts < MAX_ATTEMPTS) {
    attempts += 1;
    const nums = sampleSet(ctx, strategyId, w, rand);
    if (useFilters && !passesFilters(nums, ctx)) continue;
    valid += 1;
    const score = strategyId === 'ensemble' ? comboScore(nums, ctx, w) : 0;
    if (!best || score > bestScore) {
      best = nums;
      bestScore = score;
    }
  }
  if (!best) best = sampleSet(ctx, strategyId, w, rand); // 필터를 못 넘으면 마지막 표본을 쓴다 (실제로는 일어나지 않음)

  return {
    strategy: strategyId,
    seed,
    numbers: best,
    bonus: pickBonus(ctx, best, w, rand, strategyId),
    attempts,
    weights: w,
  };
}

/** 고른 번호마다 근거가 되는 통계. */
export function explain(ctx, nums) {
  const rank = Array.from({ length: MAX }, (_, i) => i + 1).sort((a, b) => ctx.freq[b] - ctx.freq[a] || a - b);
  return nums.map((n) => {
    let partner = null;
    for (const m of nums) {
      if (m === n) continue;
      if (!partner || ctx.pairs[n][m] > ctx.pairs[n][partner]) partner = m;
    }
    return {
      n,
      count: ctx.freq[n],
      rank: rank.indexOf(n) + 1,
      recent10: ctx.recent10[n],
      gap: ctx.gap[n],
      partner,
      partnerCount: partner ? ctx.pairs[n][partner] : 0,
    };
  });
}

/** 이번 주 기본 시드: 다음 회차 번호. 모든 방문자가 같은 주에 같은 추천을 본다. */
export function weeklySeed(nextNo, strategyId) {
  let h = 2166136261;
  for (const ch of `${nextNo}:${strategyId}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
