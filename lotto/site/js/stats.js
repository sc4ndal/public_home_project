// 로또 6/45 통계 계산. 브라우저와 Node(테스트) 양쪽에서 쓰는 순수 함수만 둔다.

export const MAX = 45;
export const PICK = 6;

/** draws.json 문서를 [{no, date, nums, bonus, winners1, prize1}] 로 바꾼다 (회차 오름차순). */
export function parseDraws(doc) {
  const idx = Object.fromEntries(doc.fields.map((f, i) => [f, i]));
  return doc.draws
    .map((r) => ({
      no: r[idx.no],
      date: r[idx.date],
      nums: [r[idx.n1], r[idx.n2], r[idx.n3], r[idx.n4], r[idx.n5], r[idx.n6]],
      bonus: r[idx.bonus],
      winners1: r[idx.winners1],
      prize1: r[idx.prize1],
    }))
    .sort((a, b) => a.no - b.no);
}

/** 볼 색 구간 (동행복권 공 색과 같다): 0 노랑 1-10, 1 파랑 11-20, 2 빨강 21-30, 3 회색 31-40, 4 초록 41-45 */
export function band(n) {
  return Math.min(4, Math.floor((n - 1) / 10));
}

/** 번호별 출현 횟수. 결과 배열의 인덱스가 번호다 (0번 칸은 비워 둔다). */
export function frequency(draws, { withBonus = false } = {}) {
  const c = new Array(MAX + 1).fill(0);
  for (const d of draws) {
    for (const n of d.nums) c[n] += 1;
    if (withBonus) c[d.bonus] += 1;
  }
  return c;
}

export function bonusFrequency(draws) {
  const c = new Array(MAX + 1).fill(0);
  for (const d of draws) c[d.bonus] += 1;
  return c;
}

/** 최근 k회 안에서 나온 횟수. */
export function recentHits(draws, k) {
  return frequency(draws.slice(-k));
}

/** 마지막으로 나온 뒤 지난 회차 수. 직전 회차에 나왔으면 0, 한 번도 안 나왔으면 draws.length. */
export function gaps(draws) {
  const g = new Array(MAX + 1).fill(draws.length);
  for (let i = draws.length - 1; i >= 0; i--) {
    const age = draws.length - 1 - i;
    for (const n of draws[i].nums) if (g[n] === draws.length) g[n] = age;
  }
  g[0] = 0;
  return g;
}

/** 번호별 최장 미출현 기간. */
export function longestGaps(draws) {
  const last = new Array(MAX + 1).fill(-1);
  const longest = new Array(MAX + 1).fill(0);
  draws.forEach((d, i) => {
    for (const n of d.nums) {
      longest[n] = Math.max(longest[n], i - last[n] - 1);
      last[n] = i;
    }
  });
  for (let n = 1; n <= MAX; n++) longest[n] = Math.max(longest[n], draws.length - 1 - last[n]);
  return longest;
}

/** 두 번호가 같은 회차에 함께 나온 횟수 (46x46, 대칭). */
export function pairMatrix(draws) {
  const m = Array.from({ length: MAX + 1 }, () => new Array(MAX + 1).fill(0));
  for (const d of draws) {
    const s = d.nums;
    for (let i = 0; i < s.length; i++) {
      for (let j = i + 1; j < s.length; j++) {
        m[s[i]][s[j]] += 1;
        m[s[j]][s[i]] += 1;
      }
    }
  }
  return m;
}

export function topPairs(draws, limit = 10) {
  const m = pairMatrix(draws);
  const out = [];
  for (let a = 1; a <= MAX; a++) for (let b = a + 1; b <= MAX; b++) out.push({ a, b, count: m[a][b] });
  out.sort((x, y) => y.count - x.count || x.a - y.a || x.b - y.b);
  return out.slice(0, limit);
}

/** 산술 복잡도(AC): 서로 다른 양의 차이 개수 - 5. 0~10, 클수록 번호가 고르게 흩어져 있다. */
export function acValue(nums) {
  const diffs = new Set();
  for (let i = 0; i < nums.length; i++) for (let j = i + 1; j < nums.length; j++) diffs.add(Math.abs(nums[i] - nums[j]));
  return diffs.size - (nums.length - 1);
}

/** 한 조합의 모양. Gail Howard 『Lottery Master Guide』와 LottoProphet 의 조합 특성을 따른다. */
export function features(numbers) {
  const nums = [...numbers].sort((a, b) => a - b);
  let consecutive = 0;
  for (let i = 1; i < nums.length; i++) if (nums[i] - nums[i - 1] === 1) consecutive += 1;
  const bands = [0, 0, 0, 0, 0];
  for (const n of nums) bands[band(n)] += 1;
  return {
    odd: nums.filter((n) => n % 2 === 1).length,
    high: nums.filter((n) => n >= 23).length,
    sum: nums.reduce((a, b) => a + b, 0),
    span: nums[nums.length - 1] - nums[0],
    consecutive,
    ac: acValue(nums),
    maxBand: Math.max(...bands),
    bands,
  };
}

/** 지난 회차들의 특성 값 분포. key 는 features() 의 필드 이름. */
export function distribution(draws, key, bucket = (v) => v) {
  const map = new Map();
  for (const d of draws) {
    const k = bucket(features(d.nums)[key]);
    map.set(k, (map.get(k) || 0) + 1);
  }
  return map;
}

/** 정렬된 수열에서 p 분위수 (0~1). */
export function quantile(sortedValues, p) {
  if (!sortedValues.length) return NaN;
  const pos = (sortedValues.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sortedValues[lo] + (sortedValues[hi] - sortedValues[lo]) * (pos - lo);
}

function choose(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** 아무 번호나 6개 골랐을 때 당첨번호 6개 중 k개를 맞힐 확률 (초기하분포). */
export function matchProbabilities() {
  const total = choose(MAX, PICK);
  return Array.from({ length: PICK + 1 }, (_, k) => (choose(PICK, k) * choose(MAX - PICK, PICK - k)) / total);
}

/** 기대 적중 개수 = 6 x 6 / 45 = 0.8 */
export const EXPECTED_MATCHES = (PICK * PICK) / MAX;

/**
 * 카이제곱 적합도 검정: 번호별 출현 횟수가 "모든 번호가 똑같이 나온다"에서 얼마나 벗어났는지.
 * 자유도 44. 반환값의 p 가 크면(예: 0.05 이상) 치우침이 있다고 말할 근거가 없다.
 */
export function chiSquareUniform(draws) {
  const f = frequency(draws);
  const expected = (draws.length * PICK) / MAX;
  let chi2 = 0;
  for (let n = 1; n <= MAX; n++) chi2 += (f[n] - expected) ** 2 / expected;
  return { chi2, df: MAX - 1, p: chiSquareSurvival(chi2, MAX - 1) };
}

// 카이제곱 분포의 위꼬리 확률 = 정규화 상부 불완전 감마함수 Q(df/2, x/2)
function chiSquareSurvival(x, df) {
  return gammaQ(df / 2, x / 2);
}

function gammaQ(a, x) {
  if (x <= 0) return 1;
  if (x < a + 1) return 1 - gammaPSeries(a, x);
  return gammaQContinuedFraction(a, x);
}

function logGamma(z) {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = z;
  const tmp = z + 5.5 - (z + 0.5) * Math.log(z + 5.5);
  let ser = 1.000000000190015;
  for (const ci of c) ser += ci / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / z);
}

function gammaPSeries(a, x) {
  let sum = 1 / a;
  let del = sum;
  for (let n = 1; n < 500; n++) {
    del *= x / (a + n);
    sum += del;
    if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
  }
  return sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
}

function gammaQContinuedFraction(a, x) {
  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return Math.exp(-x + a * Math.log(x) - logGamma(a)) * h;
}
