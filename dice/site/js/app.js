import { DICE, ORDER, WHITE, deckKey, slotsFromKey, firstRoll, synergies } from './dice.js';
import { DECKS } from './decks.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`;
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };

const START = 'mgernd';
const PRESETS = [['추천 1위', 'mgernd'], ['노랑 안정형', 'mygerd'], ['처음 장착', 'mygeir'], ['하양 6개', '']];

function fromHash() {
  const h = location.hash.slice(1);
  return /^[mygeirndw]{6}$/.test(h) && [...ORDER].every((c) => h.split(c).length < 3) ? [...h] : null;
}
let slots = fromHash() ?? slotsFromKey(START);

const ruleIndex = () => ($('ruleHot').checked ? 0 : 4) + ($('ruleIron').checked ? 2 : 0);
const score = (key) => DECKS[key][ruleIndex()];
const ranking = () => Object.keys(DECKS).sort((a, b) => score(b) - score(a));
const names = (key) => slotsFromKey(key).filter((c) => c !== WHITE).map((c) => DICE[c].name).join(' · ')
  + (key.length < 6 ? `${key ? ' · ' : ''}하양 ${6 - key.length}개` : '');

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

function setDeck(next) {
  slots = next;
  history.replaceState(null, '', `#${slots.join('')}`);
  render();
}

// 특수 주사위는 하나씩이라, 다른 칸에 있는 것을 고르면 두 칸을 맞바꾼다
function choose(i, id) {
  const next = [...slots];
  const j = id === WHITE ? -1 : next.indexOf(id);
  if (j >= 0) next[j] = next[i];
  next[i] = id;
  setDeck(next);
}

const cells = slots.map((_, i) => {
  const li = el('li', 'slot');
  const art = el('div', 'slot-art');
  const box = el('div', 'slot-main');
  const label = el('label', 'slot-label', `주사위 ${i + 1}`);
  const select = el('select');
  select.id = `slot${i}`;
  label.htmlFor = select.id;
  for (const id of [...ORDER, WHITE]) select.append(new Option(DICE[id].name, id));
  select.addEventListener('change', () => choose(i, select.value));
  const effect = el('p', 'slot-effect');
  const odds = el('ol', 'odds');
  odds.setAttribute('aria-label', '숫자별 확률');
  box.append(label, select, effect);
  li.append(art, box, odds);
  $('slots').append(li);
  return { select, art, effect, odds };
});

for (const [name, key] of PRESETS) {
  const b = el('button', 'chip', name);
  b.type = 'button';
  b.dataset.key = key;
  b.addEventListener('click', () => setDeck(slotsFromKey(key)));
  $('presets').append(b);
}

function bestSwap(key) {
  let best = null;
  slots.forEach((from, i) => {
    for (const to of ORDER) {
      if (slots.includes(to)) continue;
      const next = slots.with ? slots.with(i, to) : slots.map((s, k) => (k === i ? to : s));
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
  document.querySelectorAll('#presets button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.key === key)));

  $('ev').textContent = Math.round(ev);
  const rank = 1 + order.filter((k) => score(k) > ev).length;
  $('rank').textContent = `${rank}위`;
  $('dockEv').textContent = Math.round(ev);
  $('dockRank').textContent = `${rank}위`;
  $('rankOf').textContent = `덱 ${order.length}가지 중`;
  $('bust').textContent = pct(DECKS[key][ruleIndex() + 1]);
  const gap = Math.round(top) - Math.round(ev);
  $('gap').textContent = rank === 1 ? '가장 좋은 덱이에요' : gap ? `1위보다 ${gap}점 낮아요` : '1위와 거의 같아요';

  const swap = bestSwap(key);
  $('swap').hidden = !swap;
  if (swap) {
    $('swapText').textContent = `${DICE[swap.from].name} 대신 ${DICE[swap.to].name}: 기대 점수 +${Math.max(1, Math.round(swap.gain))}`;
    $('swapBtn').onclick = () => setDeck(swap.next);
  }

  $('synergy').replaceChildren(...synergies(slots).flatMap(([t, d]) => [el('dt', '', t), el('dd', '', d)]));

  const f = firstRoll(slots);
  $('first').replaceChildren(...[
    ['스트레이트', f.straight], ['같은 숫자 3개 이상', f.kind], ['쓰리 페어', f.pairs], ['1이나 5만', f.single], ['꽝', f.none],
  ].map(([t, v]) => {
    const li = el('li');
    const track = el('span', 'track');
    const fill = el('span', 'fill');
    fill.style.width = pct(v, 1);
    track.append(fill);
    li.append(el('span', '', t), track, el('b', '', pct(v, 1)));
    return li;
  }));

  $('ranking').replaceChildren(...order.slice(0, 10).map((k, i) => {
    const li = el('li');
    const b = el('button', 'row');
    b.type = 'button';
    if (k === key) b.setAttribute('aria-current', 'true');
    const dice = el('span', 'mini');
    dice.append(...slotsFromKey(k).map((c) => el('span', `dot die-${c}`)));
    b.append(el('span', 'no', i + 1), dice, el('span', 'who', names(k)), el('b', '', Math.round(score(k))));
    b.addEventListener('click', () => {
      setDeck(slotsFromKey(k));
      $('top').scrollIntoView({ block: 'start' });
      $('slot0').focus({ preventScroll: true });
    });
    li.append(b);
    return li;
  }));
}

for (const id of ['ruleHot', 'ruleIron']) $(id).addEventListener('change', render);
window.addEventListener('hashchange', () => { const h = fromHash(); if (h) { slots = h; render(); } });
render();
