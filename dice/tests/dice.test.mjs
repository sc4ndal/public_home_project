import test from 'node:test';
import assert from 'node:assert/strict';
import { DICE, LEGENDS, ORDER, countOf, deckKey, firstRoll, isDeck, owned, place, setHave, slotsFromKey, synergies, trim } from '../site/js/dice.js';
import { CURIOS, EMBLEMS, NO_GEAR, normal, recommend, slotsAt, curioGain, earlyBonus, expected, isGear, putCurio } from '../site/js/gear.js';
import { strategy } from '../site/js/strategy.js';
import { ALL, decksFrom, row } from '../site/js/rows.js';
import { DECKS } from '../site/js/decks.js';

test('주사위 확률의 합은 100%', () => {
  for (const [id, d] of Object.entries(DICE)) assert.ok(Math.abs(d.p.reduce((a, b) => a + b) - 100) < 1e-9, id);
});

test('초록 2개, 흑요석 세트까지 만들 수 있는 모든 덱의 값이 있다', () => {
  let n = 0;
  for (const pair of ['', 'oo']) for (const green of ['', 'g', 'gg']) for (let m = 0; m < 128; m++) {
    const others = [...'myeirnd'].filter((_, i) => (m >> i) & 1).join('');
    const key = [...(others + green + pair)].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).join('');
    if (key.length > 6) continue;
    n++;
    assert.equal(DECKS[key]?.length, 15, key);
    assert.equal(deckKey(slotsFromKey(key)), key);
    assert.ok(isDeck(slotsFromKey(key).join('')));
    assert.ok(synergies(slotsFromKey(key)).length);
  }
  assert.equal(n, Object.keys(DECKS).length);
});

test('추천 1위 덱', () => {
  const best = Object.keys(DECKS).reduce((a, b) => (DECKS[b][0] > DECKS[a][0] ? b : a));
  assert.equal(best, 'mggeoo');
  assert.ok([0, 8].every((i) => ALL.reduce((a, b) => (row(b)[i] > row(a)[i] ? b : a)) === 'mggboo'));
  const resound = Object.keys(DECKS).reduce((a, b) => (DECKS[b][8] > DECKS[a][8] ? b : a));
  assert.equal(resound, 'mggnoo');
});

test('어떤 덱에서 어느 칸을 바꿔도 만들 수 있는 덱이 된다', () => {
  const sample = [...ALL.filter((_, idx) => idx % 4 === 0), 'mggboo', 'ggbDoo', 'mggsxx', 'mggGoo', 'mgbllg'.split('').sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).join('')];
  const ids = Object.keys(DICE);
  for (const key of sample) {
    const base = slotsFromKey(key);
    for (let i = 0; i < 6; i++) for (const id of ids) {
      const { next } = place(base, i, id);
      assert.equal(next[i], id);
      const joined = next.join('');
      assert.ok(isDeck(joined), `${key} ${i} ${id} -> ${joined}`);
      const r = row(deckKey(next));
      assert.equal(r.length, 64);
      assert.ok(r.every(Number.isFinite), joined);
    }
  }
  assert.ok(!isDeck('omgewn') && !isDeck('mmmmwn') && !isDeck('ggggww') && !isDeck('mg') && !isDeck('bGwwww'));
  assert.equal(owned('g'), 2);
  assert.equal(owned('c'), 2);
  assert.equal(countOf(place([...'mgernd'], 0, 'o').next, 'o'), 2);
  assert.equal(place([...'mgttoo'], 1, 't').next.join('').length, 6);
  assert.ok(row('mgbqq')[8] < row('mgb')[8] && row('mgbkoo')[17] > row('mggboo')[17]);
  assert.ok(row('mgbxx')[8] < row('mgb')[8] && row('mgbxx')[8] > row('mgbtt')[8]);
  const odds = Object.values(firstRoll([...'xxwwww']));
  assert.ok(Math.abs(odds.reduce((a, b) => a + b) - 1) < 1e-9);
  assert.ok(row('mgbtt')[8] < row('mgb')[8]);
});

test('첫 굴림: 확률의 합은 1, 일반 주사위 6개의 무효는 1080/46656', () => {
  for (const key of ['', 'mgernd', 'mggeoo', 'mggboo', 'ab', 'bv', 'ggbDoo']) {
    const f = firstRoll(slotsFromKey(key));
    assert.ok(Math.abs(Object.values(f).reduce((a, b) => a + b) - 1) < 1e-9);
  }
  assert.ok(Math.abs(firstRoll(slotsFromKey('')).none - 1080 / 46656) < 1e-9);
});

test('흑요석 세트를 넣으면 같은 숫자 3개 이상이 더 자주 나온다', () => {
  assert.ok(firstRoll(slotsFromKey('oo')).kind > firstRoll(slotsFromKey('')).kind + 0.05);
});

test('장비: 점수가 줄지 않고, 같은 소장품은 한 번만 낀다', () => {
  for (const [key, r] of Object.entries(DECKS)) {
    assert.equal(expected(r, NO_GEAR), r[0]);
    for (const e of Object.keys(EMBLEMS)) for (const c of Object.keys(CURIOS)) assert.ok(curioGain(r, e, c) >= 0, `${key} ${e} ${c}`);
    assert.equal(expected(r, { ...NO_GEAR, emblem: 'resound' }), r[8]);
    assert.ok(Math.abs(expected(r, { emblem: 'bedrock', curios: ['alarm', 'none', 'none'] }) - r[0] - r[2] - r[6]) < 1e-9);
    assert.ok(Math.abs(expected(r, { emblem: 'resound', curios: ['alarm', 'none', 'none'] }) - r[8] - r[13]) < 1e-9);
  }
  for (let fate = 1; fate <= 7; fate++) {
    const f = recommend(row('mggboo'), { ...NO_GEAR, emblem: 'resound', fate });
    assert.equal(f.curios.filter((c) => c !== 'none').length, slotsAt(fate));
    assert.ok(isGear(f));
  }
  for (const e of ['bedrock', 'resound']) {
    const [lv1, lv2, lv3] = [3, 4, 6].map((fate) => expected(row('mggboo'), { ...NO_GEAR, emblem: e, fate }));
    assert.ok(lv2 > lv1 && lv3 > lv2, e);
  }
  for (const e of ['elixir', 'ensemble']) {
    const [lv2, lv3] = [4, 6].map((fate) => expected(row('mggboo'), { ...NO_GEAR, emblem: e, fate }));
    assert.ok(lv3 > lv2, e);
  }
  const best = (emblem) => ALL.reduce((a, b) => (expected(row(b), { ...NO_GEAR, emblem, fate: 6 }) > expected(row(a), { ...NO_GEAR, emblem, fate: 6 }) ? b : a));
  assert.equal(best('ensemble'), 'mggsxx');
  assert.equal(best('flare'), 'mggboo');
  assert.equal(best('night'), 'ggbDoo');
  assert.ok(curioGain(row('mggboo'), 'flare', 'shell') > 0 && curioGain(row('mggboo'), 'resound', 'shell') === 0);
  assert.ok(curioGain(row('ggbDoo'), 'night', 'lantern') > 0 && curioGain(row('mggboo'), 'resound', 'lantern') === 0);
  const top = { ...NO_GEAR, emblem: 'resound', fate: 6 };
  assert.deepEqual(recommend(row('mggboo'), top).curios, ['candy', 'cook', 'bomb']);
  assert.deepEqual(recommend(row('mggboo'), top, [], ['rhythm', 'candy', 'cook', 'mini', 'bomb', 'camera', 'volt', 'bkey']).curios, ['alarm', 'key', 'mech']);
  assert.equal(recommend(row('mggboo'), { ...top, emblem: 'elixir' }).curios[0], 'starlight');
  assert.equal(curioGain(row('mggboo'), 'resound', 'starlight'), 0);
  assert.deepEqual(normal({ emblem: 'none', curios: ['mech', 'key', 'sword'], fate: 1 }).curios, ['mech', 'none', 'none']);
  let g = putCurio(NO_GEAR, 0, 'mech');
  g = putCurio(g, 1, 'mech');
  assert.deepEqual(g.curios, ['none', 'mech', 'none']);
  assert.ok(isGear(g));
  assert.ok(!isGear({ emblem: 'none', curios: ['mech', 'mech', 'none'] }) && !isGear({ emblem: 'x', curios: g.curios }) && !isGear(null));
  assert.equal(earlyBonus(putCurio(g, 0, 'bubble')), 1.1);
});

test('전설 주사위는 하나만 들어가고, 아이콘이 모두 있다', async () => {
  const { ICONS } = await import('../site/js/icons.js');
  for (const id of [...Object.keys(CURIOS), ...Object.keys(EMBLEMS)]) assert.ok(id === 'none' || ICONS[id], id);
  assert.ok(ALL.every((k) => LEGENDS.filter((l) => k.includes(l)).length < 2));
  assert.ok(row('mggsoo')[8] > row('mggoo')[8] && row('mggsoo')[8] < row('mggboo')[8]);
  assert.ok(row('mggGoo')[8] > row('mggoo')[8]);
});

test('가진 주사위와 개수로만 덱을 만든다', () => {
  assert.equal(ALL.filter((k) => !/[szkxfGD]|yy/.test(k)).length, 5376);
  assert.equal(new Set(ALL).size, ALL.length);
  const none = Object.fromEntries([...ORDER].map((c) => [c, 0]));
  assert.deepEqual(decksFrom(none), ['']);
  const some = setHave({ ...none, m: 3, n: 2, b: 1, u: 1, G: 1, o: 2 });
  for (const k of decksFrom(some)) {
    assert.ok(isDeck(slotsFromKey(k).join('')) && row(k).length === 64 && row(k).every(Number.isFinite), k);
    assert.ok([...k].every((c) => countOf([...k], c) <= owned(c)), k);
  }
  assert.ok(decksFrom(some).includes('mmmboo') && row('mmmboo')[8] > row('mboo')[8]);
  assert.equal(trim([...'mggboo']).join(''), 'mwwboo');
  const big = decksFrom(Object.fromEntries([...ORDER].map((c) => [c, LEGENDS.includes(c) ? 1 : 'otqx'.includes(c) ? 2 : 3])));
  assert.ok(big.every((k) => row(k).every(Number.isFinite)));
  setHave(null);
});

test('모든 덱에 엠블럼별 전략이 있다', () => {
  for (const key of ALL.filter((_, idx) => idx % 4 === 0)) for (const e of Object.keys(EMBLEMS)) {
    const { steps } = strategy(slotsFromKey(key), e);
    assert.ok(steps.length >= 6 && steps.every(([t, d]) => t && d && !/undefined|null/.test(t + d)), `${key} ${e}`);
  }
  assert.ok(strategy(slotsFromKey('mggboo'), 'resound').measured);
});
