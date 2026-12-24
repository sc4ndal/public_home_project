import { CATALOG, SIZE_LIMITS, type CatalogItem } from "./catalog";
import type { Fitting, FittingKind } from "./fittings";
import type { Furniture, Point, Rect, WallMask } from "./types";
import { integral, WALL } from "./walls";

export function newId() {
  return crypto.randomUUID();
}

export function createFurniture(item: CatalogItem, at: Point): Furniture {
  const f: Furniture = {
    id: newId(),
    type: item.type,
    name: item.name,
    x: at.x,
    y: at.y,
    rotation: 0,
    w: item.w,
    d: item.d,
    h: item.h,
    color: item.color,
  };
  if (item.elevation) f.elevation = item.elevation;
  if (item.mount) f.mount = item.mount;
  return f;
}

/** 바닥에서 아랫면까지 높이 cm */
export function elevationOf(f: Furniture) {
  return f.elevation ?? 0;
}

/** 등 방향(도면 좌표 단위 벡터). 회전 0 이면 도면 위쪽 */
export function backDir(rotation: number): Point {
  const rad = (rotation * Math.PI) / 180;
  return { x: Math.sin(rad), y: -Math.cos(rad) };
}

/**
 * 가장 가까운 벽에 등을 붙인 자리와 방향. 지금 방향을 먼저 보고, 90도씩 돌린 방향도 본다.
 * 등 뒤 maxCm 안에 벽(창문 제외)이 없거나, 붙이면 벽을 파고드는 경우는 고르지 않는다. 없으면 null.
 */
export function snapToWall(f: Furniture, mask: WallMask, cmPx: number, maxCm = 60, sat = integral(mask)) {
  const { width, height, data } = mask;
  const base = Math.round(f.rotation / 90) * 90;
  const half = f.d / cmPx / 2;
  const maxPx = maxCm / cmPx;
  let best: { x: number; y: number; rotation: number; cost: number } | null = null;
  for (const k of [0, 90, 180, 270]) {
    const rotation = (((base + k) % 360) + 360) % 360;
    const b = backDir(rotation);
    const bx = Math.round(b.x);
    const by = Math.round(b.y);
    let cx = Math.floor(f.x);
    let cy = Math.floor(f.y);
    let face: number | null = null;
    // 가운데 칸에서 등 쪽으로 한 칸씩 가며 벽을 찾는다
    for (let step = 0; step <= half + maxPx + 1; step++) {
      if (cx < 0 || cy < 0 || cx >= width || cy >= height) break;
      const v = data[cy * width + cx];
      if (v === WALL) {
        face = bx > 0 ? cx : bx < 0 ? cx + 1 : by > 0 ? cy : cy + 1;
        break;
      }
      if (v) break; // 창문
      cx += bx;
      cy += by;
    }
    if (face === null) continue;
    const x = bx ? face - bx * half : f.x;
    const y = by ? face - by * half : f.y;
    const move = Math.hypot(x - f.x, y - f.y);
    if (move > maxPx) continue;
    const g = { ...f, x, y, rotation };
    if (overlapsWall(g, mask, cmPx, sat)) continue;
    const cost = move + (k ? 30 / cmPx : 0) + (rotation !== f.rotation ? 1 / cmPx : 0);
    if (!best || cost < best.cost) best = { x, y, rotation, cost };
  }
  return best && { x: Math.round(best.x * 10) / 10, y: Math.round(best.y * 10) / 10, rotation: best.rotation };
}

/** 회전한 가구의 네 꼭짓점 (도면 픽셀 좌표) */
export function corners(f: Furniture, cmPx: number): Point[] {
  const hw = f.w / cmPx / 2;
  const hd = f.d / cmPx / 2;
  const rad = (f.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ].map(([x, y]) => ({ x: f.x + x * cos - y * sin, y: f.y + x * sin + y * cos }));
}

/** 점이 가구 위에 있는지 */
export function hitTest(f: Furniture, p: Point, cmPx: number, padPx = 0) {
  const rad = (-f.rotation * Math.PI) / 180;
  const dx = p.x - f.x;
  const dy = p.y - f.y;
  const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
  return Math.abs(lx) <= f.w / cmPx / 2 + padPx && Math.abs(ly) <= f.d / cmPx / 2 + padPx;
}

/** 위에 놓인 것부터 찾는다 (나중에 추가한 가구가 위) */
export function pick(list: Furniture[], p: Point, cmPx: number, padPx = 0): Furniture | null {
  for (let i = list.length - 1; i >= 0; i--) if (hitTest(list[i], p, cmPx, padPx)) return list[i];
  return null;
}

/** 바닥에 까는 가구는 겹쳐도 문제가 없다 */
export function isFlat(f: Furniture) {
  return f.h <= 3;
}

/**
 * 가구가 벽을 파고드는지. 가장자리 1.5cm 는 허용한다 (벽에 바짝 붙인 경우).
 * 회전한 가구는 안쪽 칸을 하나씩 확인한다.
 */
export function overlapsWall(f: Furniture, mask: WallMask, cmPx: number, sat = integral(mask)) {
  if (isFlat(f)) return false;
  const inset = 1.5 / cmPx;
  const hw = f.w / cmPx / 2 - inset;
  const hd = f.d / cmPx / 2 - inset;
  if (hw <= 0 || hd <= 0) return false;
  const rot = ((f.rotation % 360) + 360) % 360;
  if (rot % 90 === 0) {
    const [ex, ey] = rot % 180 === 0 ? [hw, hd] : [hd, hw];
    return sat.sum(f.x - ex, f.y - ey, f.x + ex, f.y + ey) > 0;
  }
  const rad = (f.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const ex = Math.abs(hw * cos) + Math.abs(hd * sin);
  const ey = Math.abs(hw * sin) + Math.abs(hd * cos);
  if (sat.sum(f.x - ex, f.y - ey, f.x + ex, f.y + ey) === 0) return false;
  const x0 = Math.max(0, Math.floor(f.x - ex));
  const x1 = Math.min(mask.width - 1, Math.ceil(f.x + ex));
  const y0 = Math.max(0, Math.floor(f.y - ey));
  const y1 = Math.min(mask.height - 1, Math.ceil(f.y + ey));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!mask.data[y * mask.width + x]) continue;
      const dx = x + 0.5 - f.x;
      const dy = y + 0.5 - f.y;
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      if (Math.abs(lx) <= hw && Math.abs(ly) <= hd) return true;
    }
  }
  return false;
}

/** 두 가구(회전 직사각형)가 겹치는지. 분리축 정리를 쓴다. 맞닿는 것은 겹침이 아니다. */
export function overlapsEachOther(a: Furniture, b: Furniture, cmPx: number) {
  if (isFlat(a) || isFlat(b)) return false;
  // 높이가 겹치지 않으면 (싱크대 위 상부장, 세면대 위 거울) 괜찮다
  if (elevationOf(a) >= elevationOf(b) + b.h || elevationOf(b) >= elevationOf(a) + a.h) return false;
  const ca = corners(a, cmPx);
  const cb = corners(b, cmPx);
  const eps = 0.5 / cmPx;
  for (const poly of [ca, cb]) {
    for (let i = 0; i < 2; i++) {
      const p1 = poly[i];
      const p2 = poly[i + 1];
      const ax = -(p2.y - p1.y);
      const ay = p2.x - p1.x;
      const len = Math.hypot(ax, ay) || 1;
      const nx = ax / len;
      const ny = ay / len;
      const proj = (pts: Point[]) => pts.map((p) => p.x * nx + p.y * ny);
      const pa = proj(ca);
      const pb = proj(cb);
      if (Math.max(...pa) <= Math.min(...pb) + eps || Math.max(...pb) <= Math.min(...pa) + eps) return false;
    }
  }
  return true;
}

/**
 * 벽·다른 가구와 겹치지 않는 가장 가까운 자리 (4m 안에서 10cm 간격으로 찾는다).
 * 못 찾으면 원래 자리를 돌려준다.
 */
export function findFreePlace(f: Furniture, others: Furniture[], mask: WallMask, cmPx: number, sat = integral(mask)): Point {
  const fits = (x: number, y: number) => {
    const g = { ...f, x, y };
    if (corners(g, cmPx).some((c) => c.x < 0 || c.y < 0 || c.x > mask.width || c.y > mask.height)) return false;
    if (overlapsWall(g, mask, cmPx, sat)) return false;
    return !others.some((o) => overlapsEachOther(g, o, cmPx));
  };
  if (fits(f.x, f.y)) return { x: f.x, y: f.y };
  const step = Math.max(1, 10 / cmPx);
  for (let ring = 1; ring <= 40; ring++) {
    const cand: [number, number][] = [];
    for (let i = -ring; i <= ring; i++) cand.push([i, -ring], [i, ring]);
    for (let i = -ring + 1; i < ring; i++) cand.push([-ring, i], [ring, i]);
    cand.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
    for (const [i, j] of cand) {
      const x = Math.round(f.x + i * step);
      const y = Math.round(f.y + j * step);
      if (fits(x, y)) return { x, y };
    }
  }
  return { x: f.x, y: f.y };
}

/** 벽이나 다른 가구와 겹치는 가구 id 목록 */
export function findConflicts(list: Furniture[], mask: WallMask, cmPx: number, sat = integral(mask)) {
  const bad = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    if (overlapsWall(list[i], mask, cmPx, sat)) bad.add(list[i].id);
    for (let j = i + 1; j < list.length; j++) {
      if (overlapsEachOther(list[i], list[j], cmPx)) {
        bad.add(list[i].id);
        bad.add(list[j].id);
      }
    }
  }
  return bad;
}

export function normalizeRotation(deg: number) {
  return ((Math.round(deg) % 360) + 360) % 360;
}

/** 사용자가 손댄 가구: 자동으로 놓았다는 표시를 뗀다 */
export function touched(f: Furniture): Furniture {
  if (!f.auto) return f;
  const copy = { ...f };
  delete copy.auto;
  return copy;
}

/** 찾은 설비 종류마다 놓을 가구 (목록 이름), 이름을 바꿔 놓을 때의 이름과 높이 */
const FITTING_ITEMS: Record<FittingKind, { name: string; as?: string; h?: number }> = {
  toilet: { name: "변기" },
  washbasin: { name: "세면대" },
  sink: { name: "싱크대" },
  wardrobe: { name: "옷장" },
  storage: { name: "신발장", as: "수납장" },
  washer: { name: "세탁기" },
};
/** 세탁기는 받침보다 조금 작게, 이 범위로 놓는다 (cm) */
const WASHER_CM = [55, 70] as const;
/** 설비 자리보다 한쪽마다 이만큼 작게 놓는다 (cm). 자리 테두리의 벽에 살짝 걸쳐 겹침으로 보이지 않게 */
const FIT_MARGIN_CM = 2;

/**
 * 도면에서 찾은 욕조 자리(tubs)와 설비(fittings: 변기·세면대·싱크대·붙박이장·세탁기 자리, 도면 픽셀)에 가구를 놓는다.
 * 전에 자동으로 놓고 손대지 않은 가구는 지우고 새로 놓는다. 이미 같은 종류가 놓인 자리는 건너뛴다.
 * 욕조는 수도꼭지가 있는 쪽(등)이 더 가까운 벽을 보고, 설비는 도면에서 찾은 등 쪽을 본다.
 */
export function placeAutoFixtures(
  furniture: Furniture[],
  tubs: Rect[],
  mask: WallMask,
  cmPx: number | null,
  fittings: Fitting[] = [],
): Furniture[] {
  const kept = furniture.filter((f) => !f.auto);
  if (!cmPx) return kept;
  const size = (px: number) => Math.min(SIZE_LIMITS.max, Math.max(SIZE_LIMITS.min, Math.round(px * cmPx)));
  const center = (b: Rect) => ({ x: Math.round((b.x + b.w / 2) * 10) / 10, y: Math.round((b.y + b.h / 2) * 10) / 10 });
  const taken = (type: string, b: Rect) =>
    kept.some((f) => f.type === type && Math.abs(f.x - (b.x + b.w / 2)) <= b.w / 2 && Math.abs(f.y - (b.y + b.h / 2)) <= b.h / 2);
  const added: Furniture[] = [];
  const tub = CATALOG.find((i) => i.type === "bathtub");
  for (const b of tub ? tubs : []) {
    if (taken("bathtub", b)) continue;
    const horizontal = b.w >= b.h;
    const f = createFurniture(tub!, center(b));
    f.w = size(horizontal ? b.w : b.h);
    f.d = size(horizontal ? b.h : b.w);
    f.rotation = tubFacing(b, horizontal, mask);
    f.auto = true;
    added.push(f);
  }
  for (const fit of fittings) {
    const spec = FITTING_ITEMS[fit.kind];
    const item = CATALOG.find((i) => i.name === spec.name);
    if (!item || taken(item.type, fit.box)) continue;
    const f = createFurniture(item, center(fit.box));
    // 등이 위·아래면 가로가 폭, 왼쪽·오른쪽이면 세로가 폭
    const across = fit.back === 0 || fit.back === 180;
    f.w = Math.max(10, size(across ? fit.box.w : fit.box.h) - 2 * FIT_MARGIN_CM);
    f.d = Math.max(10, size(across ? fit.box.h : fit.box.w) - 2 * FIT_MARGIN_CM);
    if (fit.kind === "washer") {
      f.w = Math.min(WASHER_CM[1], Math.max(WASHER_CM[0], f.w - 4));
      f.d = Math.min(WASHER_CM[1], Math.max(WASHER_CM[0], f.d - 4));
    }
    if (spec.as) f.name = spec.as;
    if (spec.h) f.h = spec.h;
    f.rotation = fit.back;
    f.auto = true;
    added.push(f);
  }
  return [...kept, ...added];
}

/** 긴 두 변 가운데 벽이 더 가까운 쪽으로 등을 돌린 회전 (0: 위, 90: 오른쪽, 180: 아래, 270: 왼쪽) */
function tubFacing(b: Rect, horizontal: boolean, mask: WallMask) {
  const { width, height, data } = mask;
  const reach = Math.max(b.w, b.h);
  // (x, y) 에서 (dx, dy) 쪽으로 벽까지 칸 수. 없으면 reach
  const gap = (x: number, y: number, dx: number, dy: number) => {
    for (let k = 0; k < reach; k++) {
      const xx = Math.round(x + dx * k);
      const yy = Math.round(y + dy * k);
      if (xx < 0 || yy < 0 || xx >= width || yy >= height) return reach;
      if (data[yy * width + xx] === WALL) return k;
    }
    return reach;
  };
  const along = [0.25, 0.5, 0.75];
  const sum = (fn: (t: number) => number) => along.reduce((s, t) => s + fn(t), 0);
  if (horizontal) {
    const up = sum((t) => gap(b.x + b.w * t, b.y - 1, 0, -1));
    const down = sum((t) => gap(b.x + b.w * t, b.y + b.h, 0, 1));
    return up <= down ? 0 : 180;
  }
  const left = sum((t) => gap(b.x - 1, b.y + b.h * t, -1, 0));
  const right = sum((t) => gap(b.x + b.w, b.y + b.h * t, 1, 0));
  return right <= left ? 90 : 270;
}
