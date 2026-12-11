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

/**
 * 문 찾기. 분양 평면도의 여닫이문은 벽 틈(55cm~1.4m)과, 경첩에서 그린 1/4 원(열림 궤적)으로 그린다.
 * - 벽 끝과 벽 끝 사이 틈을 찾고 (창문 찾기와 같은 방법)
 * - 틈의 양 끝 × 벽 양쪽, 네 경우마다 경첩을 중심으로 틈 길이만큼의 1/4 원 위에 얇은 선이 있는지 본다.
 * 가장 잘 맞는 경우가 궤적의 75% 이상을 덮으면 그 경첩과 열리는 쪽으로 문을 만든다.
 * walls 는 열림 연산을 거친 벽 마스크, dark 는 그 전의 어두운 칸(얇은 선 포함)이다.
 */
export function markDoors(walls: Uint8Array, dark: Uint8Array, width: number, height: number, cmPx: number): DoorShape[] {
  const minLen = DOOR_MIN_CM / cmPx;
  const maxLen = DOOR_MAX_CM / cmPx;
  const maxThick = WALL_MAX_THICK_CM / cmPx;
  const near = Math.max(2, Math.ceil(4 / cmPx));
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
          for (let k = 0; k < ARC_SAMPLES; k++) {
            const a = ((10 + (70 * k) / (ARC_SAMPLES - 1)) * Math.PI) / 180;
            const p = toXY(hu + du * len * Math.cos(a), vc + sv * len * Math.sin(a));
            if (lineNear(p.x, p.y)) hits++;
          }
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
