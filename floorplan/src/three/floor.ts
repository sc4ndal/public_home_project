import type { DoorShape } from "../lib/doors";
import { paintDoor } from "../lib/entrance";
import type { Furniture, Rect, WallMask } from "../lib/types";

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
/** 집 밖으로 보려면 상하좌우 가운데 이만큼의 방향으로 막힘 없이 그림 가장자리까지 트여야 한다 (벽 틈 하나로 샌 방은 한 방향만 트인다) */
const OPEN_SIDES = 2;
/** 집 밖이 벽 범위 넓이의 이 비율을 넘으면 벽 틈으로 집 안까지 샌 것으로 보고 집 밖을 칠하지 않는다 */
const OUTSIDE_MAX_SHARE = 0.6;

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

/** 칸마다 위·아래·왼쪽·오른쪽 가운데 막힌 칸 없이 그림 가장자리까지 트인 방향 수 */
function openSides(closed: Uint8Array, width: number, height: number) {
  const open = new Uint8Array(closed.length);
  for (let y = 0; y < height; y++) {
    let hit = false;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      hit ||= !!closed[i];
      if (!hit) open[i]++;
    }
    hit = false;
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      hit ||= !!closed[i];
      if (!hit) open[i]++;
    }
  }
  for (let x = 0; x < width; x++) {
    let hit = false;
    for (let y = 0; y < height; y++) {
      const i = y * width + x;
      hit ||= !!closed[i];
      if (!hit) open[i]++;
    }
    hit = false;
    for (let y = height - 1; y >= 0; y--) {
      const i = y * width + x;
      hit ||= !!closed[i];
      if (!hit) open[i]++;
    }
  }
  return open;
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

/**
 * 바닥을 나눈다 (도면 픽셀마다 1 이면 그 칸).
 * baths: 욕조 둘레에서 벽·창문·닫힌 문까지 채운 방 (욕조마다, 너무 넓으면 문틈으로 샌 것으로 보고 뺀다).
 * outside: 도면 가장자리에서 막히지 않고 닿으면서, 상하좌우 가운데 OPEN_SIDES 방향 넘게 가장자리까지 트인 곳 (집 밖).
 *   벽·창이 빠진 틈 하나로 이어진 방은 틈 쪽 한 방향만 트여 집 안으로 남는다. 그래도 너무 넓게 새면 null.
 */
export function floorRegions(mask: WallMask, cmPx: number, doors: DoorShape[], furniture: Furniture[]) {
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

  const edge: number[] = [];
  for (let x = 0; x < width; x++) edge.push(x, (height - 1) * width + x);
  for (let y = 0; y < height; y++) edge.push(y * width, y * width + width - 1);
  let outside = flood(closed, width, edge, closed.length);
  if (outside) {
    const open = openSides(closed, width, height);
    for (let i = 0; i < outside.length; i++) if (open[i] < OPEN_SIDES) outside[i] = 0;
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
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out += outside[y * width + x];
    const box = (x1 - x0 + 1) * (y1 - y0 + 1);
    if (x1 < 0 || out > box * OUTSIDE_MAX_SHARE) outside = null;
  }
  return { baths, outside };
}

/**
 * 걸어볼 때 깔 바닥: 집 안은 마루, 욕조가 있는 방은 타일, 집 밖은 시멘트 바닥, 다다미는 그 위에 그린다.
 * 도면 사진 대신 실제 바닥처럼 보이게 하려는 것이라 크기는 축척(cm)에 맞춘다.
 */
export function paintWalkFloor(
  mask: WallMask,
  cmPx: number,
  doors: DoorShape[],
  furniture: Furniture[],
  tatami: Rect[],
  paintMats: (ctx: CanvasRenderingContext2D, mats: Rect[], cmPx: number) => void,
  maxTexture = MAX_TEXTURE,
): WalkFloor {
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

  const { baths, outside } = floorRegions(mask, cmPx, doors, furniture);

  // 욕조가 있는 방: 타일
  for (const room of baths) {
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
  if (outside) {
    paintRegion(ctx, regionCanvas(outside, width, height), (c) => {
      c.fillStyle = OUTSIDE;
      c.fillRect(0, 0, canvas.width, canvas.height);
    });
    const inside = new Uint8Array(outside.length);
    for (let i = 0; i < inside.length; i++) inside[i] = outside[i] ? 0 : 1;
    indoor = regionCanvas(inside, width, height);
  }

  ctx.save();
  ctx.scale(k, k);
  paintMats(ctx, tatami, cmPx);
  ctx.restore();
  return { floor: canvas, indoor };
}
