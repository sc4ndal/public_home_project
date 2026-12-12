import { doorFrame, type DoorShape } from "./doors";
import { dilate } from "./linewalls";
import type { Point, WallMask } from "./types";

/** 문 한쪽에서 부채꼴(±70°)로 쏜 줄기 수 */
const ENTRANCE_RAYS = 15;
const ENTRANCE_SPREAD = (70 * Math.PI) / 180;
/** 줄기가 이만큼 넘게 벽 경계 상자 밖으로 빠져나가면 그쪽을 집 밖으로 본다 */
const OUTSIDE_SHARE = 0.5;
/** 집 안쪽은 바깥쪽보다 이만큼 덜 빠져나가야 한다 */
const OUTSIDE_GAP = 0.4;
/** 현관문은 대개 밖으로 열리므로 밖으로 열리는 문을 조금 더 쳐 준다 */
const OUTWARD_BONUS = 0.2;
/** 이보다 좁은 바깥 문은 현관이 아니라 점검구·작은 여닫이 창으로 본다 */
const ENTRANCE_MIN_CM = 70;
/** 현관 안쪽은 좁은 현관·복도다. 안쪽이 1m 깊을수록 이만큼 덜 쳐 준다 (발코니로 나가는 문과 가르려고) */
const DEPTH_PENALTY = 0.1;
const DEPTH_CAP_M = 6;
/** 닫힌 문으로 칠할 띠 두께 상한 (도면 픽셀) */
const MAX_DOOR_BAND_PX = 120;

/** 현관문과 그 문에서 집 밖을 향하는 단위 법선 */
export type Entrance = { door: DoorShape; out: Point };

/** 닫힌 문 자리(경첩~끝, 벽 두께 띠)를 막힌 칸으로 칠한다 */
export function paintDoor(data: Uint8Array, width: number, height: number, d: DoorShape) {
  const { len, u, n } = doorFrame(d);
  // 가져온 파일의 터무니없이 두꺼운 문이 오래 걸리지 않게 띠 두께를 자른다
  const half = Math.min(d.thickness, MAX_DOOR_BAND_PX) / 2 + 2;
  for (let a = -2; a <= len + 2; a += 0.5) {
    for (let b = -half; b <= half; b += 0.5) {
      const x = Math.floor(d.hinge.x + u.x * a + n.x * b);
      const y = Math.floor(d.hinge.y + u.y * a + n.y * b);
      if (x >= 0 && y >= 0 && x < width && y < height) data[y * width + x] = 1;
    }
  }
}

/**
 * 현관문 찾기: 문 양쪽으로 부채꼴 줄기를 쏴서, 한쪽은 벽 경계 상자 밖(집 밖)으로 잘 빠져나가고
 * 다른 쪽은 벽에 막히는(집 안) 문. 다른 문은 닫힌 것으로 막아, 방 문 너머로 새어 나가지 않게 한다.
 * 좁은 문(점검구 등)은 빼고, 안쪽이 얕은(현관·복도) 문, 밖으로 열리는 문을 더 쳐 준다.
 * 글씨(玄関·현관)는 읽지 않고 모양만 본다. 못 찾으면 null.
 */
export function findEntrance(mask: WallMask, doors: DoorShape[], cmPx: number): Entrance | null {
  if (!doors.length) return null;
  const { width, height } = mask;
  const closed = new Uint8Array(width * height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask.data[y * width + x]) continue;
      closed[y * width + x] = 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  for (const d of doors) paintDoor(closed, width, height, d);
  const maxSteps = (width + height) * 2;
  let best: (Entrance & { score: number }) | null = null;
  for (const d of doors) {
    const { len, n } = doorFrame(d);
    if (len * cmPx < ENTRANCE_MIN_CM) continue;
    const cx = (d.hinge.x + d.end.x) / 2;
    const cy = (d.hinge.y + d.end.y) / 2;
    const from = d.thickness / 2 + 3;
    const cap = (DEPTH_CAP_M * 100) / cmPx;
    /** 문 한쪽(m 쪽)에서 쏜 줄기 중 집 밖으로 빠져나간 비율과, 막힌 줄기의 평균 길이(m) */
    const fan = (mx: number, my: number) => {
      let out = 0;
      let depth = 0;
      for (let i = 0; i < ENTRANCE_RAYS; i++) {
        const a = -ENTRANCE_SPREAD + (2 * ENTRANCE_SPREAD * i) / (ENTRANCE_RAYS - 1);
        const dx = (mx * Math.cos(a) - my * Math.sin(a)) * 0.7;
        const dy = (mx * Math.sin(a) + my * Math.cos(a)) * 0.7;
        let x = cx + mx * from;
        let y = cy + my * from;
        let k = 0;
        for (; k < maxSteps; k++) {
          if (x < minX || x > maxX + 1 || y < minY || y > maxY + 1) {
            out++;
            break;
          }
          if (closed[Math.floor(y) * width + Math.floor(x)]) break;
          x += dx;
          y += dy;
        }
        depth += Math.min(cap, k * 0.7);
      }
      return { escape: out / ENTRANCE_RAYS, depth: (depth / ENTRANCE_RAYS) * (cmPx / 100) };
    };
    const front = fan(n.x, n.y);
    const back = fan(-n.x, -n.y);
    const outward = front.escape >= back.escape;
    const [outside, inside] = outward ? [front, back] : [back, front];
    if (outside.escape < OUTSIDE_SHARE || outside.escape - inside.escape < OUTSIDE_GAP) continue;
    const score = outside.escape - inside.escape + (outward ? OUTWARD_BONUS : 0) - inside.depth * DEPTH_PENALTY;
    if (best && score <= best.score) continue;
    best = { score, door: d, out: outward ? { x: n.x, y: n.y } : { x: -n.x, y: -n.y } };
  }
  return best && { door: best.door, out: best.out };
}


/** 현관 칸을 잴 때 벽에서 이만큼(cm) 떨어진 칸만 지나갈 수 있다고 본다 (좁은 틈으로 새지 않게) */
const GENKAN_CLEAR_CM = 15;
/** 현관문 안쪽 면에서 이만큼(cm) 안까지에서 현관 칸을 찾기 시작한다 */
const GENKAN_SEED_CM = 80;
/** 현관 칸이 이보다(㎡) 넓으면 집 안과 이어진 것으로 본다 */
const GENKAN_MAX_M2 = 4;
/** 단차 선(두 줄 포함)으로 볼 벽 띠 두께 상한 (cm). 띠 너머 STEP_OPEN_CM 은 비어 있어야 한다 */
const STEP_MAX_CM = 30;
const STEP_OPEN_CM = 15;
/** 단차 선은 현관 칸 폭의 이만큼, 그리고 STEP_MIN_CM 이상 곧게 가로질러야 한다 */
const STEP_SPAN = 0.4;
const STEP_MIN_CM = 60;
/** 곧은 띠로 볼 때 이웃 줄끼리 띠 시작이 어긋나도 되는 거리 (cm) */
const STEP_DRIFT_CM = 3;

/**
 * 현관 단차(上がり框) 선을 벽에서 뺀다.
 * 가는 선·두 줄 선 도면은 현관과 복도 사이의 단차 선(한 줄이나 두 줄)도 벽처럼 잡혀서 현관이 갇힌다.
 * 현관문 안쪽 칸이 (다른 문을 열어 두어도) 좁게 갇혀 있으면, 안쪽·옆쪽 중 현관 폭을 가로지르는 얇은 벽 띠를
 * 걷어 내 보고, 그래서 집 안과 이어지면 그 띠를 단차로 보고 지운다. walls 를 고치고 지웠으면 true.
 */
export function openEntranceStep(walls: Uint8Array, width: number, height: number, doors: DoorShape[], cmPx: number): boolean {
  const entrance = findEntrance({ width, height, data: walls }, doors, cmPx);
  if (!entrance) return false;
  const { door, out } = entrance;
  const { u } = doorFrame(door);
  const inX = -out.x;
  const inY = -out.y;
  const r = Math.max(1, Math.round(GENKAN_CLEAR_CM / cmPx));
  const maxCells = (GENKAN_MAX_M2 * 10000) / (cmPx * cmPx);
  const cx = (door.hinge.x + door.end.x) / 2;
  const cy = (door.hinge.y + door.end.y) / 2;

  /** 현관문만 닫고(다른 문은 열어 둠) 벽에서 r 떨어진 칸으로 현관 칸을 채운다. 너무 넓어지면 null */
  const genkan = () => {
    const blocked = new Uint8Array(width * height);
    for (let i = 0; i < blocked.length; i++) blocked[i] = walls[i] ? 1 : 0;
    paintDoor(blocked, width, height, door);
    const eroded = dilate(blocked, width, height, r);
    let seed = -1;
    for (let d = door.thickness / 2 + r + 2; d <= door.thickness / 2 + GENKAN_SEED_CM / cmPx && seed < 0; d++) {
      const x = Math.round(cx + inX * d);
      const y = Math.round(cy + inY * d);
      if (x >= 0 && y >= 0 && x < width && y < height && !eroded[y * width + x]) seed = y * width + x;
    }
    if (seed < 0) return { cells: null, eroded };
    const seen = new Uint8Array(width * height);
    const cells: number[] = [seed];
    seen[seed] = 1;
    for (let k = 0; k < cells.length; k++) {
      if (cells.length > maxCells) return { cells: null, eroded };
      const i = cells[k];
      const x = i % width;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j < 0 || j >= seen.length || seen[j] || eroded[j]) continue;
        seen[j] = 1;
        cells.push(j);
      }
    }
    return { cells, eroded };
  };

  const first = genkan();
  if (!first.cells) return false;
  const cells = first.cells;
  const eroded = first.eroded;
  const isWall = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && walls[y * width + x] === 1;

  for (const [dx, dy] of [
    [inX, inY],
    [u.x, u.y],
    [-u.x, -u.y],
  ]) {
    // 축 방향으로만 본다 (도면 벽은 가로·세로)
    const sx = Math.round(dx);
    const sy = Math.round(dy);
    if (Math.abs(sx) + Math.abs(sy) !== 1) continue;
    const across = (i: number) => (sx !== 0 ? Math.floor(i / width) : i % width);
    let lo = Infinity;
    let hi = -Infinity;
    for (const i of cells) {
      lo = Math.min(lo, across(i));
      hi = Math.max(hi, across(i));
    }
    // 현관 칸 가장자리에서 dx,dy 로 나가 만나는 얇은 벽 띠 (넘어가면 다시 빈 칸)
    const hits = new Map<number, [number, number]>(); // 가로 위치 → 벽 띠 [시작, 끝] (진행 방향 좌표)
    for (const i of cells) {
      const x0 = i % width;
      const y0 = Math.floor(i / width);
      const nx = x0 + sx;
      const ny = y0 + sy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height || !eroded[ny * width + nx]) continue;
      let x = nx;
      let y = ny;
      let k = 0;
      while (!isWall(x, y) && k <= r + 2) {
        x += sx;
        y += sy;
        k++;
      }
      if (!isWall(x, y)) continue;
      // 띠: 처음 만난 벽에서 STEP_MAX_CM 안의 마지막 벽 칸까지 (두 줄 단차는 사이가 잠깐 빈다).
      // 그 뒤 STEP_OPEN_CM 은 비어 있어야 한다 (두꺼운 벽이나 벽 덩어리가 아님)
      const maxT = Math.round(STEP_MAX_CM / cmPx);
      let last = 0;
      for (let t = 1; t <= maxT; t++) if (isWall(x + sx * t, y + sy * t)) last = t;
      let open = true;
      for (let t = last + 1; t <= last + Math.round(STEP_OPEN_CM / cmPx); t++) {
        const qx = x + sx * t;
        const qy = y + sy * t;
        if (qx < 0 || qy < 0 || qx >= width || qy >= height || walls[qy * width + qx]) {
          open = false;
          break;
        }
      }
      if (!open) continue;
      const start = sx !== 0 ? x : y;
      const end = start + (sx + sy) * last;
      hits.set(across(i), [Math.min(start, end), Math.max(start, end)]);
    }
    // 같은 자리에서 곧게 이어진 띠 중 가장 긴 것 (수납장 옆면처럼 다른 자리의 선과 섞지 않는다)
    const rows = [...hits.keys()].sort((p, q) => p - q);
    const drift = Math.max(1, Math.round(STEP_DRIFT_CM / cmPx));
    let best: number[] = [];
    let run: number[] = [];
    for (const p of rows) {
      const prev = run[run.length - 1];
      if (run.length && (p - prev > 2 || Math.abs(hits.get(p)![0] - hits.get(prev)![0]) > drift)) run = [];
      run.push(p);
      if (run.length > best.length) best = run;
    }
    if (best.length < Math.max(STEP_MIN_CM / cmPx, (hi - lo + 1) * STEP_SPAN)) continue;
    const cleared: number[] = [];
    const at = (p: number, q: number) => (sx !== 0 ? p * width + q : q * width + p);
    const clearRow = (p: number, [s0, e0]: [number, number]) => {
      for (let q = s0; q <= e0; q++) {
        const x = sx !== 0 ? q : p;
        const y = sx !== 0 ? p : q;
        if (!isWall(x, y)) continue;
        walls[at(p, q)] = 0;
        cleared.push(at(p, q));
      }
    };
    for (const p of best) clearRow(p, hits.get(p)!);
    // 현관 칸은 벽에서 r 떨어져 있으므로 띠 양 끝을 더 지운다. 띠 양옆이 벽(가로지르는 벽)이 되면 멈춘다
    const along = (x: number, y: number) => (sx !== 0 ? isWall(y, x) : isWall(x, y));
    for (const [from, step] of [
      [best[0], -1],
      [best[best.length - 1], 1],
    ] as const) {
      const band = hits.get(from)!;
      for (let k = 1; k <= r + 2; k++) {
        const p = from + step * k;
        const q0 = band[0] - 2;
        const q1 = band[1] + 2;
        if (along(q0, p) || along(q1, p)) break;
        clearRow(p, band);
      }
    }
    // 지워서 집 안과 이어졌으면 단차다. 아니면 되돌린다
    if (genkan().cells === null) return true;
    for (const i of cleared) walls[i] = 1;
  }
  return false;
}
