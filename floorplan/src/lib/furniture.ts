import type { CatalogItem } from "./catalog";
import type { Furniture, Point, WallMask } from "./types";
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
