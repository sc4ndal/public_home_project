// 엠블럼과 소장품. at: decks.js 값에서 늘어나는 점수가 있는 자리 (없으면 점수 계산에 넣지 않는다)
export const EMBLEMS = {
  none: { name: '없음', effect: '점수 보너스가 없어요.' },
  bedrock: { name: '반석의 휘장 Lv.1', effect: '싱글 1의 기본 점수 +50, 싱글 5의 기본 점수 +25.', at: 2 },
  resound: { name: '울림의 휘장 Lv.1', effect: '같은 숫자 2개(페어)로도 득점해요. 대신 같은 숫자 4개 이상과 쓰리 페어는 무효예요.', unknown: true },
};
export const CURIOS = {
  none: { name: '비움', effect: '' },
  mech: { name: '메카 모형', effect: '싱글 1의 기본 점수 +25.', at: 3 },
  sword: { name: '모조 장검', effect: '싱글 5의 기본 점수 +25.', at: 4 },
  bike: { name: '자전거 모형', effect: '스트레이트의 기본 점수 +10%.', at: 5 },
  alarm: { name: '낡은 알람시계', effect: '페어, 쓰리 페어, 같은 숫자 4개 이상의 기본 점수 +10%.', at: 6 },
  crystal: { name: '결정체 배열', effect: '이번 턴에 고른 숫자가 모두 짝수면 끝낼 때 +200점.', at: 7 },
  bubble: { name: '버블 트랩', effect: '도전마다 첫 2턴 동안 얻는 점수 +10%.', early: 0.1 },
  star: { name: '별의 소리 모조품', effect: '아군 HP +400. 점수는 그대로예요.' },
};
export const SLOTS = 3;
export const NO_GEAR = { emblem: 'none', curios: Array(SLOTS).fill('none') };

export const isGear = (g) => !!g && Object.hasOwn(EMBLEMS, g.emblem) && Array.isArray(g.curios) && g.curios.length === SLOTS
  && g.curios.every((c, i) => Object.hasOwn(CURIOS, c) && (c === 'none' || g.curios.indexOf(c) === i));

// 턴당 기대 점수. 장비를 여러 개 끼면 하나씩 낀 효과를 더한 근삿값이다.
export const expected = (row, gear) => [EMBLEMS[gear.emblem], ...gear.curios.map((c) => CURIOS[c])]
  .reduce((sum, x) => sum + (x.at ? row[x.at] : 0), row[0]);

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
