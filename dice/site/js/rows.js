import { HAVE, LEGENDS, ORDER, PAIRS } from './dice.js';
import { DECKS } from './decks.js';
import { GOLD, ORANGE } from './extra.js';
import { ELIXIR, LAUREL } from './laurel.js';
import { ENSEMBLE, FLARE, NIGHT } from './ensemble.js';
import { LEVEL2 } from './level2.js';
import { LIME, LIME_GOLD } from './lime.js';
import { LAPIS, LAPIS_GOLD, STIGMA } from './stigma.js';

// 덱 열쇠 → decks.js 와 같은 자리의 값 15개, 이어서 빨간 열쇠가 더해 주는 점수 [기본, 울림의 휘장],
// 영약의 휘장 기대 점수, 나머지 소장품이 더해 주는 점수 [기본, 울림의 휘장] 6쌍과 흐르는 별빛,
// 휘장이 레벨 2일 때 더 받는 점수 [반석, 울림], 무지개 사탕 [기본, 울림의 휘장],
// 곤충 호박석 [기본, 울림의 휘장] (덱 8가지를 계산한 평균).
// 빨간 열쇠는 덱 8가지를 계산해 보니 흑금색이 있는지에 따라서만 달라져서 평균을 쓴다.
// 회색과 보라는 점수에 영향이 없어 하양과 같다. 흑금색은 노랑이 없으면 정확한 값이고, 주황이나 노랑+흑금색이 든 덱은
// 그 주사위 하나를 하양 대신 넣었을 때의 차이를 더한 근삿값이다.
// 격려의 손, 에너지 결정체, 사냥 나팔, 불안정한 리듬, 진주 조개, 기울어진 균열: 덱 9가지를 6만 턴씩 굴려 낸 평균
const MORE = { gold: [6, 4, 37, 76, 39, 42, 49, 99, 6, 13, 0, 58], plain: [6, 3, 31, 56, 36, 33, 47, 92, 14, 16, 0, 43] };

const cache = new Map();
const plus = (row, more, base) => row.map((x, i) => x + more[i] - base[i]);

// 표에 없는 두 번째 주사위 (초록은 세 번째)
const extra = (key) => [...ORDER].find((c) => key.split(c).length - 1 > (c === 'g' || PAIRS.includes(c) ? 2 : 1));
// 같은 주사위 여러 개를 직접 계산한 덱 [기본, 울림의 휘장]
const TWINS = { mmgboo: [1213, 2223], gggboo: [1191, 2170], mmggoo: [930, 1912], mmmboo: [1233, 2276], mm: [700, 1149] };
export const isEstimate = (key) => extra(key) || /[ajktqxfGADET]/.test(key) || (/[bvusz]/.test(key) && key.includes('y')) || (key.includes('z') && /[vus]/.test(key));

// 자수정 I·II 와 연보라 2개: 하양 2개 대신 넣었을 때 줄어드는 점수 [기본, 울림] (덱 10가지씩 계산한 평균)
// 차례대로 그냥, 흑금색, 흑요석, 흑요석+흑금색이 든 덱
const LOSS = { tt: [[32, 43], [60, 60], [39, 107], [69, 113]], qq: [[27, 37], [52, 53], [33, 92], [55, 90]], xx: [[20, 30], [39, 45], [25, 60], [41, 66]] };

const full = new Map();
// 이어서 미니어처 월드 [45..46], 군무 [47..48], 불꽃 [49], 전기 결정체 [50..51], 미성숙한 폭탄 [52..53],
// 소형 카메라 [54..55], 휘장 Lv.3 추가분 [56 반석, 57 울림, 58 영약, 59 군무], 불야의 휘장 [60..61] (총 62개)
export function row(key) {
  if (full.has(key)) return full.get(key);
  const r = core(key);
  const count = (c) => key.split(c).length - 1;
  const x = [1, ...[...ENSEMBLE.kinds].map(count), count('oo'), count('xx'), count('tt'), count('qq')];
  const dot = (w) => x.reduce((sum, v, i) => sum + v * w[i], 0);
  const ensKey = key.replace(/[lpchAPDET]/g, '');
  const [ens, bad] = ENSEMBLE.exact[ensKey] ?? [dot(ENSEMBLE.w) + 160 * count('G'), Math.min(1, Math.max(0, dot(ENSEMBLE.b)))];
  // 용암, 마노 I·II, 석회암, 순금은 하양 대신 넣어 계산한 차이
  const flareKey = key.replace(/[lpPDET]/g, '');
  const flare = FLARE[flareKey] ?? 130 + 1.4 * r[0] + 83 * count('f') + 37 * count('A') + 30 * count('h') + 20 * count('c') + 36 * count('G');
  const nightKey = key.replace(/[lpchAP]/g, '');
  const [nightEv, nightBad] = NIGHT[nightKey] ?? [
    300 + 1.04 * r[0] + 112 * count('G') + 165 * count('D') + 12 * count('E') + 30 * count('T'),
    Math.min(1, Math.max(0, r[1] + 0.02)),
  ];
  const all = [
    ...r,
    r[0] * 0.05, r[8] * 0.05, // 45..46 미니어처 월드
    ens, bad, flare, // 47..49 군무 Lv.2, 불꽃 Lv.3
    15 + 0.025 * r[0], 10 + 0.031 * r[8], // 50..51 전기 결정체
    20 + 0.038 * r[0], 0.081 * r[8], // 52..53 미성숙한 폭탄
    Math.max(0, 0.052 * r[0] - 22), Math.max(0, 0.082 * r[8] - 35), // 54..55 소형 카메라
    Math.max(0, 0.32 * r[0] - 110 + (key.includes('oo') ? 15 : 0)), // 56 반석 Lv.3
    Math.max(0, 36 + (key.includes('oo') ? 38 : 0) + (key.includes('b') ? 45 : 0)), // 57 울림 Lv.3
    key.includes('u') ? 137 : Math.min(88, Math.max(53, 0.045 * r[17] + 8)), // 58 영약 Lv.3
    10 + 0.062 * ens, // 59 군무 Lv.3
    nightEv, nightBad, // 60..61 불야의 휘장 Lv.3
    28 + 0.027 * r[0], 24 + 0.021 * r[8], // 62..63 황동 열쇠
  ];
  full.set(key, all);
  return all;
}

function core(key) {
  if (cache.has(key)) return cache.get(key);
  for (const [pair, loss] of Object.entries(LOSS)) if (key.includes(pair)) {
    const r = [...core(key.replace(pair, ''))];
    const [basic, resound] = loss[(key.includes('oo') ? 2 : 0) + (key.includes('b') ? 1 : 0)];
    r[0] -= basic;
    r[8] -= resound;
    r[17] -= basic;
    cache.set(key, r);
    return r;
  }
  const c = extra(key);
  if (c) {
    // 하나 더 넣을 때 앞의 하나와 같은 비율로 늘어난다고 본다
    const one = core(key.replace(c, ''));
    const two = core(key.replace(c, '').replace(c, ''));
    const r = [...one];
    for (const i of [0, 8]) r[i] = TWINS[key]?.[i / 8] ?? one[i] ** 2 / two[i];
    for (const i of [1, 9]) r[i] = Math.min(1, Math.max(0, 2 * one[i] - two[i]));
    r[17] += r[0] - one[0];
    cache.set(key, r);
    return r;
  }
  const base = key.replace(/[ablvpujszkcfhGAPDET]/g, '');
  const plain = base.replace('y', '');
  let r = DECKS[base];
  if (key.includes('b')) r = base === plain ? GOLD[base] : plus(r, GOLD[plain], DECKS[plain]);
  if (key.includes('a')) {
    const d = DECKS[plain];
    const [ev, bad, rev, rbad] = ORANGE[plain];
    r = r.map((x, i) => x + ({ 0: ev, 1: bad, 8: rev, 9: rbad }[i] ?? d[i]) - d[i]);
  }
  if (key.includes('v')) {
    const gold = key.includes('b');
    const d = gold ? GOLD[plain] : DECKS[plain];
    const [ev, bad, rev, rbad] = (gold ? LIME_GOLD : LIME)[plain];
    r = r.map((x, i) => x + ({ 0: ev, 1: bad, 8: rev, 9: rbad }[i] ?? d[i]) - d[i]);
  }
  if (key.includes('u')) {
    const d = DECKS[plain];
    const [ev, bad, rev, rbad] = LAUREL[plain];
    r = r.map((x, i) => x + ({ 0: ev, 1: bad, 8: rev, 9: rbad }[i] ?? d[i]) - d[i]);
  }
  if (key.includes('s')) {
    const d = DECKS[plain];
    const [ev, bad, rev, rbad] = STIGMA[plain];
    r = r.map((x, i) => x + ({ 0: ev, 1: bad, 8: rev, 9: rbad }[i] ?? d[i]) - d[i]);
  }
  if (key.includes('z')) {
    const gold = key.includes('b');
    const d = gold ? GOLD[plain] : DECKS[plain];
    const [ev, bad, rev, rbad] = (gold ? LAPIS_GOLD : LAPIS)[plain];
    r = r.map((x, i) => x + ({ 0: ev, 1: bad, 8: rev, 9: rbad }[i] ?? d[i]) - d[i]);
  }
  // 용암: 덱 6가지
  if (key.includes('f')) r = r.map((x, i) => x + (i === 0 ? 60 : i === 8 ? (key.includes('oo') ? 182 : 118) : 0));
  // 순금: 2를 싱글 50점으로 선택 가능 (덱 5가지 평균)
  if (key.includes('G')) r = r.map((x, i) => x + (i === 0 ? (key.includes('oo') ? 65 : 47) : i === 8 ? (key.includes('oo') ? 335 : 163) : 0));
  // 비취: 하양 대신 넣었을 때 늘어나는 점수 (덱 6가지를 계산한 평균)
  if (key.includes('j')) {
    const more = key.includes('oo') ? 39 : key.includes('b') ? 32 : 19;
    r = r.map((x, i) => x + (i === 0 ? 14 : i === 8 ? more : 0));
  }
  if (key.includes('k')) {
    const [basic, more] = key.includes('b') ? [32, key.includes('oo') ? 85 : 70] : [26, key.includes('oo') ? 80 : 45];
    r = r.map((x, i) => x + (i === 0 ? basic : i === 8 ? more : 0));
  }
  r = [...r, ...(key.includes('b') ? [54, 82] : [48, 64])];
  // 영약의 휘장: 계산해 둔 덱은 그 값, 나머지는 같은 종류의 덱에서 평균으로 늘어난 점수를 더한 어림값
  const same = key.replace(/[lpchAPDET]/g, '');
  r.push(ELIXIR.exact[same] ?? r[0] + (ELIXIR.gain[LEGENDS.find((l) => key.includes(l)) ?? ''] ?? ELIXIR.gain['']) + (key.includes('j') ? 58 : 0) + (key.includes('k') ? 96 : 0));
  r.push(...MORE[key.includes('b') ? 'gold' : 'plain'], key.includes('u') ? 124 : 91);
  // 휘장 레벨 2: 반석, 울림
  const n = (c) => key.split(c).length - 1;
  const x = [1, n('m'), n('g'), n('e'), n('i'), n('r'), n('n'), n('d'), n('oo'), n('b'), n('v'), n('u'), n('oo') * n('b')];
  const plainKey = key.replace(/[lpyajszkcfhGAPDET]/g, '');
  for (const { w, exact } of [LEVEL2.bedrock, LEVEL2.resound]) r.push(exact[plainKey] ?? x.reduce((sum, v, i) => sum + v * w[i], 0));
  // 무지개 사탕: 덱 9가지를 6만 턴씩 굴려 센 횟수 × 30점에 맞춘 식
  r.push(33 + 0.034 * r[0], 0.111 * r[8]);
  r.push(37, 4);
  // 자율 메카스카우트, 악몽 튜브, 요리 에코 [기본, 울림의 휘장]: 덱 8가지를 계산한 값에 맞춘 식
  r.push(91 * Math.exp((617 - r[0]) / 420), 42 * Math.exp((994 - r[8]) / 330));
  r.push(0.062 * r[0] * r[1], 0.1 * r[8] * r[9]);
  r.push(Math.max(0, 0.12 * r[0] - 54), Math.max(0, 0.119 * r[8] - 47));
  // 프리즘 파편: 덱 8가지
  r.push(51, 23 * Math.exp((994 - r[8]) / 900));
  cache.set(key, r);
  return r;
}

// 갖고 있는 주사위로 만들 수 있는 덱. 회색·보라·오팔린은 하양과 점수가 같아 따로 세지 않는다.
// 석회암·마노·다이아 II·황옥 II·자수정 II·연보라도 추천 상위권에 들지 않아 세지 않는다.
export function decksFrom(have) {
  let keys = [''];
  for (const c of ORDER) {
    if ('pltchqPAET'.includes(c)) continue;
    const next = [];
    for (const k of keys) {
      if (LEGENDS.includes(c) && LEGENDS.some((l) => k.includes(l))) { next.push(k); continue; }
      for (let n = 0; n <= have[c] && k.length + n <= 6; n += PAIRS.includes(c) ? 2 : 1) next.push(k + c.repeat(n));
    }
    keys = next;
  }
  return keys;
}
export const ALL = decksFrom(HAVE);
