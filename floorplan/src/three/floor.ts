import type { DoorShape } from "../lib/doors";
import { paintDoor } from "../lib/entrance";
import type { AreaMark, Furniture, Rect, WallMask } from "../lib/types";

/** 걸어볼 때 바닥 그림의 해상도 (1cm 에 몇 픽셀) */
const PX_PER_CM = 1.5;
const MAX_TEXTURE = 4096;
/** 마루 널 폭과 길이 (cm) */
const PLANK_W = 15;
const PLANK_LEN = [90, 180] as const;
const WOOD = ["#c8a47a", "#c29d72", "#cdab83", "#bf9a6f", "#c6a179"];
const WOOD_SEAM = "rgba(90, 60, 30, 0.35)";
/** 욕실 타일 (cm) */
const TILE = 15;
const TILE_COLOR = "#dfe2e4";
const TILE_JOINT = "#b8bec3";
/** 집 밖(발코니·현관 밖) 바닥 */
const OUTSIDE = "#cfcdc7";
/** 욕조가 있는 방으로 칠할 넓이 상한 (m²). 넘으면 문틈으로 새어 나간 것으로 본다 */
const BATH_MAX_M2 = 8;
/**
 * 발코니: 집 안과 벽·창으로만 이어진(문틈으로 이어지지 않은) 따로 떨어진 칸 가운데 길쭉하고(짧은 변 BALCONY_DEPTH_CM 안,
 * 긴 변이 짧은 변의 BALCONY_RATIO 배 이상, BALCONY_LEN_CM 이상) 긴 변 한쪽이 거의 다(BALCONY_EDGE) 난간 너머 집 밖(BALCONY_REACH_CM 안)에
 * 닿는 곳. 벽장도 이렇게 생길 수 있지만 벽장은 사방이 막혀 걸어볼 때 보이지 않는다.
 */
const BALCONY_DEPTH_CM = [60, 140] as const;
const BALCONY_LEN_CM = 200;
const BALCONY_RATIO = 2;
const BALCONY_EDGE = 0.6;
const BALCONY_REACH_CM = 60;
/** 이보다 좁은 틈(못 찾은 문·좁은 창)은 막힌 것으로 보고 집 밖을 채운다 (cm) */
const SEAL_GAP_CM = 80;
/** 틈 막기 반지름 상한 (도면 픽셀). 터무니없는 축척에서 둘레에 덧댄 그림이 너무 커지지 않게 */
const MAX_SEAL_PX = 256;
/** 벽 줄의 틈 막기: 틈 양쪽 벽 토막이 이만큼 이어져야 하고 (cm), 틈은 이만큼까지 막는다 (cm) */
const LINE_RUN_CM = 40;
const LINE_GAP_CM = 500;
/** 벽 두께로 볼 최대 (cm). 틈 끝에서 이 안에 꺾여 만나는 벽이 있으면 모서리·T자로 본다 */
const LINE_THICK_CM = 30;
/** 집 밖이 벽 범위 넓이의 이 비율을 넘으면 벽 틈으로 집 안까지 샌 것으로 보고 집 밖을 칠하지 않는다 */
const OUTSIDE_MAX_SHARE = 0.6;
/** 손으로 집 안·집 밖을 고를 때 칸을 나누는 틈 막기 (cm). 이보다 좁은 틈은 막고, 이보다 좁은 곳은 고를 수 없다 */
const MARK_SEAL_CM = 30;
/** 난간(집 밖에만 닿은 벽): 벽 칸에서 이 거리 안에 처음 만나는 빈칸을 본다 (cm) */
const RAIL_REACH_CM = 40;
/** 두 줄로 그린 난간(사이에 좁은 틈)은 합쳐 50cm 가까이 되어 이만큼까지 본다 (cm) */
const RAIL_REACH_DOUBLE_CM = 60;
/** 이보다 좁은 벽 사이 빈틈은 벽으로 이어 본다 (두 줄로 그린 난간) (cm) */
const RAIL_SLIVER_CM = 15;

export type WalkFloor = {
  /** 바닥 그림 */
  floor: HTMLCanvasElement;
  /** 집 안(천장을 덮을 곳)이 흰색인 그림. 집 밖을 가리지 못했으면 null (천장을 모두 덮는다) */
  indoor: HTMLCanvasElement | null;
};

/** 0~1 사이 고정된 난수 (같은 도면은 늘 같은 마루) */
function random(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** 벽·창문과 문(닫은 것으로 친다)을 막힌 칸으로 본 마스크 */
function closedMask(mask: WallMask, doors: DoorShape[]) {
  const data = new Uint8Array(mask.data.length);
  for (let i = 0; i < data.length; i++) data[i] = mask.data[i] ? 1 : 0;
  for (const d of doors) paintDoor(data, mask.width, mask.height, d);
  return data;
}

/** start 칸들에서 막히지 않은 칸을 4방향으로 채운다. limit 칸을 넘으면 null */
function flood(closed: Uint8Array, width: number, starts: number[], limit: number) {
  const seen = new Uint8Array(closed.length);
  const stack: number[] = [];
  for (const s of starts) if (!closed[s] && !seen[s]) (seen[s] = 1), stack.push(s);
  let n = stack.length;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width;
    const push = (j: number) => {
      if (closed[j] || seen[j]) return;
      seen[j] = 1;
      stack.push(j);
      n++;
    };
    if (x > 0) push(i - 1);
    if (x < width - 1) push(i + 1);
    if (i >= width) push(i - width);
    if (i < closed.length - width) push(i + width);
    if (n > limit) return null;
  }
  return seen;
}

/**
 * 한 줄로 이어진 벽의 틈(못 찾은 창·문 자리)을 막는다. 행(열)마다 이웃한 두 벽 토막 사이가 LINE_GAP_CM 안이고,
 * 한쪽 토막이 줄을 따라 LINE_RUN_CM 넘게 이어지며 다른 쪽도 그렇거나 줄과 꺾여 만나는 벽(모서리·T자)이면 그 사이를 막는다.
 * 방을 가로지르는 줄은 양 끝이 옆 벽 두께만큼만 막혀 있어 막지 않는다. 옆 벽 두 개 사이만 트인 곳(난간이 빠진 발코니)도 막지 않는다.
 * 집 밖을 가리는 데만 쓰니, 더 막아도 그 자리가 집 안으로 남을 뿐이다.
 * strict 면 양쪽 토막이 모두 길 때만 막는다(창·새시 자리). 벽 줄을 발코니 건너편 벽·난간까지 잇는 것(모서리·T자)은 막지 않는다.
 */
function bridgeWallGaps(closed: Uint8Array, width: number, height: number, cmPx: number, strict = false) {
  const minRun = Math.max(2, Math.round(LINE_RUN_CM / cmPx));
  const maxGap = Math.round(LINE_GAP_CM / cmPx);
  const thick = Math.max(1, Math.round(LINE_THICK_CM / cmPx));
  const n = closed.length;
  // 막힌 칸마다 위·아래·왼쪽·오른쪽으로 막힌 칸이 몇 칸 이어지는지 (자기 포함)
  const up = new Uint16Array(n);
  const down = new Uint16Array(n);
  const left = new Uint16Array(n);
  const right = new Uint16Array(n);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!closed[i]) continue;
      left[i] = (x > 0 ? left[i - 1] : 0) + 1;
      up[i] = (y > 0 ? up[i - width] : 0) + 1;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (!closed[i]) continue;
      right[i] = (x < width - 1 ? right[i + 1] : 0) + 1;
      down[i] = (y < height - 1 ? down[i + width] : 0) + 1;
    }
  }
  const out = closed.slice();
  const line = (count: number, at: (k: number) => number, crossA: Uint16Array, crossB: Uint16Array) => {
    // 토막 [s, e) 의 틈 쪽 끝(from 에서 step 방향으로 벽 두께 안)이 줄과 꺾여 만나는 긴 벽인가
    const meetsCross = (from: number, step: 1 | -1, len: number) => {
      for (let t = 0; t < Math.min(len, thick); t++) {
        const i = at(from + step * t);
        if (crossA[i] + crossB[i] - 1 >= minRun) return true;
      }
      return false;
    };
    let prevStart = -1;
    let prevEnd = -1;
    let k = 0;
    while (k < count) {
      if (!closed[at(k)]) {
        k++;
        continue;
      }
      const start = k;
      while (k < count && closed[at(k)]) k++;
      if (prevEnd >= 0 && start - prevEnd <= maxGap) {
        const lenA = prevEnd - prevStart;
        const lenB = k - start;
        const okA = lenA >= minRun || meetsCross(prevEnd - 1, -1, lenA);
        const okB = lenB >= minRun || meetsCross(start, 1, lenB);
        if (strict ? lenA >= minRun && lenB >= minRun : (lenA >= minRun && okB) || (lenB >= minRun && okA)) {
          for (let t = prevEnd; t < start; t++) out[at(t)] = 1;
        }
      }
      prevStart = start;
      prevEnd = k;
    }
  };
  for (let y = 0; y < height; y++) line(width, (x) => y * width + x, up, down);
  for (let x = 0; x < width; x++) line(height, (y) => y * width + x, left, right);
  return out;
}

/** 막은 틈(bridged 에만 있는 칸) 덩어리마다, 닿은 빈칸 가운데 집 밖이 있는지와 집 안이 있는지를 알려 준다 */
function eachBridge(
  closed: Uint8Array,
  bridged: Uint8Array,
  outside: Uint8Array,
  width: number,
  visit: (part: number[], touchesOutside: boolean, touchesInside: boolean) => void,
) {
  const seen = new Uint8Array(closed.length);
  for (let s = 0; s < closed.length; s++) {
    if (seen[s] || closed[s] || !bridged[s]) continue;
    const part: number[] = [];
    const stack = [s];
    seen[s] = 1;
    let touchesOutside = false;
    let touchesInside = false;
    while (stack.length) {
      const i = stack.pop()!;
      part.push(i);
      const x = i % width;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j < 0 || j >= closed.length || closed[j]) continue;
        if (bridged[j]) {
          if (!seen[j]) (seen[j] = 1), stack.push(j);
        } else if (outside[j]) touchesOutside = true;
        else touchesInside = true;
      }
    }
    visit(part, touchesOutside, touchesInside);
  }
}

/**
 * 막은 틈 가운데 집 밖에만 닿은 것(집 밖을 가로질러 나침반·글자까지 이어진 줄)은 집 밖으로 돌려놓는다.
 * 방이나 벽 틈(창 자리)에 닿은 것은 집 안으로 둔다.
 */
function releaseOutsideBridges(closed: Uint8Array, bridged: Uint8Array, outside: Uint8Array, width: number) {
  eachBridge(closed, bridged, outside, width, (part, out, inside) => {
    if (out && !inside) for (const i of part) outside[i] = 1;
  });
}

/** 막힌 칸을 정사각형(반지름 r)으로 넓힌다. 행마다, 열마다 누적 합으로 r 안에 막힌 칸이 있는지 본다 */
function grow(src: Uint8Array, width: number, height: number, r: number) {
  const tmp = new Uint8Array(src.length);
  const out = new Uint8Array(src.length);
  const line = new Int32Array(Math.max(width, height) + 1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) line[x + 1] = line[x] + (src[y * width + x] ? 1 : 0);
    for (let x = 0; x < width; x++) tmp[y * width + x] = line[Math.min(width, x + r + 1)] - line[Math.max(0, x - r)] > 0 ? 1 : 0;
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) line[y + 1] = line[y] + tmp[y * width + x];
    for (let y = 0; y < height; y++) out[y * width + x] = line[Math.min(height, y + r + 1)] - line[Math.max(0, y - r)] > 0 ? 1 : 0;
  }
  return out;
}

/**
 * 좁은 틈을 막고도 그림 가장자리에서 닿는 곳. 벽을 r 만큼 넓혀 좁은 틈을 막고 가장자리에서 채운 뒤,
 * 채운 곳을 다시 r 만큼 넓혀 벽 앞까지 돌려놓는다. 벽과 그림 끝 사이가 r 보다 좁아도 막히지 않게 둘레에 빈칸을 덧댄다.
 */
function reachSealed(closed: Uint8Array, width: number, height: number, r: number) {
  const pad = r + 1;
  const pw = width + pad * 2;
  const ph = height + pad * 2;
  const padded = new Uint8Array(pw * ph);
  for (let y = 0; y < height; y++) padded.set(closed.subarray(y * width, (y + 1) * width), (y + pad) * pw + pad);
  const thick = grow(padded, pw, ph, r);
  const edge: number[] = [];
  for (let x = 0; x < pw; x++) edge.push(x, (ph - 1) * pw + x);
  for (let y = 0; y < ph; y++) edge.push(y * pw, y * pw + pw - 1);
  const back = grow(flood(thick, pw, edge, thick.length)!, pw, ph, r);
  const out = new Uint8Array(closed.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      out[i] = back[(y + pad) * pw + x + pad] && !closed[i] ? 1 : 0;
    }
  }
  return out;
}

/** 벽을 r 만큼 넓혀 좁은 틈을 막은 뒤 남은 빈칸을 나눈 덩어리. 둘레에 r+1 칸 빈칸을 덧댄 그림 기준이다 */
type Parts = { r: number; pad: number; pw: number; label: Int32Array; count: number };

function sealParts(closed: Uint8Array, width: number, height: number, r: number): Parts {
  const pad = r + 1;
  const pw = width + pad * 2;
  const ph = height + pad * 2;
  const padded = new Uint8Array(pw * ph);
  for (let y = 0; y < height; y++) padded.set(closed.subarray(y * width, (y + 1) * width), (y + pad) * pw + pad);
  const thick = grow(padded, pw, ph, r);
  const label = new Int32Array(pw * ph).fill(-1);
  let count = 0;
  const stack: number[] = [];
  for (let s = 0; s < label.length; s++) {
    if (thick[s] || label[s] >= 0) continue;
    label[s] = count;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % pw;
      for (const j of [x > 0 ? i - 1 : -1, x < pw - 1 ? i + 1 : -1, i - pw, i + pw]) {
        if (j < 0 || j >= label.length || thick[j] || label[j] >= 0) continue;
        label[j] = count;
        stack.push(j);
      }
    }
    count++;
  }
  return { r, pad, pw, label, count };
}

/** 고른 덩어리(pick[번호] = 1)를 r 만큼 넓혀 벽 앞까지 돌려놓은 칸 (원래 그림 크기) */
function growBack(p: Parts, pick: Uint8Array, closed: Uint8Array, width: number, height: number) {
  const ph = p.label.length / p.pw;
  const sel = new Uint8Array(p.label.length);
  for (let i = 0; i < sel.length; i++) if (p.label[i] >= 0 && pick[p.label[i]]) sel[i] = 1;
  const back = grow(sel, p.pw, ph, p.r);
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      out[i] = back[(y + p.pad) * p.pw + x + p.pad] && !closed[i] ? 1 : 0;
    }
  }
  return out;
}

/**
 * 도면 점 (x, y) 가 든 덩어리 번호. 벽 가까이(r 안)라 덩어리 밖이면 가장 가까운 덩어리(체비쇼프 거리로 r+1 안)를 고른다.
 * 그 거리 안의 덩어리는 벽을 넘지 않고 닿는 곳이다. 벽·문 위이거나 찾지 못하면 -1.
 */
function labelAt(p: Parts, closed: Uint8Array, width: number, height: number, px: number, py: number) {
  const x = Math.round(px);
  const y = Math.round(py);
  if (!(x >= 0 && y >= 0 && x < width && y < height) || closed[y * width + x]) return -1;
  const cx = x + p.pad;
  const cy = y + p.pad;
  const at = (dx: number, dy: number) => p.label[(cy + dy) * p.pw + cx + dx];
  if (at(0, 0) >= 0) return at(0, 0);
  for (let d = 1; d <= p.r + 1; d++) {
    let best = -1;
    let bestD = Infinity;
    const consider = (dx: number, dy: number) => {
      const l = at(dx, dy);
      const dd = dx * dx + dy * dy;
      if (l >= 0 && dd < bestD) (best = l), (bestD = dd);
    };
    for (let k = -d; k <= d; k++) {
      consider(k, -d);
      consider(k, d);
      consider(-d, k);
      consider(d, k);
    }
    if (best >= 0) return best;
  }
  return -1;
}

/** 틈 막기 반지름 (도면 픽셀) */
function sealRadius(gapCm: number, cmPx: number) {
  return Math.min(MAX_SEAL_PX, Math.max(1, Math.round(gapCm / 2 / cmPx)));
}

/**
 * 따로 떨어진 발코니를 outside 에 더한다. 벽·창문만 막힌 것으로 보고(문틈은 지나간다) 집 밖이 아닌 칸을 덩어리로 나눈 뒤,
 * 가장 큰 덩어리(집)를 뺀 나머지 가운데 발코니 모양인 것을 고른다.
 */
function addBalconies(mask: WallMask, outside: Uint8Array, cmPx: number) {
  const { width, height, data } = mask;
  const label = new Int32Array(data.length).fill(-1);
  type Part = { pixels: number[]; x0: number; x1: number; y0: number; y1: number };
  const parts: Part[] = [];
  for (let s = 0; s < data.length; s++) {
    if (data[s] || outside[s] || label[s] >= 0) continue;
    const part: Part = { pixels: [], x0: width, x1: -1, y0: height, y1: -1 };
    label[s] = parts.length;
    const stack = [s];
    while (stack.length) {
      const i = stack.pop()!;
      part.pixels.push(i);
      const x = i % width;
      const y = (i - x) / width;
      if (x < part.x0) part.x0 = x;
      if (x > part.x1) part.x1 = x;
      if (y < part.y0) part.y0 = y;
      if (y > part.y1) part.y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j < 0 || j >= data.length || data[j] || outside[j] || label[j] >= 0) continue;
        label[j] = parts.length;
        stack.push(j);
      }
    }
    parts.push(part);
  }
  if (parts.length < 2) return 0;
  let house = 0;
  parts.forEach((p, k) => p.pixels.length > parts[house].pixels.length && (house = k));
  const reach = Math.round(BALCONY_REACH_CM / cmPx);
  let added = 0;
  parts.forEach((p, k) => {
    if (k === house) return;
    const w = p.x1 - p.x0 + 1;
    const h = p.y1 - p.y0 + 1;
    const short = Math.min(w, h) * cmPx;
    const long = Math.max(w, h) * cmPx;
    if (short < BALCONY_DEPTH_CM[0] || short > BALCONY_DEPTH_CM[1] || long < BALCONY_LEN_CM || long < short * BALCONY_RATIO) return;
    // 긴 변 쪽으로 덩어리 끝에서 바깥으로 나가며 집 밖을 만나는지 (가로로 길면 위·아래, 세로로 길면 왼쪽·오른쪽)
    const alongX = w >= h;
    const n = alongX ? w : h;
    const first = new Int32Array(n).fill(-1);
    const last = new Int32Array(n).fill(-1);
    for (const i of p.pixels) {
      const x = i % width;
      const y = (i - x) / width;
      const a = alongX ? x - p.x0 : y - p.y0;
      const b = alongX ? y : x;
      if (first[a] < 0 || b < first[a]) first[a] = b;
      if (b > last[a]) last[a] = b;
    }
    const side = (dir: -1 | 1) => {
      let hit = 0;
      let cols = 0;
      for (let a = 0; a < n; a++) {
        if (first[a] < 0) continue;
        cols++;
        const start = dir < 0 ? first[a] : last[a];
        for (let t = 1; t <= reach; t++) {
          const b = start + dir * t;
          const x = alongX ? p.x0 + a : b;
          const y = alongX ? b : p.y0 + a;
          if (x < 0 || y < 0 || x >= width || y >= height) break;
          if (outside[y * width + x]) {
            hit++;
            break;
          }
        }
      }
      return cols ? hit / cols : 0;
    };
    if (Math.max(side(-1), side(1)) < BALCONY_EDGE) return;
    for (const i of p.pixels) outside[i] = 1;
    added++;
  });
  return added;
}

/** 칸 표시(1)를 그림 크기에 맞춘 흰 그림으로 */
function regionCanvas(region: Uint8Array, width: number, height: number) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(width, height);
  for (let i = 0; i < region.length; i++) {
    if (!region[i]) continue;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** region 자리에만 pattern 을 그린다 */
function paintRegion(ctx: CanvasRenderingContext2D, region: HTMLCanvasElement, draw: (c: CanvasRenderingContext2D) => void) {
  const { width, height } = ctx.canvas;
  const layer = document.createElement("canvas");
  layer.width = width;
  layer.height = height;
  const l = layer.getContext("2d")!;
  l.imageSmoothingEnabled = false;
  l.drawImage(region, 0, 0, width, height);
  l.globalCompositeOperation = "source-in";
  draw(l);
  ctx.drawImage(layer, 0, 0);
}

/** 욕조 둘레에서 벽·창문·닫힌 문까지 채운 방 (욕조마다, 너무 넓으면 문틈으로 샌 것으로 보고 뺀다) */
export function findBaths(mask: WallMask, cmPx: number, doors: DoorShape[], furniture: Furniture[]) {
  const { width, height } = mask;
  const closed = closedMask(mask, doors);
  const pxPerM2 = 1e4 / (cmPx * cmPx);
  const baths: Uint8Array[] = [];
  for (const f of furniture) {
    if (f.type !== "bathtub") continue;
    const x = Math.round(f.x);
    const y = Math.round(f.y);
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const room = flood(closed, width, [y * width + x], BATH_MAX_M2 * pxPerM2);
    if (room && !baths.some((b) => b[y * width + x])) baths.push(room);
  }
  return baths;
}

export type AreaMap = {
  /** 집 밖 칸 (1). 자동으로 가리지 못했고 손으로 고른 집 밖도 없으면 null (모두 집 안) */
  outside: Uint8Array | null;
  /** 벽 틈으로 집 안까지 새어 자동으로는 집 밖을 가리지 못했다 */
  leaked: boolean;
  /** 도면 점이 든 칸 번호 (손으로 고르는 단위). 벽·문 위거나 칸이 너무 좁으면 -1 */
  regionAt: (x: number, y: number) => number;
};

/**
 * 집 밖을 가린다 (도면 픽셀마다 1 이면 집 밖).
 * 도면 가장자리에서 닿는 곳이 집 밖이다. 한 줄로 이어진 벽의 틈(bridgeWallGaps)과 SEAL_GAP_CM 보다 좁은 틈은 막고 채운다.
 * 그래서 창을 못 찾아 벽이 빠진 방도 집 안으로 남는다. 그래도 너무 넓게 새면 자동으로는 가리지 않는다(leaked).
 * 난간에 둘러싸인 발코니(addBalconies)도 집 밖에 넣는다.
 * marks 는 손으로 고른 집 안·집 밖이다. 표시가 든 칸(MARK_SEAL_CM 보다 좁은 틈은 막고 나눈 곳)을 통째로 바꾸며, 자동보다 앞선다.
 */
export function findAreas(mask: WallMask, cmPx: number, doors: DoorShape[], marks: readonly AreaMark[] = []): AreaMap {
  const { width, height } = mask;
  const closed = closedMask(mask, doors);
  const bridged = bridgeWallGaps(closed, width, height, cmPx);
  const auto = reachSealed(bridged, width, height, sealRadius(SEAL_GAP_CM, cmPx));
  releaseOutsideBridges(closed, bridged, auto, width);
  let x0 = width;
  let x1 = -1;
  let y0 = height;
  let y1 = -1;
  for (let i = 0; i < mask.data.length; i++) {
    if (!mask.data[i]) continue;
    const x = i % width;
    const y = (i - x) / width;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  let out = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out += auto[y * width + x];
  const box = (x1 - x0 + 1) * (y1 - y0 + 1);
  const leaked = x1 < 0 || out > box * OUTSIDE_MAX_SHARE;
  if (!leaked) addBalconies(mask, auto, cmPx);
  let outside = leaked ? null : auto;

  // 손으로 고르는 칸: 양쪽이 긴 벽인 틈(창·새시 자리)만 막아 나누고, 그 가운데 집 밖에만 닿은 틈은 나누지 않는다.
  // 벽 줄을 발코니 건너까지 잇는 틈 막기로 발코니가 여러 칸으로 쪼개지지 않게 한다.
  let parts: Parts | null = null;
  const partsOf = () => {
    if (parts) return parts;
    const barrier = bridgeWallGaps(closed, width, height, cmPx, true);
    eachBridge(closed, barrier.slice(), auto, width, (part, out, inside) => {
      if (out && !inside) for (const i of part) barrier[i] = 0;
    });
    return (parts = sealParts(barrier, width, height, sealRadius(MARK_SEAL_CM, cmPx)));
  };
  const regionAt = (x: number, y: number) => labelAt(partsOf(), closed, width, height, x, y);

  if (marks.length) {
    const p = partsOf();
    // 같은 칸에 표시가 여럿이면 나중 것
    const want = new Int8Array(p.count).fill(-1);
    for (const m of marks) {
      const l = labelAt(p, closed, width, height, m.x, m.y);
      if (l >= 0) want[l] = m.outside ? 1 : 0;
    }
    if (want.some((v) => v >= 0)) {
      const result = outside ?? new Uint8Array(width * height);
      for (const v of [1, 0] as const) {
        const pick = Uint8Array.from(want, (w) => (w === v ? 1 : 0));
        if (!pick.includes(1)) continue;
        const region = growBack(p, pick, closed, width, height);
        for (let i = 0; i < region.length; i++) if (region[i]) result[i] = v;
      }
      // 막은 틈은 바뀐 이웃에 맞춰 다시 정한다
      for (let i = 0; i < result.length; i++) if (bridged[i] && !closed[i]) result[i] = 0;
      releaseOutsideBridges(closed, bridged, result, width);
      outside = result.includes(1) ? result : null;
    }
  }
  return { outside, leaked, regionAt };
}

/** 바닥을 나눈다: 욕조가 있는 방(baths)과 집 밖(outside, findAreas) */
export function floorRegions(mask: WallMask, cmPx: number, doors: DoorShape[], furniture: Furniture[], marks: readonly AreaMark[] = []) {
  return { baths: findBaths(mask, cmPx, doors, furniture), outside: findAreas(mask, cmPx, doors, marks).outside };
}

/**
 * 집 밖에만 닿은 벽·창문 칸 (발코니 난간, 집 밖에 떨어진 선).
 * 행·열마다 벽 토막을 보고(RAIL_SLIVER_CM 보다 좁은 빈틈은 이어 본다: 두 줄로 그린 난간), 토막 양 끝 너머 빈칸(도면 밖 포함)이
 * 모두 RAIL_REACH_CM 안에 있고 둘 다 집 밖이면 그 토막을 난간 후보로 본다. 어느 쪽에서든 집 안(문 자리 포함)이 닿으면 집 벽이다.
 * 모서리처럼 어느 쪽으로도 판단이 안 서는 칸은 이어진 칸 가운데 더 많이 맞닿은 쪽을 따른다. 두 줄 난간 사이 틈도 난간에 넣는다.
 */
export function findRails(mask: WallMask, outside: Uint8Array, cmPx: number) {
  const { width, height, data } = mask;
  const reachSingle = Math.max(1, Math.round(RAIL_REACH_CM / cmPx));
  const reachDouble = Math.max(1, Math.round(RAIL_REACH_DOUBLE_CM / cmPx));
  const sliver = Math.max(1, Math.round(RAIL_SLIVER_CM / cmPx));
  const inRun = new Uint8Array(data.length);
  const both = new Uint8Array(data.length); // 양 끝이 모두 집 밖
  const inside = new Uint8Array(data.length); // 한쪽이라도 집 안
  const line = (count: number, at: (k: number) => number) => {
    let k = 0;
    while (k < count) {
      if (!data[at(k)]) {
        k++;
        continue;
      }
      const start = k;
      let double = false;
      for (;;) {
        while (k < count && data[at(k)]) k++;
        let g = k;
        while (g < count && g - k < sliver && !data[at(g)]) g++;
        if (g > k && g < count && data[at(g)]) (k = g), (double = true);
        else break;
      }
      const reach = double ? reachDouble : reachSingle;
      // 토막 [start, k) 양 끝 너머의 빈칸 (도면 밖은 집 밖)
      const before = start > 0 ? outside[at(start - 1)] : 1;
      const after = k < count ? outside[at(k)] : 1;
      for (let t = start; t < k; t++) {
        const i = at(t);
        inRun[i] = 1;
        const nearBefore = t - start < reach;
        const nearAfter = k - t <= reach;
        if ((nearBefore && !before) || (nearAfter && !after)) inside[i] = 1;
        if (nearBefore && nearAfter && before && after) both[i] = 1;
      }
    }
  };
  for (let y = 0; y < height; y++) line(width, (x) => y * width + x);
  for (let x = 0; x < width; x++) line(height, (y) => y * width + x);

  const rails = new Uint8Array(data.length);
  for (let i = 0; i < rails.length; i++) rails[i] = both[i] && !inside[i] ? 1 : 0;
  // 판단이 안 선 칸(모서리, 두꺼운 덩어리 속, 난간 가장자리 줄): 난간과 더 많이 맞닿은 덩어리는 난간
  const seen = new Uint8Array(data.length);
  const unknown = (i: number) => inRun[i] && !inside[i] && !rails[i];
  for (let s = 0; s < data.length; s++) {
    if (seen[s] || !unknown(s)) continue;
    const part: number[] = [];
    const stack = [s];
    seen[s] = 1;
    let toRail = 0;
    let toWall = 0;
    while (stack.length) {
      const i = stack.pop()!;
      part.push(i);
      const x = i % width;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j < 0 || j >= data.length || !inRun[j] || seen[j]) continue;
        if (unknown(j)) (seen[j] = 1), stack.push(j);
        else if (rails[j]) toRail++;
        else toWall++;
      }
    }
    if (toRail > toWall) for (const i of part) rails[i] = 1;
  }
  return rails;
}

/**
 * 걸어볼 때 깔 바닥: 집 안은 마루, 욕조가 있는 방은 타일, 집 밖은 시멘트 바닥, 다다미는 그 위에 그린다.
 * 도면 사진 대신 실제 바닥처럼 보이게 하려는 것이라 크기는 축척(cm)에 맞춘다.
 * sky 는 천장을 덮지 않을 칸(집 밖과 난간 위, findAreas·findRails). null 이면 천장을 모두 덮는다.
 */
export function paintWalkFloor({
  mask,
  cmPx,
  doors,
  furniture,
  tatami,
  sky,
  paintMats,
  maxTexture = MAX_TEXTURE,
}: {
  mask: WallMask;
  cmPx: number;
  doors: DoorShape[];
  furniture: Furniture[];
  tatami: Rect[];
  sky: Uint8Array | null;
  paintMats: (ctx: CanvasRenderingContext2D, mats: Rect[], cmPx: number) => void;
  maxTexture?: number;
}): WalkFloor {
  const { width, height } = mask;
  const k = Math.min(PX_PER_CM * cmPx, maxTexture / Math.max(width, height)); // 그림 픽셀 / 도면 픽셀
  const cm = k / cmPx; // 그림 픽셀 / cm
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * k));
  canvas.height = Math.max(1, Math.round(height * k));
  const ctx = canvas.getContext("2d")!;

  // 마루: 가로로 놓인 널, 줄마다 이음매를 엇갈린다
  const rnd = random(width * 7919 + height * 104729);
  const plankH = PLANK_W * cm;
  for (let y = 0; y < canvas.height; y += plankH) {
    let x = -rnd() * PLANK_LEN[1] * cm;
    while (x < canvas.width) {
      const len = (PLANK_LEN[0] + rnd() * (PLANK_LEN[1] - PLANK_LEN[0])) * cm;
      ctx.fillStyle = WOOD[Math.floor(rnd() * WOOD.length)];
      ctx.fillRect(x, y, len, plankH);
      // 나뭇결
      ctx.strokeStyle = "rgba(120, 80, 40, 0.08)";
      ctx.lineWidth = Math.max(0.5, 0.3 * cm);
      for (let g = 0; g < 3; g++) {
        const gy = y + (0.2 + rnd() * 0.6) * plankH;
        ctx.beginPath();
        ctx.moveTo(x, gy);
        ctx.lineTo(x + len, gy + (rnd() - 0.5) * plankH * 0.3);
        ctx.stroke();
      }
      ctx.fillStyle = WOOD_SEAM;
      ctx.fillRect(x, y, Math.max(1, 0.25 * cm), plankH);
      x += len;
    }
    ctx.fillStyle = WOOD_SEAM;
    ctx.fillRect(0, y, canvas.width, Math.max(1, 0.25 * cm));
  }

  // 욕조가 있는 방: 타일
  for (const room of findBaths(mask, cmPx, doors, furniture)) {
    paintRegion(ctx, regionCanvas(room, width, height), (c) => {
      c.fillStyle = TILE_COLOR;
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.fillStyle = TILE_JOINT;
      const step = TILE * cm;
      const joint = Math.max(1, 0.4 * cm);
      for (let t = 0; t < canvas.width; t += step) c.fillRect(t, 0, joint, canvas.height);
      for (let t = 0; t < canvas.height; t += step) c.fillRect(0, t, canvas.width, joint);
    });
  }

  let indoor: HTMLCanvasElement | null = null;
  if (sky) {
    paintRegion(ctx, regionCanvas(sky, width, height), (c) => {
      c.fillStyle = OUTSIDE;
      c.fillRect(0, 0, canvas.width, canvas.height);
    });
    const inside = new Uint8Array(sky.length);
    for (let i = 0; i < inside.length; i++) inside[i] = sky[i] ? 0 : 1;
    indoor = regionCanvas(inside, width, height);
  }

  ctx.save();
  ctx.scale(k, k);
  paintMats(ctx, tatami, cmPx);
  ctx.restore();
  return { floor: canvas, indoor };
}
