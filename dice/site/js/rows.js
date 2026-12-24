import { DECKS } from './decks.js';
import { GOLD, ORANGE } from './extra.js';

// 덱 열쇠 → decks.js 와 같은 자리의 값 15개.
// 회색은 점수에 영향이 없어 하양과 같다. 흑금색은 노랑이 없으면 정확한 값이고, 주황이나 노랑+흑금색이 든 덱은
// 그 주사위 하나를 하양 대신 넣었을 때의 차이를 더한 근삿값이다.
const cache = new Map();
const plus = (row, more, base) => row.map((x, i) => x + more[i] - base[i]);

export const isEstimate = (key) => key.includes('a') || (key.includes('b') && key.includes('y'));

export function row(key) {
  if (cache.has(key)) return cache.get(key);
  const base = key.replace(/[abl]/g, '');
  const plain = base.replace('y', '');
  let r = DECKS[base];
  if (key.includes('b')) r = base === plain ? GOLD[base] : plus(r, GOLD[plain], DECKS[plain]);
  if (key.includes('a')) {
    const d = DECKS[plain];
    const [ev, bad, rev, rbad] = ORANGE[plain];
    r = r.map((x, i) => x + ({ 0: ev, 1: bad, 8: rev, 9: rbad }[i] ?? d[i]) - d[i]);
  }
  cache.set(key, r);
  return r;
}

// 순위에 넣는 덱. 회색이 든 덱은 하양으로 바꾼 덱과 점수가 같아 따로 세지 않는다.
export const ALL = Object.keys(DECKS).flatMap((k) => {
  const [head, pair] = [k.replace('oo', ''), k.includes('oo') ? 'oo' : ''];
  return ['', 'a', 'b', 'ab'].filter((x) => k.length + x.length <= 6).map((x) => head + x + pair);
});
