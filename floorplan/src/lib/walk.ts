import { doorFrame, type DoorShape } from "./doors";
import { findEntrance, paintDoor, type Entrance } from "./entrance";
import { dilate } from "./linewalls";
import { corners, elevationOf, isFlat } from "./furniture";
import type { Furniture, WallMask } from "./types";
import { findOpenSpot, integral, wallsCenter } from "./walls";

export type WalkStart = { x: number; y: number; dirX: number; dirY: number };

/** 머리 위에 걸린 물건(상부장 등)은 이 높이(cm)부터 지나갈 수 있다고 본다 */
const OVERHEAD_CM = 150;

/** 현관문 안쪽으로 이만큼(m) 들어와 선다 */
const ENTRANCE_STEP_IN = 0.7;
/** 서 있을 자리 둘레로 비어 있어야 하는 반경 (m, 걷기 몸 반경과 같다. 좁은 현관에도 서도록) */
const STAND_CLEAR = 0.2;
/** 현관에서 바라볼 쪽은 집 안쪽 정면 ±60° 안에서 고른다 */
const ENTRANCE_LOOK = (60 * Math.PI) / 180;
/** 문을 모두 닫았을 때 현관문 안쪽 칸(현관·복도)이 이보다 넓으면(m²) 중문 없이 집 안으로 트인 것으로 본다 */
const HALL_MAX_M2 = 10;
/** 중문을 찾을 때 이보다 좁은 틈(벽 모서리가 덜 잡힌 자리)은 사람이 못 지나가니 막힌 것으로 본다 (cm) */
const HALL_SEAL_CM = 45;


/** 벽과 (납작하지 않은) 가구를 막힌 칸으로, 벽 경계 상자 바깥도 막힌 것으로 본 마스크 */
export function solidMask(mask: WallMask, furniture: Furniture[], cmPx: number): WallMask {
  const { width, height } = mask;
  const data = mask.data.slice();
  // 벽 경계 상자 바깥은 막는다 (창문 틈으로 나가 집 밖에 서지 않게)
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask.data[y * width + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX >= 0) {
    for (let y = 0; y < height; y++) {
      if (y < minY || y > maxY) data.fill(1, y * width, (y + 1) * width);
      else {
        data.fill(1, y * width, y * width + minX);
        data.fill(1, y * width + maxX + 1, (y + 1) * width);
      }
    }
  }
  for (const f of furniture) {
    if (isFlat(f) || elevationOf(f) >= OVERHEAD_CM) continue;
    const cs = corners(f, cmPx);
    const x0 = Math.max(0, Math.floor(Math.min(...cs.map((c) => c.x))));
    const x1 = Math.min(width, Math.ceil(Math.max(...cs.map((c) => c.x))));
    const y0 = Math.max(0, Math.floor(Math.min(...cs.map((c) => c.y))));
    const y1 = Math.min(height, Math.ceil(Math.max(...cs.map((c) => c.y))));
    for (let y = y0; y < y1; y++) data.fill(1, y * width + x0, y * width + x1);
  }
  return { width, height, data };
}

const RAYS = 32;
const DIRS = Array.from({ length: RAYS }, (_, i) => [Math.cos((i / RAYS) * Math.PI * 2), Math.sin((i / RAYS) * Math.PI * 2)]);

/** (x, y) 에서 DIRS 방향마다 막힌 칸까지 거리 (from 부터 재고 cap 에서 자른다) */
function openDistances(solid: WallMask, x: number, y: number, from: number, cap: number, stepPx: number) {
  const { width, height, data } = solid;
  return DIRS.map(([ux, uy]) => {
    let d = from;
    while (d < cap) {
      const qx = Math.floor(x + ux * d);
      const qy = Math.floor(y + uy * d);
      if (qx < 0 || qy < 0 || qx >= width || qy >= height || data[qy * width + qx]) break;
      d += stepPx;
    }
    return Math.min(d, cap);
  });
}

/**
 * 현관문 안쪽에 서서 집 안을 보는 자리. 문에서 ENTRANCE_STEP_IN 쯤 들어온 곳을 먼저 찾고,
 * 현관이 좁으면 더 가까이 선다. 다른 (닫힌) 문이나 벽 너머로는 가지 않는다. 설 곳이 없으면 null.
 */
function entranceStart(entrance: Entrance, solid: WallMask, doors: DoorShape[], cmPx: number): WalkStart | null {
  const { door, out } = entrance;
  const pxPerM = 100 / cmPx;
  const { width, height } = solid;
  const { len, u, n } = doorFrame(door);
  const cx = (door.hinge.x + door.end.x) / 2;
  const cy = (door.hinge.y + door.end.y) / 2;
  const inX = -out.x;
  const inY = -out.y;
  const block: WallMask = { width, height, data: solid.data.slice() };
  for (const d of doors) if (d !== door) paintDoor(block.data, width, height, d);
  const sat = integral(block);
  const r = Math.ceil(STAND_CLEAR * pxPerM);
  const free = (x: number, y: number) =>
    x - r >= 0 && y - r >= 0 && x + r <= width && y + r <= height && sat.sum(x - r, y - r, x + r, y + r) === 0;
  const from = door.thickness / 2;
  /** 문 한가운데 안쪽 면에서 (x, y) 까지 막힌 칸 없이 곧게 갈 수 있는가 */
  const reachable = (x: number, y: number) => {
    const sx = cx + inX * from;
    const sy = cy + inY * from;
    const steps = Math.ceil(Math.hypot(x - sx, y - sy));
    for (let k = 0; k <= steps; k++) {
      const qx = Math.floor(sx + ((x - sx) * k) / Math.max(1, steps));
      const qy = Math.floor(sy + ((y - sy) * k) / Math.max(1, steps));
      if (qx < 0 || qy < 0 || qx >= width || qy >= height || block.data[qy * width + qx]) return false;
    }
    return true;
  };
  // 안으로 열리는 문이면 문짝이 쓸고 가는 자리(경첩 중심, 반지름 = 문 폭) 밖에 선다
  const swingsIn = n.x * inX + n.y * inY > 0;
  const nearest = from + (swingsIn ? 0.87 * len + 0.25 * pxPerM : r);
  const want = Math.max(nearest, from + ENTRANCE_STEP_IN * pxPerM);
  const step = 0.1 * pxPerM;
  const dists: number[] = [];
  for (let dist = want; dist <= want + 1.5 * pxPerM; dist += step) dists.push(dist);
  for (let dist = want - step; dist >= nearest; dist -= step) dists.push(dist);
  for (const dist of dists) {
    for (const side of [0, 0.2, -0.2, 0.4, -0.4]) {
      const x = Math.round(cx + inX * dist + u.x * side * pxPerM);
      const y = Math.round(cy + inY * dist + u.y * side * pxPerM);
      if (!free(x, y) || !reachable(x, y)) continue;
      // 바라볼 쪽은 안쪽 문을 열었다고 치고 고른다 (닫힌 중문만 바라보지 않게 집 안 깊은 쪽으로)
      const around = openDistances(solid, x, y, r, 5 * pxPerM, Math.max(1, 0.05 * pxPerM));
      let look = [inX, inY];
      let wide = -1;
      for (let i = 0; i < RAYS; i++) {
        const [ux, uy] = DIRS[i];
        const facing = ux * inX + uy * inY;
        if (facing < Math.cos(ENTRANCE_LOOK)) continue;
        let sum = 0;
        for (let k = -2; k <= 2; k++) sum += around[(i + k + RAYS) % RAYS];
        // 트인 쪽이라도 집 안쪽 정면에 가까울수록 낫다
        sum *= 0.5 + 0.5 * facing;
        if (sum > wide) {
          wide = sum;
          look = DIRS[i];
        }
      }
      return { x, y, dirX: look[0], dirY: look[1] };
    }
  }
  return null;
}

/** start 에서 막히지 않은 칸을 4방향으로 채운다. limit 칸을 넘으면 null */
function fill(closed: Uint8Array, width: number, start: number, limit: number) {
  if (start < 0 || start >= closed.length || closed[start]) return null;
  const seen = new Uint8Array(closed.length);
  const stack = [start];
  seen[start] = 1;
  let count = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width;
    for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (j < 0 || j >= closed.length || closed[j] || seen[j]) continue;
      seen[j] = 1;
      stack.push(j);
      if (++count > limit) return null;
    }
  }
  return { seen, count };
}

/** 문 가운데에서 법선 쪽(sign)으로 닫힌 문 띠(벽을 seal 만큼 넓힌 것) 바로 너머 칸 */
function besideDoor(d: DoorShape, sign: 1 | -1, width: number, height: number, seal: number) {
  const { n } = doorFrame(d);
  const reach = d.thickness / 2 + seal + 4;
  const x = Math.round((d.hinge.x + d.end.x) / 2 + n.x * reach * sign);
  const y = Math.round((d.hinge.y + d.end.y) / 2 + n.y * reach * sign);
  return x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x;
}

/**
 * 현관 중문: 문을 모두 닫았을 때 현관문 안쪽 칸(현관·복도, HALL_MAX_M2 안)에서 집 안으로 이어지는 문 가운데
 * 건너편 칸이 가장 넓은 문 (대개 거실로 가는 문). 건너편이 현관 쪽보다 좁으면(방 문·화장실 문만 있으면) 고르지 않는다.
 * 현관문을 못 찾거나 현관이 집 안으로 트였으면 null.
 */
export function findInnerDoor<D extends DoorShape>(mask: WallMask, doors: D[], cmPx: number): D | null {
  const entrance = findEntrance(mask, doors, cmPx);
  if (!entrance) return null;
  const { width, height } = mask;
  const shut = new Uint8Array(width * height);
  for (let i = 0; i < shut.length; i++) shut[i] = mask.data[i] ? 1 : 0;
  for (const d of doors) paintDoor(shut, width, height, d);
  const seal = Math.max(1, Math.round(HALL_SEAL_CM / 2 / cmPx));
  const closed = dilate(shut, width, height, seal);
  const pxPerM2 = 1e4 / (cmPx * cmPx);
  const { n } = doorFrame(entrance.door);
  // 현관문 법선 가운데 집 안쪽(out 의 반대) 방향
  const inward: 1 | -1 = n.x * entrance.out.x + n.y * entrance.out.y > 0 ? -1 : 1;
  const hall = fill(closed, width, besideDoor(entrance.door, inward, width, height, seal), HALL_MAX_M2 * pxPerM2);
  if (!hall) return null;
  let best: D | null = null;
  let bestArea = hall.count;
  for (const d of doors) {
    if (d === entrance.door) continue;
    for (const sign of [1, -1] as const) {
      const near = besideDoor(d, sign, width, height, seal);
      const far = besideDoor(d, sign === 1 ? -1 : 1, width, height, seal);
      if (near < 0 || !hall.seen[near] || far < 0 || hall.seen[far]) continue;
      const beyond = fill(closed, width, far, closed.length);
      if (beyond && beyond.count > bestArea) {
        best = d;
        bestArea = beyond.count;
      }
    }
  }
  return best;
}

/**
 * 걷기 시작 자리와 바라볼 방향 (도면 픽셀 좌표).
 * 현관문을 찾으면 그 안쪽에 서서 집 안을 본다.
 * 못 찾으면 50cm 간격 후보 자리마다 32 방향으로 트인 거리를 재서, 사방이 넓게 트인 자리(복도보다 방 한가운데)를 고르고
 * 그 자리에서 정면 ±45° 가 가장 트인 쪽을 본다.
 */
export function pickWalkStart(mask: WallMask, furniture: Furniture[], cmPx: number, doors: DoorShape[] = []): WalkStart {
  const mPerPx = cmPx / 100;
  const solid = solidMask(mask, furniture, cmPx);
  const entrance = findEntrance(mask, doors, cmPx);
  const atDoor = entrance && entranceStart(entrance, solid, doors, cmPx);
  if (atDoor) return atDoor;
  const { width, height } = solid;
  const sat = integral(solid);
  const r = Math.ceil(0.4 / mPerPx);
  const cap = 5 / mPerPx; // 문·창문 틈 너머로 길게 뻗은 한 줄기가 점수를 독차지하지 않게
  const stepPx = Math.max(1, 0.05 / mPerPx);
  const grid = Math.max(2, Math.round(0.5 / mPerPx));
  const c = wallsCenter(mask);
  let best: (WalkStart & { score: number }) | null = null;
  for (let y = r; y < height - r; y += grid) {
    for (let x = r; x < width - r; x += grid) {
      if (sat.sum(x - r, y - r, x + r, y + r) !== 0) continue;
      const dist = openDistances(solid, x, y, r, cap, stepPx);
      const score = dist.reduce((a, d) => a + d, 0) / RAYS - Math.hypot(x - c.x, y - c.y) * 0.1;
      if (best && score <= best.score) continue;
      let wide = -1;
      let dir = 0;
      for (let i = 0; i < RAYS; i++) {
        let sum = 0;
        for (let k = -4; k <= 4; k++) sum += dist[(i + k + RAYS) % RAYS];
        if (sum > wide) {
          wide = sum;
          dir = i;
        }
      }
      best = { score, x, y, dirX: DIRS[dir][0], dirY: DIRS[dir][1] };
    }
  }
  if (!best) {
    const spot = findOpenSpot(mask, { x: Math.round(c.x), y: Math.round(c.y) }, r);
    return { ...spot, dirX: 0, dirY: 1 };
  }
  return { x: best.x, y: best.y, dirX: best.dirX, dirY: best.dirY };
}
