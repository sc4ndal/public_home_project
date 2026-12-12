import { cutArcDoors, markDoors, type DoorShape } from "./doors";
import { detectLineWalls, networkCoverage } from "./linewalls";
import { detectOutlineWalls, guessCmPx, lineMask } from "./outline";
import type { DetectParams, Point, WallMask, WallStyle } from "./types";

/**
 * 평면도 이미지에서 벽을 찾는다.
 *
 * 분양 평면도의 벽은 대부분 짙은 회색이나 검정으로 칠해져 있다.
 * 1) 어둡고 색이 거의 없는 칸을 벽 후보로 고른 뒤
 * 2) 정해진 두께보다 얇은 선(글자, 치수선, 문 열림 궤적, 가구 테두리)을 열림 연산으로 지우고
 * 3) 남은 작은 덩어리(굵은 글자 등)를 버린다.
 * 4) 축척을 알면, 벽 틈을 가로지르는 얇은 선을 창문으로 표시하고 (markWindows)
 *    열림 궤적(1/4 원)이 그려진 벽 틈은 문으로 돌려준다 (markDoors).
 *
 * 벽을 칠하지 않고 얇은 선 두 줄로 그린 도면은 위 방법으로 찾을 수 없어 두 줄 벽 찾기(outline.ts)를 함께 돌린다.
 * style 이 auto 면 두 줄 벽 찾기가 칠한 벽보다 더 많은 벽을 새로 찾았을 때 둘을 합쳐 쓴다.
 *
 * 해상도가 낮은 광고 도면은 벽을 실제보다 훨씬 얇은 선으로 그려 두 방법 모두 놓친다. 그래서 가는 선 벽 찾기(linewalls.ts)로
 * 도면의 긴 직선 그물을 따로 구해 두고, 칠한 벽·두 줄 벽이 그 그물을 LINES_COVER 만큼도 덮지 못하면 가는 선 벽을 쓴다.
 */
const LINES_COVER = 0.5;

export function detectPlan(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  params: DetectParams,
  cmPx: number | null,
): { mask: Uint8Array; doors: DoorShape[]; style: Exclude<WallStyle, "auto"> } {
  const n = width * height;
  const candidate = new Uint8Array(n);
  const maxChroma = params.maxSaturation * 255;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = rgba[p + 3] / 255;
    // 투명한 부분은 흰 종이로 본다
    const r = rgba[p] * a + 255 * (1 - a);
    const g = rgba[p + 1] * a + 255 * (1 - a);
    const b = rgba[p + 2] * a + 255 * (1 - a);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (lum < params.threshold && chroma <= maxChroma) candidate[i] = 1;
  }

  const k = thicknessToPx(params.minThicknessCm, cmPx);
  const opened = k > 1 ? open(candidate, width, height, k) : candidate;

  const minArea = cmPx ? Math.max(4, Math.round(250 / (cmPx * cmPx))) : 30;
  const walls = removeSmallComponents(opened, width, height, minArea);

  let style: Exclude<WallStyle, "auto"> = "filled";
  let dark = candidate;
  /** 가는 선 벽일 때 벽 선 그물 (문 찾기에 쓴다) */
  let network: Uint8Array | null = null;
  const wanted = params.style ?? "auto";
  if (wanted === "lines") {
    const lines = lineMask(rgba, width, height, params);
    const thin = detectLineWalls(rgba, lines, width, height, cmPx ?? guessCmPx(width, height));
    for (let i = 0; i < n; i++) walls[i] |= thin.walls[i];
    style = "lines";
    dark = thin.marks;
    network = thin.network;
  } else if (wanted !== "filled") {
    const scale = cmPx ?? guessCmPx(width, height);
    const lines = lineMask(rgba, width, height, params);
    const outline = detectOutlineWalls(lines, width, height, scale);
    let filledCount = 0;
    let added = 0;
    for (let i = 0; i < n; i++) {
      filledCount += walls[i];
      if (outline[i] && !walls[i]) added++;
    }
    const thin = wanted === "auto" ? detectLineWalls(rgba, lines, width, height, scale) : null;
    const known = thin ? new Uint8Array(n) : null;
    if (known) for (let i = 0; i < n; i++) known[i] = walls[i] | outline[i];
    if (thin && known && networkCoverage(thin.network, known, width, height, Math.max(2, Math.round(3 / scale))) < LINES_COVER) {
      for (let i = 0; i < n; i++) walls[i] |= thin.walls[i];
      style = "lines";
      dark = thin.marks;
      network = thin.network;
    } else if (wanted === "outline" || added > filledCount) {
      for (let i = 0; i < n; i++) walls[i] |= outline[i];
      style = "outline";
      dark = lines;
    }
  }

  if (!cmPx) return { mask: walls, doors: [], style };
  // 가는 선 벽은 문 자리에도 선이 이어져 있다. 궤적으로 문 자리를 찾아 벽 틈으로 만든다
  const arcDoors = network ? cutArcDoors(walls, network, dark, width, height, cmPx) : [];
  // 가는 선 벽은 얇게 잡히므로 벽 끝 두께를 더 좁게 본다 (가구 상자 옆면을 벽 끝으로 보지 않게)
  const maxThickCm = network ? THIN_WALL_MAX_THICK_CM : WALL_MAX_THICK_CM;
  const gapDoors = markDoors(walls, dark, width, height, cmPx, { maxThickCm, strict: network !== null });
  markWindows(walls, dark, width, height, cmPx, maxThickCm);
  const midOf = (d: DoorShape) => ({ x: (d.hinge.x + d.end.x) / 2, y: (d.hinge.y + d.end.y) / 2 });
  // 창문으로 잡힌 틈은 문이 아니다. 궤적으로 이미 찾은 문 자리도 다시 넣지 않는다
  const isWindow = (p: Point) => walls[Math.round(p.y) * width + Math.round(p.x)] === WINDOW;
  const isArcDoor = (p: Point) =>
    arcDoors.some((d) => {
      const m = midOf(d);
      return Math.hypot(m.x - p.x, m.y - p.y) < Math.hypot(d.end.x - d.hinge.x, d.end.y - d.hinge.y) / 2;
    });
  return {
    mask: walls,
    doors: [...arcDoors, ...gapDoors.filter((d) => !isWindow(midOf(d)) && !isArcDoor(midOf(d)))],
    style,
  };
}

/** 벽 마스크만 (테스트·간단한 용도) */
export function detectWalls(rgba: Uint8ClampedArray, width: number, height: number, params: DetectParams, cmPx: number | null) {
  return detectPlan(rgba, width, height, params, cmPx).mask;
}

/** 마스크 칸 값 */
export const EMPTY = 0;
export const WALL = 1;
export const WINDOW = 2;
export type Cell = typeof EMPTY | typeof WALL | typeof WINDOW;

const WINDOW_MIN_CM = 40;
const WINDOW_MAX_CM = 600;
const WALL_MAX_THICK_CM = 60;
/** 가는 선 벽의 벽 끝 두께 상한 */
const THIN_WALL_MAX_THICK_CM = 40;
/** 창문 띠 안에서 선이 차지하는 비율 상한 */
const WINDOW_MAX_FILL = 0.85;

/**
 * 창문 찾기. 평면도의 창문은 벽과 벽 사이 틈에, 벽 방향으로 그은 얇은 선(유리·창틀)으로 그린다.
 * - 벽 끝과 벽 끝 사이 틈(40cm~6m)을 얇은 선이 틈 길이의 80% 이상 가로지르고
 * - 적어도 한쪽 끝이 같은 방향으로 놓인 벽의 끝면(두께 60cm 이하, 가는 선 벽은 40cm 이하)이면
 * 그 벽 두께만큼의 띠를 창문(WINDOW)으로 칠한다. 수평·수직 창문만 찾는다.
 * 띠가 선으로 거의 꽉 차 있으면 유리 선이 아니라 칠한 면이라 뺀다.
 * 문은 문짝 선이 벽과 수직이라, 방을 가로지르는 선(싱크대 등)은 양 끝이 수직 벽이라 걸러진다.
 */
export function markWindows(walls: Uint8Array, dark: Uint8Array, width: number, height: number, cmPx: number, maxThickCm = WALL_MAX_THICK_CM) {
  const minLen = WINDOW_MIN_CM / cmPx;
  const maxLen = WINDOW_MAX_CM / cmPx;
  const maxThick = maxThickCm / cmPx;
  const marks: { horizontal: boolean; u0: number; u1: number; v0: number; v1: number }[] = [];

  for (const horizontal of [true, false]) {
    const U = horizontal ? width : height; // 틈을 따라가는 방향
    const V = horizontal ? height : width; // 벽 두께 방향
    const idx = horizontal ? (u: number, v: number) => v * width + u : (u: number, v: number) => u * width + v;
    const isWall = (u: number, v: number) => walls[idx(u, v)] === WALL;
    /** u 줄에서 v 를 지나는 벽 칸의 범위 [a, b) */
    const across = (u: number, v: number): [number, number] => {
      let a = v;
      let b = v + 1;
      while (a > 0 && isWall(u, a - 1) && b - a <= maxThick + 1) a--;
      while (b < V && isWall(u, b) && b - a <= maxThick + 1) b++;
      return [a, b];
    };
    for (let v = 0; v < V; v++) {
      let u = 0;
      while (u < U) {
        if (isWall(u, v)) {
          u++;
          continue;
        }
        const u0 = u;
        let lines = 0;
        while (u < U && !isWall(u, v)) {
          lines += dark[idx(u, v)];
          u++;
        }
        const u1 = u;
        const len = u1 - u0;
        if (u0 === 0 || u1 === U || len < minLen || len > maxLen || lines < len * 0.8) continue;
        const [la, lb] = across(u0 - 1, v);
        const [ra, rb] = across(u1, v);
        const leftAligned = lb - la <= maxThick;
        const rightAligned = rb - ra <= maxThick;
        if (!leftAligned && !rightAligned) continue;
        const v0 = leftAligned && rightAligned ? Math.max(la, ra) : leftAligned ? la : ra;
        const v1 = leftAligned && rightAligned ? Math.min(lb, rb) : leftAligned ? lb : rb;
        if (v1 - v0 < 2) continue;
        // 틈 안쪽이 대부분 비어 있어야 한다. 선으로 꽉 찬 틈은 유리 선이 아니라 칠한 면(수납장 등)이다
        let blocked = 0;
        let filled = 0;
        for (let t = v0; t < v1; t++)
          for (let k = u0; k < u1; k++) {
            blocked += isWall(k, t) ? 1 : 0;
            filled += dark[idx(k, t)];
          }
        const area = (v1 - v0) * len;
        if (blocked > area * 0.1 || filled > area * WINDOW_MAX_FILL) continue;
        marks.push({ horizontal, u0, u1, v0, v1 });
      }
    }
  }
  for (const m of marks) {
    for (let t = m.v0; t < m.v1; t++) {
      for (let k = m.u0; k < m.u1; k++) {
        const i = m.horizontal ? t * width + k : k * width + t;
        if (walls[i] === EMPTY) walls[i] = WINDOW;
      }
    }
  }
}

export function thicknessToPx(cm: number, cmPx: number | null) {
  if (!cmPx) return 3;
  return Math.max(1, Math.round(cm / cmPx));
}

/** 정사각형 k×k 로 열림 연산(침식 후 팽창). 가로·세로로 나눠 계산한다. */
export function open(src: Uint8Array, width: number, height: number, k: number) {
  const eroded = erode1D(erode1D(src, width, height, k, true), width, height, k, false);
  return dilate1D(dilate1D(eroded, width, height, k, true), width, height, k, false);
}

function erode1D(src: Uint8Array, width: number, height: number, k: number, horizontal: boolean) {
  const out = new Uint8Array(src.length);
  const before = Math.floor((k - 1) / 2);
  const after = k - 1 - before;
  const lines = horizontal ? height : width;
  const len = horizontal ? width : height;
  const step = horizontal ? 1 : width;
  for (let l = 0; l < lines; l++) {
    const base = horizontal ? l * width : l;
    // run: 현재 칸에서 끝나는 연속된 1의 길이
    // 창 [i-before, i+after] 가 모두 1 이려면 i+after 에서 끝나는 연속 길이가 k 이상이어야 한다
    let run = 0;
    for (let j = 0; j < len + after; j++) {
      if (j < len) run = src[base + j * step] ? run + 1 : 0;
      else run = 0;
      const i = j - after;
      if (i >= 0 && i < len && run >= k && i - before >= 0) out[base + i * step] = 1;
    }
  }
  return out;
}

function dilate1D(src: Uint8Array, width: number, height: number, k: number, horizontal: boolean) {
  const out = new Uint8Array(src.length);
  // 침식의 창과 대칭이 되도록 [i-after, i+before] 안에 1이 하나라도 있으면 1
  const before = Math.floor((k - 1) / 2);
  const after = k - 1 - before;
  const lines = horizontal ? height : width;
  const len = horizontal ? width : height;
  const step = horizontal ? 1 : width;
  for (let l = 0; l < lines; l++) {
    const base = horizontal ? l * width : l;
    let last = -Infinity; // 마지막으로 본 1의 위치
    for (let j = 0; j < len + before; j++) {
      if (j < len && src[base + j * step]) last = j;
      const i = j - before;
      if (i >= 0 && i < len && j - last <= k - 1 && last >= i - after) out[base + i * step] = 1;
    }
  }
  return out;
}

/** 4방향으로 이어진 덩어리 중 minArea 칸보다 작은 것을 지운다 */
export function removeSmallComponents(src: Uint8Array, width: number, _height: number, minArea: number) {
  const out = new Uint8Array(src);
  const seen = new Uint8Array(src.length);
  const stack = new Int32Array(src.length);
  const members = new Int32Array(src.length);
  for (let start = 0; start < src.length; start++) {
    if (!out[start] || seen[start]) continue;
    let top = 0;
    let count = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top > 0) {
      const i = stack[--top];
      members[count++] = i;
      const x = i % width;
      if (x > 0 && out[i - 1] && !seen[i - 1]) (seen[i - 1] = 1), (stack[top++] = i - 1);
      if (x < width - 1 && out[i + 1] && !seen[i + 1]) (seen[i + 1] = 1), (stack[top++] = i + 1);
      if (i >= width && out[i - width] && !seen[i - width]) (seen[i - width] = 1), (stack[top++] = i - width);
      if (i < src.length - width && out[i + width] && !seen[i + width]) (seen[i + width] = 1), (stack[top++] = i + width);
    }
    if (count < minArea) for (let m = 0; m < count; m++) out[members[m]] = 0;
  }
  return out;
}

export type Rect = { x: number; y: number; w: number; h: number };

/** 벽 칸을 겹치지 않는 직사각형 묶음으로 바꾼다. 3D 벽 상자를 만들 때 쓴다. */
export function mergeRects(mask: WallMask, only?: Cell): Rect[] {
  const { width, height } = mask;
  // only 를 주면 그 값의 칸만 묶는다 (벽만, 창문만)
  const data = only === undefined ? mask.data : mask.data.map((v) => (v === only ? 1 : 0));
  const rects: Rect[] = [];
  let active = new Map<number, Rect>();
  for (let y = 0; y < height; y++) {
    const next = new Map<number, Rect>();
    let x = 0;
    const row = y * width;
    while (x < width) {
      if (!data[row + x]) {
        x++;
        continue;
      }
      const x0 = x;
      while (x < width && data[row + x]) x++;
      const key = x0 * 65536 + x;
      const prev = active.get(key);
      if (prev) {
        prev.h++;
        next.set(key, prev);
      } else {
        const rect = { x: x0, y, w: x - x0, h: 1 };
        rects.push(rect);
        next.set(key, rect);
      }
    }
    active = next;
  }
  return rects;
}

/** 둥근 붓: a 에서 b 까지 반지름 r(픽셀)로 칠하거나 지운다 */
export function paintCapsule(mask: WallMask, a: Point, b: Point, r: number, value: Cell) {
  paintSegment(mask, a, b, r, value, false);
}

/** 벽 그리기: a 에서 b 까지 두께 t(픽셀)의 각진 벽. 끝을 반 두께만큼 늘려 모서리가 맞물리게 한다. */
export function paintWall(mask: WallMask, a: Point, b: Point, t: number, value: Cell = WALL) {
  paintSegment(mask, a, b, t / 2, value, true);
}

function paintSegment(mask: WallMask, a: Point, b: Point, r: number, value: Cell, square: boolean) {
  const { width, height, data } = mask;
  const minX = Math.max(0, Math.floor(Math.min(a.x, b.x) - r - 1));
  const maxX = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x) + r + 1));
  const minY = Math.max(0, Math.floor(Math.min(a.y, b.y) - r - 1));
  const maxY = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y) + r + 1));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const ux = len > 0 ? dx / len : 1;
  const uy = len > 0 ? dy / len : 0;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5 - a.x;
      const py = y + 0.5 - a.y;
      const along = px * ux + py * uy;
      const across = Math.abs(-px * uy + py * ux);
      let inside: boolean;
      if (square) {
        inside = along >= -r && along <= len + r && across <= r;
      } else {
        const t = Math.max(0, Math.min(len, along));
        inside = Math.hypot(px - t * ux, py - t * uy) <= r;
      }
      if (inside) data[y * width + x] = value;
    }
  }
}

/** 벽(과 창문) 칸 수. value 를 주면 그 값의 칸만 센다 */
export function countWalls(mask: WallMask, value?: Cell) {
  let c = 0;
  const d = mask.data;
  if (value === undefined) for (let i = 0; i < d.length; i++) c += d[i] ? 1 : 0;
  else for (let i = 0; i < d.length; i++) c += d[i] === value ? 1 : 0;
  return c;
}

/** 저장용: 벽·창문 칸(1비트)과, 창문이 있으면 창문 칸(1비트)을 따로 줄인다 */
export function packMask(data: Uint8Array): { bits: Uint8Array; windows: Uint8Array | null } {
  let hasWindow = false;
  for (let i = 0; i < data.length; i++) if (data[i] === WINDOW) (hasWindow = true), (i = data.length);
  return { bits: packBits(data), windows: hasWindow ? packBits(data.map((v) => (v === WINDOW ? 1 : 0))) : null };
}

export function unpackMask(bits: Uint8Array, windows: Uint8Array | null | undefined, length: number): Uint8Array {
  const out = unpackBits(bits, length);
  if (windows) for (let i = 0; i < length; i++) if ((windows[i >> 3] >> (i & 7)) & 1) out[i] = WINDOW;
  return out;
}

/** 저장용: 1칸 1비트로 줄인다 */
export function packBits(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(data.length / 8));
  for (let i = 0; i < data.length; i++) if (data[i]) out[i >> 3] |= 1 << (i & 7);
  return out;
}

export function unpackBits(packed: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = (packed[i >> 3] >> (i & 7)) & 1;
  return out;
}

/** 벽 칸 누적 합. 임의의 직사각형 안에 벽이 몇 칸인지 바로 구할 수 있다. */
export function integral(mask: WallMask) {
  const { width, height, data } = mask;
  const w1 = width + 1;
  const sat = new Uint32Array(w1 * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += data[y * width + x] ? 1 : 0;
      sat[(y + 1) * w1 + x + 1] = sat[y * w1 + x + 1] + rowSum;
    }
  }
  return {
    /** [x0, x1) × [y0, y1) 안의 벽 칸 수. 범위를 벗어난 부분은 잘라낸다 */
    sum(x0: number, y0: number, x1: number, y1: number) {
      x0 = Math.max(0, Math.min(width, Math.floor(x0)));
      x1 = Math.max(0, Math.min(width, Math.ceil(x1)));
      y0 = Math.max(0, Math.min(height, Math.floor(y0)));
      y1 = Math.max(0, Math.min(height, Math.ceil(y1)));
      if (x1 <= x0 || y1 <= y0) return 0;
      return sat[y1 * w1 + x1] - sat[y0 * w1 + x1] - sat[y1 * w1 + x0] + sat[y0 * w1 + x0];
    },
  };
}

/**
 * 걸어보기 시작 위치: 기준점에서 가까우면서 주변 r 픽셀 안에 벽이 없는 곳.
 * 벽이 하나도 없으면 기준점을 그대로 쓴다.
 */
export function findOpenSpot(mask: WallMask, around: Point, r: number): Point {
  const sat = integral(mask);
  const free = (x: number, y: number) =>
    x - r >= 0 && y - r >= 0 && x + r <= mask.width && y + r <= mask.height && sat.sum(x - r, y - r, x + r, y + r) === 0;
  if (free(around.x, around.y)) return around;
  const step = Math.max(2, Math.round(r / 2));
  const maxRing = Math.ceil(Math.max(mask.width, mask.height) / step);
  for (let ring = 1; ring <= maxRing; ring++) {
    for (let i = -ring; i <= ring; i++) {
      for (const [dx, dy] of [
        [i, -ring],
        [i, ring],
        [-ring, i],
        [ring, i],
      ]) {
        const x = around.x + dx * step;
        const y = around.y + dy * step;
        if (free(x, y)) return { x, y };
      }
    }
  }
  return around;
}

/** 벽 칸들의 경계 상자 중심. 없으면 이미지 중심 */
export function wallsCenter(mask: WallMask): Point {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let y = 0; y < mask.height; y++) {
    for (let x = 0; x < mask.width; x++) {
      if (!mask.data[y * mask.width + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (minX === Infinity) return { x: mask.width / 2, y: mask.height / 2 };
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}
