/**
 * 도면에 그려진 설비 찾기: 변기, 세면대, 부엌 개수대(싱크대), 붙박이 옷장·수납장, 세탁기 자리.
 *
 * 글자는 읽지 않고 모양으로 찾는다.
 * - 그릇(변기·세면기·개수대): 가는 선으로 둘러싸인 모서리가 둥근 작은 칸.
 *   긴 쪽 끝이 벽에 붙고 반대쪽 끝이 둥글면 변기다.
 *   긴 변(둥근 칸이면 아무 변)이 벽을 보고 앞에 조리대 선이 있으면 세면대나 개수대다.
 *   등이 닿는 벽은 가까운 벽 가운데 가장 길게 이어진 벽이다 (조리대 앞 선을 벽으로 잘못 잡은 도면이 있다).
 *   조리대가 1.1m 넘게 이어지거나 그릇이 깊으면(37cm 이상) 부엌 개수대로 본다.
 * - 상자(옷장·수납장·세탁기 자리): 벽에 사방이 막힌 작은 칸이나 선으로 그린 네모 칸.
 *   하늘색으로 칠했거나 옷걸이 봉(긴 변을 따라 가운데 그은 선)이 있으면 옷장(깊이 50cm 미만은 수납장),
 *   정사각형에 가깝고 세면대 가까이 있거나 안쪽에 테두리가 한 겹 더 있으면 세탁기 자리다.
 *   어느 것도 아니면(배관 자리 PS 등) 건너뛴다.
 * - 집 밖(발코니 등)에 있는 것은 버린다.
 *
 * 가는 선 도면은 조리대 앞 선, 옷장 앞 선, 세탁기 자리 테두리까지 벽으로 잡곤 한다.
 * clearFittingWalls 가 그 선을 벽에서 지워 3D에서 설비가 벽에 갇히지 않게 한다.
 */
import type { DoorShape } from "./doors";
import { cornerFill, labelCells, shapeMask, type Cells } from "./fixtures";
import type { Rect } from "./types";

const WALL = 1;
const WINDOW = 2;

export type FittingKind = "toilet" | "washbasin" | "sink" | "wardrobe" | "storage" | "washer";

/** 등이 향한 쪽 (가구 회전과 같다: 0 위, 90 오른쪽, 180 아래, 270 왼쪽) */
export type Facing = 0 | 90 | 180 | 270;

/**
 * 찾은 설비.
 * box: 가구를 놓을 네모 (도면 픽셀). back: 등(벽)이 향한 쪽.
 * clear: 3D에서 설비를 가두지 않게 벽에서 지울 네모들 (도면 픽셀)
 */
export type Fitting = { kind: FittingKind; box: Rect; back: Facing; clear: Rect[] };

/** 그릇 칸 크기 cm */
const BOWL_SHORT_CM = [22, 62] as const;
const BOWL_LONG_CM = [26, 90] as const;
const BOWL_RATIO_MAX = 2.6;
/** 그릇 모양: 바깥 네모를 이 범위만큼 채운다 (둥근 모서리) */
const BOWL_FILL = [0.6, 0.97] as const;
/** 모서리 정사각형(짧은 변 비율)을 칸이 이 아래로 채우면 둥근 모서리 */
const CORNER_Q = 0.2;
const ROUND_MAX = 0.82;
/** 변기: 길쭉하고 뒤(벽)까지 가깝고 앞은 트였다 */
const TOILET_RATIO_MIN = 1.15;
/** 변기 그릇 폭, 뒤 벽에서 그릇 앞 끝까지 */
const TOILET_BOWL_WIDTH_CM = [28, 50] as const;
const TOILET_REACH_CM = [50, 90] as const;
const TOILET_BACK_CM = 35;
const TOILET_FRONT_OPEN_CM = 25;
const TOILET_DEPTH_CM = [55, 80] as const;
const TOILET_WIDTH_CM = [36, 48] as const;
/** 세면기·개수대: 등이 닿는 벽까지 */
const BASIN_BACK_CM = 50;
/** 그릇 앞에서 조리대 앞 선까지 */
const COUNTER_FRONT_CM = 35;
/** 조리대를 따라갈 최대 길이, 끊긴 앞 선을 봐주는 길이, 가로막는 선으로 볼 비율 */
const COUNTER_MAX_CM = 300;
const COUNTER_FRONT_GAP_CM = 15;
const COUNTER_CLOSE = 0.75;
/** 조리대가 이보다 길면 부엌 개수대 */
const KITCHEN_MIN_CM = 120;
/** 변기 앞으로 조리대 선을 찾아볼 거리 */
const TOILET_AHEAD_CM = 25;
/** 그릇 모양을 뒤집어 겹쳐 본 비율 (좌우나 위아래 가운데 큰 쪽) */
const BOWL_SYMMETRY = 0.88;
/** 그릇이 든 작은 상자 (세면대 상자, 세탁기 자리): 넓이 m², 긴 변·짧은 변 cm */
const BOXED_AREA_M2 = 0.85;
const BOXED_LONG_CM = 100;
const BOXED_SHORT_CM = 40;
/** 세탁기 통: 상자 가운데에서 이 비율 안, 상자 짧은 변의 이 비율 이상 */
const DRUM_OFFSET = 0.15;
const DRUM_SIZE = 0.5;
/** 둥근 작은 칸(화구 등): 크기 cm, 길이 비, 바깥 네모를 채우는 비율 */
const ROUND_CM = [10, 45] as const;
const ROUND_RATIO_MAX = 1.2;
const ROUND_FILL = [0.66, 0.9] as const;
/** 조리대 앞 선이 그릇 양옆으로 이만큼 더 이어지고, 그 구간을 이 비율 넘게 덮어야 한다 */
const COUNTER_BEYOND_CM = 4;
const COUNTER_FRONT_COVER = 0.85;
/** 조리대 안에 화구가 이만큼 있으면 부엌 */
const KITCHEN_BURNERS = 2;
/** 그릇 둘레가 이 비율 넘게 벽에 닿으면 벽 상자다 */
const BOWL_WALL_RIM_MAX = 0.5;
const OBJECT_WALL_RIM_MAX = 0.3;
const BOWL_WALL_NEAR_CM = 4;
/** 그릇 변이 벽에 이만큼 붙었으면 맞닿은 것 */
const BOWL_SNUG_CM = 3;
/** 벽 길이를 잴 때 벽 두께 방향으로 봐주는 칸 수, 끊김 */
const RUN_SLACK = 2;
const RUN_MAX_CM = 400;
/** 가까운 벽 가운데 이 비율 넘게 긴 벽이면 그쪽을 등으로 본다 */
const RUN_PREFER = 1.3;

/** 상자 칸 크기 cm */
const BOX_SHORT_CM = [28, 110] as const;
const BOX_LONG_CM = [45, 320] as const;
const BOX_AREA_MAX_M2 = 3.5;
/** 벽 칸 / 선 칸이 바깥 네모를 이만큼 채워야 네모 상자다 */
const REGION_FILL_MIN = 0.8;
const CELL_FILL_MIN = 0.9;
const CELL_CORNER_MIN = 0.85;
/** 하늘색 칸 비율, 옷걸이 봉 선 */
const BLUE_SHARE = 0.3;
const ROD_COVER = 0.4;
const ROD_SPAN = 0.7;
const ROD_GAP_CM = 6;
/** 옷장 깊이: 이보다 얕으면 수납장. 옷장 가구 깊이 상한 */
const WARDROBE_MIN_DEPTH_CM = 50;
const WARDROBE_DEPTH_CM = 65;
/** 세탁기 자리: 정사각형에 가까운 칸, 세면대에서 이만큼 안 */
const WASHER_SIDE_CM = [48, 90] as const;
const WASHER_RATIO_MAX = 1.45;
const WASHER_NEAR_BASIN_CM = 250;
/** 그릇 칸이 이보다 크면(짧은 변) 세탁기 받침 */
const WASHER_BOWL_CM = 50;
/** 상자 테두리로 볼 벽 띠 두께 상한 */
const OUTLINE_MAX_CM = 12;
/** 상자 앞이 트였는지 볼 거리, 트였다고 볼 최소 거리 */
const FRONT_LOOK_CM = 80;
const FRONT_OPEN_CM = 30;
/** 테두리 너머 칸이 이 넓이(m²) 이상이어야 방으로 보고 테두리를 지운다 */
const BEYOND_ROOM_M2 = 1.2;

type Dir = { dx: number; dy: number; deg: Facing };
const DIRS: Dir[] = [
  { dx: 0, dy: -1, deg: 0 },
  { dx: 1, dy: 0, deg: 90 },
  { dx: 0, dy: 1, deg: 180 },
  { dx: -1, dy: 0, deg: 270 },
];
const opposite = (d: Facing) => ((d + 180) % 360) as Facing;

type Box = { x0: number; y0: number; x1: number; y1: number };
const rectOf = (b: Box): Rect => ({ x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 });

/**
 * 설비를 찾는다. mask 는 바꾸지 않는다.
 * dark: 가는 선 지도 (fixtures.darkLines). avoid: 이미 찾은 욕조 자리.
 * outside: 집 밖 칸 (floor.findAreas). 집 밖의 설비는 버린다.
 */
export function findFittings(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number,
  cmPx: number,
  dark: Uint8Array,
  avoid: Rect[] = [],
  doors: DoorShape[] = [],
  outside: Uint8Array | null = null,
): Fitting[] {
  if (!(cmPx > 0)) return [];
  const found: Fitting[] = [];
  const keep = (f: Fitting) => {
    const cx = Math.round(f.box.x + f.box.w / 2);
    const cy = Math.round(f.box.y + f.box.h / 2);
    if (outside && cx >= 0 && cy >= 0 && cx < width && cy < height && outside[cy * width + cx]) return;
    if ([...avoid, ...found.map((g) => g.box)].some((a) => overlapArea(a, f.box) > 0.3 * Math.min(a.w * a.h, f.box.w * f.box.h))) return;
    found.push(f);
  };
  const cells = labelCells(dark, width, height);
  const regions = labelRegions(mask, width, height);
  const roomArea = (x: number, y: number) => regions.boxes[regions.label[y * width + x]]?.area ?? 0;
  const bowls = findBowls(mask, width, height, cmPx, dark, cells, regions, doors, roomArea);
  for (const f of bowls.fittings) keep(f);
  const basins = found.filter((f) => f.kind === "washbasin").map((f) => f.box);
  for (const f of findBoxes(rgba, mask, width, height, cmPx, dark, cells, regions, doors, basins, bowls.objects, roomArea)) keep(f);
  return found;
}

// ---------------------------------------------------------------------------
// 그릇: 변기, 세면대, 개수대
// ---------------------------------------------------------------------------

/** 둥근 작은 칸 (화구·그릇): 가운데와 크기 */
type Round = { x: number; y: number; size: number };

/**
 * 그릇 칸을 찾아 변기·세면대·개수대로 나눈다.
 * objects: 그릇처럼 둥근 것이 그려진 자리 (붙박이장 상자에서 뺀다)
 */
function findBowls(
  mask: Uint8Array,
  width: number,
  height: number,
  cmPx: number,
  dark: Uint8Array,
  cells: Cells,
  regions: Regions,
  doors: DoorShape[],
  roomArea: (x: number, y: number) => number,
) {
  const px = (cm: number) => cm / cmPx;
  const fittings: Fitting[] = [];
  const objects: Rect[] = [];
  const limit = Math.round(px(Math.max(TOILET_FRONT_OPEN_CM, BASIN_BACK_CM)));
  // 둥근 작은 칸: 조리대의 화구는 비슷한 원이 둘 셋 나란히 있다
  const rounds: Round[] = [];
  for (let id = 1; id < cells.boxes.length; id++) {
    const b = cells.boxes[id];
    const w = b.x1 - b.x0 + 1;
    const h = b.y1 - b.y0 + 1;
    const short = Math.min(w, h);
    if (Math.max(w, h) / short > ROUND_RATIO_MAX || short < px(ROUND_CM[0]) || short > px(ROUND_CM[1])) continue;
    const fill = b.area / (w * h);
    if (fill < ROUND_FILL[0] || fill > ROUND_FILL[1]) continue;
    rounds.push({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, size: (w + h) / 2 });
  }
  const twin = (r: Round) => rounds.some((o) => o !== r && Math.abs(o.size - r.size) <= r.size * 0.3 && Math.hypot(o.x - r.x, o.y - r.y) <= r.size * 2.2);
  for (let id = 1; id < cells.boxes.length; id++) {
    const b = cells.boxes[id];
    const w = b.x1 - b.x0 + 1;
    const h = b.y1 - b.y0 + 1;
    const short = Math.min(w, h);
    const long = Math.max(w, h);
    if (short < px(BOWL_SHORT_CM[0]) || short > px(BOWL_SHORT_CM[1]) || long < px(BOWL_LONG_CM[0]) || long > px(BOWL_LONG_CM[1])) continue;
    if (long / short > BOWL_RATIO_MAX) continue;
    if (b.x0 <= 0 || b.y0 <= 0 || b.x1 >= width - 1 || b.y1 >= height - 1) continue;
    const shape = shapeMask(cells.label, width, height, id, b);
    // 글자처럼 구멍이 많은 칸은 아니다
    if (b.area < shape.area * 0.6) continue;
    const fill = shape.area / (w * h);
    if (fill < BOWL_FILL[0] || fill > BOWL_FILL[1]) continue;
    const [tl, tr, bl, br] = cornerFill(shape.inside, w, h, Math.max(2, Math.round(short * CORNER_Q)));
    if ([tl, tr, bl, br].filter((v) => v <= ROUND_MAX).length < 2) continue;
    // 그릇은 좌우나 위아래가 대칭이다 (계단 칸처럼 비스듬히 잘린 칸은 아니다)
    if (Math.max(...mirror(shape.inside, w, h)) < BOWL_SYMMETRY) continue;
    // 안에 둥근 것이 둘 넘게 그려진 칸은 가스레인지다
    const inner = rounds.filter((r) => r.x > b.x0 && r.x < b.x1 && r.y > b.y0 && r.y < b.y1 && r.size < short * 0.6).length;
    if (inner >= KITCHEN_BURNERS) continue;
    // 벽으로 둘러싸인 칸은 그릇이 아니라 벽 상자다 (세탁기 자리 등)
    const rim = wallRim(mask, width, height, shape.inside, b, Math.max(3, Math.round(px(BOWL_WALL_NEAR_CM))));
    // 벽에 거의 닿지 않은 둥근 그림은 상자 안의 물건이다 (그런 상자는 붙박이장이 아니다)
    if (rim <= OBJECT_WALL_RIM_MAX) objects.push(rectOf(b));
    if (rim > BOWL_WALL_RIM_MAX) continue;
    // 방향마다 그릇 변에서 벽까지 거리 (px, 없으면 Infinity)
    const gap = DIRS.map((d) => wallGap(mask, width, height, b, d, limit));
    // 마주 보는 두 변이 다 벽에 붙은 칸은 벽 사이를 나눈 칸이다 (세탁기 자리 위아래 등)
    const snug = gap.map((g) => g <= px(BOWL_SNUG_CM));
    if ((snug[0] && snug[2]) || (snug[1] && snug[3])) continue;
    // 벽으로 막힌 작은 상자 안의 그릇: 가운데 둥근 통이면 세탁기, 아니면 세면대
    const boxed = inBox(mask, b, regions, doors, width, height, px, roomArea);
    if (boxed) {
      fittings.push(boxed);
      continue;
    }
    // 나란한 원 가운데 하나면 화구다
    const me: Round = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, size: (w + h) / 2 };
    if (long / short <= ROUND_RATIO_MAX && twin(rounds.find((r) => r.x === me.x && r.y === me.y) ?? me)) continue;
    const horizontal = w >= h;
    // 긴 쪽 두 끝 (DIRS 번호)과 그 끝의 두 모서리
    const ends = horizontal
      ? [
          { dir: 3, corners: [tl, bl] },
          { dir: 1, corners: [tr, br] },
        ]
      : [
          { dir: 0, corners: [tl, tr] },
          { dir: 2, corners: [bl, br] },
        ];
    // 0) 크고 정사각형에 가까운 칸은 세탁기 받침이다 (세면기·개수대 그릇은 이보다 작다)
    if (long / short <= WASHER_RATIO_MAX && short >= px(WASHER_BOWL_CM) && long <= px(WASHER_SIDE_CM[1])) {
      const back = backWall(mask, width, height, b, gap, px(BASIN_BACK_CM), px);
      fittings.push({ kind: "washer", box: rectOf(b), back: back >= 0 ? DIRS[back].deg : 0, clear: [] });
      continue;
    }
    // 1) 길쭉하고 긴 쪽 끝이 벽에 붙고 앞이 트였으면 (조리대 선이 앞을 가로지르지 않으면) 변기
    const toilet = asToilet(b, ends, gap, long / short, px);
    if (toilet && !lineAhead(dark, width, height, b, toilet.back, px)) {
      fittings.push(toilet);
      continue;
    }
    // 2) 긴 변 뒤에 벽이 있고 앞에 조리대 선이 있으면 세면대·개수대 (둥근 그릇은 아무 변이나)
    const round = long / short < TOILET_RATIO_MIN;
    const sideGap = gap.map((g, k) => (round || (horizontal ? k === 0 || k === 2 : k === 1 || k === 3) ? g : Infinity));
    const side = backWall(mask, width, height, b, sideGap, px(BASIN_BACK_CM), px);
    const first = side >= 0 ? asBasin(mask, width, height, dark, b, side, gap[side], px, rounds) : null;
    if (first) {
      fittings.push(first);
      continue;
    }
    // 3) 길쭉한 그릇: 가까운 벽 가운데 가장 길게 이어진 벽을 등으로 세면대·개수대
    if (round) continue;
    const back = backWall(mask, width, height, b, gap, px(BASIN_BACK_CM), px);
    if (back < 0 || back === side) continue;
    // 긴 쪽 끝이 등이면 세면기가 아니라 변기 모양이다 (변기로도 맞지 않았으니 건너뛴다)
    if (ends.some((e) => e.dir === back)) continue;
    const basin = asBasin(mask, width, height, dark, b, back, gap[back], px, rounds);
    if (basin) fittings.push(basin);
  }
  return { fittings, objects };
}

/**
 * 그릇 앞(back 반대쪽)으로 TOILET_AHEAD_CM 안에 그릇보다 넓게 가로지르는 선이 있는지 (조리대 앞 선).
 * 변기 앞은 트여 있고, 조리대에 놓인 길쭉한 세면기는 앞에 선이 있다
 */
function lineAhead(dark: Uint8Array, width: number, height: number, b: Box, back: Facing, px: (cm: number) => number) {
  const d = DIRS[DIRS.findIndex((x) => x.deg === opposite(back))];
  const across = d.dx !== 0; // 앞이 좌우면 선은 세로
  const lo = (across ? b.y0 : b.x0) - Math.round(px(COUNTER_BEYOND_CM));
  const hi = (across ? b.y1 : b.x1) + Math.round(px(COUNTER_BEYOND_CM));
  const tip = d.dx ? (d.dx > 0 ? b.x1 : b.x0) : d.dy > 0 ? b.y1 : b.y0;
  const sign = d.dx || d.dy;
  // 그릇 테두리를 건너뛴다
  let z = tip + sign;
  const mid = Math.round((lo + hi) / 2);
  const at = (z: number, a: number) => (across ? a * width + z : z * width + a);
  const inside = (z: number, a: number) => (across ? z >= 0 && z < width && a >= 0 && a < height : z >= 0 && z < height && a >= 0 && a < width);
  for (let k = 0; k < px(OUTLINE_MAX_CM) && inside(z, mid) && dark[at(z, mid)]; k++) z += sign;
  for (let k = 0; k < px(TOILET_AHEAD_CM); k++, z += sign) {
    let on = 0;
    let n = 0;
    for (let a = lo; a <= hi; a++) {
      if (!inside(z, a)) continue;
      n++;
      if (dark[at(z, a)]) on++;
    }
    if (n && on >= n * COUNTER_FRONT_COVER) return true;
  }
  return false;
}

/** 모양을 좌우로, 위아래로 뒤집어 겹친 비율 [좌우, 위아래] */
function mirror(inside: Uint8Array, w: number, h: number) {
  let n = 0;
  let lr = 0;
  let ud = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!inside[y * w + x]) continue;
      n++;
      if (inside[y * w + (w - 1 - x)]) lr++;
      if (inside[(h - 1 - y) * w + x]) ud++;
    }
  return n ? [lr / n, ud / n] : [0, 0];
}

/**
 * 그릇이 벽으로 막힌 작은 상자 안에 있으면: 상자 가운데 큰 둥근 통이면 세탁기, 아니면 세면대 (상자 전체).
 * 그런 상자가 아니면 null
 */
function inBox(
  mask: Uint8Array,
  b: Box,
  regions: Regions,
  doors: DoorShape[],
  width: number,
  height: number,
  px: (cm: number) => number,
  roomArea: (x: number, y: number) => number,
): Fitting | null {
  const cx = Math.round((b.x0 + b.x1) / 2);
  const cy = Math.round((b.y0 + b.y1) / 2);
  const id = regions.label[cy * width + cx];
  const r = regions.boxes[id];
  if (!id || !r) return null;
  const rw = r.x1 - r.x0 + 1;
  const rh = r.y1 - r.y0 + 1;
  const rShort = Math.min(rw, rh);
  const rLong = Math.max(rw, rh);
  if (r.area > BOXED_AREA_M2 * 10000 * px(1) ** 2 || rLong > px(BOXED_LONG_CM) || rShort < px(BOXED_SHORT_CM)) return null;
  if (r.area < rw * rh * REGION_FILL_MIN || r.x0 <= 0 || r.y0 <= 0 || r.x1 >= width - 1 || r.y1 >= height - 1) return null;
  if (doors.some((d) => touchesBox(d, r, px(6)))) return null;
  const slack = px(2);
  if (b.x0 < r.x0 - slack || b.x1 > r.x1 + slack || b.y0 < r.y0 - slack || b.y1 > r.y1 + slack) return null;
  const bw = b.x1 - b.x0 + 1;
  const bh = b.y1 - b.y0 + 1;
  const round = Math.max(bw, bh) / Math.min(bw, bh) <= ROUND_RATIO_MAX;
  const centered = Math.abs(cx - (r.x0 + r.x1) / 2) <= rShort * DRUM_OFFSET && Math.abs(cy - (r.y0 + r.y1) / 2) <= rShort * DRUM_OFFSET;
  const square = rLong / rShort <= WASHER_RATIO_MAX && rShort >= px(WASHER_SIDE_CM[0]) && rLong <= px(WASHER_SIDE_CM[1]);
  const washer = round && centered && square && Math.min(bw, bh) >= rShort * DRUM_SIZE;
  const open = openSide(mask, width, height, r, px, roomArea, "any", washer);
  if (!open) return null;
  return { kind: washer ? "washer" : "washbasin", box: rectOf(r), back: open.back, clear: open.clear };
}

/** 칸 둘레 칸 가운데 바로 바깥(r 칸 안)이 벽인 비율 */
function wallRim(mask: Uint8Array, width: number, height: number, inside: Uint8Array, b: Box, r: number) {
  const w = b.x1 - b.x0 + 1;
  const h = b.y1 - b.y0 + 1;
  let edge = 0;
  let walled = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!inside[y * w + x]) continue;
      const out = (xx: number, yy: number) => xx < 0 || yy < 0 || xx >= w || yy >= h || !inside[yy * w + xx];
      if (!(out(x - 1, y) || out(x + 1, y) || out(x, y - 1) || out(x, y + 1))) continue;
      edge++;
      let hit = false;
      for (let dy = -r; dy <= r && !hit; dy++)
        for (let dx = -r; dx <= r && !hit; dx++) {
          const gx = b.x0 + x + dx;
          const gy = b.y0 + y + dy;
          if (gx < 0 || gy < 0 || gx >= width || gy >= height) continue;
          const v = mask[gy * width + gx];
          if (v === WALL || v === WINDOW) hit = true;
        }
      if (hit) walled++;
    }
  return edge ? walled / edge : 0;
}

/**
 * 등이 닿는 벽: limit 안의 벽 가운데 가장 길게 이어진 벽 (비슷하면 가까운 벽). 없으면 -1.
 * 조리대 앞 선을 벽으로 잡은 도면에서도 집의 벽(더 길다)을 등으로 고른다.
 */
function backWall(mask: Uint8Array, width: number, height: number, b: Box, gap: number[], limit: number, px: (cm: number) => number) {
  const sides = [0, 1, 2, 3]
    .filter((k) => gap[k] <= limit)
    .map((k) => ({ k, gap: gap[k], run: wallRun(mask, width, height, b, DIRS[k], gap[k], px) }));
  if (!sides.length) return -1;
  sides.sort((p, q) => p.gap - q.gap);
  let best = sides[0];
  for (const s of sides.slice(1)) if (s.run > best.run * RUN_PREFER) best = s;
  return best.k;
}

/** 칸 가운데에서 d 쪽으로 gap 칸 떨어진 벽이 벽을 따라 얼마나 길게 이어지는지 (칸 수) */
function wallRun(mask: Uint8Array, width: number, height: number, b: Box, d: Dir, gap: number, px: (cm: number) => number) {
  const cx = Math.round((b.x0 + b.x1) / 2);
  const cy = Math.round((b.y0 + b.y1) / 2);
  // 벽에 닿은 첫 칸 (깊이 좌표)
  const depth = d.dx ? (d.dx > 0 ? b.x1 + gap : b.x0 - gap) : d.dy > 0 ? b.y1 + gap : b.y0 - gap;
  const start = d.dx ? cy : cx;
  const max = Math.round(px(RUN_MAX_CM));
  const on = (a: number) => {
    for (let s = 0; s <= RUN_SLACK * 2; s++) {
      const z = depth + (d.dx ? d.dx : d.dy) * (s - RUN_SLACK);
      const x = d.dx ? z : a;
      const y = d.dx ? a : z;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const v = mask[y * width + x];
      if (v === WALL || v === WINDOW) return true;
    }
    return false;
  };
  let run = 1;
  for (const step of [-1, 1]) {
    let miss = 0;
    for (let k = 1; k <= max; k++) {
      if (on(start + step * k)) (run += miss + 1), (miss = 0);
      else if (++miss > RUN_SLACK) break;
    }
  }
  return run;
}

/** 길쭉하고, 한쪽 끝이 벽 가까이 있고, 반대쪽 끝 두 모서리가 둥글고 앞이 트였으면 변기 */
function asToilet(b: Box, ends: { dir: number; corners: number[] }[], gap: number[], ratio: number, px: (cm: number) => number): Fitting | null {
  if (ratio < TOILET_RATIO_MIN) return null;
  const width = Math.min(b.x1 - b.x0 + 1, b.y1 - b.y0 + 1);
  if (width < px(TOILET_BOWL_WIDTH_CM[0]) || width > px(TOILET_BOWL_WIDTH_CM[1])) return null;
  const [e0, e1] = gap[ends[0].dir] <= gap[ends[1].dir] ? ends : [ends[1], ends[0]];
  const backGap = gap[e0.dir];
  if (!(backGap <= px(TOILET_BACK_CM))) return null;
  if (!(gap[e1.dir] >= px(TOILET_FRONT_OPEN_CM))) return null;
  if (!e1.corners.every((v) => v <= ROUND_MAX)) return null;
  const back = DIRS[e0.dir];
  // 뒤 벽 면(벽 바로 앞 칸)에서 그릇 앞 끝까지가 변기 깊이
  const horizontalBack = back.dx !== 0;
  const sign = horizontalBack ? back.dx : back.dy;
  const tip = horizontalBack ? (sign > 0 ? b.x0 : b.x1) : sign > 0 ? b.y0 : b.y1;
  const wallFace = horizontalBack ? (sign > 0 ? b.x1 + backGap - 1 : b.x0 - backGap + 1) : sign > 0 ? b.y1 + backGap - 1 : b.y0 - backGap + 1;
  const reach = Math.abs(tip - wallFace) + 1;
  // 물탱크를 따로 그렸으면 그릇 뒤에 탱크 자리가 있다. 벽에서 앞 끝까지가 변기 길이에 맞아야 한다
  if (reach < px(TOILET_REACH_CM[0]) || reach > px(TOILET_REACH_CM[1])) return null;
  const depth = clamp(reach, px(TOILET_DEPTH_CM[0]), px(TOILET_DEPTH_CM[1]));
  const w = clamp(width + px(4), px(TOILET_WIDTH_CM[0]), px(TOILET_WIDTH_CM[1]));
  const mid = horizontalBack ? (b.y0 + b.y1) / 2 : (b.x0 + b.x1) / 2;
  const box = spanRect(horizontalBack, wallFace, wallFace - sign * (depth - 1), mid - w / 2, mid + w / 2);
  return { kind: "toilet", box: roundRect(box), back: back.deg, clear: [] };
}

/**
 * 세면기·개수대: 등 쪽 벽 면에서 앞쪽 조리대 선까지를 조리대 깊이로 보고,
 * 조리대를 따라 양쪽으로 가로막는 선이나 벽이 나올 때까지 넓힌다.
 */
function asBasin(
  mask: Uint8Array,
  width: number,
  height: number,
  dark: Uint8Array,
  b: Box,
  backIdx: number,
  backGap: number,
  px: (cm: number) => number,
  rounds: Round[],
): Fitting | null {
  const back = DIRS[backIdx];
  const horizontalBack = back.dx !== 0; // 등이 좌우: 조리대는 세로로 뻗는다
  const sign = horizontalBack ? back.dx : back.dy; // 등 쪽 부호
  // 깊이 축 좌표: 등 쪽 벽 면 (벽 바로 앞 칸)
  const wallFace = horizontalBack ? (sign > 0 ? b.x1 + backGap - 1 : b.x0 - backGap + 1) : sign > 0 ? b.y1 + backGap - 1 : b.y0 - backGap + 1;
  const bowlFront = horizontalBack ? (sign > 0 ? b.x0 : b.x1) : sign > 0 ? b.y0 : b.y1;
  const spanLo = horizontalBack ? b.y0 : b.x0;
  const spanHi = horizontalBack ? b.y1 : b.x1;
  const at = (depth: number, along: number) => (horizontalBack ? along * width + depth : depth * width + along);
  const inside = (depth: number, along: number) =>
    horizontalBack ? depth >= 0 && depth < width && along >= 0 && along < height : depth >= 0 && depth < height && along >= 0 && along < width;

  // 앞 선: 그릇 테두리를 지나 빈 칸 뒤 처음 나오는 선 (세 군데에서 재어 비슷하면)
  const fronts: { from: number; to: number }[] = [];
  for (const t of [0.3, 0.5, 0.7]) {
    const along = Math.round(spanLo + (spanHi - spanLo) * t);
    let d = bowlFront - sign; // 그릇 칸 바로 앞 (테두리)
    let k = 0;
    const limit = px(COUNTER_FRONT_CM);
    while (k < limit && inside(d, along) && dark[at(d, along)]) (d -= sign), k++; // 그릇 테두리
    while (k < limit && inside(d, along) && !dark[at(d, along)]) (d -= sign), k++; // 빈 칸
    if (k >= limit || !inside(d, along)) continue;
    const from = d;
    let n = 0;
    while (n < px(OUTLINE_MAX_CM) && inside(d, along) && dark[at(d, along)]) (d -= sign), n++;
    fronts.push({ from, to: d + sign });
  }
  fronts.sort((p, q) => sign * (q.from - p.from));
  const front = fronts.length >= 2 && Math.abs(fronts[0].from - fronts[fronts.length - 1].from) <= px(3) ? fronts[Math.floor(fronts.length / 2)] : null;

  // 조리대 선이 없으면 세면대가 아니다 (그릇만 그린 것은 변기일 수 있다)
  if (!front) return null;

  // 조리대 깊이 구간: 벽 면부터 앞 선 바로 안쪽까지
  const lo = Math.min(wallFace, front.from + sign);
  const hi = Math.max(wallFace, front.from + sign);
  const frontLo = Math.min(front.from, front.to);
  const frontHi = Math.max(front.from, front.to);
  const crossClosed = (along: number) => {
    let d = 0;
    let wall = 0;
    for (let z = lo; z <= hi; z++) {
      const i = at(z, along);
      if (dark[i]) d++;
      if (mask[i] === WALL || mask[i] === WINDOW) wall++;
    }
    const n = hi - lo + 1;
    return d >= n * COUNTER_CLOSE || wall >= n * 0.3;
  };
  const frontOn = (along: number) => {
    for (let z = frontLo - 1; z <= frontHi + 1; z++) if (inside(z, along) && dark[at(z, along)]) return true;
    return false;
  };
  // 앞 선은 그릇 양옆으로 더 이어진 곧은 선이어야 한다 (글자나 다른 그림이 아니다)
  {
    const m = Math.round(px(COUNTER_BEYOND_CM));
    let on = 0;
    for (let a = spanLo - m; a <= spanHi + m; a++) if (frontOn(a)) on++;
    if (on < (spanHi - spanLo + 1 + 2 * m) * COUNTER_FRONT_COVER) return null;
  }
  const maxLen = px(COUNTER_MAX_CM);
  const extend = (from: number, step: number) => {
    let a = from;
    let miss = 0;
    while (inside(lo, a + step) && Math.abs(a + step - from) <= maxLen) {
      const next = a + step;
      if (crossClosed(next)) break;
      if (!frontOn(next)) {
        if (++miss > px(COUNTER_FRONT_GAP_CM)) {
          a -= step * (miss - 1);
          break;
        }
      } else miss = 0;
      a = next;
    }
    return a;
  };
  const a0 = extend(spanLo, -1);
  const a1 = extend(spanHi, 1);
  const length = a1 - a0 + 1;
  if (length > maxLen) return null;
  const box = roundRect(spanRect(horizontalBack, wallFace, front.to, a0, a1));
  const burners = rounds.filter((r) => r.x >= box.x && r.x < box.x + box.w && r.y >= box.y && r.y < box.y + box.h && r.size < Math.min(b.x1 - b.x0, b.y1 - b.y0)).length;
  const kind: FittingKind = length >= px(KITCHEN_MIN_CM) || burners >= KITCHEN_BURNERS ? "sink" : "washbasin";
  return { kind, box, back: back.deg, clear: [box] };
}

/** 깊이 구간 [d0, d1] 과 따라가는 구간 [a0, a1] 으로 네모를 만든다 */
function spanRect(horizontalBack: boolean, d0: number, d1: number, a0: number, a1: number): Rect {
  const dl = Math.min(d0, d1);
  const dh = Math.max(d0, d1);
  const al = Math.min(a0, a1);
  const ah = Math.max(a0, a1);
  return horizontalBack ? { x: dl, y: al, w: dh - dl + 1, h: ah - al + 1 } : { x: al, y: dl, w: ah - al + 1, h: dh - dl + 1 };
}

/** 칸의 한 변에서 바깥으로 벽(벽·창문)까지 칸 수: 변의 1/4·1/2·3/4 자리의 가운뎃값. 못 찾으면 Infinity */
function wallGap(mask: Uint8Array, width: number, height: number, b: Box, d: Dir, limit: number) {
  const got: number[] = [];
  for (const t of [0.25, 0.5, 0.75]) {
    let x = d.dx ? (d.dx > 0 ? b.x1 : b.x0) : Math.round(b.x0 + (b.x1 - b.x0) * t);
    let y = d.dy ? (d.dy > 0 ? b.y1 : b.y0) : Math.round(b.y0 + (b.y1 - b.y0) * t);
    let hit = Infinity;
    for (let k = 1; k <= limit; k++) {
      x += d.dx;
      y += d.dy;
      if (x < 0 || y < 0 || x >= width || y >= height) break;
      const v = mask[y * width + x];
      if (v === WALL || v === WINDOW) {
        hit = k;
        break;
      }
    }
    got.push(hit);
  }
  got.sort((a, c) => a - c);
  return got[1];
}

// ---------------------------------------------------------------------------
// 상자: 옷장, 수납장, 세탁기 자리
// ---------------------------------------------------------------------------

/** 상자 후보: 바깥 네모와 칸에 드는지 */
type Candidate = { b: Box; inside: (x: number, y: number) => boolean };

function findBoxes(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number,
  cmPx: number,
  dark: Uint8Array,
  cells: Cells,
  region: Regions,
  doors: DoorShape[],
  basins: Rect[],
  objects: Rect[],
  roomArea: (x: number, y: number) => number,
): Fitting[] {
  const px = (cm: number) => cm / cmPx;
  const sized = (b: Box) => {
    const w = b.x1 - b.x0 + 1;
    const h = b.y1 - b.y0 + 1;
    const short = Math.min(w, h);
    const long = Math.max(w, h);
    return (
      short >= px(BOX_SHORT_CM[0]) &&
      short <= px(BOX_SHORT_CM[1]) &&
      long >= px(BOX_LONG_CM[0]) &&
      long <= px(BOX_LONG_CM[1]) &&
      w * h <= (BOX_AREA_MAX_M2 * 10000) / (cmPx * cmPx) &&
      b.x0 > 0 &&
      b.y0 > 0 &&
      b.x1 < width - 1 &&
      b.y1 < height - 1
    );
  };
  const candidates: Candidate[] = [];

  // 1) 벽에 사방이 막힌 칸 (문이 달린 칸은 작은 방이다)
  for (let id = 1; id < region.boxes.length; id++) {
    const r = region.boxes[id];
    if (!sized(r) || r.area < (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1) * REGION_FILL_MIN) continue;
    if (doors.some((d) => touchesBox(d, r, px(6)))) continue;
    if (holdsObject(r, objects)) continue;
    candidates.push({ b: r, inside: (x, y) => region.label[y * width + x] === id });
  }
  // 2) 선으로 그린 네모 칸 (벽으로 잡히지 않은 옷장)
  for (let id = 1; id < cells.boxes.length; id++) {
    const c = cells.boxes[id];
    if (!sized(c)) continue;
    const w = c.x1 - c.x0 + 1;
    const h = c.y1 - c.y0 + 1;
    const shape = shapeMask(cells.label, width, height, id, c);
    if (shape.area < w * h * CELL_FILL_MIN) continue;
    if (cornerFill(shape.inside, w, h, Math.max(2, Math.round(Math.min(w, h) * CORNER_Q))).some((v) => v < CELL_CORNER_MIN)) continue;
    const rect = rectOf(c);
    if (holdsObject(c, objects)) continue;
    if (candidates.some((k) => overlapArea(rectOf(k.b), rect) > 0.5 * Math.min(area(rectOf(k.b)), area(rect)))) continue;
    candidates.push({ b: c, inside: (x, y) => shape.inside[(y - c.y0) * w + (x - c.x0)] === 1 });
  }

  const out: Fitting[] = [];
  for (const cand of candidates) {
    const f = fitBox(rgba, mask, width, height, dark, cand, basins, px, roomArea);
    if (f) out.push(f);
  }
  return out;
}

/** 상자 안에 그릇처럼 둥근 것이 그려져 있는지 (세면대 상자 등은 붙박이장이 아니다) */
function holdsObject(b: Box, objects: Rect[]) {
  const area = (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1);
  return objects.some((o) => {
    const cx = o.x + o.w / 2;
    const cy = o.y + o.h / 2;
    return cx >= b.x0 && cx <= b.x1 && cy >= b.y0 && cy <= b.y1 && o.w * o.h < area * 0.6;
  });
}

type Regions = { label: Int32Array; boxes: (Box & { area: number })[] };

/** 벽·창문이 아닌 칸을 4방향으로 이어 번호를 붙인다 */
function labelRegions(mask: Uint8Array, width: number, height: number): Regions {
  const n = width * height;
  const label = new Int32Array(n);
  const boxes: (Box & { area: number })[] = [{ x0: 0, y0: 0, x1: -1, y1: -1, area: 0 }];
  const stack = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (mask[s] || label[s]) continue;
    const id = boxes.length;
    const b = { x0: width, y0: height, x1: -1, y1: -1, area: 0 };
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
      if (x > 0 && !mask[i - 1] && !label[i - 1]) (label[i - 1] = id), (stack[top++] = i - 1);
      if (x < width - 1 && !mask[i + 1] && !label[i + 1]) (label[i + 1] = id), (stack[top++] = i + 1);
      if (y > 0 && !mask[i - width] && !label[i - width]) (label[i - width] = id), (stack[top++] = i - width);
      if (y < height - 1 && !mask[i + width] && !label[i + width]) (label[i + width] = id), (stack[top++] = i + width);
    }
    boxes.push(b);
  }
  return { label, boxes };
}

/**
 * 상자의 앞(테두리 너머가 가장 넓게 트인 변)과 등, 지울 테두리.
 * sidesOf: 앞이 될 수 있는 변 (horizontal: 위·아래, vertical: 왼쪽·오른쪽). all: 앞뿐 아니라 얇은 테두리를 모두 지운다
 */
function openSide(
  mask: Uint8Array,
  width: number,
  height: number,
  b: Box,
  px: (cm: number) => number,
  roomArea: (x: number, y: number) => number,
  sidesOf: "any" | "horizontal" | "vertical",
  all: boolean,
): { back: Facing; clear: Rect[] } | null {
  const w = b.x1 - b.x0 + 1;
  const h = b.y1 - b.y0 + 1;
  const sides = DIRS.map((d, k) => ({ k, open: openBeyond(mask, width, height, b, d, px) }));
  const allowed = sides.filter((s) => sidesOf === "any" || (sidesOf === "horizontal" ? s.k === 0 || s.k === 2 : s.k === 1 || s.k === 3));
  // 가장 넓게 트인 변, 비슷하면 테두리가 얇은 변 (바깥벽보다 가구 테두리 선이 얇다)
  const front = [...allowed].sort((p, q) => q.open.free - p.open.free || p.open.band - q.open.band)[0];
  if (!front || front.open.free < px(FRONT_OPEN_CM)) return null;
  const clear: Rect[] = [];
  for (const s of all ? sides : [front]) {
    if (s.open.band <= 0 || s.open.band > px(OUTLINE_MAX_CM) || s.open.free < px(10)) continue;
    // 너머가 방일 때만 연다 (배관 자리 같은 옆 칸까지 트지 않는다)
    if (!s.open.at || roomArea(s.open.at.x, s.open.at.y) < BEYOND_ROOM_M2 * 10000 * px(1) ** 2) continue;
    const d = DIRS[s.k];
    const band = s.open.band;
    if (d.dy) clear.push({ x: b.x0, y: d.dy < 0 ? b.y0 - band : b.y1 + 1, w, h: band });
    else clear.push({ x: d.dx < 0 ? b.x0 - band : b.x1 + 1, y: b.y0, w: band, h });
  }
  return { back: opposite(DIRS[front.k].deg), clear };
}

/** 하늘색으로 칠한 칸 (수납·설비를 하늘색으로 칠한 도면) */
function isFixtureBlue(r: number, g: number, b: number) {
  return b - r >= 30 && b >= 170 && g >= 140;
}

function fitBox(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number,
  dark: Uint8Array,
  cand: Candidate,
  basins: Rect[],
  px: (cm: number) => number,
  roomArea: (x: number, y: number) => number,
): Fitting | null {
  const { b, inside } = cand;
  const w = b.x1 - b.x0 + 1;
  const h = b.y1 - b.y0 + 1;
  const horizontal = w >= h;
  const short = Math.min(w, h);
  const long = Math.max(w, h);
  let blue = 0;
  let total = 0;
  for (let y = b.y0; y <= b.y1; y++)
    for (let x = b.x0; x <= b.x1; x++) {
      const i = y * width + x;
      if (!inside(x, y) || dark[i]) continue;
      total++;
      if (isFixtureBlue(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])) blue++;
    }
  const isBlue = total > 0 && blue >= total * BLUE_SHARE;
  const square = long / short <= WASHER_RATIO_MAX && short >= px(WASHER_SIDE_CM[0]) && long <= px(WASHER_SIDE_CM[1]);
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const nearBasin = basins.some((r) => Math.hypot(r.x + r.w / 2 - cx, r.y + r.h / 2 - cy) <= px(WASHER_NEAR_BASIN_CM));
  const rod = hasRod(dark, mask, width, b, horizontal, px);
  let kind: FittingKind | null = null;
  // 세탁기 자리: 세면대 가까이 하늘색으로 칠한 정사각형 칸 (옷걸이 봉 없음)
  if (square && !rod && nearBasin && isBlue) kind = "washer";
  // 옷장은 옷걸이 봉이 있어야 한다 (물 쓰는 곳을 하늘색으로 칠한 도면이 많다). 얕은 수납장은 칠만 해도 된다
  else if (rod) kind = short < px(WARDROBE_MIN_DEPTH_CM) ? "storage" : "wardrobe";
  else if (isBlue && short < px(WARDROBE_MIN_DEPTH_CM)) kind = "storage";
  if (!kind) return null;

  // 앞: 테두리 너머가 가장 넓게 트인 변 (옷장·수납장은 긴 변 가운데서)
  const open = openSide(mask, width, height, b, px, roomArea, kind === "washer" ? "any" : horizontal ? "horizontal" : "vertical", kind === "washer");
  if (!open) return null;
  const { back, clear } = open;
  // 가구 자리: 칸 전체 (옷장은 등 쪽 벽에 붙여 깊이 상한까지)
  let box: Rect = rectOf(b);
  if (kind === "wardrobe" && short > px(WARDROBE_DEPTH_CM)) {
    const depth = Math.round(px(WARDROBE_DEPTH_CM));
    if (back === 0) box = { ...box, h: depth };
    else if (back === 180) box = { ...box, y: b.y1 + 1 - depth, h: depth };
    else if (back === 270) box = { ...box, w: depth };
    else box = { ...box, x: b.x1 + 1 - depth, w: depth };
  }
  return { kind, box, back, clear };
}

/** 그은 선 (벽이 아닌 어두운 칸) */
const drawn = (dark: Uint8Array, mask: Uint8Array, i: number) => dark[i] === 1 && mask[i] !== WALL && mask[i] !== WINDOW;

/** 긴 변을 따라 가운데쯤(깊이의 25~75%)에 그은 선(옷걸이 봉, 점선 포함)이 있는지. 글자처럼 띄엄띄엄한 것은 아니다 */
function hasRod(dark: Uint8Array, mask: Uint8Array, width: number, b: Box, horizontal: boolean, px: (cm: number) => number) {
  const maxGap = Math.max(3, Math.round(px(ROD_GAP_CM)));
  const depth0 = horizontal ? b.y0 : b.x0;
  const depth1 = horizontal ? b.y1 : b.x1;
  const len0 = horizontal ? b.x0 : b.y0;
  const len1 = horizontal ? b.x1 : b.y1;
  const len = len1 - len0 + 1;
  const dd = depth1 - depth0;
  // 깊이 10~90% 에서 긴 변을 따라 그은 줄들. 한 묶음만 있어야 봉이다 (타일·줄무늬는 여러 줄)
  const rows: number[] = [];
  for (let z = Math.round(depth0 + dd * 0.1); z <= Math.round(depth0 + dd * 0.9); z++) {
    // 끊김이 maxGap 이하로 이어진 가장 긴 토막
    let best = 0;
    let hit = 0;
    let first = -1;
    let last = -Infinity;
    for (let a = len0; a <= len1; a++) {
      const x = horizontal ? a : z;
      const y = horizontal ? z : a;
      if (!drawn(dark, mask, y * width + x)) continue;
      if (a - last > maxGap) {
        hit = 0;
        first = a;
      }
      hit++;
      last = a;
      if (last - first + 1 >= len * ROD_SPAN && hit >= len * ROD_COVER) best = Math.max(best, hit);
    }
    if (best > 0) rows.push(z);
  }
  if (!rows.length) return false;
  // 붙은 줄은 한 묶음
  let groups = 1;
  for (let k = 1; k < rows.length; k++) if (rows[k] - rows[k - 1] > maxGap) groups++;
  const mid = (rows[0] + rows[rows.length - 1]) / 2;
  return groups === 1 && mid >= depth0 + dd * 0.25 && mid <= depth0 + dd * 0.75;
}

/**
 * 칸의 한 변 너머: 벽 띠 두께(band, 칸 수)와 그 너머 빈 거리(free, FRONT_LOOK 까지), 가운데 자리에서 띠 너머 첫 빈 칸(at).
 * 변의 1/4·1/2·3/4 자리의 가운뎃값. 그린 선(벽 아님)은 건너뛴다.
 */
function openBeyond(mask: Uint8Array, width: number, height: number, b: Box, d: Dir, px: (cm: number) => number) {
  const look = Math.round(px(FRONT_LOOK_CM));
  const maxBand = Math.round(px(OUTLINE_MAX_CM * 2));
  const bands: number[] = [];
  const frees: number[] = [];
  let at: { x: number; y: number } | null = null;
  for (const t of [0.25, 0.5, 0.75]) {
    let x = d.dx ? (d.dx > 0 ? b.x1 : b.x0) : Math.round(b.x0 + (b.x1 - b.x0) * t);
    let y = d.dy ? (d.dy > 0 ? b.y1 : b.y0) : Math.round(b.y0 + (b.y1 - b.y0) * t);
    let band = 0;
    let free = 0;
    let outside = false;
    for (;;) {
      x += d.dx;
      y += d.dy;
      if (x < 0 || y < 0 || x >= width || y >= height) {
        outside = true;
        break;
      }
      if (!mask[y * width + x] || band >= maxBand) break;
      band++;
    }
    if (!outside && band < maxBand) {
      if (t === 0.5) at = { x, y };
      while (free < look && x >= 0 && y >= 0 && x < width && y < height && !mask[y * width + x]) {
        free++;
        x += d.dx;
        y += d.dy;
      }
    }
    bands.push(band);
    frees.push(free);
  }
  bands.sort((a, c) => a - c);
  frees.sort((a, c) => a - c);
  return { band: bands[1], free: frees[1], at };
}

/** 문(경첩~문끝 선분)이 칸 둘레(margin 안)에 닿는지 */
function touchesBox(d: DoorShape, b: Box, margin: number) {
  const x0 = b.x0 - margin;
  const y0 = b.y0 - margin;
  const x1 = b.x1 + margin;
  const y1 = b.y1 + margin;
  const inBox = (p: { x: number; y: number }) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
  const mid = { x: (d.hinge.x + d.end.x) / 2, y: (d.hinge.y + d.end.y) / 2 };
  return inBox(d.hinge) || inBox(d.end) || inBox(mid);
}

// ---------------------------------------------------------------------------
// 벽 지우기
// ---------------------------------------------------------------------------

/** 설비를 가두던 벽(조리대 앞 선, 옷장 앞 선, 세탁기 자리 테두리)을 지운다 (mask 를 바꾼다). 지운 칸 수 */
export function clearFittingWalls(mask: Uint8Array, width: number, height: number, fittings: Fitting[]) {
  let cleared = 0;
  for (const f of fittings)
    for (const r of f.clear) {
      const x0 = Math.max(0, r.x);
      const y0 = Math.max(0, r.y);
      const x1 = Math.min(width - 1, r.x + r.w - 1);
      const y1 = Math.min(height - 1, r.y + r.h - 1);
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const i = y * width + x;
          if (mask[i] === WALL) (mask[i] = 0), cleared++;
        }
    }
  return cleared;
}

function area(r: Rect) {
  return r.w * r.h;
}

function overlapArea(a: Rect, b: Rect) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function roundRect(r: Rect): Rect {
  const x = Math.round(r.x);
  const y = Math.round(r.y);
  return { x, y, w: Math.max(1, Math.round(r.x + r.w) - x), h: Math.max(1, Math.round(r.y + r.h) - y) };
}
