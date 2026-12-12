import { dilate } from "./linewalls";
import type { Door, Point } from "./types";

/** 문 모양만 (id 는 붙이는 쪽에서) */
export type DoorShape = Omit<Door, "id">;

// walls.ts 의 WALL 과 같은 값. walls.ts 가 이 파일을 불러 쓰므로 서로 부르지 않게 따로 둔다.
const WALL_CELL = 1;

const DOOR_MIN_CM = 55;
const DOOR_MAX_CM = 140;
const WALL_MAX_THICK_CM = 60;
/** 문 열림 궤적(1/4 원) 위 점 중 이만큼 이상에 얇은 선이 있으면 문으로 본다 */
const ARC_COVERAGE = 0.75;
const ARC_SAMPLES = 12;
/** 엄격하게 볼 때(가는 선 도면) 궤적 위 점과 선 사이 허용 거리 */
const STRICT_NEAR_CM = 2;
/** 엄격하게 볼 때 궤적 바로 안팎(반지름 0.8배, 1.2배) 점 중 선에 닿아도 되는 비율 */
const RING_MAX = 0.3;
/** 문짝 선(벽과 84~96도) 위 점 중 이만큼 이상에 선이 있어야 한다 */
const LEAF_COVERAGE = 0.6;
const LEAF_ANGLES = [84, 87, 90, 93, 96].map((deg) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]);
/** 가는 선 벽의 문 자리 두께 상한 (가는 선 벽은 실제보다 얇게 잡힌다) */
const ARC_DOOR_MAX_THICK_CM = 40;

/**
 * 문 찾기. 분양 평면도의 여닫이문은 벽 틈(55cm~1.4m)과, 경첩에서 그린 1/4 원(열림 궤적)으로 그린다.
 * - 벽 끝과 벽 끝 사이 틈을 찾고 (창문 찾기와 같은 방법)
 * - 틈의 양 끝 × 벽 양쪽, 네 경우마다 경첩을 중심으로 틈 길이만큼의 1/4 원 위에 얇은 선이 있는지 본다.
 * 가장 잘 맞는 경우가 궤적의 75% 이상을 덮으면 그 경첩과 열리는 쪽으로 문을 만든다.
 * strict 면 (가는 선 도면) 궤적에 더 바짝 맞아야 하고, 궤적 바로 안팎은 대부분 비어 있어야 한다.
 * walls 는 열림 연산을 거친 벽 마스크, dark 는 그 전의 어두운 칸(얇은 선 포함)이다.
 */
export function markDoors(
  walls: Uint8Array,
  dark: Uint8Array,
  width: number,
  height: number,
  cmPx: number,
  options: { maxThickCm?: number; strict?: boolean } = {},
): DoorShape[] {
  const minLen = DOOR_MIN_CM / cmPx;
  const maxLen = DOOR_MAX_CM / cmPx;
  const maxThick = (options.maxThickCm ?? WALL_MAX_THICK_CM) / cmPx;
  const strict = options.strict ?? false;
  const near = strict ? Math.max(1, Math.round(STRICT_NEAR_CM / cmPx)) : Math.max(2, Math.ceil(4 / cmPx));
  /** (x, y) 가까이에 벽이 아닌 얇은 선이 있는가 */
  const lineNear = (x: number, y: number) => {
    const cx = Math.round(x);
    const cy = Math.round(y);
    for (let yy = Math.max(0, cy - near); yy <= Math.min(height - 1, cy + near); yy++) {
      for (let xx = Math.max(0, cx - near); xx <= Math.min(width - 1, cx + near); xx++) {
        const i = yy * width + xx;
        if (dark[i] && walls[i] !== WALL_CELL) return true;
      }
    }
    return false;
  };

  type Candidate = { horizontal: boolean; u0: number; u1: number; v0: number; v1: number };
  const found: Candidate[] = [];

  for (const horizontal of [true, false]) {
    const U = horizontal ? width : height;
    const V = horizontal ? height : width;
    const idx = horizontal ? (u: number, v: number) => v * width + u : (u: number, v: number) => u * width + v;
    const isWall = (u: number, v: number) => walls[idx(u, v)] === WALL_CELL;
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
        while (u < U && !isWall(u, v)) u++;
        const u1 = u;
        const len = u1 - u0;
        if (u0 === 0 || u1 === U || len < minLen || len > maxLen) continue;
        const [la, lb] = across(u0 - 1, v);
        const [ra, rb] = across(u1, v);
        const leftAligned = lb - la <= maxThick;
        const rightAligned = rb - ra <= maxThick;
        if (!leftAligned && !rightAligned) continue;
        const v0 = leftAligned && rightAligned ? Math.max(la, ra) : leftAligned ? la : ra;
        const v1 = leftAligned && rightAligned ? Math.min(lb, rb) : leftAligned ? lb : rb;
        if (v1 - v0 < 2) continue;
        // 같은 틈을 벽 두께의 여러 줄에서 다시 만난다. 겹치면 더 두꺼운(벽 전체를 지나는) 쪽을 남긴다.
        const same = found.find((c) => c.horizontal === horizontal && c.v0 < v1 && v0 < c.v1 && Math.abs(c.u0 - u0) + Math.abs(c.u1 - u1) < 8 / cmPx + 2);
        if (same) {
          if (v1 - v0 > same.v1 - same.v0) Object.assign(same, { u0, u1, v0, v1 });
          continue;
        }
        found.push({ horizontal, u0, u1, v0, v1 });
      }
    }
  }

  const doors: DoorShape[] = [];
  for (const c of found) {
    const len = c.u1 - c.u0;
    // 틈 안쪽이 대부분 비어 있어야 한다
    let blocked = 0;
    for (let t = c.v0; t < c.v1; t++) {
      for (let k = c.u0; k < c.u1; k++) {
        const i = c.horizontal ? t * width + k : k * width + t;
        blocked += walls[i] === WALL_CELL ? 1 : 0;
      }
    }
    if (blocked > (c.v1 - c.v0) * len * 0.1) continue;
    const toXY = (u: number, v: number): Point => (c.horizontal ? { x: u, y: v } : { x: v, y: u });
    let best = { score: 0, hingeAtStart: true, sv: 1, vc: 0 };
    const mid = (c.v0 + c.v1) / 2;
    for (const hingeAtStart of [true, false]) {
      const hu = hingeAtStart ? c.u0 : c.u1;
      const du = hingeAtStart ? 1 : -1;
      for (const sv of [1, -1]) {
        for (const vc of [mid, c.v0, c.v1]) {
          let hits = 0;
          let ring = 0;
          for (let k = 0; k < ARC_SAMPLES; k++) {
            const a = ((10 + (70 * k) / (ARC_SAMPLES - 1)) * Math.PI) / 180;
            const p = toXY(hu + du * len * Math.cos(a), vc + sv * len * Math.sin(a));
            if (lineNear(p.x, p.y)) hits++;
            if (!strict) continue;
            for (const f of [0.8, 1.2]) {
              const q = toXY(hu + du * f * len * Math.cos(a), vc + sv * f * len * Math.sin(a));
              if (lineNear(q.x, q.y)) ring++;
            }
          }
          // 곧은 선(가구 상자 등)이 빽빽한 곳은 궤적 안팎에도 선이 닿는다
          if (ring > ARC_SAMPLES * 2 * RING_MAX) continue;
          const score = hits / ARC_SAMPLES;
          if (score > best.score) best = { score, hingeAtStart, sv, vc };
        }
      }
    }
    if (best.score < ARC_COVERAGE) continue;
    const hinge = toXY(best.hingeAtStart ? c.u0 : c.u1, mid);
    const end = toXY(best.hingeAtStart ? c.u1 : c.u0, mid);
    const swing = c.horizontal ? { x: 0, y: best.sv } : { x: best.sv, y: 0 };
    doors.push(makeDoorShape(hinge, end, swing, c.v1 - c.v0));
  }
  return doors;
}

/** 경첩, 반대쪽 끝, 열리는 방향(도면 좌표의 대략적인 벡터)으로 문을 만든다 */
export function makeDoorShape(hinge: Point, end: Point, swing: Point, thickness: number): DoorShape {
  const ux = end.x - hinge.x;
  const uy = end.y - hinge.y;
  // 열리는 쪽 법선 (-u.y, u.x) 과 같은 쪽이면 +1
  const side = -uy * swing.x + ux * swing.y >= 0 ? 1 : -1;
  return { hinge, end, side, thickness };
}

/** 문의 길이(픽셀), 경첩→끝 단위 벡터 u, 열리는 쪽 단위 법선 n */
export function doorFrame(d: Pick<Door, "hinge" | "end" | "side">) {
  const dx = d.end.x - d.hinge.x;
  const dy = d.end.y - d.hinge.y;
  const len = Math.hypot(dx, dy) || 1;
  const u = { x: dx / len, y: dy / len };
  const n = { x: -u.y * d.side, y: u.x * d.side };
  return { len, u, n };
}

/** 문짝 끝점. open 0 이면 닫힘(끝 문틀), 1 이면 90도 열림 */
export function leafTip(d: Door, open: number): Point {
  const { len, u, n } = doorFrame(d);
  const a = (open * Math.PI) / 2;
  return { x: d.hinge.x + len * (u.x * Math.cos(a) + n.x * Math.sin(a)), y: d.hinge.y + len * (u.y * Math.cos(a) + n.y * Math.sin(a)) };
}

/** 점 p 에서 선분 ab 까지 거리 */
export function distToSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** 점이 문이 열리며 쓸고 지나가는 1/4 원 안에 있는가 */
export function inSwing(d: Door, p: Point) {
  const { len, u, n } = doorFrame(d);
  const rx = p.x - d.hinge.x;
  const ry = p.y - d.hinge.y;
  const a = rx * u.x + ry * u.y;
  const b = rx * n.x + ry * n.y;
  return a >= 0 && b >= 0 && a * a + b * b <= len * len;
}

/** 누른 곳의 문. 문틀 선에서 tol 픽셀 안이거나 열림 궤적 안이면 고른다 (가까운 문 먼저) */
export function pickDoor(doors: Door[], p: Point, tol: number): Door | null {
  let best: Door | null = null;
  let bestDist = Infinity;
  for (const d of doors) {
    const dist = distToSegment(p, d.hinge, d.end);
    const hit = dist <= Math.max(tol, d.thickness / 2 + tol / 2) || inSwing(d, p);
    if (hit && dist < bestDist) {
      best = d;
      bestDist = dist;
    }
  }
  return best;
}

/** 열리는 쪽을 반대로 */
export function flipSide(d: Door): Door {
  return { ...d, side: d.side === 1 ? -1 : 1 };
}

/** 경첩을 반대쪽 끝으로 (열리는 쪽은 그대로) */
export function flipHinge(d: Door): Door {
  return { ...d, hinge: d.end, end: d.hinge, side: d.side === 1 ? -1 : 1 };
}

/**
 * 문 자리에도 선이 이어진 도면의 문 찾기 (가는 선 벽, linewalls.ts).
 *
 * 벽을 가는 선으로 그린 도면은 문 자리에도 벽 선(문턱·문틀 선)이 이어져 있어 벽 틈으로는 문을 찾을 수 없다.
 * 그래서 벽 선(network) 위의 점을 경첩으로 보고, 경첩에서
 * - 벽을 따라 반지름만큼은 벽이고 (문 자리)
 * - 그 끝에서 벽과 수직인 방향까지 1/4 원(열림 궤적)이 그려져 있고
 * - 궤적 바로 안팎(반지름 0.8배, 1.2배)은 대부분 비어 있고 (곧은 선이 빽빽한 곳은 궤적이 아니다)
 * - 벽과 수직으로 열린 문짝 선이 있는 곳을 문으로 본다.
 * 찾은 문 자리는 벽과 선(dark)을 지워 벽 틈으로 만들고 (markWindows 가 문턱 선을 창문으로 보지 않게) 찾은 문을 돌려준다.
 */
export function cutArcDoors(walls: Uint8Array, network: Uint8Array, dark: Uint8Array, width: number, height: number, cmPx: number): DoorShape[] {
  const n = width * height;
  const rMin = Math.round(DOOR_MIN_CM / cmPx);
  const rMax = Math.round(DOOR_MAX_CM / cmPx);
  const near = Math.max(1, Math.round(1.5 / cmPx));
  const samples = 16;
  const maxThick = Math.round(ARC_DOOR_MAX_THICK_CM / cmPx);
  // 궤적은 벽이 아닌 얇은 선 위에 있다
  const free = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (dark[i] && walls[i] !== WALL_CELL) free[i] = 1;
  const nearFree = dilate(free, width, height, near);
  // 문짝을 벽과 정확히 수직으로 그리면 긴 직선이라 벽 선으로 잡혔을 수 있다. 문짝은 벽 선이어도 된다
  const leafLine = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (free[i] || network[i]) leafLine[i] = 1;
  const nearLeaf = dilate(leafLine, width, height, near);
  const at = (x: number, y: number) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    return xi >= 0 && yi >= 0 && xi < width && yi < height ? yi * width + xi : -1;
  };
  const freeAt = (x: number, y: number) => {
    const i = at(x, y);
    return i >= 0 && nearFree[i] === 1;
  };
  const wallAt = (x: number, y: number) => {
    const i = at(x, y);
    return i >= 0 && walls[i] === WALL_CELL;
  };

  /** 열린 문짝: 경첩에서 벽과 수직(조금 기울어도 됨)으로 그은 길이 r 의 선을 얼마나 덮는가 (mask 는 선 칸) */
  const leafCover = (hx: number, hy: number, ux: number, uy: number, nx: number, ny: number, r: number, mask = nearLeaf) => {
    let leaf = 0;
    for (const [c, s] of LEAF_ANGLES) {
      const dx = c * ux + s * nx;
      const dy = c * uy + s * ny;
      let hits = 0;
      for (let k = 0; k < 8; k++) {
        const t = r * (0.25 + (0.7 * k) / 7);
        const i = at(hx + t * dx, hy + t * dy);
        if (i >= 0 && mask[i]) hits++;
      }
      leaf = Math.max(leaf, hits / 8);
    }
    return leaf;
  };

  /**
   * 문짝 선이 r 너머로도 벽으로 이어지는가. 그러면 문짝이 아니라 벽이다.
   * (궤적은 경첩 대각선에 대해 대칭이라, 문턱 벽을 문짝으로 잘못 본 거울상 후보를 이것으로 거른다)
   */
  const leafGoesOn = (hx: number, hy: number, nx: number, ny: number, r: number) => {
    let beyond = 0;
    for (const k of [1.15, 1.3, 1.45]) if (wallAt(hx + nx * r * k, hy + ny * r * k)) beyond++;
    return beyond >= 2;
  };

  /** 문 자리(경첩에서 u 로 r 까지)의 벽 두께. 경첩 쪽은 문짝이 벽으로 붙어 있을 수 있어 문 자리 안쪽에서 잰다 */
  const bandAt = (hx: number, hy: number, ux: number, uy: number, nx: number, ny: number, r: number) => {
    let best: { a: number; b: number } | null = null;
    for (let k = 2; k <= 8; k++) {
      const mx = hx + (ux * r * k) / 10;
      const my = hy + (uy * r * k) / 10;
      if (!wallAt(mx, my)) continue;
      let a = 0;
      let b = 0;
      while (a <= maxThick && wallAt(mx - nx * (a + 1), my - ny * (a + 1))) a++;
      while (b <= maxThick && wallAt(mx + nx * (b + 1), my + ny * (b + 1))) b++;
      if (!best || a + b < best.a + best.b) best = { a, b };
    }
    return best;
  };

  type Found = { hx: number; hy: number; ux: number; uy: number; nx: number; ny: number; r: number; a: number; b: number; score: number };
  const found: Found[] = [];
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (let i = 0; i < n; i++) {
    if (!network[i]) continue;
    const hx = i % width;
    const hy = (i - hx) / width;
    if (hx % 2 || hy % 2) continue;
    for (const [ux, uy] of dirs) {
      for (const sgn of [1, -1]) {
        const nx = -uy * sgn;
        const ny = ux * sgn;
        // 문 자리는 벽이고 문짝은 가장 작은 문보다 길다. 가장 작은 문 길이 안쪽에서 둘 다 안 맞으면 이 방향은 건너뛴다
        let opening = 0;
        for (const k of [0.15, 0.3, 0.45]) if (wallAt(hx + ux * rMin * k, hy + uy * rMin * k)) opening++;
        if (opening < 2 || leafCover(hx, hy, ux, uy, nx, ny, rMin) < LEAF_COVERAGE) continue;
        let best: Found | null = null;
        for (let r = rMin; r <= rMax; r += 2) {
          // 빠른 거르기: 45도 점
          if (!freeAt(hx + r * 0.7071 * (ux + nx), hy + r * 0.7071 * (uy + ny))) continue;
          let arc = 0;
          let inner = 0;
          let outer = 0;
          for (let k = 0; k < samples; k++) {
            const a = ((10 + (65 * k) / (samples - 1)) * Math.PI) / 180;
            const cx = Math.cos(a) * ux + Math.sin(a) * nx;
            const cy = Math.cos(a) * uy + Math.sin(a) * ny;
            if (freeAt(hx + r * cx, hy + r * cy)) arc++;
            if (freeAt(hx + 0.8 * r * cx, hy + 0.8 * r * cy)) inner++;
            if (freeAt(hx + 1.2 * r * cx, hy + 1.2 * r * cy)) outer++;
          }
          if (arc < samples * 0.8 || inner > samples * 0.3 || outer > samples * 0.3) continue;
          const leaf = leafCover(hx, hy, ux, uy, nx, ny, r);
          if (leaf < LEAF_COVERAGE || leafGoesOn(hx, hy, nx, ny, r)) continue;
          // 문 자리는 지금 벽이어야 한다 (이미 틈이면 markDoors 가 찾는다)
          let onWall = 0;
          for (let k = 0; k <= 10; k++) if (wallAt(hx + (r * k * ux) / 10, hy + (r * k * uy) / 10)) onWall++;
          if (onWall < 8) continue;
          // 두꺼우면 벽을 따라 잰 것이라 방향이 틀렸다
          const band = bandAt(hx, hy, ux, uy, nx, ny, r);
          if (!band || band.a + band.b + 1 > maxThick) continue;
          // 벽이 아닌 선으로 그린 문짝이면 더 믿는다 (문턱 벽을 문짝으로 본 거울상 후보보다 앞서게)
          const score = arc / samples + leaf + leafCover(hx, hy, ux, uy, nx, ny, r, nearFree);
          if (!best || score > best.score) best = { hx, hy, ux, uy, nx, ny, r, a: band.a, b: band.b, score };
        }
        if (best) found.push(best);
      }
    }
  }

  // 같은 문을 경첩 근처 여러 점에서 찾는다. 점수가 높은 것부터 남기고 겹치는 것은 버린다.
  // 문 자리 가운데가 가깝거나, 경첩과 궤적 가운데가 모두 가까우면(문짝과 문턱을 뒤바꿔 본 거울상) 같은 문이다
  found.sort((a, b) => b.score - a.score);
  const kept: Found[] = [];
  const openingMid = (f: Found) => ({ x: f.hx + (f.ux * f.r) / 2, y: f.hy + (f.uy * f.r) / 2 });
  const arcMid = (f: Found) => ({ x: f.hx + ((f.ux + f.nx) * f.r) / Math.SQRT2, y: f.hy + ((f.uy + f.ny) * f.r) / Math.SQRT2 });
  const dist = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);
  for (const f of found) {
    const same = kept.some((k) => {
      const r = Math.max(k.r, f.r);
      if (dist(openingMid(k), openingMid(f)) < r * 0.6) return true;
      return dist({ x: k.hx, y: k.hy }, { x: f.hx, y: f.hy }) < r * 0.25 && dist(arcMid(k), arcMid(f)) < r * 0.25;
    });
    if (!same) kept.push(f);
  }

  const doors: DoorShape[] = [];
  for (const f of kept) {
    const { a, b, r } = f;
    for (let s = 0; s <= r; s++) {
      for (let t = -a; t <= b; t++) {
        const i = at(f.hx + f.ux * s + f.nx * t, f.hy + f.uy * s + f.ny * t);
        if (i < 0) continue;
        walls[i] = 0;
        dark[i] = 0;
      }
    }
    removeLeafWall(f);
    // 문은 벽 두께의 가운데 줄에 놓는다
    const mid = (b - a) / 2;
    const hinge = { x: f.hx + f.nx * mid, y: f.hy + f.ny * mid };
    const end = { x: hinge.x + f.ux * r, y: hinge.y + f.uy * r };
    doors.push(makeDoorShape(hinge, end, { x: f.nx, y: f.ny }, a + b + 1));
  }
  return doors;

  /** 벽으로 잡힌 문짝: 경첩에서 열리는 쪽으로 곧게 뻗은 벽(문짝 길이에서 끝난다, leafGoesOn)을 지운다 */
  function removeLeafWall(f: Found) {
    let along = 0;
    for (let k = 3; k <= 9; k++) if (wallAt(f.hx + (f.nx * f.r * k) / 10, f.hy + (f.ny * f.r * k) / 10)) along++;
    if (along < 6) return;
    const half = Math.ceil((f.a + f.b + 1) / 2) + 1;
    for (let t = f.b + 1; t <= f.r + half; t++) {
      for (let s = -half; s <= half; s++) {
        const i = at(f.hx + f.nx * t + f.ux * s, f.hy + f.ny * t + f.uy * s);
        if (i >= 0 && walls[i] === WALL_CELL) walls[i] = 0;
      }
    }
  }
}
