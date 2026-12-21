import {
  MAX, band, parseDraws, frequency, gaps, longestGaps, topPairs, features, chiSquareUniform, EXPECTED_MATCHES,
} from './stats.js';
import { STRATEGIES, buildContext, predict, explain, filterFailures, weeklySeed } from './predict.js';
import { EXPECTED_AT_LEAST_3 } from './backtest.js';

const $ = (sel) => document.querySelector(sel);
const fmt = new Intl.NumberFormat('ko-KR');
const pct = (v, digits = 1) => `${(v * 100).toFixed(digits)}%`;
const STORE_KEY = 'lotto645.method';
const TICKET_METHODS = ['ensemble', 'frequency', 'hot', 'gap', 'pair'];

const state = {
  draws: [],
  ctx: null,
  nextNo: 0,
  method: 'ensemble',
  seed: 0,
  pick: null,
  period: 0,
  withBonus: false,
};

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'style') node.setAttribute('style', v);
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) node.append(c);
  return node;
}

function ball(n, tag = 'span', extra = {}) {
  return el(tag, { class: 'ball', 'data-band': band(n), ...extra }, String(n));
}

function readStoredMethod() {
  try {
    const v = localStorage.getItem(STORE_KEY);
    return STRATEGIES.some((s) => s.id === v) ? v : null;
  } catch {
    return null;
  }
}

function storeMethod(id) {
  try { localStorage.setItem(STORE_KEY, id); } catch { /* 저장 못 해도 동작에는 지장 없음 */ }
}

function dateLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 원 단위 금액을 "16억 8,143만 원" 처럼 쓴다. */
function wonLabel(amount) {
  const eok = Math.floor(amount / 1e8);
  const man = Math.floor((amount % 1e8) / 1e4);
  if (eok && man) return `${fmt.format(eok)}억 ${fmt.format(man)}만 원`;
  if (eok) return `${fmt.format(eok)}억 원`;
  return `${fmt.format(man)}만 원`;
}

function randomSeed() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0];
}

// ---------- 첫 화면 ----------

function renderMethods() {
  const box = $('#methods');
  for (const s of STRATEGIES) {
    const input = el('input', { type: 'radio', name: 'method', value: s.id, id: `m-${s.id}` });
    input.checked = s.id === state.method;
    input.addEventListener('change', () => {
      state.method = s.id;
      storeMethod(s.id);
      state.seed = weeklySeed(state.nextNo, s.id);
      updatePick();
    });
    box.append(el('label', { class: 'method', for: `m-${s.id}` }, input, s.name));
  }
}

function buildSlip() {
  const grid = $('#slipGrid');
  for (let n = 1; n <= MAX; n++) grid.append(el('div', { class: 'cell', 'data-n': n }, el('span', {}, String(n))));
}

function updatePick() {
  const weekly = weeklySeed(state.nextNo, state.method);
  state.pick = predict(state.ctx, state.method, state.seed);
  const { numbers, bonus } = state.pick;
  const strategy = STRATEGIES.find((s) => s.id === state.method);

  $('#mainBalls').replaceChildren(...numbers.map((n) => ball(n, 'li')));
  const b = $('#bonusBall');
  b.textContent = String(bonus);
  b.dataset.band = band(bonus);
  b.setAttribute('aria-label', `보너스 번호 ${bonus}`);
  $('#methodSummary').textContent = `${strategy.summary} 참고: ${strategy.source}.`;
  $('#backToWeekly').disabled = state.seed === weekly;

  const slip = document.querySelector('.slip');
  const order = new Map(numbers.map((n, i) => [n, i]));
  for (const cell of document.querySelectorAll('#slipGrid .cell')) {
    const n = Number(cell.dataset.n);
    cell.classList.toggle('is-marked', order.has(n));
    cell.style.setProperty('--order', order.get(n) ?? 0);
  }
  slip.classList.remove('is-inking');
  void slip.offsetWidth; // 애니메이션을 처음부터 다시 그리게 한다
  slip.classList.add('is-inking');

  renderWhy();
  renderShapes();
}

// ---------- 5게임 ----------

function ticketGames() {
  return TICKET_METHODS.map((id, i) => {
    const p = predict(state.ctx, id, weeklySeed(state.nextNo, id));
    return { game: 'ABCDE'[i], name: STRATEGIES.find((s) => s.id === id).name, ...p };
  });
}

function renderTicket() {
  const games = ticketGames();
  $('#ticketRows').replaceChildren(
    ...games.map((g) => el('li', {},
      el('span', { class: 'game', 'aria-label': `${g.game} 게임` }, g.game),
      el('span', { class: 'name' }, g.name),
      el('span', { class: 'nums' }, ...g.numbers.map((n) => ball(n)), el('span', { class: 'sep', 'aria-hidden': 'true' }, '+'), ball(g.bonus, 'span', { 'aria-label': `보너스 ${g.bonus}` })),
    )),
  );

  $('#copyTicket').addEventListener('click', async () => {
    const pad = (n) => String(n).padStart(2, '0');
    const text = [
      `로또 6/45 ${state.nextNo}회 추천 번호`,
      ...games.map((g) => `${g.game} ${g.name}: ${g.numbers.map(pad).join(' ')} (보너스 ${pad(g.bonus)})`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      $('#copyState').textContent = '5게임을 복사했어요.';
    } catch {
      $('#copyState').textContent = '복사하지 못했어요. 번호를 직접 선택해서 복사해 주세요.';
    }
  });
}

// ---------- 근거 ----------

function renderWhy() {
  const rows = explain(state.ctx, state.pick.numbers);
  $('#whyTable tbody').replaceChildren(
    ...rows.map((r) => el('tr', {},
      el('td', {}, ball(r.n)),
      el('td', {}, `${fmt.format(r.count)}회 `, el('span', { class: 'cell-note' }, `${r.rank}위`)),
      el('td', {}, `${r.recent10}회`),
      el('td', {}, r.gap === 0 ? '지난 회차에 나옴' : `${r.gap}회째`),
      el('td', {}, r.partner ? ball(r.partner) : '', el('span', { class: 'cell-note' }, r.partner ? ` ${r.partnerCount}회` : '')),
    )),
  );

  const f = features(state.pick.numbers);
  const fails = new Set(filterFailures(state.pick.numbers, state.ctx));
  const items = [
    ['홀짝', `홀 ${f.odd} : 짝 ${6 - f.odd}`, '6:0, 0:6 제외'],
    ['고저', `높은 번호(23 이상) ${f.high}개`, '6개 모두 낮거나 높으면 제외'],
    ['합계', `${f.sum}`, `지난 조합 80%가 든 ${state.ctx.sumLo}~${state.ctx.sumHi}`],
    ['연속번호', `${f.consecutive}쌍`, '3쌍 이상 제외'],
    ['AC값', `${f.ac}`, '7 미만 제외 (번호 간격이 단조로움)'],
    ['같은 색 공', `최대 ${f.maxBand}개`, '한 색에서 4개 이상 제외'],
    ['지난 1등 조합', fails.has('지난 1등 조합') ? '같은 조합 있음' : '겹치지 않음', '이미 나온 1등 조합 제외'],
  ];
  const note = state.method === 'random' ? ' 완전 무작위는 이 검사를 하지 않아요.' : '';
  $('.checks-lede').textContent = `지난 당첨 조합에 드물었던 모양은 걸러요 (Gail Howard 방식).${note}`;
  $('#checkList').replaceChildren(
    ...items.map(([name, value, rule]) => el('li', { class: fails.has(name) ? 'is-fail' : null },
      el('span', { class: 'check-name' }, name),
      el('span', {}, `${value}${fails.has(name) ? ' (기준 밖)' : ''}`, el('span', { class: 'check-rule' }, rule)),
    )),
  );
}

// ---------- 출현 횟수 ----------

function renderFrequency() {
  const draws = state.period ? state.draws.slice(-state.period) : state.draws;
  const f = frequency(draws, { withBonus: state.withBonus });
  const max = Math.max(...f.slice(1));
  $('#freqGrid').replaceChildren(
    ...Array.from({ length: MAX }, (_, i) => i + 1).map((n) => el('li', { 'aria-label': `${n}번 ${f[n]}회` },
      ball(n, 'span', { 'aria-hidden': 'true' }),
      el('span', { class: 'freq-count', 'aria-hidden': 'true' }, `${f[n]}회`),
      el('span', { class: 'freq-bar', 'aria-hidden': 'true' }, el('i', { style: `--v:${max ? f[n] / max : 0}` })),
    )),
  );

  const order = Array.from({ length: MAX }, (_, i) => i + 1).sort((a, b) => f[b] - f[a] || a - b);
  const item = (n) => el('li', {}, ball(n), `${f[n]}회`);
  $('#mostList').replaceChildren(...order.slice(0, 6).map(item));
  $('#leastList').replaceChildren(...order.slice(-6).reverse().map(item));

  const range = state.period ? `최근 ${state.period}회(${draws[0].no}~${draws.at(-1).no}회)` : `1~${draws.at(-1).no}회`;
  $('#freqLede').textContent = `${range} 당첨번호 ${state.withBonus ? '7' : '6'}개씩을 셌어요. 동행복권 통계 페이지와 같은 기준이에요.`;
}

function renderFairness() {
  const { chi2, p } = chiSquareUniform(state.draws);
  const f = frequency(state.draws);
  const counts = f.slice(1);
  const most = Math.max(...counts);
  const least = Math.min(...counts);
  const verdict = p >= 0.05
    ? '이 정도 차이는 공이 완전히 공정해도 흔히 생겨요. 특정 번호가 더 잘 나온다고 볼 근거는 없어요.'
    : '우연이라고 보기엔 차이가 큰 편이에요. 다만 이것만으로 다음 회차를 맞힐 수는 없어요.';
  $('#fairness').textContent = `가장 많이 나온 번호(${most}회)와 가장 적게 나온 번호(${least}회)의 차이는 ${most - least}회예요. 카이제곱 검정 결과 p = ${p.toFixed(2)} (χ² = ${chi2.toFixed(1)}, 자유도 44). ${verdict}`;
}

function bindFrequencyControls() {
  for (const btn of document.querySelectorAll('#periodControl button')) {
    btn.addEventListener('click', () => {
      state.period = Number(btn.dataset.period);
      for (const b of document.querySelectorAll('#periodControl button')) b.setAttribute('aria-pressed', String(b === btn));
      renderFrequency();
    });
  }
  $('#withBonus').addEventListener('change', (e) => {
    state.withBonus = e.target.checked;
    renderFrequency();
  });
}

// ---------- 미출현 ----------

function renderGaps() {
  const g = gaps(state.draws);
  const longest = longestGaps(state.draws);
  const latest = state.draws.at(-1).no;
  const order = Array.from({ length: MAX }, (_, i) => i + 1).sort((a, b) => g[b] - g[a] || a - b).slice(0, 10);
  $('#gapsTable tbody').replaceChildren(
    ...order.map((n) => el('tr', {},
      el('td', {}, ball(n)),
      el('td', {}, g[n] === 0 ? '지난 회차' : `${g[n]}회째`),
      el('td', {}, `${latest - g[n]}회`),
      el('td', {}, `${longest[n]}회`),
    )),
  );
}

// ---------- 조합 모양 ----------

const SHAPES = [
  { key: 'odd', title: '홀수 개수', values: [0, 1, 2, 3, 4, 5, 6], label: (v) => `홀 ${v} : 짝 ${6 - v}` },
  { key: 'high', title: '23 이상 번호 개수', values: [0, 1, 2, 3, 4, 5, 6], label: (v) => `${v}개` },
  {
    key: 'sum', title: '번호 합계', values: ['~80', '81~100', '101~120', '121~140', '141~160', '161~180', '181~200', '201~'],
    bucket: (s) => (s <= 80 ? '~80' : s > 200 ? '201~' : `${Math.floor((s - 1) / 20) * 20 + 1}~${Math.floor((s - 1) / 20) * 20 + 20}`),
    label: (v) => v,
  },
  { key: 'consecutive', title: '연속번호 쌍', values: [0, 1, 2, '3+'], bucket: (v) => (v >= 3 ? '3+' : v), label: (v) => `${v}쌍` },
  { key: 'ac', title: 'AC값 (번호 간격의 다양함)', values: [3, 4, 5, 6, 7, 8, 9, 10], bucket: (v) => Math.max(3, v), label: (v) => (v === 3 ? '3 이하' : String(v)) },
  { key: 'maxBand', title: '한 색에서 가장 많이 나온 공', values: [1, 2, 3, 4, 5], bucket: (v) => Math.min(5, v), label: (v) => `${v}개` },
];

function renderShapes() {
  const total = state.draws.length;
  const pickF = features(state.pick.numbers);
  const all = state.draws.map((d) => features(d.nums));
  $('#shapeGrid').replaceChildren(
    ...SHAPES.map((s) => {
      const bucket = s.bucket || ((v) => v);
      const counts = new Map(s.values.map((v) => [v, 0]));
      for (const f of all) {
        const k = bucket(f[s.key]);
        counts.set(k, (counts.get(k) || 0) + 1);
      }
      const max = Math.max(...counts.values());
      const pickKey = bucket(pickF[s.key]);
      return el('figure', { class: 'shape' },
        el('h3', {}, s.title),
        el('ol', { class: 'shape-rows' },
          ...s.values.map((v) => {
            const c = counts.get(v) || 0;
            return el('li', { class: v === pickKey ? 'is-pick' : null },
              el('span', { class: 'label' }, s.label(v)),
              el('span', { class: 'shape-track', 'aria-hidden': 'true' }, el('i', { style: `--v:${max ? c / max : 0}` })),
              el('span', { class: 'share' }, pct(c / total)),
            );
          }),
        ),
      );
    }),
  );
}

// ---------- 동반 출현 ----------

function renderPairs() {
  const pairs = topPairs(state.draws, 10);
  const expected = (state.draws.length * 30) / (45 * 44);
  $('#pairsLede').textContent = `두 번호가 같은 회차에 함께 나온 횟수예요. 번호 쌍 하나는 평균 ${expected.toFixed(1)}회 함께 나와요.`;
  const lastTogether = (a, b) => {
    for (let i = state.draws.length - 1; i >= 0; i--) {
      const s = state.draws[i].nums;
      if (s.includes(a) && s.includes(b)) return state.draws[i].no;
    }
    return null;
  };
  $('#pairsTable tbody').replaceChildren(
    ...pairs.map((p) => el('tr', {},
      el('td', {}, ball(p.a), ball(p.b)),
      el('td', {}, `${p.count}회`),
      el('td', {}, `${lastTogether(p.a, p.b)}회`),
    )),
  );
}

// ---------- 성적표 ----------

const REPORT_ROUNDS = 100;

// 무작위로 골라도 평균 적중 개수는 흔들린다. 한 회의 분산(초기하분포)은 6*6*39*39/(45*45*44) ≈ 0.61.
// 방법 6개를 한꺼번에 비교하므로 본페로니 보정(양측 5%/6 → z ≈ 2.64)을 한 범위를 쓴다.
function randomBand(rounds) {
  const se = Math.sqrt((6 * 6 * 39 * 39) / (45 * 45 * 44) / rounds);
  const z = 2.64;
  return { lo: EXPECTED_MATCHES - z * se, hi: EXPECTED_MATCHES + z * se };
}

const CHART_MIN = 0.4;
const CHART_MAX = 1.2;
const chartAt = (v) => `${(((Math.min(CHART_MAX, Math.max(CHART_MIN, v)) - CHART_MIN) / (CHART_MAX - CHART_MIN)) * 100).toFixed(2)}%`;

function renderDotChart(result) {
  const { lo, hi } = randomBand(result ? result.rounds : REPORT_ROUNDS);
  const track = (avg) => el('span', { class: 'dot-track', 'aria-hidden': 'true', style: `--lo:${chartAt(lo)};--hi:${chartAt(hi)}` },
    el('span', { class: 'dot-band' }),
    el('span', { class: 'dot-expected', style: `--at:${chartAt(EXPECTED_MATCHES)}` }),
    el('span', { class: 'dot', style: `--at:${chartAt(avg ?? EXPECTED_MATCHES)}` }),
  );
  $('#dotRows').replaceChildren(...STRATEGIES.map((st) => {
    const r = result && result.results.find((x) => x.id === st.id);
    const label = r ? `${st.name}: 평균 ${r.avg.toFixed(2)}개` : `${st.name}: 계산 전`;
    return el('li', { class: r ? null : 'is-pending', title: label },
      el('span', { class: 'dot-name' }, st.name, el('span', { class: 'sr-only' }, r ? ` 평균 ${r.avg.toFixed(2)}개` : ' 계산 전')),
      track(r?.avg),
    );
  }));
  $('#dotCaption').textContent = `색칠한 띠(${lo.toFixed(2)}~${hi.toFixed(2)}개)는 아무렇게나 골라도 평균이 흔들리는 범위, 점선은 이론값 ${EXPECTED_MATCHES.toFixed(2)}개예요.`;
  const ticks = [0.4, 0.6, 0.8, 1.0, 1.2];
  $('#dotAxis').replaceChildren(
    el('span', {}),
    el('span', { class: 'dot-ticks' }, ...ticks.map((t) => el('span', { style: `--at:${chartAt(t)}` }, t.toFixed(1)))),
  );
}

function renderReportPending() {
  const waiting = () => el('td', {}, '계산 전');
  const rows = STRATEGIES.map((s) => el('tr', { class: 'is-pending' }, el('td', {}, s.name), waiting(), waiting(), waiting()));
  rows.push(el('tr', { class: 'is-baseline' },
    el('td', {}, '아무렇게나 고를 때 (이론값)'),
    el('td', {}, EXPECTED_MATCHES.toFixed(2)),
    el('td', {}, `${(EXPECTED_AT_LEAST_3 * REPORT_ROUNDS).toFixed(1)}회 `, el('span', { class: 'cell-note' }, pct(EXPECTED_AT_LEAST_3, 2))),
    el('td', {}, `${(REPORT_ROUNDS / 45).toFixed(1)}회`),
  ));
  $('#reportTable tbody').replaceChildren(...rows);
  renderDotChart(null);
}

function renderReport(result) {
  const rows = result.results.map((r) => el('tr', {},
    el('td', {}, r.name),
    el('td', {}, r.avg.toFixed(2)),
    el('td', {}, `${r.dist[3] + r.dist[4] + r.dist[5] + r.dist[6]}회 `, el('span', { class: 'cell-note' }, pct(r.atLeast3))),
    el('td', {}, `${r.bonusHits}회`),
  ));
  rows.push(el('tr', { class: 'is-baseline' },
    el('td', {}, '아무렇게나 고를 때 (이론값)'),
    el('td', {}, result.expectedAvg.toFixed(2)),
    el('td', {}, `${(result.expectedAtLeast3 * result.rounds).toFixed(1)}회 `, el('span', { class: 'cell-note' }, pct(result.expectedAtLeast3, 2))),
    el('td', {}, `${(result.rounds / 45).toFixed(1)}회`),
  ));
  $('#reportTable tbody').replaceChildren(...rows);
  renderDotChart(result);

  const { lo, hi } = randomBand(result.rounds);
  const sorted = [...result.results].sort((a, b) => b.avg - a.avg);
  const best = sorted[0];
  const worst = sorted.at(-1);
  const outside = result.results.filter((r) => r.avg < lo || r.avg > hi);
  $('#reportVerdict').textContent = outside.length === 0
    ? `${result.from}~${result.to}회 결과, 6가지 방법의 평균은 ${worst.avg.toFixed(2)}~${best.avg.toFixed(2)}개예요. 아무렇게나 골라도 방법 6개를 ${result.rounds}회씩 시험하면 평균이 ${lo.toFixed(2)}~${hi.toFixed(2)}개 사이에서 흔들려요. 가장 높은 "${best.name}"도 이 범위 안이라 운과 구별되지 않아요.`
    : `${result.from}~${result.to}회 결과, 우연으로 흔들리는 범위(${lo.toFixed(2)}~${hi.toFixed(2)}개)를 벗어난 방법이 있어요: ${outside.map((r) => `${r.name} ${r.avg.toFixed(2)}개`).join(', ')}. 다만 지난 ${result.rounds}회 한 번의 결과라, 다음 회차에도 그럴지는 알 수 없어요.`;
}

function startReport() {
  const cacheKey = `lotto645.report.${state.draws.at(-1).no}.${REPORT_ROUNDS}`;
  try {
    const cached = sessionStorage.getItem(cacheKey);
    if (cached) {
      renderReport(JSON.parse(cached));
      $('#reportProgress').textContent = `${REPORT_ROUNDS}회 계산을 마쳤어요.`;
      return;
    }
  } catch { /* 저장소를 못 쓰면 새로 계산 */ }

  const bar = $('#reportBar');
  bar.hidden = false;
  $('#reportProgress').textContent = '최근 100회를 하나씩 예측하는 중이에요.';
  for (const td of document.querySelectorAll('#reportTable tr.is-pending td:not(:first-child)')) td.textContent = '계산 중';
  const worker = new Worker(new URL('./backtest.worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (event) => {
    if (event.data.progress != null) bar.value = event.data.progress;
    if (event.data.result) {
      bar.hidden = true;
      $('#reportProgress').textContent = `${REPORT_ROUNDS}회 계산을 마쳤어요.`;
      renderReport(event.data.result);
      try { sessionStorage.setItem(cacheKey, JSON.stringify(event.data.result)); } catch { /* 무시 */ }
      worker.terminate();
    }
  };
  worker.onerror = () => {
    bar.hidden = true;
    $('#reportProgress').textContent = '성적표를 계산하지 못했어요. 새로고침해 보세요.';
  };
  worker.postMessage({ draws: state.draws, lastN: REPORT_ROUNDS });
}

function watchReport() {
  const section = $('.report');
  if (!('IntersectionObserver' in window)) {
    startReport();
    return;
  }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect();
      startReport();
    }
  }, { rootMargin: '300px 0px' });
  io.observe(section);
}

// ---------- 지난 회차 ----------

function historyRow(d) {
  return el('tr', {},
    el('td', {}, `${d.no}회`),
    el('td', {}, dateLabel(d.date)),
    el('td', {}, ...d.nums.map((n) => ball(n))),
    el('td', {}, ball(d.bonus)),
    el('td', {}, d.winners1 ? `${d.winners1}명, 1인당 ${wonLabel(d.prize1)}` : '당첨자 없음 (이월)'),
  );
}

function renderHistory(list) {
  $('#historyTable tbody').replaceChildren(...list.map(historyRow));
}

function bindSearch() {
  const latest = state.draws.at(-1).no;
  $('#searchNo').max = String(latest);
  $('#searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const no = Number($('#searchNo').value);
    const d = state.draws.find((x) => x.no === no);
    if (!d) {
      $('#searchState').textContent = `1회부터 ${latest}회 사이의 회차를 넣어 주세요.`;
      return;
    }
    renderHistory([d]);
    $('#searchState').textContent = `${no}회 결과예요.`;
    $('#searchReset').hidden = false;
  });
  $('#searchReset').addEventListener('click', () => {
    renderHistory(state.draws.slice(-10).reverse());
    $('#searchState').textContent = '';
    $('#searchReset').hidden = true;
    $('#searchNo').value = '';
  });
}

// ---------- 시작 ----------

async function main() {
  buildSlip();
  let doc;
  try {
    const res = await fetch('data/draws.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    doc = await res.json();
  } catch {
    $('#dataState').textContent = '당첨번호 파일을 불러오지 못했어요. 새로고침해 보세요.';
    $('#reroll').disabled = true;
    return;
  }

  state.draws = parseDraws(doc);
  state.ctx = buildContext(state.draws);
  const latest = state.draws.at(-1);
  state.nextNo = latest.no + 1;
  state.method = readStoredMethod() || 'ensemble';
  state.seed = weeklySeed(state.nextNo, state.method);

  $('#dataState').textContent = `${latest.no}회(${dateLabel(latest.date)} 추첨)까지 반영`;
  $('#heroTitle').textContent = `${state.nextNo}회 추천 번호`;
  $('#lede').textContent = `1회부터 ${latest.no}회까지 당첨번호로 고른 ${dateLabel(addDays(latest.date, 7))} 추첨 번호예요. 추첨은 매번 독립이라 어떤 방법도 당첨 확률을 올리지는 못해요.`;
  $('#footerUpdated').textContent = `마지막 반영: ${latest.no}회, ${dateLabel(latest.date)} 추첨`;
  document.title = `${state.nextNo}회 추천 번호 | 로또 6/45 번호 연구소`;

  renderMethods();
  $('#reroll').addEventListener('click', () => {
    state.seed = randomSeed();
    updatePick();
  });
  $('#backToWeekly').addEventListener('click', () => {
    state.seed = weeklySeed(state.nextNo, state.method);
    updatePick();
  });

  updatePick();
  renderTicket();
  renderFrequency();
  renderFairness();
  bindFrequencyControls();
  renderGaps();
  renderPairs();
  renderHistory(state.draws.slice(-10).reverse());
  bindSearch();
  renderReportPending();
  watchReport();
}

// 다른 사이트 안(iframe)에서는 frame-guard.js 가 화면을 가리므로 그리지 않는다
if (!document.documentElement.hasAttribute('data-framed')) main();
