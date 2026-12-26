import { DICE, LEGENDS, ORDER, PAIRS, WHITE, countOf, deckKey, firstRoll, isDeck, most, owned, place, setHave, slotsFromKey, synergies, trim } from './dice.js';
import { FATES, emblemLevel, normal, recommend, slotsAt, CURIOS, EMBLEMS, NO_GEAR, SLOTS, STOPS, bust, curioGain, earlyBonus, expected, isGear, putCurio } from './gear.js';
import { strategy } from './strategy.js';
import { icon } from './icons.js';
import { decksFrom, isEstimate, row } from './rows.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`;
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };

const TOP = 5; // 추천 덱 수
const MAX_PRESETS = 20;

// 저장소는 같은 주소의 다른 사이트와 함께 쓰므로 이름 앞에 dice: 를 붙인다. 막혀 있어도 화면은 그대로 쓴다.
const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(`dice:${key}`)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(`dice:${key}`, JSON.stringify(value)); return true; } catch { return false; } },
};
const fromHash = () => (isDeck(location.hash.slice(1)) ? [...location.hash.slice(1)] : null);
const loadPresets = () => {
  const list = store.get('presets');
  return Array.isArray(list) ? list.filter((x) => x && typeof x.name === 'string' && isDeck(x.deck))
    .map((x) => ({ name: x.name, deck: x.deck, gear: normal(isGear(x.gear) ? x.gear : NO_GEAR) })).slice(0, MAX_PRESETS) : [];
};
let presets = loadPresets();
const saved = store.get('deck');
let slots = fromHash() ?? (isDeck(saved) ? [...saved] : null);

const savedGear = store.get('gear');
// 휘장이 레벨 3인 것을 화면으로 확인했다: 예전에 저장한 운명 레벨을 한 번만 올린다
if (isGear(savedGear) && savedGear.fate < 6 && !store.get('fateSet')) savedGear.fate = 6;
store.set('fateSet', 1);
let gear = normal(isGear(savedGear) ? savedGear : { ...NO_GEAR, emblem: 'resound', fate: 6 });
// 갖고 있지 않은 소장품은 추천에서 뺀다
const savedSkip = store.get('skip');
// 보상 화면에서만 본 소장품은 처음에 없는 것으로 둔다
const NOT_YET = ['hand', 'energy', 'horn', 'rhythm', 'pearl', 'rift', 'starlight', 'shell'];
const firstSkip = store.get('skipSet') ? [] : NOT_YET;
store.set('skipSet', 1);
let skip = [...new Set([...(Array.isArray(savedSkip) ? savedSkip : []), ...firstSkip])].filter((c) => c !== 'none' && (Object.hasOwn(CURIOS, c) || Object.hasOwn(EMBLEMS, c)));
store.set('skip', skip);
const savedHave = store.get('have');
// 노랑이 2개인 것을 나중에 확인했다: 예전에 저장한 개수도 한 번만 맞춘다
if (savedHave?.y === 1 && !store.get('haveSet')) savedHave.y = 2;
store.set('haveSet', 1);
// 석회암 II가 2개인 것을 나중에 확인했다: 예전에 저장한 개수도 한 번만 맞춘다
if (savedHave?.c === 1 && !store.get('haveSet2')) savedHave.c = 2;
store.set('haveSet2', 1);
let have = setHave(savedHave);
if (savedHave) store.set('have', have);
let decks = decksFrom(have);

gear = { ...gear, curios: gear.curios.map((c) => (skip.includes(c) ? 'none' : c)) };
const score = (key, g = gear) => expected(row(key), g);
const ranking = () => decks.map((k) => [k, score(k)]).sort((a, b) => b[1] - a[1]).map(([k]) => k);
slots ??= slotsFromKey(ranking()[0]);
if (!isGear(savedGear)) gear = recommend(row(deckKey(slots)), gear, [], skip);
// 추천 덱: 가진 주사위·엠블럼·소장품과 운명 레벨만으로 계산하며 내 덱과 독립적이다
let recoEmblem = 'all';
const emblemTopCache = new Map();
const recoCache = new Map();
const ownedEmblems = () => Object.keys(EMBLEMS).filter((id) => id !== 'none' && !skip.includes(id) && !EMBLEMS[id].wait);
const recoStateKey = () => `${JSON.stringify(have)}|${[...skip].sort().join(',')}|${gear.fate}`;
// 소장품 없이 점수가 높은 300개만 자세히 본다
function topForEmblem(emblemId, limit = TOP) {
  const cacheKey = `${recoStateKey()}|${emblemId}`;
  let list = emblemTopCache.get(cacheKey);
  if (!list) {
    if (emblemTopCache.size > 40) emblemTopCache.clear();
    const base = { emblem: emblemId, curios: NO_GEAR.curios, fate: gear.fate };
    list = decks.map((k) => [k, score(k, base)]).sort((a, b) => b[1] - a[1]).slice(0, 300).map(([key]) => {
      const best = recommend(row(key), base, [], skip);
      return { key, gear: best, ev: score(key, best) };
    }).sort((a, b) => b.ev - a.ev).slice(0, TOP);
    emblemTopCache.set(cacheKey, list);
  }
  return limit < list.length ? list.slice(0, limit) : list;
}
function recommendedList() {
  const ownedList = ownedEmblems();
  if (recoEmblem !== 'all' && !ownedList.includes(recoEmblem)) recoEmblem = 'all';
  const cacheKey = `${recoStateKey()}|${recoEmblem}`;
  const cached = recoCache.get(cacheKey);
  if (cached) return cached;
  if (recoCache.size > 40) recoCache.clear();
  const emblems = ownedList.length ? ownedList : ['none'];
  let result;
  if (recoEmblem !== 'all') {
    result = topForEmblem(recoEmblem, TOP);
  } else {
    const picked = emblems.map((id) => topForEmblem(id, TOP)[0]).filter(Boolean).sort((a, b) => b.ev - a.ev);
    if (picked.length < TOP) {
      const seen = new Set(picked.map((x) => `${x.key}|${x.gear.emblem}`));
      const extra = emblems.flatMap((id) => topForEmblem(id, TOP)).filter((x) => !seen.has(`${x.key}|${x.gear.emblem}`)).sort((a, b) => b.ev - a.ev);
      for (const x of extra) {
        if (picked.length >= TOP) break;
        const tag = `${x.key}|${x.gear.emblem}`;
        if (seen.has(tag)) continue;
        seen.add(tag);
        picked.push(x);
      }
      picked.sort((a, b) => b.ev - a.ev);
    }
    result = picked.slice(0, TOP);
  }
  recoCache.set(cacheKey, result);
  return result;
}
const names = (key) => [...new Set(slotsFromKey(key))].map((c) => {
  const n = countOf(slotsFromKey(key), c);
  return n > 1 ? `${DICE[c].name} ${n}개` : DICE[c].name;
}).join(' · ');
const dots = (key) => {
  const box = el('span', 'mini');
  box.setAttribute('aria-hidden', 'true');
  box.append(...slotsFromKey(key).map((c) => el('span', `dot die-${c}`)));
  return box;
};
const say = (text) => { $('status').textContent = text; };

function face(id, n) {
  const d = el('span', `die die-${id}`);
  d.setAttribute('aria-hidden', 'true');
  for (const at of PIPS[n]) {
    const p = el('i');
    p.style.gridArea = `${Math.ceil(at / 3)} / ${((at - 1) % 3) + 1}`;
    d.append(p);
  }
  return d;
}

function setDeck(next, message = '', nextGear = gear) {
  slots = next;
  gear = nextGear;
  store.set('gear', gear);
  history.replaceState(null, '', `#${slots.join('')}`);
  store.set('deck', slots.join(''));
  render();
  say(message);
}

function choose(i, id) {
  const { next, touched } = place(slots, i, id);
  let message = '';
  if (touched >= 0) {
    if (LEGENDS.includes(id) && LEGENDS.includes(slots[touched]) && slots[touched] !== id) message = `전설 주사위는 하나만 넣을 수 있어 ${touched + 1}번 칸의 ${DICE[slots[touched]].name} 대신 ${DICE[next[touched]].name} 주사위를 넣었어요.`;
    else if (PAIRS.includes(id) && countOf(slots, id) === 0) message = `${DICE[id].name} 주사위는 2개가 한 세트라 ${touched + 1}번 칸에도 넣었어요.`;
    else if (PAIRS.includes(slots[i]) && next[touched] === WHITE) message = `${DICE[slots[i]].name} 세트를 빼서 ${touched + 1}번 칸은 하양이 됐어요.`;
    else message = `${touched + 1}번 칸의 ${DICE[id].name} 주사위와 맞바꿨어요.`;
  }
  setDeck(next, message);
}

const cells = slots.map((_, i) => {
  const li = el('li', 'slot');
  const art = el('div', 'slot-art');
  const box = el('div', 'slot-main');
  const label = el('label', 'slot-label', `주사위 ${i + 1}`);
  const select = el('select');
  select.id = `slot${i}`;
  label.htmlFor = select.id;
  for (const id of [...ORDER, WHITE]) select.append(new Option(PAIRS.includes(id) ? `${DICE[id].name} (2개 세트)` : LEGENDS.includes(id) ? `${DICE[id].name} (전설 · 1개만)` : DICE[id].name, id));
  select.addEventListener('change', () => choose(i, select.value));
  const effect = el('p', 'slot-effect');
  const odds = el('ol', 'odds');
  odds.setAttribute('aria-label', '숫자별 확률');
  box.append(label, select, effect);
  li.append(art, box, odds);
  $('slots').append(li);
  return { select, art, effect, odds };
});

// 갖고 있는 것: 주사위는 개수까지, 엠블럼과 소장품은 있음·없음
function check(text, on, change) {
  const label = el('label', 'check');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = on;
  box.addEventListener('change', () => change(box.checked));
  label.append(box, el('span', '', text));
  return label;
}
function changeOwned(message = '') {
  have = setHave(have);
  decks = decksFrom(have);
  if (recoEmblem !== 'all' && !ownedEmblems().includes(recoEmblem)) recoEmblem = 'all';
  const ok = store.set('have', have) && store.set('skip', skip);
  const next = trim(slots);
  const nextGear = { ...gear, emblem: skip.includes(gear.emblem) ? 'none' : gear.emblem, curios: gear.curios.map((c) => (skip.includes(c) ? 'none' : c)) };
  const cut = next.join('') !== slots.join('') || JSON.stringify(nextGear) !== JSON.stringify(gear);
  setDeck(next, message, nextGear);
  $('ownStatus').textContent = !ok ? '이 브라우저에서는 저장할 수 없어요.' : cut ? '없는 것은 내 덱에서 뺐어요.' : '';
}
for (const id of ORDER) {
  const li = el('li');
  const count = el('select');
  count.setAttribute('aria-label', `${DICE[id].name} 개수`);
  for (let n = 1; n <= most(id); n++) count.append(new Option(`${n}개`, n));
  const show = () => { count.disabled = !have[id]; if (have[id]) count.value = have[id]; };
  const dot = face(id, 5);
  dot.classList.add('sm');
  const label = check(PAIRS.includes(id) ? `${DICE[id].name} (2개 세트)` : LEGENDS.includes(id) ? `${DICE[id].name} (전설)` : DICE[id].name, have[id] > 0, (on) => { have[id] = on ? (PAIRS.includes(id) ? 2 : 1) : 0; show(); changeOwned(); });
  label.children[0].after(dot);
  li.append(label);
  if (most(id) > 1 && !PAIRS.includes(id)) li.append(count);
  count.addEventListener('change', () => { have[id] = Number(count.value); changeOwned(); });
  show();
  $('ownDice').append(li);
}
for (const [box, list] of [['ownEmblems', EMBLEMS], ['ownCurios', CURIOS]]) for (const [id, x] of Object.entries(list)) {
  if (id === 'none') continue;
  const li = el('li');
  const label = check(x.name, !skip.includes(id), (on) => { skip = on ? skip.filter((c) => c !== id) : [...skip, id]; changeOwned(); });
  label.children[0].after(icon(id));
  li.append(label);
  $(box).append(li);
}
$('buildBest').addEventListener('click', () => {
  const emblems = ownedEmblems();
  const best = (emblems.length ? emblems : ['none']).map((id) => topForEmblem(id, 1)[0]).filter(Boolean).reduce((a, b) => (b.ev > a.ev ? b : a));
  setDeck(slotsFromKey(best.key), '가진 것으로 가장 점수가 높은 덱을 넣었어요.', { ...best.gear, curios: [...best.gear.curios] });
  $('deckTitle').scrollIntoView({ block: 'start' });
  $('deckTitle').focus({ preventScroll: true });
});

const emblem = $('emblem');
for (const [id, x] of Object.entries(EMBLEMS)) emblem.append(new Option(x.name, id));
emblem.addEventListener('change', () => setDeck(slots, '', { ...gear, emblem: emblem.value }));
FATES.forEach((hp, i) => $('fate').append(new Option(`${i + 1} (HP ${hp})`, i + 1)));
$('fate').addEventListener('change', () => {
  const fate = Number($('fate').value);
  const more = slotsAt(fate) > slotsAt(gear.fate);
  const next = normal({ ...gear, fate });
  const filled = more ? recommend(row(deckKey(slots)), next, next.curios, skip) : next;
  setDeck(slots, more ? '새로 열린 소장품 칸에 추천 소장품을 넣었어요.' : '', filled);
});
$('fillCurios').addEventListener('click', () => setDeck(slots, '이 덱에 맞는 소장품을 넣었어요.', recommend(row(deckKey(slots)), gear, [], skip)));
const curioSelects = Array.from({ length: SLOTS }, (_, i) => {
  const select = $(`curio${i}`);
  for (const [id, x] of Object.entries(CURIOS)) select.append(new Option(x.name, id));
  select.addEventListener('change', () => setDeck(slots, '', putCurio(gear, i, select.value)));
  return select;
});

function renderGear(key) {
  const mark = (select, list) => { for (const o of select.options) { const no = skip.includes(o.value); const { wait } = list[o.value]; o.disabled = no || !!wait; o.textContent = list[o.value].name + (no ? ' (없음)' : wait ? ' (점수표 필요)' : ''); } };
  mark(emblem, EMBLEMS);
  curioSelects.forEach((select) => mark(select, CURIOS));
  emblem.value = gear.emblem;
  $('emblemIcon').replaceChildren(icon(gear.emblem));
  const { effect, more, more3 } = EMBLEMS[gear.emblem];
  const lv = emblemLevel(gear.fate);
  $('emblemEffect').textContent = [effect, lv > 1 && more, lv > 2 && more3].filter(Boolean).join(' ');
  $('fate').value = gear.fate;
  const open = slotsAt(gear.fate);
  $('fateNote').textContent = `소장품 ${open}칸, 휘장 레벨 ${lv}`;
  curioSelects.forEach((select, i) => {
    select.disabled = i >= open;
    select.value = gear.curios[i];
    $(`curioIcon${i}`).replaceChildren(icon(i < open ? gear.curios[i] : 'none'));
    $(`curioEffect${i}`).textContent = i >= open ? `운명 레벨 ${i === 1 ? 4 : 6}에 열려요.` : CURIOS[gear.curios[i]].effect;
  });
  const note = {
    ensemble: '트리플도 득점하는 것으로 계산했어요. 득점 규칙 화면에는 싱글과 스트레이트만 보여서, 트리플이 안 되면 점수는 400점쯤 낮아져요.',
    flare: '상대가 턴마다 4번 던지고, 에너지 7이 된 다음 굴림부터 화염 상태가 된다고 보고 여러 턴의 평균을 냈어요.',
    night: '불야의 휘장은 5턴 동안 턴마다 임무 1개씩(표식 0→4) 달성하는 평균으로 어림했어요. 실제 임무 달성 속도에 따라 달라져요.',
  }[gear.emblem];
  $('gearNote').hidden = !(note || EMBLEMS[gear.emblem].guess || EMBLEMS[gear.emblem].elixir);
  $('gearNote').textContent = note ? note : EMBLEMS[gear.emblem].elixir
    ? '영약의 휘장은 피해 100을 100점으로 쳐서 더한 값이에요. 일부 덱만 따로 계산했고 나머지는 어림값이에요.'
    : '페어 점수는 게임 화면 값이에요. 노랑·주황·비취가 든 덱의 점수와 소장품 효과는 근삿값이에요.';

  const stop = STOPS[gear.emblem] ?? STOPS.basic;
  $('stops').replaceChildren(...[...stop.at, null].map((x, i) => {
    const tr = el('tr');
    tr.append(el('td', '', i === 5 ? '6개 모두 득점' : `${i + 1}개`), el('td', '', x ?? '다시 굴리기'));
    return tr;
  }));
  $('stopTip').textContent = stop.tip;

  const early = earlyBonus(gear);
  $('early').hidden = early === 1;
  $('early').textContent = `버블 트랩으로 첫 2턴은 평균 ${Math.round(score(key) * early)}점이에요.`;

  const gains = Object.entries(CURIOS).filter(([id, x]) => x.at && !skip.includes(id) && curioGain(row(key), gear.emblem, id) > 0).map(([id, x]) => [x.name, curioGain(row(key), gear.emblem, id), id]);
  if (!skip.includes('bubble')) gains.push([`${CURIOS.bubble.name} (첫 2턴만)`, score(key) * CURIOS.bubble.early, 'bubble']);
  if (!skip.includes('ship')) gains.push([`${CURIOS.ship.name} (도전에 1번만)`, CURIOS.ship.once[gear.emblem === 'resound' ? 1 : 0], 'ship']);
  if (!skip.includes('pan')) gains.push([`${CURIOS.pan.name} (HP가 밀릴 때만)`, score(key) * CURIOS.pan.behind, 'pan']);
  $('noGains').hidden = gains.length > 0;
  gains.sort((a, b) => b[1] - a[1]);
  const max = gains[0]?.[1];
  $('gains').replaceChildren(...gains.map(([name, v, id]) => {
    const li = el('li');
    const track = el('span', 'track');
    const fill = el('span', 'fill');
    fill.style.width = pct(v / max);
    track.append(fill);
    const title = el('span', 'with-icon', name);
    title.prepend(icon(id));
    li.append(title, track, el('b', '', `+${Math.round(v)}`));
    return li;
  }));
}

function savePresets(next) {
  presets = next;
  if (store.set('presets', presets)) return true;
  say('이 브라우저에서는 저장할 수 없어요. 시크릿 창이면 일반 창에서 열어 주세요.');
  return false;
}

$('presetForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const deck = slots.join('');
  const name = $('presetName').value.trim() || `프리셋 ${presets.length + 1}`;
  const at = presets.findIndex((x) => x.name === name);
  if (at < 0 && presets.length >= MAX_PRESETS) { say(`프리셋은 ${MAX_PRESETS}개까지 저장할 수 있어요.`); return; }
  const snap = { ...gear, curios: [...gear.curios] };
  const ok = savePresets(at < 0 ? [...presets, { name, deck, gear: snap }] : presets.map((x, k) => (k === at ? { name, deck, gear: snap } : x)));
  $('presetName').value = '';
  renderPresets();
  if (ok) say(at < 0 ? `"${name}" 프리셋을 저장했어요.` : `"${name}" 프리셋을 지금 덱으로 바꿨어요.`);
});

function renderPresets() {
  const key = deckKey(slots);
  $('presetEmpty').hidden = presets.length > 0;
  $('presets').replaceChildren(...presets.map((x) => {
    const k = deckKey([...x.deck]);
    const li = el('li');
    const load = el('button', 'load');
    load.type = 'button';
    if (k === key && JSON.stringify(x.gear) === JSON.stringify(gear)) load.setAttribute('aria-current', 'true');
    load.append(el('span', 'name', x.name), dots(k), el('b', '', Math.round(score(k, x.gear))));
    load.addEventListener('click', () => setDeck([...x.deck], `"${x.name}" 프리셋을 불러왔어요.`, { ...x.gear, curios: [...x.gear.curios] }));
    const del = el('button', 'del', '삭제');
    del.type = 'button';
    del.setAttribute('aria-label', `${x.name} 삭제`);
    del.addEventListener('click', () => {
      if (!confirm(`"${x.name}" 프리셋을 삭제할까요?`)) return;
      const ok = savePresets(presets.filter((p) => p !== x));
      renderPresets();
      if (ok) say(`"${x.name}" 프리셋을 삭제했어요.`);
      $('presetName').focus();
    });
    li.append(load, del);
    return li;
  }));
}

// 1위 덱과 무엇이 다른지
function difference(key, best) {
  if (key === best) return '1위와 같은 주사위 (엠블럼만 다름)';
  const a = slotsFromKey(best);
  const b = slotsFromKey(key);
  const minus = (x, y) => { const rest = [...y]; return x.filter((c) => { const i = rest.indexOf(c); if (i < 0) return true; rest.splice(i, 1); return false; }); };
  const label = (list) => [...new Set(list)].map((c) => DICE[c].name + (countOf(list, c) > 1 ? ` ${countOf(list, c)}개` : '')).join(', ');
  return `1위에서 ${label(minus(a, b))} 대신 ${label(minus(b, a))}`;
}

function bestSwap(key) {
  let best = null;
  slots.forEach((from, i) => {
    if (PAIRS.includes(from)) return;
    for (const to of ORDER) {
      if (PAIRS.includes(to) || countOf(slots, to) >= owned(to)) continue;
      const next = slots.map((s, k) => (k === i ? to : s));
      if (!isDeck(next.join(''))) continue;
      const gain = score(deckKey(next)) - score(key);
      if (!best || gain > best.gain) best = { from, to, gain, next };
    }
  });
  return best && best.gain >= 0.5 ? best : null;
}

function render() {
  const key = deckKey(slots);
  const order = ranking();
  const ev = score(key);
  const top = score(order[0]);

  cells.forEach((c, i) => {
    const id = slots[i];
    const d = DICE[id];
    for (const o of c.select.options) o.disabled = !owned(o.value);
    c.select.value = id;
    c.art.replaceChildren(face(id, i + 1));
    c.effect.textContent = d.effect;
    c.odds.replaceChildren(...d.p.map((p, k) => {
      const li = el('li', p > 17 ? 'up' : p < 16 ? 'down' : '');
      const bar = el('span', 'bar');
      bar.style.height = `${p * 1.1}px`;
      li.append(bar, el('b', '', k + 1), el('small', '', `${p.toFixed(1)}%`));
      return li;
    }));
  });
  const kinds = Object.keys(have).filter((c) => have[c]);
  const has = (list) => Object.keys(list).filter((c) => c !== 'none' && !skip.includes(c)).length;
  $('ownCount').textContent = `주사위 ${kinds.reduce((sum, c) => sum + have[c], 0)}개 · 엠블럼 ${has(EMBLEMS)}개 · 소장품 ${has(CURIOS)}개`;
  renderPresets();
  renderGear(key);

  $('ev').textContent = Math.round(ev);
  const rank = 1 + order.filter((k) => score(k) > ev).length;
  $('rank').textContent = `${rank}위`;
  $('dockEv').textContent = Math.round(ev);
  $('dockRank').textContent = `${rank}위`;
  $('rankOf').textContent = `덱 ${order.length}가지 중`;
  const bad = bust(row(key), gear);
  $('bust').textContent = bad === null ? '계산 안 함' : pct(bad);
  const gap = Math.round(top) - Math.round(ev);
  $('gap').textContent = rank === 1 ? '가장 좋은 덱이에요' : gap ? `1위보다 ${gap}점 낮아요` : '1위와 거의 같아요';

  const swap = bestSwap(key);
  $('swap').hidden = !swap;
  if (swap) {
    $('swapText').textContent = `${DICE[swap.from].name} 대신 ${DICE[swap.to].name}: 기대 점수 +${Math.max(1, Math.round(swap.gain))}`;
    $('swapBtn').onclick = () => setDeck(swap.next);
  }

  const plan = strategy(slots, gear.emblem);
  $('plan').replaceChildren(...plan.steps.map(([t, d]) => {
    const li = el('li');
    li.append(el('b', '', t), el('span', '', d));
    return li;
  }));
  $('planNote').textContent = plan.measured
    ? `휘장 레벨 1에 메카 모형을 끼고 이 순서대로만 굴려 보니 평균 ${plan.measured[0]}점, 무효 ${plan.measured[1]}%, 턴당 콤보 ${plan.measured[2]}번이 나왔어요.`
    : isEstimate(key) ? '주황·비취·자수정·연보라나 같은 주사위 여러 개가 들었거나, 노랑을 흑금색·연두와 함께 넣은 덱이라 기대 점수가 근삿값이에요. 전략은 추천 덱에서 확인한 순서를 이 덱에 맞춘 것이에요.'
      : '추천 덱에서 확인한 순서를 이 덱의 주사위에 맞춰 적용한 전략이에요. 이 덱으로 따로 굴려 보지는 않았어요.';

  $('synergy').replaceChildren(...synergies(slots, gear.emblem === 'resound').flatMap(([t, d]) => [el('dt', '', t), el('dd', '', d)]));

  const f = firstRoll(slots, gear.emblem === 'resound');
  $('first').replaceChildren(...[
    ['스트레이트', f.straight], ['같은 숫자 3개 이상', f.kind], ...(gear.emblem === 'resound' ? [['페어', f.pair]] : [['쓰리 페어', f.pairs]]), ['1이나 5만', f.single], ['무효', f.none],
  ].map(([t, v]) => {
    const li = el('li');
    const track = el('span', 'track');
    const fill = el('span', 'fill');
    fill.style.width = pct(v, 1);
    track.append(fill);
    li.append(el('span', '', t), track, el('b', '', pct(v, 1)));
    return li;
  }));

  renderReco(key);
}

function renderReco(key) {
  const ownedList = ownedEmblems();
  if (recoEmblem !== 'all' && !ownedList.includes(recoEmblem)) recoEmblem = 'all';
  const tabs = [['all', '전체'], ...ownedList.map((id) => [id, EMBLEMS[id].name.replace('의 휘장', '')])];
  $('recoTabs').replaceChildren(...tabs.map(([id, text]) => {
    const b = el('button', id === 'all' ? '' : 'with-icon', text);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(recoEmblem === id));
    if (id !== 'all') b.prepend(icon(id));
    b.addEventListener('click', () => {
      if (recoEmblem === id) return;
      recoEmblem = id;
      renderReco(deckKey(slots));
    });
    return b;
  }));

  const reco = recommendedList();
  $('ranking').replaceChildren(...reco.map(({ key: k, gear: g, ev: points }, i) => {
    const li = el('li');
    const b = el('button', 'row');
    b.type = 'button';
    if (k === key && g.emblem === gear.emblem && JSON.stringify(g.curios) === JSON.stringify(gear.curios)) b.setAttribute('aria-current', 'true');
    const who = el('span', 'who');
    const picks = el('span', 'picks');
    if (g.emblem !== 'none') {
      const emb = el('span', 'with-icon emblem-pick', EMBLEMS[g.emblem].name);
      emb.prepend(icon(g.emblem));
      picks.append(emb);
    }
    for (const c of g.curios) if (c !== 'none') { const one = el('span', 'with-icon', CURIOS[c].name); one.prepend(icon(c)); picks.append(one); }
    if (!picks.childElementCount) picks.textContent = '장비 없음';
    who.append(el('strong', '', names(k)), el('span', '', i ? difference(k, reco[0].key) : '기대 점수가 가장 높은 덱'),
      picks);
    b.append(el('span', 'no', i + 1), dots(k), who, el('b', '', Math.round(points)));
    b.addEventListener('click', () => {
      setDeck(slotsFromKey(k), `추천 덱 ${i + 1}위(${EMBLEMS[g.emblem].name})와 소장품을 내 덱에 넣었어요.`, { ...g, curios: [...g.curios] });
      $('deckTitle').scrollIntoView({ block: 'start' });
      $('deckTitle').focus({ preventScroll: true });
    });
    li.append(b);
    return li;
  }));
}

window.addEventListener('hashchange', () => { const h = fromHash(); if (h) { slots = h; render(); } });
render();
