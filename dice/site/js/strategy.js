import { DICE, ORDER, PAIR, WHITE, deckKey } from './dice.js';
import { STOPS } from './gear.js';

// 추천 덱 5개를 아래 순서대로 15만 턴 굴린 결과: [평균 점수, 무효 확률 %, 턴당 콤보 횟수]
const MEASURED = {
  resound: { mggnoo: [1412, 33, 1.6], mggroo: [1409, 33, 1.7], mggeoo: [1389, 34, 1.7], mggdoo: [1383, 34, 1.7], mggioo: [1376, 34, 1.7] },
  bedrock: { mggeoo: [959, 32, 0.4], mggroo: [960, 30, 0.4], mggdoo: [955, 31, 0.4], mggnoo: [945, 31, 0.4], mggioo: [938, 32, 0.4] },
};
// 하나만 고를 때 먼저 쓰는 순서. 1·5 가 잘 나오는 초록·민트와 짝이 필요한 흑요석은 남긴다.
const FIRST = ['r', 'n', 'd', 'e', 'i', WHITE, 'y', 'g', 'm', PAIR];

const EXTRA = {
  n: { resound: '밤하늘이 2·3·4·6 페어에 들어가면 +100점이에요. 1이나 5가 없을 때는 밤하늘이 낀 페어를 먼저 고르세요.', basic: '밤하늘은 2·3·4·6 트리플에 넣으면 +100점이에요. 트리플을 고를 때 꼭 끼워 넣으세요.' },
  r: { basic: '로즈 솔트에 1이나 5가 나오면 다른 주사위보다 먼저, 싱글로 고르세요. 고를 때마다 +50점이에요.' },
  e: { basic: '멈추면서 여러 개를 고를 때 흑단목을 넣어 짝수 개로 맞추면 기본 점수가 +10%예요. 1개만 고를 때는 보너스가 없어요.' },
  d: { basic: '인디고는 1개만 골라도 홀수라서 +10%예요. 멈출 때도 인디고를 넣어 홀수 개로 맞추세요.' },
  i: { resound: '주철이 페어에 들어가면 +50점이에요. 1이나 5가 없을 때는 주철이 낀 페어를 먼저 고르세요.', basic: '주철은 쓰리 페어나 같은 숫자 4개 이상에 들어가야 +50점이에요. 트리플만으로는 받지 못해요.' },
  y: { basic: '노랑이 1이나 5면 남겨 두세요. 다시 굴려도 같은 숫자라서 바로 다음 굴림은 무효가 되지 않아요. 턴마다 1번이에요.' },
};

export function strategy(slots, emblem) {
  const resound = emblem === 'resound';
  const has = (c) => slots.includes(c);
  const order = FIRST.filter(has).map((c) => DICE[c].name);
  const at = (STOPS[emblem] ?? STOPS.basic).at;
  const steps = [];
  steps.push(['목표', resound
    ? '페어까지 써서 6개를 모두 득점하고 콤보를 이어 가는 덱이에요. 콤보가 나면 점수를 지킨 채 새 주사위 6개를 굴려요.'
    : '1과 5로 점수를 쌓다가 같은 숫자 여러 개를 노리는 덱이에요. 콤보가 나면 이어 가고, 아니면 욕심내지 말고 멈춰요.']);
  steps.push(['전부 득점이면', '남은 주사위가 모두 득점이면 전부 고르세요. 콤보가 되고, 새로 받은 6개는 항상 굴려요.']);
  steps.push(['큰 조합이면', '1 세 개처럼 한 번에 1000점이 넘는 조합은 통째로 고르세요.']);
  steps.push(['그 밖에는 1개만', order.length > 1
    ? `1이나 5를 하나만 고르고 나머지를 다시 굴리세요. 같은 숫자라면 ${order.join(' → ')} 순서로 써요.`
    : '1이나 5를 하나만 고르고 나머지를 다시 굴리세요.']);
  steps.push(['1과 5가 없으면', resound ? '페어 하나만 고르세요. 주사위를 적게 써야 다음 굴림이 안전해요.' : '트리플처럼 고를 수 있는 가장 작은 조합을 고르세요.']);
  for (const c of ORDER) if (has(c) && EXTRA[c]) steps.push([DICE[c].name, (resound && EXTRA[c].resound) || EXTRA[c].basic]);
  if (has(PAIR)) steps.push(['흑요석', '2개를 끝까지 같이 남기세요. 하나만 쓰면 같은 숫자가 나오는 효과가 사라져요.']);
  steps.push(['멈출 때', `더 굴리면 1개가 남을 때는 ${at[0]}점, 2개는 ${at[1]}점, 3개는 ${at[2]}점부터 멈추세요. 무효가 되면 이번 턴 점수를 모두 잃어요. 상대를 쓰러뜨릴 점수가 모이면 바로 멈추세요.`]);
  return { steps, measured: MEASURED[emblem]?.[deckKey(slots)] ?? null };
}
