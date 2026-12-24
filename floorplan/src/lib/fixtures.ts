import type { DoorShape } from "./doors";
import { paintDoor } from "./entrance";
import type { Rect } from "./types";

export type { Rect };

// walls.ts 의 WALL·WINDOW 와 같은 값. 벽 찾기 코드와 서로 기대지 않게 따로 둔다.
const WALL = 1;
const WINDOW = 2;

/**
 * 도면에 그려진 다다미와 욕조 찾기.
 *
 * 둘 다 "가는 선으로 둘러싸인 밝은 칸"의 모양으로 찾는다.
 * 1) 밝기를 닫힘(closing) 연산으로 메워 원래 밝기와 비교하면, 바탕색(흰색·초록·하늘색)과 상관없이
 *    바탕보다 어두운 가는 선과 글자만 남는다.
 * 2) 선과 벽이 아닌 칸을 이어진 덩어리(칸)로 나눈다.
 * 3) 다다미: 가로세로 2:1이고 크기가 실제 다다미 한 장(긴 변 1.3~2.4m)과 맞는 깔끔한 칸을 씨앗으로,
 *    벽까지 잰 방 네모를 반 장 칸으로 나눠 도면 선과 가장 잘 맞는 깔기를 고른다 (findTatamiRooms).
 *    다다미 경계 대부분에 선이 있고 다다미 가운데에는 없을 때만 다다미방으로 본다.
 * 4) 욕조: 욕조 안쪽 크기(긴 변 0.65~1.75m)의 칸이 긴 두 변은 곧고 네 모서리는 둥글며,
 *    그 바로 바깥(20cm 안)을 테두리 선이나 벽이 세 변 넘게 감싸면 욕조다.
 *    모서리가 덜 둥글어도 네 변 모두 테두리가 있고 각진 모서리가 없으면 욕조로 본다.
 */

/** 가는 선으로 볼 최대 굵기의 절반 (작업 이미지 px). filter() 가 이 값(4)에 맞춰 짜여 있다 */
const LINE_R = 4;
/** 바탕보다 이만큼 어두우면 선 */
const LINE_DROP = 30;
/** 흐린 욕조를 찾을 때 쓰는 더 낮은 기준 (연회색 선까지 선으로 본다) */
const FAINT_DROP = 15;
/** 끊긴 흐린 선을 이을 때 굵히는 반지름 (px) */
const FAINT_GROW = 2;

const MAT_LONG_MIN_CM = 130;
const MAT_LONG_MAX_CM = 240;
/** 한 장: 긴 변 / 짧은 변 */
const FULL_RATIO = [1.6, 2.5] as const;
/** 칸의 바깥 네모 안에서 다른 칸·벽이 아닌 부분 (글자는 칸으로 친다) */
const CELL_SOLID = 0.9;
/** 칸 넓이 / 바깥 네모 넓이: 글자가 많아도 이 정도는 비어 있다 */
const CELL_FREE = 0.45;
/** 씨앗 칸에서 벽을 찾아 재는 최대 거리 */
const ROOM_MAX_CM = 600;
/** 방을 나눈 반 장 칸 수: 3장(6칸) ~ 16장(32칸) */
const MIN_UNITS = 6;
const MAX_UNITS = 32;
const MAX_PROFILE = 8;
/** 방 크기를 반 장 칸으로 나눈 크기가 씨앗에서 잰 반 장과 이만큼 안에서 맞아야 한다 */
const UNIT_TOLERANCE = 0.2;
/** 경계선을 옮겨 볼 범위 (칸 크기 비율)와, 옮기려면 지나야 할 어두운 칸 비율 */
const SNAP_SHARE = 0.2;
const SNAP_MIN = 0.25;
/** 경계 마디 둘레에서 선을 찾는 폭 (칸 크기 비율) */
const EDGE_TOLERANCE = 0.03;
/** 맞춘 깔기 확인: 다다미 경계 마디의 선 비율 평균, 선이 보이는 마디로 칠 비율과 그런 마디의 몫, 다다미 가운데 평균 상한 */
const EDGE_MEAN = 0.5;
const EDGE_SEEN = 0.5;
const EDGE_SEEN_SHARE = 0.55;
const INNER_MEAN = 0.3;
/** 다다미 경계와 가운데의 선 비율 평균 차이 하한 */
const EDGE_GAP = 0.4;
/** 바탕색이 방의 다다미와 이만큼(RGB 거리) 넘게 다르면 다다미가 아니다 */
const COLOR_MAX = 40;
const COLOR_SHARE = 0.25;
/** 다다미방으로 칠 최소 장 수 */
const MIN_MATS = 2;
/** 두 방 네모가 작은 쪽 넓이의 이만큼 넘게 겹치면 점수가 낮은 쪽을 버린다 */
const OVERLAP_MAX = 0.25;
/**
 * 줄무늬 확인: 반 장 칸 폭의 STRIPE_LINE 넘게 이어진 줄이 칸 높이의 STRIPE_ROWS 를 넘으면 줄무늬 칸,
 * 줄무늬 칸이 STRIPE_SHARE 를 넘으면 다다미가 아니다. 다다미 칸 안에는 이런 줄이 (글자 빼면) 없다.
 */
const STRIPE_LINE = 0.8;
const STRIPE_ROWS = 0.08;
const STRIPE_SHARE = 0.25;
/** 방 네모의 바탕(선·글자 아닌 칸) 중 이 몫 넘게가 씨앗 칸 바탕색과 같아야 한 방이다 */
const ROOM_COLOR_SHARE = 0.6;
/** 방을 가로지르는 선으로 볼 어두운 칸 비율, 변마다 볼 선 수 */
const SPAN_SHARE = 0.7;
const SHRINK_LINES = 4;
/** 맞춘 점수가 가장 좋은 것보다 이만큼 안이면 넓은 방을 고른다 (방 안 다다미 선에서 자른 작은 방보다) */
const SHRINK_SLACK = 0.15;
/** 반 장은 가운데 경계가 없다. 선이 없는 곳을 반 장으로 메우지 않게 조금 쳐 준다 */
const HALF_COST = 0.3;
/** 이만큼 곧게 이어진 선만 끊긴 곳 너머로 잇는다 (글자 획은 대개 더 짧다) */
const BRIDGE_MIN_CM = 40;
/** 줄 옆 이 폭(px) 띠에 다른 선이 ISOLATION_MAX 넘게 있으면 글자 획으로 보고 잇지 않는다 */
const ISOLATION_BAND = 10;
const ISOLATION_MAX = 0.06;
/** 끊긴 선을 잇는 최대 길이 */
const BRIDGE_MAX_CM = 200;

export type Cells = {
  /** 칸 번호 (0 은 선·벽) */
  label: Int32Array;
  boxes: CellBox[];
  dark: Uint8Array;
};

export type CellBox = { x0: number; y0: number; x1: number; y1: number; area: number };

function luminance(rgba: Uint8ClampedArray, n: number) {
  const out = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) out[i] = (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000;
  return out;
}

/**
 * 가로·세로로 반지름 LINE_R(=4) 안의 최댓값(max=true) 또는 최솟값.
 * 3칸 창의 값을 구한 뒤 ±3 칸 떨어진 세 값을 다시 비교한다 (3 + 3×2 = 9칸 창).
 */
function filter(src: Uint8Array, width: number, height: number, max: boolean) {
  return pass(pass(src, width, height, max, true), width, height, max, false);
}

function pass(src: Uint8Array, width: number, height: number, max: boolean, horizontal: boolean) {
  const step = horizontal ? 1 : width;
  const lineStep = horizontal ? width : 1;
  const len = horizontal ? width : height;
  const lines = horizontal ? height : width;
  const m3 = new Uint8Array(src.length);
  const out = new Uint8Array(src.length);
  for (let l = 0; l < lines; l++) {
    const base = l * lineStep;
    for (let k = 0; k < len; k++) {
      const i = base + k * step;
      let v = src[i];
      if (k > 0) v = max ? (src[i - step] > v ? src[i - step] : v) : src[i - step] < v ? src[i - step] : v;
      if (k < len - 1) v = max ? (src[i + step] > v ? src[i + step] : v) : src[i + step] < v ? src[i + step] : v;
      m3[i] = v;
    }
    for (let k = 0; k < len; k++) {
      const i = base + k * step;
      const lo = m3[base + Math.max(0, k - 3) * step];
      const hi = m3[base + Math.min(len - 1, k + 3) * step];
      let v = m3[i];
      if (max) {
        if (lo > v) v = lo;
        if (hi > v) v = hi;
      } else {
        if (lo < v) v = lo;
        if (hi < v) v = hi;
      }
      out[i] = v;
    }
  }
  return out;
}

/** 바탕보다 어두운 가는 선·글자 칸 (벽·창문 칸 포함) */
export function darkLines(rgba: Uint8ClampedArray, mask: Uint8Array, width: number, height: number, drop = LINE_DROP) {
  const n = width * height;
  const lum = luminance(rgba, n);
  const closed = filter(filter(lum, width, height, true), width, height, false);
  const dark = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (mask[i] === WALL || mask[i] === WINDOW || closed[i] - lum[i] >= drop) dark[i] = 1;
  return dark;
}

/** 선을 r 픽셀씩 굵힌다 (가로·세로 따로 훑는 정사각형 팽창) */
function dilate(src: Uint8Array, width: number, height: number, r: number) {
  const row = new Uint8Array(src.length);
  for (let y = 0; y < height; y++) {
    const o = y * width;
    let last = -Infinity;
    for (let x = 0; x < width; x++) {
      if (src[o + x]) last = x;
      if (x - last <= r) row[o + x] = 1;
    }
    last = Infinity;
    for (let x = width - 1; x >= 0; x--) {
      if (src[o + x]) last = x;
      if (last - x <= r) row[o + x] = 1;
    }
  }
  const out = new Uint8Array(src.length);
  for (let x = 0; x < width; x++) {
    let last = -Infinity;
    for (let y = 0; y < height; y++) {
      if (row[y * width + x]) last = y;
      if (y - last <= r) out[y * width + x] = 1;
    }
    last = Infinity;
    for (let y = height - 1; y >= 0; y--) {
      if (row[y * width + x]) last = y;
      if (last - y <= r) out[y * width + x] = 1;
    }
  }
  return out;
}

/**
 * 곧은 가는 선을 끊긴 곳 너머 다음 선이나 벽까지 잇는다.
 * 다다미 선은 방 이름표(흰 네모)에 가려 끊겨 있곤 한데, 다다미 선은 늘 다른 선이나 벽에서 끝나므로
 * 그 끝까지 이어 그린다. maxExt 안에 닿을 선·벽이 없으면 잇지 않는다.
 */
export function bridgeLines(dark: Uint8Array, mask: Uint8Array, width: number, height: number, minLen: number, maxExt: number) {
  const n = width * height;
  const thin = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (dark[i] && mask[i] !== WALL && mask[i] !== WINDOW) thin[i] = 1;
  const segH = longRuns(thin, width, height, minLen, true);
  const segV = longRuns(thin, width, height, minLen, false);
  const out = dark.slice();
  const wall = (i: number) => mask[i] === WALL || mask[i] === WINDOW;
  const extend = (seg: Uint8Array, other: Uint8Array, horizontal: boolean) => {
    const lines = horizontal ? height : width;
    const len = horizontal ? width : height;
    const at = (line: number, k: number) => (horizontal ? line * width + k : k * width + line);
    for (let line = 0; line < lines; line++) {
      let k = 0;
      while (k < len) {
        if (!seg[at(line, k)]) {
          k++;
          continue;
        }
        const start = k;
        while (k < len && seg[at(line, k)]) k++;
        for (const dir of [-1, 1]) {
          // 끝이 다른 방향 선과 만나는 곳(T자)이면 그 너머로 잇지 않는다
          if (other[at(line, dir < 0 ? start : k - 1)]) continue;
          let j = dir < 0 ? start - 1 : k;
          let steps = 0;
          while (j >= 0 && j < len && steps <= maxExt && !wall(at(line, j)) && !other[at(line, j)]) {
            j += dir;
            steps++;
          }
          if (j < 0 || j >= len || steps > maxExt) continue;
          for (let m = dir < 0 ? start - 1 : k; m !== j; m += dir) out[at(line, m)] = 1;
        }
      }
    }
  };
  extend(segH, segV, true);
  extend(segV, segH, false);
  return out;
}

/** 가로(또는 세로)로 minLen 넘게 곧게 이어진 칸. 1칸 끊김은 이어 본다 */
function longRuns(src: Uint8Array, width: number, height: number, minLen: number, horizontal: boolean) {
  const out = new Uint8Array(src.length);
  const lines = horizontal ? height : width;
  const len = horizontal ? width : height;
  const at = (line: number, k: number) => (horizontal ? line * width + k : k * width + line);
  for (let line = 0; line < lines; line++) {
    let k = 0;
    while (k < len) {
      if (!src[at(line, k)]) {
        k++;
        continue;
      }
      const start = k;
      let end = k;
      while (k < len && (src[at(line, k)] || (k + 1 < len && src[at(line, k + 1)]))) {
        if (src[at(line, k)]) end = k;
        k++;
      }
      if (end - start + 1 >= minLen && isolated(src, line, start, end, lines, at)) for (let m = start; m <= end; m++) out[at(line, m)] = 1;
    }
  }
  return out;
}

/** 줄 양옆 띠에 다른 선이 드문지 (글자 획은 옆에 다른 획이 빽빽하다) */
function isolated(src: Uint8Array, line: number, start: number, end: number, lines: number, at: (line: number, k: number) => number) {
  let hits = 0;
  let total = 0;
  for (let o = LINE_R + 2; o < LINE_R + 2 + ISOLATION_BAND; o++) {
    for (const l of [line - o, line + o]) {
      if (l < 0 || l >= lines) continue;
      for (let m = start; m <= end; m++) {
        total++;
        hits += src[at(l, m)];
      }
    }
  }
  return total > 0 && hits <= total * ISOLATION_MAX;
}

/** 선이 아닌 칸을 4방향으로 이어 번호를 붙인다 */
export function labelCells(dark: Uint8Array, width: number, height: number): Cells {
  const n = width * height;
  const label = new Int32Array(n);
  const boxes: CellBox[] = [{ x0: 0, y0: 0, x1: -1, y1: -1, area: 0 }];
  const stack = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (dark[s] || label[s]) continue;
    const id = boxes.length;
    const b: CellBox = { x0: width, y0: height, x1: -1, y1: -1, area: 0 };
    let top = 0;
    stack[top++] = s;
    label[s] = id;
    while (top) {
      const i = stack[--top];
      const x = i % width;
      const y = (i - x) / width;
      b.area++;
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y;
      if (y > b.y1) b.y1 = y;
      if (x > 0 && !dark[i - 1] && !label[i - 1]) (label[i - 1] = id), (stack[top++] = i - 1);
      if (x < width - 1 && !dark[i + 1] && !label[i + 1]) (label[i + 1] = id), (stack[top++] = i + 1);
      if (y > 0 && !dark[i - width] && !label[i - width]) (label[i - width] = id), (stack[top++] = i - width);
      if (y < height - 1 && !dark[i + width] && !label[i + width]) (label[i + width] = id), (stack[top++] = i + width);
    }
    boxes.push(b);
  }
  return { label, boxes, dark };
}

/** 칸의 바깥 네모 안에서 다른 칸도 벽도 아닌(자기 칸이거나 글자·선) 비율 */
function solidShare(c: Cells, mask: Uint8Array, width: number, id: number) {
  const b = c.boxes[id];
  let own = 0;
  let total = 0;
  for (let y = b.y0; y <= b.y1; y++) {
    for (let x = b.x0; x <= b.x1; x++) {
      const i = y * width + x;
      total++;
      const l = c.label[i];
      if (l === id || (l === 0 && mask[i] !== WALL)) own++;
    }
  }
  return total ? own / total : 0;
}

/** 다다미 선을 이어 그린 뒤 나눈 칸 */
export function tatamiCells(dark: Uint8Array, mask: Uint8Array, width: number, height: number, cmPx: number) {
  const minLen = Math.max(12, Math.round(BRIDGE_MIN_CM / cmPx));
  const maxExt = Math.round(BRIDGE_MAX_CM / cmPx);
  return labelCells(bridgeLines(dark, mask, width, height, minLen, maxExt), width, height);
}


export type Fixtures = { tatami: Rect[]; tubs: Rect[] };

/** 다다미와 욕조를 함께 찾는다 (가는 선 지도를 한 번만 만든다). 다다미와 겹치는 욕조는 버린다 */
export function findFixtures(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number,
  cmPx: number,
  doors: DoorShape[] = [],
): Fixtures {
  if (!(cmPx > 0)) return { tatami: [], tubs: [] };
  const dark = darkLines(rgba, mask, width, height);
  const tatami = findTatami(rgba, mask, width, height, cmPx, doors, dark);
  const tubs = findBathtubs(rgba, mask, width, height, cmPx, dark);
  const add = (found: Rect[]) => {
    for (const t of found) if (!tubs.some((u) => overlap(u, t) > 0)) tubs.push(t);
  };
  // 흐린 회색으로 그린 욕조(유닛 욕실 등)는 더 연한 선까지 보는 지도로 한 번 더 찾고,
  // 번져서 군데군데 끊긴 타원은 그 선을 조금 굵혀 틈을 메운 뒤 또 찾는다
  const faint = darkLines(rgba, mask, width, height, FAINT_DROP);
  add(findBathtubs(rgba, mask, width, height, cmPx, faint));
  // 굵힌 선은 벽 옆 칸까지 테두리처럼 보이게 하므로 둥근 욕조만 받는다
  add(findBathtubs(rgba, mask, width, height, cmPx, dilate(faint, width, height, FAINT_GROW), true));
  return { tatami, tubs: tubs.filter((t) => !tatami.some((m) => overlap(m, t) > 0)) };
}

/** 다다미방 하나: 방 네모와 다다미 한 장 한 장 */
type TatamiRoom = { room: Rect; mats: Rect[] };

/**
 * 다다미 한 장 한 장의 네모 (도면 픽셀).
 *
 * 1) 다다미 한 장 모양(2:1, 긴 변 1.3~2.4m)으로 깔끔하게 둘러싸인 칸을 씨앗으로 삼는다.
 * 2) 씨앗에서 벽(닫은 문 포함)까지 재어 방 네모를 얻는다.
 * 3) 방을 반 장 크기 칸으로 나누고, 그 칸을 다다미로 덮는 모든 방법 중 도면의 선과 가장 잘 맞는 것을 고른다
 *    (다다미 한 장 가운데에는 선이 없어야 한다). 이름표에 가려 선이 보이지 않는 곳은 나머지 선으로 메운다.
 * 4) 고른 깔기의 다다미 경계 대부분에 실제 선이 있고 다다미 가운데에는 거의 없을 때만 다다미방으로 본다.
 */
export function findTatami(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number,
  cmPx: number,
  doors: DoorShape[] = [],
  dark?: Uint8Array,
): Rect[] {
  return findTatamiRooms(rgba, mask, width, height, cmPx, doors, dark).flatMap((r) => r.mats);
}

export function findTatamiRooms(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number,
  cmPx: number,
  doors: DoorShape[] = [],
  dark?: Uint8Array,
): TatamiRoom[] {
  const raw = dark ?? darkLines(rgba, mask, width, height);
  const c = tatamiCells(raw, mask, width, height, cmPx);
  const closed = mask.slice();
  for (const d of doors) paintDoor(closed, width, height, d);
  const bounds = wallBounds(mask, width, height);
  if (!bounds) return [];
  const longMin = MAT_LONG_MIN_CM / cmPx;
  const longMax = MAT_LONG_MAX_CM / cmPx;
  const seeds: { id: number; long: number }[] = [];
  for (let id = 1; id < c.boxes.length; id++) {
    const b = c.boxes[id];
    const w = b.x1 - b.x0 + 1;
    const h = b.y1 - b.y0 + 1;
    const long = Math.max(w, h);
    const ratio = long / Math.min(w, h);
    if (ratio < FULL_RATIO[0] || ratio > FULL_RATIO[1] || long < longMin || long > longMax) continue;
    if (b.area < CELL_FREE * w * h || solidShare(c, mask, width, id) < CELL_SOLID) continue;
    seeds.push({ id, long });
  }
  seeds.sort((a, b) => c.boxes[b.id].area - c.boxes[a.id].area);

  // 씨앗마다 방을 맞춰 보고, 잘 맞는 방부터 서로 겹치지 않게 고른다
  const found: (TatamiRoom & { score: number })[] = [];
  const seen = new Set<string>();
  for (const seed of seeds) {
    const b = c.boxes[seed.id];
    const base = roomRect(closed, width, bounds, b, ROOM_MAX_CM / cmPx);
    if (!base) continue;
    // 벽 없이 미닫이 선만으로 나뉜 옆방까지 들어왔을 수 있다: 방을 가로지르는 선에서 잘라 본 네모도 맞춰 본다
    const color = seedColor(rgba, c.label, width, seed.id, b);
    for (const room of [base, ...shrunkRooms(raw, width, base, b)]) {
      const key = `${room.x},${room.y},${room.w},${room.h}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (colorShare(rgba, raw, width, room, color) < ROOM_COLOR_SHARE) continue;
      const fit = fitLayout(raw, mask, width, room, seed.long + LINE_R);
      if (!fit) continue;
      const mats = sameColor(rgba, raw, width, fit.mats, room);
      if (mats.length < MIN_MATS) continue;
      // 점선(천장 높이·수납 표시 등)으로 나뉜 칸은 다다미가 아니다. 다다미 경계는 이어진 선이다
      const dashes = dashedSeams(raw, width, room, mats, cmPx);
      if (dashes > DASH_MAX) continue;
      found.push({ room, mats, score: fit.score });
    }
  }
  // 잘 맞는 방부터 고르되, 그 방을 품는 더 넓은 방이 거의 같은 점수면 넓은 방을 고른다 (방 안 다다미 선에서 자른 작은 방 대신)
  found.sort((a, b) => b.score - a.score);
  const rooms: TatamiRoom[] = [];
  const clash = (r: Rect) => rooms.some((o) => overlap(o.room, r) > OVERLAP_MAX * Math.min(area(o.room), area(r)));
  for (const r of found) {
    if (clash(r.room)) continue;
    const wider = found
      .filter((o) => o.score >= r.score - SHRINK_SLACK && overlap(o.room, r.room) >= area(r.room) * 0.95 && !clash(o.room))
      .sort((a, b) => area(b.room) - area(a.room))[0];
    const pick = wider ?? r;
    rooms.push({ room: pick.room, mats: pick.mats });
  }
  return rooms;
}

/** 다다미 사이 경계선 1m 마다 짧은 끊김(점선의 틈)이 이만큼 넘으면 점선이다 */
const DASH_MAX = 2.2;
/** 이 길이(cm)까지의 끊김을 점선의 틈으로 센다 (이름표에 가린 곳은 더 길다) */
const DASH_GAP_CM = 6;

/** 방 안쪽 다다미 경계선(방 가장자리 제외)에서 1m 마다 짧은 끊김 수 */
function dashedSeams(dark: Uint8Array, width: number, room: Rect, mats: Rect[], cmPx: number) {
  const height = dark.length / width;
  const maxGap = Math.max(1, Math.round(DASH_GAP_CM / cmPx));
  const near = (a: number, b: number) => Math.abs(a - b) <= LINE_R;
  let gaps = 0;
  let length = 0;
  const on = (x: number, y: number, vertical: boolean) => {
    for (let o = -1; o <= 1; o++) {
      const px = vertical ? x + o : x;
      const py = vertical ? y : y + o;
      if (px >= 0 && py >= 0 && px < width && py < height && dark[py * width + px]) return true;
    }
    return false;
  };
  const seam = (at: number, from: number, to: number, vertical: boolean) => {
    const a = Math.round(from + (to - from) * 0.1);
    const b = Math.round(to - (to - from) * 0.1);
    const hit = (line: number, k: number) => (vertical ? on(line, k, true) : on(k, line, false));
    // 경계 자리는 선과 몇 픽셀 어긋날 수 있다: 가장 많이 겹치는 선으로 맞춘다
    let best = at;
    let most = -1;
    for (let o = -LINE_R; o <= LINE_R; o++) {
      let n = 0;
      for (let k = a; k <= b; k++) if (hit(at + o, k)) n++;
      if (n > most) (most = n), (best = at + o);
    }
    let run = 0;
    let started = false;
    for (let k = a; k <= b; k++) {
      if (hit(best, k)) {
        if (started && run > 0 && run <= maxGap) gaps++;
        started = true;
        run = 0;
      } else run++;
    }
    length += b - a + 1;
  };
  for (const m of mats) {
    const x1 = m.x + m.w;
    const y1 = m.y + m.h;
    if (!near(m.x, room.x)) seam(m.x, m.y, y1, true);
    if (!near(x1, room.x + room.w)) seam(x1, m.y, y1, true);
    if (!near(m.y, room.y)) seam(m.y, m.x, x1, false);
    if (!near(y1, room.y + room.h)) seam(y1, m.x, x1, false);
  }
  return length ? (gaps / (length * cmPx)) * 100 : 0;
}

const area = (r: Rect) => r.w * r.h;
function overlap(a: Rect, b: Rect) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** 씨앗 칸 바탕색 (칸 칸들의 RGB 가운뎃값) */
function seedColor(rgba: Uint8ClampedArray, label: Int32Array, width: number, id: number, b: CellBox) {
  const ch: number[][] = [[], [], []];
  const step = Math.max(1, Math.floor(Math.min(b.x1 - b.x0, b.y1 - b.y0) / 12));
  for (let y = b.y0; y <= b.y1; y += step) {
    for (let x = b.x0; x <= b.x1; x += step) {
      const i = y * width + x;
      if (label[i] !== id) continue;
      for (let k = 0; k < 3; k++) ch[k].push(rgba[i * 4 + k]);
    }
  }
  return ch.map((v) => (v.length ? median(v) : 255));
}

/** 네모 안 바탕(선·글자 아닌 칸) 중 color 와 같은 색의 몫 */
function colorShare(rgba: Uint8ClampedArray, dark: Uint8Array, width: number, r: Rect, color: number[]) {
  let same = 0;
  let total = 0;
  const step = Math.max(1, Math.floor(Math.min(r.w, r.h) / 40));
  for (let y = r.y; y < r.y + r.h; y += step) {
    for (let x = r.x; x < r.x + r.w; x += step) {
      const i = y * width + x;
      if (dark[i]) continue;
      total++;
      const p = i * 4;
      if (Math.hypot(rgba[p] - color[0], rgba[p + 1] - color[1], rgba[p + 2] - color[2]) <= COLOR_MAX) same++;
    }
  }
  return total ? same / total : 0;
}

/**
 * 방 가장자리에서 바탕색이 방의 다다미와 다른 칸(같은 크기로 붙은 押入·収納 등)을 뺀다.
 * 방 바탕색은 선·글자가 아닌 칸의 가운뎃값이다. 이름표(흰 네모)에 가린 다다미도 남기려고,
 * 칸의 일부(COLOR_SHARE)만 방 바탕색이어도 다다미로 본다.
 */
function sameColor(rgba: Uint8ClampedArray, dark: Uint8Array, width: number, mats: Rect[], room: Rect) {
  const samples = mats.map((m) => {
    const out: number[] = [];
    const step = Math.max(1, Math.floor(Math.min(m.w, m.h) / 16));
    for (let y = m.y + step; y < m.y + m.h - step; y += step) {
      for (let x = m.x + step; x < m.x + m.w - step; x += step) {
        const i = y * width + x;
        if (!dark[i]) out.push(i * 4);
      }
    }
    return out;
  });
  const all = samples.flat();
  if (!all.length) return mats;
  const ref = [0, 1, 2].map((k) => median(all.map((p) => rgba[p + k])));
  const near = (p: number) => Math.hypot(rgba[p] - ref[0], rgba[p + 1] - ref[1], rgba[p + 2] - ref[2]) <= COLOR_MAX;
  // 벽장은 방 가장자리에 붙는다. 가운데 다다미는 이름표에 가려도 남긴다
  const atEdge = (m: Rect) => m.x <= room.x || m.y <= room.y || m.x + m.w >= room.x + room.w || m.y + m.h >= room.y + room.h;
  return mats.filter((m, i) => !atEdge(m) || !samples[i].length || samples[i].filter(near).length >= samples[i].length * COLOR_SHARE);
}

/**
 * 방 네모의 한 변을 씨앗과 벽 사이에서 방을 끝까지 가로지르는 선 자리로 옮긴 네모들.
 * 한 번에 한 변만 옮기고, 변마다 씨앗에 가까운 선 몇 개만 본다.
 */
function shrunkRooms(dark: Uint8Array, width: number, room: Rect, seed: CellBox): Rect[] {
  const out: Rect[] = [];
  const x1 = room.x + room.w;
  const y1 = room.y + room.h;
  const spans = (from: number, to: number, horizontal: boolean) => {
    const lines: number[] = [];
    const step = from <= to ? 1 : -1;
    let run: number[] = [];
    for (let p = from; p !== to; p += step) {
      let hit = 0;
      const len = horizontal ? room.w : room.h;
      // 선 굵기 안(±LINE_R)에 어두운 칸이 있으면 친다. 벽 칸도 센다 (방 경계선 일부가 벽·창으로 잡혔을 수 있다)
      for (let t = 0; t < len; t++) {
        for (let o = -LINE_R; o <= LINE_R; o++) {
          if (dark[horizontal ? (p + o) * width + room.x + t : (room.y + t) * width + p + o]) {
            hit++;
            break;
          }
        }
      }
      if (hit >= len * SPAN_SHARE) run.push(p);
      else if (run.length) {
        lines.push(run[Math.floor(run.length / 2)]);
        run = [];
        if (lines.length >= SHRINK_LINES) break;
      }
    }
    return lines;
  };
  for (const y of spans(seed.y1 + 1, y1 - 1, true)) out.push({ ...room, h: y - room.y });
  for (const y of spans(seed.y0 - 1, room.y, true)) out.push({ ...room, y, h: y1 - y });
  for (const x of spans(seed.x1 + 1, x1 - 1, false)) out.push({ ...room, w: x - room.x });
  for (const x of spans(seed.x0 - 1, room.x, false)) out.push({ ...room, x, w: x1 - x });
  return out;
}

/** 벽·창문 칸 전체를 감싸는 네모 */
function wallBounds(mask: Uint8Array, width: number, height: number): CellBox | null {
  const b: CellBox = { x0: width, y0: height, x1: -1, y1: -1, area: 0 };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = mask[y * width + x];
      if (v !== WALL && v !== WINDOW) continue;
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y;
      if (y > b.y1) b.y1 = y;
    }
  }
  return b.x1 < 0 ? null : b;
}

/**
 * 씨앗 칸에서 사방 벽까지 잰 방 네모. 문 틈 등으로 새는 줄기가 있어도 가운뎃값을 쓴다.
 * 벽을 못 찾은 쪽(창을 가는 선으로만 그린 발코니 쪽 등)은 집 전체 벽 경계에서 멈춘다.
 */
function roomRect(closed: Uint8Array, width: number, bounds: CellBox, b: CellBox, maxLen: number): Rect | null {
  const blocked = (x: number, y: number) =>
    x < bounds.x0 || y < bounds.y0 || x > bounds.x1 || y > bounds.y1 || closed[y * width + x] === WALL || closed[y * width + x] === WINDOW;
  const reach = (x: number, y: number, dx: number, dy: number) => {
    let k = 0;
    while (k <= maxLen && !blocked(x + dx * (k + 1), y + dy * (k + 1))) k++;
    return k > maxLen ? null : k;
  };
  const side = (from: number, to: number, fixed: number, dx: number, dy: number) => {
    const d: number[] = [];
    const step = Math.max(1, Math.floor((to - from) / 24));
    for (let t = from; t <= to; t += step) {
      const r = dx ? reach(fixed, t, dx, dy) : reach(t, fixed, dx, dy);
      if (r !== null) d.push(r);
    }
    return d.length >= 3 ? median(d) : null;
  };
  let x0 = b.x0;
  let x1 = b.x1;
  let y0 = b.y0;
  let y1 = b.y1;
  // 두 번 잰다: 처음은 씨앗 폭으로, 다음은 얻은 방 폭(가장자리 10% 빼고)으로
  for (let pass = 0; pass < 2; pass++) {
    const my = Math.round((y1 - y0) * (pass ? 0.1 : 0));
    const mx = Math.round((x1 - x0) * (pass ? 0.1 : 0));
    const l = side(y0 + my, y1 - my, b.x0, -1, 0);
    const r = side(y0 + my, y1 - my, b.x1, 1, 0);
    const t = side(x0 + mx, x1 - mx, b.y0, 0, -1);
    const d = side(x0 + mx, x1 - mx, b.y1, 0, 1);
    if (l === null || r === null || t === null || d === null) return null;
    x0 = b.x0 - l;
    x1 = b.x1 + r;
    y0 = b.y0 - t;
    y1 = b.y1 + d;
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * 방을 반 장(matLong/2) 칸으로 나눠 다다미 깔기를 맞춘다. 맞는 깔기가 없으면 null.
 * 칸 수가 홀수면 반 장 하나를 넣는다 (4.5장 방).
 */
function fitLayout(dark: Uint8Array, mask: Uint8Array, width: number, room: Rect, matLong: number): { mats: Rect[]; score: number } | null {
  const unit = matLong / 2;
  const cols = Math.round(room.w / unit);
  const rows = Math.round(room.h / unit);
  if (cols < 2 || rows < 2 || cols * rows < MIN_UNITS || cols * rows > MAX_UNITS) return null;
  const uw = room.w / cols;
  const uh = room.h / rows;
  if (Math.abs(uw - unit) > unit * UNIT_TOLERANCE || Math.abs(uh - unit) > unit * UNIT_TOLERANCE) return null;

  // 칸 경계선을 실제 선 쪽으로 조금 옮긴다 (도면이 고르게 그려지지 않았을 수 있다)
  const xs = snapLines(dark, mask, width, room, cols, uw, true);
  const ys = snapLines(dark, mask, width, room, rows, uh, false);
  const tol = Math.max(2, Math.round(Math.min(uw, uh) * EDGE_TOLERANCE));
  // v[r][c]: c 번째 세로 경계(1..cols-1) 의 r 번째 칸 마디에 선이 있는 비율. h[r][c] 도 같다
  const v: number[][] = [];
  const h: number[][] = [];
  for (let r = 0; r < rows; r++) {
    v.push([]);
    for (let c = 0; c <= cols; c++) v[r].push(c === 0 || c === cols ? 1 : lineness(dark, width, xs[c], ys[r], ys[r + 1], tol, true));
  }
  for (let r = 0; r <= rows; r++) {
    h.push([]);
    for (let c = 0; c < cols; c++) h[r].push(r === 0 || r === rows ? 1 : lineness(dark, width, ys[r], xs[c], xs[c + 1], tol, false));
  }

  const tiling = bestTiling(cols, rows, v, h);
  if (!tiling) return null;
  // 맞춤 확인: 다다미 경계(방 둘레 빼고)에는 선이 있고, 다다미 가운데에는 없어야 한다
  const edge: number[] = [];
  const inner: number[] = [];
  const owner = (r: number, c: number) => tiling.cover[r * cols + c];
  for (let r = 0; r < rows; r++) for (let c = 1; c < cols; c++) (owner(r, c - 1) === owner(r, c) ? inner : edge).push(v[r][c]);
  for (let r = 1; r < rows; r++) for (let c = 0; c < cols; c++) (owner(r - 1, c) === owner(r, c) ? inner : edge).push(h[r][c]);
  // 반 장 칸 안을 가로(또는 세로)로 끝까지 지나는 줄이 빽빽하면 다다미가 아니다 (나뭇결 줄무늬 마루)
  let striped = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (stripes(dark, width, xs[c] + tol + 1, ys[r] + tol + 1, xs[c + 1] - tol - 1, ys[r + 1] - tol - 1)) striped++;
    }
  }
  if (striped > rows * cols * STRIPE_SHARE) return null;
  const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const seen = edge.filter((x) => x >= EDGE_SEEN).length;
  if (mean(edge) < EDGE_MEAN || seen < edge.length * EDGE_SEEN_SHARE || mean(inner) > INNER_MEAN || mean(edge) - mean(inner) < EDGE_GAP) return null;
  return {
    mats: tiling.mats.map(([c0, r0, c1, r1]) => ({ x: xs[c0], y: ys[r0], w: xs[c1] - xs[c0], h: ys[r1] - ys[r0] })),
    score: mean(edge) - mean(inner),
  };
}

/** 고른 간격의 경계선 위치를 근처(칸의 ±20%)에서 어두운 칸이 가장 많이 지나는 곳으로 옮긴다 */
function snapLines(dark: Uint8Array, mask: Uint8Array, width: number, room: Rect, count: number, unit: number, vertical: boolean) {
  const start = vertical ? room.x : room.y;
  const out = [start];
  const reach = Math.round(unit * SNAP_SHARE);
  const along0 = vertical ? room.y : room.x;
  const alongLen = vertical ? room.h : room.w;
  for (let k = 1; k < count; k++) {
    const want = Math.round(start + unit * k);
    let best = want;
    let bestHits = -1;
    for (let p = want - reach; p <= want + reach; p++) {
      let hits = 0;
      for (let t = along0; t < along0 + alongLen; t++) {
        const i = vertical ? t * width + p : p * width + t;
        if (dark[i] && mask[i] !== WALL) hits++;
      }
      // 같으면 원래 자리에 가까운 쪽
      if (hits > bestHits || (hits === bestHits && Math.abs(p - want) < Math.abs(best - want))) {
        best = p;
        bestHits = hits;
      }
    }
    out.push(bestHits >= alongLen * SNAP_MIN ? best : want);
  }
  out.push(start + (vertical ? room.w : room.h));
  return out;
}

/** 네모 안에서 끝까지 거의 이어진 가로줄(또는 세로줄)이 차지하는 줄 수 몫이 STRIPE_ROWS 를 넘는지 */
function stripes(dark: Uint8Array, width: number, x0: number, y0: number, x1: number, y1: number) {
  if (x1 <= x0 || y1 <= y0) return false;
  let rowsFull = 0;
  for (let y = y0; y < y1; y++) {
    let hit = 0;
    for (let x = x0; x < x1; x++) hit += dark[y * width + x];
    if (hit >= (x1 - x0) * STRIPE_LINE) rowsFull++;
  }
  let colsFull = 0;
  for (let x = x0; x < x1; x++) {
    let hit = 0;
    for (let y = y0; y < y1; y++) hit += dark[y * width + x];
    if (hit >= (y1 - y0) * STRIPE_LINE) colsFull++;
  }
  return rowsFull > (y1 - y0) * STRIPE_ROWS || colsFull > (x1 - x0) * STRIPE_ROWS;
}

/** at 위치의 선(세로면 x=at)을 from~to 구간에서 따라가며, 둘레 tol 안에 어두운 칸이 있는 비율 (끝 15%는 뺀다) */
function lineness(dark: Uint8Array, width: number, at: number, from: number, to: number, tol: number, vertical: boolean) {
  const len = to - from;
  const a = Math.round(from + len * 0.15);
  const b = Math.round(to - len * 0.15);
  let hit = 0;
  let total = 0;
  for (let t = a; t <= b; t++) {
    total++;
    for (let o = -tol; o <= tol; o++) {
      const i = vertical ? t * width + at + o : (at + o) * width + t;
      if (dark[i]) {
        hit++;
        break;
      }
    }
  }
  return total ? hit / total : 0;
}

type Tiling = { cover: Int32Array; mats: [number, number, number, number][] };

/**
 * cols×rows 칸을 다다미(1×2 칸)로 덮되, 다다미 가운데 경계의 선 비율 합이 가장 작은 깔기.
 * 칸 수가 홀수면 반 장(1×1) 하나를 쓴다. 한 줄씩 채워 가는 동적 계획법 (줄 너비 ≤ 8).
 */
function bestTiling(cols: number, rows: number, v: number[][], h: number[][]): Tiling | null {
  // 줄 너비가 작은 쪽으로 돌려서 푼다
  if (cols > MAX_PROFILE) {
    if (rows > MAX_PROFILE) return null;
    const vt = Array.from({ length: cols }, (_, c) => Array.from({ length: rows + 1 }, (_, r) => h[r][c]));
    const ht = Array.from({ length: cols + 1 }, (_, c) => Array.from({ length: rows }, (_, r) => v[r][c]));
    const t = bestTiling(rows, cols, vt, ht);
    if (!t) return null;
    const cover = new Int32Array(cols * rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cover[r * cols + c] = t.cover[c * rows + r];
    return { cover, mats: t.mats.map(([c0, r0, c1, r1]) => [r0, c0, r1, c1]) };
  }
  const n = cols * rows;
  const halves = n % 2;
  const memo = new Map<number, number>();
  const choice = new Map<number, number>();
  // 상태: i 번째 칸, 앞으로 cols 칸 중 덮인 칸 bit, 반 장 썼는지
  const key = (i: number, prof: number, half: number) => (i * (1 << cols) + prof) * 2 + half;
  const solve = (i: number, prof: number, half: number): number => {
    if (i === n) return half === halves ? 0 : Infinity;
    const k = key(i, prof, half);
    const got = memo.get(k);
    if (got !== undefined) return got;
    let best = Infinity;
    let pick = -1;
    const r = Math.floor(i / cols);
    const c = i % cols;
    if (prof & 1) {
      best = solve(i + 1, prof >> 1, half);
      pick = 0;
    } else {
      // 가로 한 장: (r,c)-(r,c+1), 가운데 경계는 세로 경계 v[r][c+1]
      if (c + 1 < cols && !(prof & 2)) {
        const cost = v[r][c + 1] + solve(i + 2, prof >> 2, half);
        if (cost < best) (best = cost), (pick = 1);
      }
      // 세로 한 장: (r,c)-(r+1,c), 가운데 경계는 가로 경계 h[r+1][c]
      if (r + 1 < rows) {
        const cost = h[r + 1][c] + solve(i + 1, (prof >> 1) | (1 << (cols - 1)), half);
        if (cost < best) (best = cost), (pick = 2);
      }
      if (half < halves) {
        const cost = HALF_COST + solve(i + 1, prof >> 1, half + 1);
        if (cost < best) (best = cost), (pick = 3);
      }
    }
    memo.set(k, best);
    choice.set(k, pick);
    return best;
  };
  if (!Number.isFinite(solve(0, 0, 0))) return null;
  const cover = new Int32Array(n).fill(-1);
  const mats: [number, number, number, number][] = [];
  let i = 0;
  let prof = 0;
  let half = 0;
  while (i < n) {
    const pick = choice.get(key(i, prof, half))!;
    const r = Math.floor(i / cols);
    const c = i % cols;
    if (pick === 0) {
      i++;
      prof >>= 1;
      continue;
    }
    const id = mats.length;
    if (pick === 1) {
      cover[i] = cover[i + 1] = id;
      mats.push([c, r, c + 2, r + 1]);
      i += 2;
      prof >>= 2;
    } else if (pick === 2) {
      cover[i] = cover[i + cols] = id;
      mats.push([c, r, c + 1, r + 2]);
      i++;
      prof = (prof >> 1) | (1 << (cols - 1));
    } else {
      cover[i] = id;
      mats.push([c, r, c + 1, r + 1]);
      i++;
      prof >>= 1;
      half++;
    }
  }
  return { cover, mats };
}

function median(v: number[]) {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

// ---------------------------------------------------------------------------
// 욕조
// ---------------------------------------------------------------------------

/** 욕조 안쪽(물 담는 곳) 크기 cm: 부엌 개수대(60cm 아래)·변기보다 크고 방보다 작다 */
const BASIN_LONG_CM = [65, 175] as const;
const BASIN_SHORT_CM = [38, 90] as const;
const BASIN_RATIO = [1.2, 3] as const;
/** 네 모서리를 이만한 정사각형(짧은 변 비율)으로 보고, 그 안을 칸이 이 비율 넘게 채우면 각진 모서리다 */
const CORNER_SHARE = 0.1;
const CORNER_FILL_MAX = 0.75;
/** 덜 둥근 욕조: 모서리 평균이 이 아래, 각진(꽉 찬) 모서리가 없고, 네 변 모두 바깥 테두리가 있으면 욕조다 */
const CORNER_MEAN_MAX = 0.75;
const CORNER_SQUARE = 0.9;
/** 긴 두 변은 가운데 60% 구간에서 이 비율 넘게 바깥 네모에 닿아야 곧은 변이다 (변기·세면기 같은 타원은 탈락) */
const SIDE_TOUCH_MIN = 0.7;
const SIDE_TOUCH_SKEW = 0.5;
const CORNER_INSET = 0.93;
const CORNER_INSET_MEAN = 0.85;
/** 테두리 선이 욕조 끝을 지나 이만큼 넘게 곧게 이어지면 부엌 조리대(개수대)다 */
const COUNTER_RUN_CM = 25;
/** 벽에서 이만큼(cm) 안의 선은 벽 가장자리나 유닛 욕실 테두리로 보고 조리대 선으로 치지 않는다 (조리대 앞 선은 벽에서 50cm 넘게 떨어져 있다) */
const WALL_NEAR_CM = 15;
/** 욕조 안쪽 선에서 바깥 테두리(또는 벽)까지 거리 상한 */
const RIM_MAX_CM = 20;
/** 이만큼 넘는 변이 테두리에 닿아야 욕조다 */
const RIM_SIDES = 3;

/** 도면에 그려진 욕조의 바깥 네모 (도면 픽셀) */
export function findBathtubs(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number,
  cmPx: number,
  dark?: Uint8Array,
  roundOnly = false,
): Rect[] {
  const d = dark ?? darkLines(rgba, mask, width, height);
  const c = labelCells(d, width, height);
  const px = (cm: number) => cm / cmPx;
  const tubs: Rect[] = [];
  for (let id = 1; id < c.boxes.length; id++) {
    const b = c.boxes[id];
    const w = b.x1 - b.x0 + 1;
    const h = b.y1 - b.y0 + 1;
    const long = Math.max(w, h);
    const short = Math.min(w, h);
    if (long < px(BASIN_LONG_CM[0]) || long > px(BASIN_LONG_CM[1]) || short < px(BASIN_SHORT_CM[0]) || short > px(BASIN_SHORT_CM[1])) continue;
    const ratio = long / short;
    if (ratio < BASIN_RATIO[0] || ratio > BASIN_RATIO[1]) continue;
    const shape = shapeMask(c.label, width, height, id, b);
    if (b.area < shape.area * 0.6) continue;
    const corners = cornerFill(shape.inside, w, h, Math.max(3, Math.round(short * CORNER_SHARE)));
    const touch = sideTouch(shape.inside, w, h, w >= h);
    const rim = rimSides(d, mask, width, height, b, Math.round(px(RIM_MAX_CM)));
    if (rim.sides < RIM_SIDES) continue;
    const rounded = corners.every((v) => v <= CORNER_FILL_MAX);
    // 살짝 기울어진 흐린 욕조: 둥글고 네 변 모두 테두리가 있으면 한 변만 곧아도 된다
    const straight = touch.every((v) => v >= SIDE_TOUCH_MIN) || (rounded && rim.sides === 4 && Math.max(...touch) >= SIDE_TOUCH_MIN && Math.min(...touch) >= SIDE_TOUCH_SKEW);
    if (!straight) continue;
    const framed = rim.sides === 4 && corners.every((v) => v <= CORNER_SQUARE) && corners.reduce((a, v) => a + v, 0) / 4 <= CORNER_MEAN_MAX;
    // 틈 없이 벽에 박힌 욕조(테두리를 벽으로 잡은 도면): 네 변 모두 벽이면 모서리가 덜 둥글어도 된다
    const inset = rim.walls === 4 && corners.every((v) => v <= CORNER_INSET) && corners.reduce((a, v) => a + v, 0) / 4 <= CORNER_INSET_MEAN;
    if (!rounded && (roundOnly || (!framed && !inset))) continue;
    // 한쪽이 트인 채 앞 선이 옆으로 계속 가면 조리대의 개수대다 (네 변이 다 막힌 욕조는 유닛 욕실 테두리와 겹쳐도 된다)
    if (rim.sides < 4 && counterLine(d, mask, width, height, b, rim, Math.round(px(COUNTER_RUN_CM)), Math.round(px(WALL_NEAR_CM)))) continue;
    const box = offWalls(mask, width, height, b, { x: b.x0 - rim.l, y: b.y0 - rim.t, w: w + rim.l + rim.r, h: h + rim.t + rim.b });
    if (tubs.some((t) => overlap(t, box) > 0.3 * Math.min(area(t), area(box)))) continue;
    tubs.push(box);
  }
  return tubs;
}

/**
 * 테두리를 벽으로 잡았으면 벽 안(과 그 너머)까지 들어간다: 욕조 안쪽 칸에서 바깥으로 나가다가
 * 벽·창문이 욕조 안쪽 변 길이의 WALL_EDGE 넘게 걸친 첫 줄 앞에서 자른다.
 */
const WALL_EDGE = 0.3;
function offWalls(mask: Uint8Array, width: number, height: number, b: CellBox, r: Rect): Rect {
  const x0 = Math.max(0, r.x);
  const y0 = Math.max(0, r.y);
  const x1 = Math.min(width - 1, r.x + r.w - 1);
  const y1 = Math.min(height - 1, r.y + r.h - 1);
  const col = (x: number) => {
    let n = 0;
    for (let y = b.y0; y <= b.y1; y++) if (mask[y * width + x]) n++;
    return n > (b.y1 - b.y0 + 1) * WALL_EDGE;
  };
  const row = (y: number) => {
    let n = 0;
    for (let x = b.x0; x <= b.x1; x++) if (mask[y * width + x]) n++;
    return n > (b.x1 - b.x0 + 1) * WALL_EDGE;
  };
  let left = b.x0;
  while (left > x0 && !col(left - 1)) left--;
  let right = b.x1;
  while (right < x1 && !col(right + 1)) right++;
  let top = b.y0;
  while (top > y0 && !row(top - 1)) top--;
  let bottom = b.y1;
  while (bottom < y1 && !row(bottom + 1)) bottom++;
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

/**
 * 테두리 선(벽이 아닌 선)이 테두리 네모의 끝을 지나 maxRun 넘게 곧게 이어지는지.
 * 욕조 테두리는 모서리에서 꺾이거나 벽에서 끝나지만, 개수대 앞 선은 조리대 선이라 옆으로 계속 간다.
 */
function counterLine(
  dark: Uint8Array,
  mask: Uint8Array,
  width: number,
  height: number,
  b: CellBox,
  rim: { l: number; r: number; t: number; b: number; lines: (number | null)[] },
  maxRun: number,
  near: number,
) {
  const x0 = b.x0 - rim.l - 1;
  const x1 = b.x1 + rim.r + 1;
  const y0 = b.y0 - rim.t - 1;
  const y1 = b.y1 + rim.b + 1;
  // (x, y)에서 (dx, dy) 쪽으로 선이 이어지는 길이. 선과 수직으로 ±1 픽셀은 봐 주고, 2픽셀 끊김도 넘어간다
  const run = (x: number, y: number, dx: number, dy: number) => {
    let n = 0;
    let gap = 0;
    for (let k = 0; k <= maxRun + 3; k++) {
      const xx = x + dx * k;
      const yy = y + dy * k;
      let on = false;
      for (let o = -near; o <= near; o++) {
        const px = xx + (dx ? 0 : o);
        const py = yy + (dy ? 0 : o);
        if (px < 0 || py < 0 || px >= width || py >= height) return n;
        const i = py * width + px;
        if (mask[i]) return n; // 벽에 닿거나 벽 가장자리를 따라가는 선
        if (dark[i] && Math.abs(o) <= 1) on = true;
      }
      if (on) (n = k + 1), (gap = 0);
      else if (++gap > 2) return n;
    }
    return n;
  };
  const [l, r, t, bt] = rim.lines;
  const along = [
    l !== null && [b.x0 - l, 0, 1] as const,
    r !== null && [b.x1 + r, 0, 1] as const,
    t !== null && [b.y0 - t, 1, 0] as const,
    bt !== null && [b.y1 + bt, 1, 0] as const,
  ];
  for (const a of along) {
    if (!a) continue;
    const [at, dx] = a;
    const longest = dx ? Math.max(run(x0, at, -1, 0), run(x1, at, 1, 0)) : Math.max(run(at, y0, 0, -1), run(at, y1, 0, 1));
    if (longest > maxRun) return true;
  }
  return false;
}

/** 네 모서리 q×q 정사각형을 칸이 채운 비율 */
export function cornerFill(inside: Uint8Array, w: number, h: number, q: number) {
  const fill = (x0: number, y0: number) => {
    let n = 0;
    for (let y = y0; y < y0 + q; y++) for (let x = x0; x < x0 + q; x++) n += inside[y * w + x];
    return n / (q * q);
  };
  return [fill(0, 0), fill(w - q, 0), fill(0, h - q), fill(w - q, h - q)];
}

/** 긴 두 변의 가운데 60% 구간에서 칸이 바깥 네모 가장자리(2px 안)에 닿는 비율 */
function sideTouch(inside: Uint8Array, w: number, h: number, horizontal: boolean) {
  const len = horizontal ? w : h;
  const depth = horizontal ? h : w;
  const from = Math.round(len * 0.2);
  const to = Math.round(len * 0.8);
  const at = (k: number, j: number) => (horizontal ? inside[j * w + k] : inside[k * w + j]);
  const side = (near: boolean) => {
    let hit = 0;
    for (let k = from; k < to; k++) {
      let on = 0;
      for (let j = 0; j < 2; j++) on |= at(k, near ? j : depth - 1 - j);
      hit += on;
    }
    return hit / Math.max(1, to - from);
  };
  return [side(true), side(false)];
}

/** 칸과 그 안에 갇힌 구멍(글자·점무늬)을 합친 모양: 바깥 네모 테두리에서 칸이 아닌 곳을 따라 들어가 닿지 않는 곳 */
export function shapeMask(label: Int32Array, width: number, height: number, id: number, b: CellBox) {
  const x0 = Math.max(0, b.x0 - 1);
  const y0 = Math.max(0, b.y0 - 1);
  const x1 = Math.min(width - 1, b.x1 + 1);
  const y1 = Math.min(height - 1, b.y1 + 1);
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const outside = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (x: number, y: number) => {
    const k = (y - y0) * w + (x - x0);
    if (outside[k] || label[y * width + x] === id) return;
    outside[k] = 1;
    stack.push(k);
  };
  for (let x = x0; x <= x1; x++) push(x, y0), push(x, y1);
  for (let y = y0; y <= y1; y++) push(x0, y), push(x1, y);
  while (stack.length) {
    const k = stack.pop()!;
    const x = (k % w) + x0;
    const y = Math.floor(k / w) + y0;
    if (x > x0) push(x - 1, y);
    if (x < x1) push(x + 1, y);
    if (y > y0) push(x, y - 1);
    if (y < y1) push(x, y + 1);
  }
  const bw = b.x1 - b.x0 + 1;
  const bh = b.y1 - b.y0 + 1;
  const inside = new Uint8Array(bw * bh);
  let n = 0;
  for (let y = b.y0; y <= b.y1; y++)
    for (let x = b.x0; x <= b.x1; x++)
      if (!outside[(y - y0) * w + (x - x0)]) (inside[(y - b.y0) * bw + (x - b.x0)] = 1), n++;
  return { inside, area: n };
}

/**
 * 욕조 안쪽 칸의 네 변에서 바깥으로 나가며 안쪽 선을 지나 바깥 테두리 선(또는 벽)에 maxGap 안에 닿는지 본다.
 * 닿은 변 수와 변마다 바깥 테두리 바깥쪽 끝까지의 거리(닿지 않은 변은 닿은 변의 가운뎃값)를 돌려준다.
 */
function rimSides(dark: Uint8Array, mask: Uint8Array, width: number, height: number, b: CellBox, maxGap: number) {
  type Reach = { out: number; line: number | null; wall: boolean };
  const reach = (x: number, y: number, dx: number, dy: number): Reach | null => {
    let k = 0;
    const idx = () => {
      const xx = x + dx * k;
      const yy = y + dy * k;
      return xx < 0 || yy < 0 || xx >= width || yy >= height ? -1 : yy * width + xx;
    };
    const at = () => {
      const i = idx();
      return i < 0 ? -1 : dark[i];
    };
    const wall = () => {
      const i = idx();
      return i >= 0 && mask[i] !== 0;
    };
    k = 1;
    // 안쪽 선이 틈 없이 벽에 붙어 있으면 그 벽이 테두리다 (테두리 선을 벽으로 잡은 도면)
    const lined = at() === 1 && !wall();
    while (at() === 1 && k <= maxGap) {
      if (lined && wall()) return { out: k - 1, line: null, wall: true };
      k++; // 안쪽 선
    }
    while (at() === 0 && k <= maxGap) k++; // 테두리와의 틈
    if (at() !== 1 || k > maxGap) return null;
    const from = k;
    if (wall()) return { out: from - 1, line: null, wall: true }; // 틈 너머 벽: 벽 앞까지
    while (at() === 1 && k <= maxGap * 2) k++; // 테두리 선
    return { out: k - 1, line: Math.round((from + k - 1) / 2), wall: false };
  };
  let walls = 0;
  const side = (dx: number, dy: number) => {
    const got: Reach[] = [];
    for (const t of [0.3, 0.5, 0.7]) {
      const x = dx ? (dx > 0 ? b.x1 : b.x0) : Math.round(b.x0 + (b.x1 - b.x0) * t);
      const y = dy ? (dy > 0 ? b.y1 : b.y0) : Math.round(b.y0 + (b.y1 - b.y0) * t);
      const r = reach(x, y, dx, dy);
      if (r) got.push(r);
    }
    if (got.length < 2) return null;
    if (got.filter((r) => r.wall).length >= 2) walls++;
    const lines = got.map((r) => r.line).filter((v): v is number => v !== null);
    return { out: median(got.map((r) => r.out)), line: lines.length >= 2 ? median(lines) : null };
  };
  const s = [side(-1, 0), side(1, 0), side(0, -1), side(0, 1)];
  const hit = s.filter((v) => v !== null);
  const fallback = hit.length ? median(hit.map((v) => v.out)) : 0;
  const [l, r, t, bt] = s.map((v) => v?.out ?? fallback);
  return { sides: hit.length, walls, l, r, t, b: bt, lines: s.map((v) => v?.line ?? null) };
}

// ---------------------------------------------------------------------------
// 욕조 테두리로 잘못 잡은 벽 지우기
// ---------------------------------------------------------------------------

/** 욕조 옆에서 이만큼(cm) 안에 붙은 벽 띠를 욕조 변의 벽으로 본다 */
const RIM_WALL_GAP_CM = 8;
/** 이보다 두꺼운(cm) 벽 띠는 진짜 벽이다 (욕조 테두리 선을 벽으로 잡으면 얇다) */
const RIM_WALL_MAX_CM = 12;
/** 벽 띠가 욕조 끝을 지나 이만큼(cm) 넘게 이어지면 진짜 벽이다 */
const RIM_WALL_PAST_CM = 25;
/** 지운 띠 너머로 이만큼(cm) 넘게 비어 있어야 씻는 곳 쪽이다 */
const RIM_WALL_OPEN_CM = 40;
/** 벽 띠로 볼 한 줄의 벽 비율 */
const RIM_WALL_SHARE = 0.8;

/**
 * 테두리 선을 벽으로 잡은 욕조의 앞 벽을 지운다 (mask 를 바꾼다).
 *
 * 욕조는 긴 변 하나로 드나들어야 하므로 긴 두 변이 모두 벽에 막혀 있을 수 없다.
 * 둘 다 막혀 있으면, 얇고 욕조 길이만큼만 뻗었으며 너머가 넓게 빈 쪽(씻는 곳)의 벽 띠가
 * 욕조 테두리 선이다. 그 띠를 욕조 길이 구간에서만 지운다. 지운 벽 칸 수를 돌려준다.
 */
export function clearTubRims(mask: Uint8Array, width: number, height: number, tubs: Rect[], cmPx: number): number {
  if (!(cmPx > 0)) return 0;
  const px = (cm: number) => Math.max(1, Math.round(cm / cmPx));
  let cleared = 0;
  for (const t of tubs) {
    const horizontal = t.w >= t.h;
    // 긴 변 두 쪽: 줄(row 또는 column) 방향으로 바깥을 본다
    const span = horizontal ? [t.x, t.x + t.w - 1] : [t.y, t.y + t.h - 1];
    const edges = horizontal ? [t.y - 1, t.y + t.h] : [t.x - 1, t.x + t.w];
    const limit = horizontal ? height : width;
    const at = (line: number, k: number) => (horizontal ? line * width + k : k * width + line);
    const share = (line: number) => {
      if (line < 0 || line >= limit) return 0;
      let n = 0;
      for (let k = span[0]; k <= span[1]; k++) if (mask[at(line, k)] === WALL) n++;
      return n / (span[1] - span[0] + 1);
    };
    const sides = [-1, 1].map((dir, s) => {
      let line = edges[s];
      const gapEnd = line + dir * px(RIM_WALL_GAP_CM);
      while (line !== gapEnd && line >= 0 && line < limit && share(line) < RIM_WALL_SHARE) line += dir;
      if (share(line) < RIM_WALL_SHARE) return null;
      const from = line;
      while (line >= 0 && line < limit && share(line) >= RIM_WALL_SHARE) line += dir;
      const to = line - dir;
      const thick = Math.abs(to - from) + 1;
      // 띠 너머 빈 거리 (욕조 길이 1/4·1/2·3/4 자리의 가운뎃값)
      const open = median(
        [0.25, 0.5, 0.75].map((f) => {
          const k = Math.round(span[0] + (span[1] - span[0]) * f);
          let d = 0;
          for (let l = line; l >= 0 && l < limit && d < px(RIM_WALL_OPEN_CM) + 1; l += dir, d++) if (mask[at(l, k)]) break;
          return d;
        }),
      );
      // 띠 가운데 줄을 따라 욕조 끝 너머로 이어지는 벽 길이
      const mid = Math.round((from + to) / 2);
      let lo = span[0];
      while (lo > 0 && mask[at(mid, lo - 1)]) lo--;
      let hi = span[1];
      while (hi < (horizontal ? width : height) - 1 && mask[at(mid, hi + 1)]) hi++;
      const past = Math.max(span[0] - lo, hi - span[1]);
      return { from, to, thick, open, past };
    });
    if (!sides[0] || !sides[1]) continue; // 한쪽이 트여 있으면 그대로
    const pick = sides
      .filter((s) => s !== null && s.thick <= px(RIM_WALL_MAX_CM) && s.past <= px(RIM_WALL_PAST_CM) && s.open > px(RIM_WALL_OPEN_CM))
      .sort((a, b) => b!.open - a!.open)[0];
    if (!pick) continue;
    const [a, b] = pick.from < pick.to ? [pick.from, pick.to] : [pick.to, pick.from];
    for (let line = a; line <= b; line++)
      for (let k = span[0]; k <= span[1]; k++) {
        const i = at(line, k);
        if (mask[i] === WALL) (mask[i] = 0), cleared++;
      }
  }
  return cleared;
}
