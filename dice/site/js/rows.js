import { DECKS } from './decks.js';
import { GOLD, ORANGE } from './extra.js';
import { ELIXIR, LAUREL } from './laurel.js';
import { LIME, LIME_GOLD } from './lime.js';

// 덱 열쇠 → decks.js 와 같은 자리의 값 15개, 이어서 빨간 열쇠가 더해 주는 점수 [기본, 울림의 휘장].
// 빨간 열쇠는 덱 8가지를 계산해 보니 흑금색이 있는지에 따라서만 달라져서 평균을 쓴다.
// 회색과 보라는 점수에 영향이 없어 하양과 같다. 흑금색은 노랑이 없으면 정확한 값이고, 주황이나 노랑+흑금색이 든 덱은
// 그 주사위 하나를 하양 대신 넣었을 때의 차이를 더한 근삿값이다.
const cache = new Map();
const plus = (row, more, base) => row.map((x, i) => x + more[i] - base[i]);

export const isEstimate = (key) => key.includes('a') || (/[bvu]/.test(key) && key.includes('y'));

export function row(key) {
  if (cache.has(key)) return cache.get(key);
  const base = key.replace(/[ablvpu]/g, '');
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
  r = [...r, ...(key.includes('b') ? [54, 82] : [48, 64])];
  // 영약의 휘장: 계산해 둔 덱은 그 값, 나머지는 같은 종류의 덱에서 평균으로 늘어난 점수를 더한 어림값
  const same = key.replace(/[lp]/g, '');
  r.push(ELIXIR.exact[same] ?? r[0] + ELIXIR.gain[key.includes('u') ? 'u' : key.includes('b') ? 'b' : '']);
  cache.set(key, r);
  return r;
}

// 순위에 넣는 덱. 회색이나 보라가 든 덱은 하양으로 바꾼 덱과 점수가 같아 따로 세지 않는다.
export const ALL = Object.keys(DECKS).flatMap((k) => {
  const [head, pair] = [k.replace('oo', ''), k.includes('oo') ? 'oo' : ''];
  return ['', 'a', 'b', 'ab', 'v', 'av', 'bv', 'abv', 'u', 'au', 'vu', 'avu'].filter((x) => k.length + x.length <= 6).map((x) => head + x + pair);
});
