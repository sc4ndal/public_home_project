// 주사위와 득점 규칙. 확률은 게임 화면 값이고, 초록은 표시값(13.8%)이 반올림이라 합이 100%가 되게 13.75%로 둔다.
const fair = Array(6).fill(100 / 6);
export const WHITE = 'w';
export const DICE = {
  m: { name: '민트', grade: '희귀', effect: '홀수가 나올 확률이 크게 오르고 짝수는 내려가요.', p: [70 / 3, 10, 70 / 3, 10, 70 / 3, 10] },
  y: { name: '노랑', grade: '희귀', effect: '다시 던지면 지난번과 같은 숫자가 나와요. 턴마다 1회.', p: fair },
  g: { name: '초록', grade: '희귀', effect: '1과 5가 나올 확률이 크게 올라요.', p: [22.5, 13.75, 13.75, 13.75, 22.5, 13.75] },
  e: { name: '흑단목', grade: '희귀', effect: '이번에 고른 주사위가 짝수 개면 모든 조합의 기본 점수 +10%.', p: fair },
  i: { name: '주철 II', grade: '희귀', effect: '속한 조합이 페어, 쓰리 페어, 같은 숫자 4개 이상이면 +50점.', p: fair },
  r: { name: '로즈 솔트 II', grade: '희귀', effect: '속한 조합이 스트레이트나 싱글이면 +50점.', p: fair },
  n: { name: '밤하늘', grade: '특수', effect: '속한 조합에 1과 5가 없으면 +100점.', p: fair },
  d: { name: '인디고', grade: '희귀', effect: '이번에 고른 주사위가 홀수 개면 모든 조합의 기본 점수 +10%.', p: fair },
  a: { name: '주황', grade: '희귀', effect: '다시 던지면 반드시 지난번과 다른 숫자가 나와요.', p: fair },
  b: { name: '흑금색', grade: '전설', effect: '던지면 다른 주사위 하나의 숫자를 복사해요. 그 턴에 콤보가 나면 효과가 사라져요.', p: fair },
  v: { name: '연두', grade: '희귀', effect: '짝수가 나올 확률이 크게 오르고 홀수는 내려가요.', p: [10, 70 / 3, 10, 70 / 3, 10, 70 / 3] },
  u: { name: '월계관', grade: '전설', effect: '2·3·4·6이 나왔을 때 고르면 +100점. 영약의 휘장을 끼면 콤보 전까지 항상 영약 숫자가 나와요.', p: fair },
  p: { name: '보라', grade: '희귀', effect: '함께 고른 숫자가 서로 겹치지 않으면 HP 100 회복. 점수는 하양과 같아요.', p: fair },
  l: { name: '회색', grade: '희귀', effect: '고른 조합이 모두 페어, 쓰리 페어, 같은 숫자 4개 이상이면 HP 100 회복. 점수는 하양과 같아요.', p: fair },
  j: { name: '비취 II', grade: '희귀', effect: '5가 나왔을 때 고르면 +50점. 영약의 휘장을 끼면 5도 영약 숫자가 되고, 턴당 횟수를 쓰지 않아요.', p: fair },
  s: { name: '성흔', grade: '전설', effect: '1이 나오면 아무 숫자로나 고를 수 있고, 점수가 가장 높은 조합으로 계산해요. 턴마다 1번이에요.', p: fair },
  k: { name: '비취 I', grade: '특수', effect: '1이나 5가 나왔을 때 고르면 +50점. 영약의 휘장을 끼면 1과 5도 영약 숫자가 되고, 턴당 횟수를 쓰지 않아요.', p: fair },
  c: { name: '석회암 II', grade: '희귀', effect: '고르면 고열 에너지 +1. 불꽃의 휘장이 없으면 점수는 하양과 같아요.', p: fair },
  q: { name: '연보라', grade: '희귀', effect: '2개를 장착하면 둘의 합이 반드시 7이 돼요. 2개가 한 세트예요.', p: fair },
  z: { name: '청금색 II', grade: '희귀', effect: '고르면 나온 숫자 × 6점을 더 받아요. 영약 숫자가 나오면 × 12점이에요.', p: fair },
  f: { name: '용암', grade: '전설', effect: '고르면 +75점. 불꽃의 휘장에서는 고열 에너지 +1, 화염 상태면 +125점을 더 받아요.', p: fair },
  G: { name: '순금', grade: '전설', effect: '2가 나오면 싱글 50점으로 고를 수 있어요. 수익 표식이 있으면 고를 때마다 표식 수 × 50점을 더 받아요.', p: fair },
  h: { name: '마노 II', grade: '희귀', effect: '화염 상태에서 고르면 숫자 × 20만큼 바로 피해를 줘요. 불꽃의 휘장이 없으면 하양과 같아요.', p: fair },
  A: { name: '마노 I', grade: '특수', effect: '화염 상태에서 고르면 숫자 × 25만큼 바로 피해를 줘요. 불꽃의 휘장이 없으면 하양과 같아요.', p: fair },
  P: { name: '오팔린 II', grade: '희귀', effect: '화염 상태에서 고르면 숫자 × 75만큼 HP를 회복해요. 점수는 하양과 같아요.', p: fair },
  D: { name: '다이아 I', grade: '특수', effect: '수익 표식이 2개 이상이고 이 주사위만 던지면 반드시 1이나 5가 나와요. 불야의 휘장이 없으면 하양과 같아요.', p: fair },
  E: { name: '다이아 II', grade: '희귀', effect: '수익 표식이 2개 이상이고 이 주사위만 던지면 반드시 홀수가 나와요. 불야의 휘장이 없으면 하양과 같아요.', p: fair },
  T: { name: '황옥 II', grade: '희귀', effect: '수익 표식이 1개 이상일 때 2가 나오면 싱글(0점)로 고를 수 있어요. 불야의 휘장이 없으면 하양과 같아요.', p: fair },
  x: { name: '자수정 I', grade: '공명', effect: '2개를 장착하면 50% 확률로 서로 바로 옆 숫자가 나와요. 2개가 한 세트예요.', p: fair },
  t: { name: '자수정 II', grade: '공명', effect: '2개를 장착하면 둘이 반드시 서로 다른 숫자가 나와요. 2개가 한 세트예요.', p: fair },
  o: { name: '흑요석', grade: '공명', effect: '2개를 장착하면 50% 확률로 둘이 같은 숫자가 나와요. 2개가 한 세트예요.', p: fair },
  w: { name: '하양', grade: '기본', effect: '효과가 없는 것으로 계산했어요.', p: fair },
};
export const ORDER = 'mygeirndabvusfGplchAPDETjkzqxto'; // decks.js 열쇠의 글자 순서
export const PAIR = 'o';
export const PAIRS = ['o', 't', 'q', 'x']; // 꼭 2개를 함께 넣는 주사위
export const LEGENDS = ['b', 'u', 's', 'f', 'G']; // 전설은 한 덱에 하나만
// 한 덱에 넣을 수 있는 최대 개수와, 갖고 있는 개수
export const most = (id) => (id === WHITE ? 6 : LEGENDS.includes(id) ? 1 : PAIRS.includes(id) ? 2 : 3);
export const HAVE = Object.fromEntries([...ORDER].map((id) => [id, 'glyc'.includes(id) || PAIRS.includes(id) ? 2 : 1]));
let have = { ...HAVE };
export const owned = (id) => (id === WHITE ? 6 : have[id]);
export const setHave = (next) => {
  for (const id of ORDER) {
    const n = next?.[id];
    have[id] = Number.isInteger(n) && n >= 0 && n <= most(id) && !(PAIRS.includes(id) && n === 1) ? n : HAVE[id];
  }
  return { ...have };
};
// 갖고 있지 않은 주사위는 하양으로 바꾼다
export const trim = (slots) => {
  const used = {};
  return slots.map((c) => ((used[c] = (used[c] ?? 0) + 1) > owned(c) ? WHITE : c));
};
export const countOf = (slots, id) => slots.filter((s) => s === id).length;

export const deckKey = (slots) => [...ORDER].map((c) => c.repeat(countOf(slots, c))).join('');

export const slotsFromKey = (key) => {
  return [...key, ...Array(6 - key.length).fill(WHITE)];
};

// 주소나 저장된 값에서 읽은 글자 6개가 만들 수 있는 덱인지
export const isDeck = (s) => typeof s === 'string' && s.length === 6
  && [...s].every((c) => Object.hasOwn(DICE, c) && countOf([...s], c) <= most(c))
  && PAIRS.every((c) => countOf([...s], c) !== 1) && LEGENDS.filter((c) => s.includes(c)).length < 2;

// i번 칸에 id 를 넣은 덱. 가진 수를 넘으면 그 주사위가 있던 칸과 맞바꾸고, 흑요석은 짝까지 함께 넣고 뺀다.
// touched: 고른 칸 말고 함께 바뀐 칸 (없으면 -1)
export function place(slots, i, id) {
  const next = [...slots];
  const old = next[i];
  if (old === id) return { next, touched: -1 };
  if (countOf(slots, id) >= owned(id)) {
    const j = next.lastIndexOf(id);
    next[i] = id;
    next[j] = old;
    return { next, touched: j };
  }
  next[i] = id;
  let touched = -1;
  const rival = LEGENDS.includes(id) ? next.findIndex((c, k) => k !== i && LEGENDS.includes(c)) : -1;
  if (rival >= 0) {
    next[rival] = PAIRS.includes(old) ? WHITE : old;
    touched = rival;
  }
  if (PAIRS.includes(id)) {
    const free = next.indexOf(WHITE);
    touched = free >= 0 ? free : (i + 1) % 6;
    next[touched] = id;
  }
  // 짝을 잃은 세트는 하양으로 바꾼다
  for (const p of PAIRS) if (countOf(next, p) === 1) {
    const j = next.indexOf(p);
    next[j] = WHITE;
    if (touched < 0) touched = j;
  }
  return { next, touched };
}

// 첫 굴림(6개)의 확률. 한 굴림은 위에서부터 한 칸에만 들어간다.
export function firstRoll(deck, resound = false) {
  // 흑금색은 다른 주사위의 숫자를 복사하므로 맨 뒤에서 정한다
  const gold = deck.includes('b');
  const slots = gold ? [...deck.filter((s) => s !== 'b'), 'b'] : deck;
  const p = slots.map((s) => DICE[s].p.map((x) => x / 100));
  const out = { straight: 0, kind: 0, pairs: 0, pair: 0, single: 0, none: 0 };
  const c = [0, 0, 0, 0, 0, 0];
  const v = [];
  const first = slots.indexOf(PAIR);
  const second = first < 0 ? -1 : slots.indexOf(PAIR, first + 1);
  const third = slots.indexOf('t');
  const fourth = third < 0 ? -1 : slots.indexOf('t', third + 1);
  const fifth = slots.indexOf('q');
  const sixth = fifth < 0 ? -1 : slots.indexOf('q', fifth + 1);
  const seventh = slots.indexOf('x');
  const eighth = seventh < 0 ? -1 : slots.indexOf('x', seventh + 1);
  const near = (k, a) => 1 / 12 + (Math.abs(k - a) === 1 ? 0.5 / ((a > 0) + (a < 5)) : 0);
  const walk = (i, q) => {
    if (i < 6) {
      for (let k = 0; k < 6; k++) {
        const pk = gold && i === 5 ? c[k] / 5 : i === eighth ? near(k, v[seventh]) : i === sixth ? Number(k + v[fifth] === 5) : i === fourth ? (k === v[third] ? 0 : 0.2) : i === second ? p[i][k] / 2 + (k === v[first] ? 0.5 : 0) : p[i][k];
        v[i] = k;
        c[k]++;
        walk(i + 1, q * pk);
        c[k]--;
      }
      return;
    }
    const mid = c[1] && c[2] && c[3] && c[4];
    if (mid && (c[0] || c[5])) out.straight += q;
    else if (c.some((x) => x >= 3)) out.kind += q;
    else if (resound && c.includes(2)) out.pair += q;
    else if (!resound && c.filter((x) => x === 2).length === 3) out.pairs += q;
    else if (c[0] || c[4]) out.single += q;
    else out.none += q;
  };
  walk(0, 1);
  return out;
}

// 덱에 든 주사위가 서로 어떻게 맞물리는지
export function synergies(slots, resound = false) {
  const has = (x) => slots.includes(x);
  const s = [];
  if (resound) s.push(['울림의 휘장', '페어로도 득점해요. 1은 350점, 6은 250점으로 커요. 페어도 고를 수 있어 한 번 굴릴 때 무효가 적고, 6개를 다 써서 다시 굴리는 콤보로 이어 가기 쉬워요.']);
  if (has('e') && has('d')) s.push(['흑단목 + 인디고', '둘을 같이 고르면 개수가 짝수든 홀수든 항상 +10%예요.']);
  else if (has('e')) s.push(['흑단목', '짝수 개를 골라야 +10%예요. 인디고가 함께 있으면 홀수일 때도 받아요.']);
  else if (has('d')) s.push(['인디고', '홀수 개를 골라야 +10%예요. 흑단목이 함께 있으면 짝수일 때도 받아요.']);
  const lucky = countOf(slots, 'g') + countOf(slots, 'm');
  if (lucky > 1) s.push([has('m') ? `민트 + 초록${lucky > 2 ? ' 2개' : ''}` : '초록 2개', '하나하나가 45% 이상 1이나 5로 나와요. 마지막까지 남겨 다시 굴리면 무효가 줄어요.']);
  else if (has('m') || has('g')) s.push([has('m') ? '민트' : '초록', '1이나 5가 45% 안팎으로 나와요. 다른 주사위를 먼저 고르고 남겨 두세요.']);
  if (has('r')) s.push(['로즈 솔트', '1이나 5가 나오면 가장 먼저 고르세요. 싱글 1은 150점, 5는 100점이 돼요.']);
  if (has('n')) s.push(['밤하늘', resound ? '2·3·4·6 페어나 트리플에 넣을 때마다 +100점이에요.' : '2·3·4·6 트리플에 넣으면 +100점이에요. 222가 200점에서 300점이 돼요.']);
  if (has('i')) s.push(['주철', resound ? '페어에 넣으면 +50점이에요. 트리플에는 붙지 않아요.' : '쓰리 페어나 같은 숫자 4개 이상에 넣어야 +50점이에요. 트리플에는 붙지 않아요.']);
  if (has('b')) s.push(['흑금색', resound ? '다른 주사위를 따라가서 페어가 거의 항상 하나는 나와요. 그래서 콤보 전까지 무효가 드물어요.' : '다른 주사위를 따라가서 1이나 5가 겹치고 트리플 이상이 잘 나와요. 첫 콤보 전까지만 효과가 있어요.']);
  if (has('a')) s.push(['주황', '2·3·4·6이 나왔을 때 다시 굴리면 1이나 5가 나올 확률이 33%에서 40%로 올라요.']);
  if (has('v')) s.push(['연두', resound ? '2·4·6 페어를 만들기 쉽지만 1과 5는 20%만 나와요. 밤하늘과 같은 페어에 넣으면 +100점을 노릴 수 있어요.' : '1과 5가 20%만 나와서 무효가 늘어요. 짝수 트리플을 노릴 때만 어울려요.']);
  if (has('u')) s.push(['월계관', '2·3·4·6이 낀 조합에 넣을 때마다 +100점이에요. 영약의 휘장과 함께 끼면 콤보 전까지 항상 고를 수 있는 숫자가 나와요. 전설이라 흑금색과 함께 넣을 수 없어요.']);
  if (has('k')) s.push(['비취 I', '1이나 5로 고를 때마다 +50점이에요. 영약의 휘장과 함께 끼면 피해 100도 줘서 특히 좋아요.']);
  if (has('c')) s.push(['석회암', '고열 에너지는 불꽃의 휘장에서만 쓰여요. 다른 휘장이면 하양과 같아요.']);
  if (has('q')) s.push(['연보라 2개', '1과 6, 2와 5, 3과 4처럼 나와서 1이나 5가 하나는 나올 확률이 67%예요. 대신 둘이 같은 숫자가 되지 않아, 계산한 덱 10가지 모두 하양 2개보다 점수가 낮았어요.']);
  if (has('j')) s.push(['비취 II', '5가 나오면 +50점이라 싱글 5가 100점이 돼요. 영약의 휘장과 함께 끼면 5를 고를 때마다 피해 100도 줘요.']);
  if (has('p')) s.push(['보라', '보라 하나만 싱글로 골라도 HP 100을 회복해요. 하나씩 고르는 전략과 잘 맞지만 점수는 하양과 같아요.']);
  if (has('l')) s.push(['회색', resound ? '페어만 골라 멈추거나 이어 가면 HP 100을 회복해요. 점수는 하양과 같아서 버티는 싸움에 어울려요.' : '쓰리 페어나 같은 숫자 4개 이상만 골라야 HP 100을 회복해서 기회가 적어요. 울림의 휘장과 함께 쓰세요.']);
  if (has('s')) s.push(['성흔', '1이 나오면 원하는 숫자가 돼요. 트리플이나 스트레이트의 빈자리를 채울 때 쓰면 좋아요. 전설이라 흑금색·월계관과 함께 넣을 수 없어요.']);
  if (has('z')) s.push(['청금색', '6이 낀 조합에 넣으면 +36점, 5를 싱글로 고르면 +30점이에요.']);
  if (has('f')) s.push(['용암', '어떤 조합에 넣어도 +75점이에요. 전설이라 다른 전설 주사위와 함께 넣을 수 없어요.']);
  if (has('G')) s.push(['순금', '2가 나와도 싱글 50점으로 고를 수 있어요. 불야의 휘장에서 수익 표식이 쌓이면 고를 때마다 표식 수 × 50점을 더 받아요. 전설이라 다른 전설 주사위와 함께 넣을 수 없어요.']);
  if (has('h')) s.push(['마노 II', '화염 상태에서만 쓸모가 있어요. 6이 나온 마노 II를 고르면 피해 120이에요.']);
  if (has('A')) s.push(['마노 I', '화염 상태에서만 쓸모가 있어요. 6이 나온 마노 I을 고르면 피해 150이에요.']);
  if (has('P')) s.push(['오팔린 II', '화염 상태에서 고르면 숫자 × 75만큼 HP를 회복해요. 점수는 하양과 같아요.']);
  if (has('D')) s.push(['다이아 I', '불야의 휘장에서 수익 표식이 2개 이상일 때 마지막 1개로 던지면 반드시 1이나 5가 나와요.']);
  if (has('E')) s.push(['다이아 II', '불야의 휘장에서 수익 표식이 2개 이상일 때 마지막 1개로 던지면 반드시 홀수(1·3·5)가 나와요.']);
  if (has('T')) s.push(['황옥 II', '불야의 휘장에서 수익 표식이 1개 이상일 때 2가 나오면 싱글(0점)로 고를 수 있어요.']);
  if (has('x')) s.push(['자수정 I 2개', '3과 4처럼 이어지는 숫자가 잘 나와요. 스트레이트가 3개부터 되는 군무의 휘장에서 좋아요. 다른 휘장에서는 계산한 덱 10가지 모두 하양 2개보다 점수가 낮았어요.']);
  if (has('t')) s.push(['자수정 II 2개', '둘이 항상 다른 숫자라 같은 숫자를 모으기 어려워요. 계산한 덱 10가지 모두 하양 2개를 넣었을 때보다 점수가 낮았어요.']);
  if (has(PAIR)) s.push(['흑요석 2개', `함께 던지면 절반 넘게 같은 숫자가 나와서 ${resound ? '페어가' : '트리플과 쿼드가'} 늘어요. 둘 다 남겨 같이 굴려야 효과를 받아요.`]);
  if (has('y')) s.push(['노랑', '첫 굴림에서 1이나 5면 남기고 다른 주사위를 고르세요. 다음 굴림에도 같은 숫자라 무효가 없어요.']);
  if (!s.length) s.push(['하양만', '효과가 없는 덱이에요. 비교 기준으로 쓰세요.']);
  return s;
}
