// 엠블럼과 소장품. decks.js 의 값에서 어느 자리를 쓰는지 적는다.
// base: 그 엠블럼을 꼈을 때 기대 점수가 있는 자리 (없으면 0), add: 더할 점수가 있는 자리
// at: 소장품이 더해 주는 점수의 자리 (장비 없음 기준 3~7, 울림의 휘장이면 base + 2 부터)
export const EMBLEMS = {
  none: { name: '없음', effect: '점수 보너스가 없어요.' },
  bedrock: { name: '반석의 휘장', effect: '싱글 1의 기본 점수 +50, 싱글 5의 기본 점수 +25.', more: '주사위 4개 이상으로 된 조합은 기본 점수 +20%.', add: 2, up: 31 },
  resound: { name: '울림의 휘장', effect: '같은 숫자 2개(페어)로도 득점해요. 대신 같은 숫자 4개 이상과 쓰리 페어는 무효예요.', more: '한 번에 페어를 2개 이상 고르면 그 페어의 기본 점수 +10%.', base: 8, up: 32, guess: true },
  elixir: { name: '영약의 휘장', effect: '턴마다 2·3·4·6 중 하나가 영약 숫자가 돼요. 싱글로도 고를 수 있고(0점), 고른 1개마다 상대에게 피해 100. 턴마다 3회. Lv.2 기준이에요.', elixir: true },
  // own: 기대 점수가 있는 자리, bust: 무효 확률의 자리, gain: 기대 점수 v 일 때 소장품이 더해 주는 점수 (덱 2~3가지에 맞춘 식)
  ensemble: {
    name: '군무의 휘장', own: 47, bust: 48,
    effect: '스트레이트가 3개부터 득점하고(3개 600, 4개 750, 5개 900, 6개 1250점) 기본 점수 +20%. 대신 쓰리 페어와 같은 숫자 4개 이상은 무효예요. Lv.2 기준이에요.',
    gain: { mech: (v) => v * 0.031, sword: (v) => v * 0.023, bike: (v) => v * 0.055, alarm: () => 0, crystal: () => 0, key: () => 64, candy: (v) => v * 0.068, amber: () => 15, scout: () => 10, tube: (v) => v * 0.022, cook: (v) => v * 0.12 - 50, prism: () => 8, mini: (v) => v * 0.05 },
  },
  flare: {
    name: '불꽃의 휘장', own: 49, bust: null,
    effect: '던질 때마다 고열 에너지 +1, 상대가 2번 던질 때마다 +1. 무효면 절반을 잃어요. 7이 되면 화염 상태가 되어 던질 때마다 숫자 합 × 20점을 받고 점수가 20% 늘어요. 결산하거나 무효가 되면 끝나요. Lv.3 기준이에요.',
    gain: { mech: () => 44, sword: () => 38, bike: () => 3, alarm: (v) => v * 0.027, candy: (v) => v * 0.057, tube: () => 33, cook: (v) => v * 0.1 - 16, mini: (v) => v * 0.05, shell: () => 80 },
  },
};
export const CURIOS = {
  none: { name: '비움', effect: '' },
  mech: { name: '메카 모형', effect: '싱글 1의 기본 점수 +25.', at: 3 },
  sword: { name: '모조 장검', effect: '싱글 5의 기본 점수 +25.', at: 4 },
  bike: { name: '자전거 모형', effect: '스트레이트의 기본 점수 +10%.', at: 5 },
  alarm: { name: '낡은 알람시계', effect: '페어, 쓰리 페어, 같은 숫자 4개 이상의 기본 점수 +10%.', at: 6 },
  crystal: { name: '결정체 배열', effect: '이번 턴에 고른 숫자가 모두 짝수면 끝낼 때 +200점.', at: 7 },
  key: { name: '빨간 열쇠', effect: '한 번에 주사위를 2개 이하로 고르면 +100점. 턴마다 1번.', at: 15 },
  hand: { name: '격려의 손', effect: '한 번에 싱글만 2개 고르면 그 기본 점수 +30%.', at: 18 },
  energy: { name: '에너지 결정체', effect: '이번 턴에 고른 숫자에 홀수와 짝수가 모두 있으면 결산할 때 +100점.', at: 20 },
  horn: { name: '큰뿔 사냥 나팔', effect: '턴을 시작할 때 50점을 받아요.', at: 22 },
  rhythm: { name: '불안정한 리듬', effect: '턴마다 세 번째로 고르기를 마치면 피해 100. 무효가 돼도 피해는 남아요.', at: 24 },
  pearl: { name: '진주 조개', effect: '주사위 4개 이상인 스트레이트를 고르면 +150점. 턴마다 1번.', at: 26 },
  rift: { name: '기울어진 균열', effect: '페어를 한 번에 2개 이상 고르면 +150점. 턴마다 1번. 울림의 휘장에서만 계산했어요.', at: 28 },
  starlight: { name: '흐르는 별빛', effect: '한 턴에 영약의 휘장 효과가 2번 나오면 +150점.', at: 30 },
  shell: { name: '정체된 껍데기', effect: '화염 상태에서 다시 던질 때마다 +75점. 불꽃의 휘장에서만 쓸모가 있어요.', at: 50 },
  candy: { name: '무지개 사탕', effect: '주사위를 던질 때마다 +30점. 많이 굴리는 덱일수록 좋아요.', at: 33 },
  amber: { name: '곤충 호박석', effect: '결산할 때 고르지 않은 주사위가 정확히 3개면 +150점.', at: 35 },
  scout: { name: '자율 메카스카우트', effect: '결산할 때 점수가 900점 미만이면 +150점.', at: 37 },
  tube: { name: '악몽 튜브', effect: '무효가 돼도 이번 턴 점수의 15%를 지켜요.', at: 39 },
  cook: { name: '요리 에코', effect: '결산할 때 점수가 1200점을 넘으면 그 점수의 10%를 더 받아요.', at: 41 },
  prism: { name: '프리즘 파편', effect: '이번 턴에 고른 숫자가 모두 홀수면 결산할 때 +120점.', at: 43 },
  mini: { name: '미니어처 월드', effect: '얻는 모든 점수 +5%.', at: 45 },
  ship: { name: '우인의 배', effect: '주사위 1개만 남기고 던지면 +450점. 도전마다 1번이에요.', once: [21, 24] },
  pan: { name: '휴대용 조리 도구', effect: '우리 HP 비율이 상대보다 낮으면 얻는 모든 점수 +10%.', behind: 0.1 },
  bubble: { name: '버블 트랩', effect: '도전마다 첫 2턴 동안 얻는 점수 +10%.', early: 0.1 },
  star: { name: '별의 소리 모조품', effect: '아군 HP +400. 점수는 그대로예요.' },
};
// 멈추는 기준: 남는 주사위 1~5개일 때 이 점수 이상이면 멈춘다 (추천 1위 덱에 맞춘 값)
export const STOPS = {
  basic: {
    at: [600, 600, 800, 2000, 5000],
    tip: '무효를 줄이고 싶으면 500, 450, 600, 1500, 4000점으로 낮추세요. 반석의 휘장과 메카 모형을 낀 추천 덱에 맞춘 기준이에요.',
  },
  resound: {
    at: [900, 1400, 4500, null, null],
    tip: '6개를 모두 쓸 수 있으면 다 고르고, 아니면 한두 개만 골라 나머지를 다시 굴리세요. 흑요석 2개만 남았다면 4500점까지는 더 굴려도 좋아요. 메카 모형을 낀 1위 덱에 맞춘 기준이에요.',
  },
};
STOPS.ensemble = {
  at: [1000, 900, 2700, 10000, null],
  tip: '성흔이 아직 1을 임의의 숫자로 쓰지 않았을 때의 기준이에요. 이미 썼다면 1000, 850, 2400점으로 낮추세요. 소장품 없이 군무의 휘장 1위 덱에 맞췄어요.',
};
STOPS.flare = {
  at: [900, 900, 2500, 4000, null],
  tip: '에너지가 적을 때의 기준이에요. 에너지가 6이면 1~2개 남았을 때 바로, 3개는 800점, 4개는 1300점부터 멈추세요. 화염 상태에서는 1~2개 1400점, 3개 4200점, 4개 8000점까지 더 굴려도 좋아요. 추천 1위 덱에 맞췄어요.',
};
export const SLOTS = 3;
// 운명 레벨이 오르면 소장품 칸이 열린다
export const slotsAt = (fate) => (fate >= 6 ? 3 : fate >= 4 ? 2 : 1);
export const emblemLevel = slotsAt; // 휘장 레벨도 같은 때 오른다
export const FATES = [1800, 2500, 3500, 4250, 5000, 5750, 6500]; // 레벨 1~7 의 HP
export const NO_GEAR = { emblem: 'none', curios: Array(SLOTS).fill('none'), fate: 4 };

export const isGear = (g) => !!g && Object.hasOwn(EMBLEMS, g.emblem) && Array.isArray(g.curios) && g.curios.length === SLOTS
  && g.curios.every((c, i) => Object.hasOwn(CURIOS, c) && (c === 'none' || g.curios.indexOf(c) === i));

// 옛 저장값에는 운명 레벨이 없다. 닫힌 칸은 비운다.
export const normal = (g) => {
  const fate = Number.isInteger(g.fate) && g.fate >= 1 && g.fate <= 7 ? g.fate : 4;
  return { emblem: g.emblem, curios: g.curios.map((c, i) => (i < slotsAt(fate) ? c : 'none')), fate };
};

// 이 덱에서 점수를 많이 더해 주는 소장품. keep 에 있는 것은 그대로 두고 빈 칸만 채운다.
// skip 은 갖고 있지 않은 소장품
export function recommend(row, gear, keep = [], skip = []) {
  const best = Object.keys(CURIOS).filter((c) => CURIOS[c].at && !keep.includes(c) && !skip.includes(c) && curioGain(row, gear.emblem, c) > 0)
    .sort((a, b) => curioGain(row, gear.emblem, b) - curioGain(row, gear.emblem, a));
  const open = slotsAt(gear.fate);
  const curios = Array.from({ length: SLOTS }, (_, i) => (i >= open ? 'none' : (keep[i] && keep[i] !== 'none') ? keep[i] : best.shift() ?? 'none'));
  return { ...gear, curios };
}

// 턴당 기대 점수. 장비를 여러 개 끼면 하나씩 낀 효과를 더한 근삿값이다.
export const bust = (row, gear) => {
  const e = EMBLEMS[gear.emblem];
  return e.bust === null ? null : row[e.bust ?? (e.base ?? 0) + 1];
};
export const curioGain = (row, emblem, id) => {
  const { at } = CURIOS[id];
  if (!at) return 0;
  const { own, gain } = EMBLEMS[emblem];
  if (gain?.[id]) return Math.max(0, gain[id](row[own] ?? 0));
  const { base } = EMBLEMS[emblem];
  if (id === 'starlight') return EMBLEMS[emblem].elixir ? row[at] ?? 0 : 0;
  if (at >= 15) return row[base ? at + 1 : at] ?? 0;
  return row[base ? base + at - 1 : at];
};
export const expected = (row, gear) => {
  const e = EMBLEMS[gear.emblem];
  const up = e.up && emblemLevel(gear.fate ?? 1) > 1 ? row[e.up] ?? 0 : 0; // 휘장 레벨 2
  const start = up + (e.own ? row[e.own] : e.elixir ? row[17] : row[e.base ?? 0] + (e.add ? row[e.add] : 0));
  return gear.curios.reduce((sum, c) => sum + curioGain(row, gear.emblem, c), start);
};

// 첫 2턴에만 붙는 배율
export const earlyBonus = (gear) => gear.curios.reduce((m, c) => m + (CURIOS[c].early ?? 0), 1);

// 같은 소장품을 다른 칸에서 고르면 두 칸을 맞바꾼다
export function putCurio(gear, i, id) {
  const curios = [...gear.curios];
  const j = id === 'none' ? -1 : curios.indexOf(id);
  if (j >= 0) curios[j] = curios[i];
  curios[i] = id;
  return { ...gear, curios };
}
