import { corners, elevationOf, isFlat } from "./furniture";
import type { Furniture, WallMask } from "./types";
import { findOpenSpot, integral, wallsCenter } from "./walls";

export type WalkStart = { x: number; y: number; dirX: number; dirY: number };

/** 머리 위에 걸린 물건(상부장 등)은 이 높이(cm)부터 지나갈 수 있다고 본다 */
const OVERHEAD_CM = 150;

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

/**
 * 걷기 시작 자리와 바라볼 방향 (도면 픽셀 좌표).
 * 50cm 간격 후보 자리마다 32 방향으로 트인 거리를 재서, 사방이 넓게 트인 자리(복도보다 방 한가운데)를 고르고
 * 그 자리에서 정면 ±45° 가 가장 트인 쪽을 본다.
 */
export function pickWalkStart(mask: WallMask, furniture: Furniture[], cmPx: number): WalkStart {
  const mPerPx = cmPx / 100;
  const solid = solidMask(mask, furniture, cmPx);
  const { width, height } = solid;
  const sat = integral(solid);
  const r = Math.ceil(0.4 / mPerPx);
  const cap = 5 / mPerPx; // 문·창문 틈 너머로 길게 뻗은 한 줄기가 점수를 독차지하지 않게
  const stepPx = Math.max(1, 0.05 / mPerPx);
  const grid = Math.max(2, Math.round(0.5 / mPerPx));
  const c = wallsCenter(mask);
  const RAYS = 32;
  const dirs = Array.from({ length: RAYS }, (_, i) => [Math.cos((i / RAYS) * Math.PI * 2), Math.sin((i / RAYS) * Math.PI * 2)]);
  let best: (WalkStart & { score: number }) | null = null;
  for (let y = r; y < height - r; y += grid) {
    for (let x = r; x < width - r; x += grid) {
      if (sat.sum(x - r, y - r, x + r, y + r) !== 0) continue;
      const dist = dirs.map(([ux, uy]) => {
        let d = r;
        while (d < cap) {
          const qx = Math.floor(x + ux * d);
          const qy = Math.floor(y + uy * d);
          if (qx < 0 || qy < 0 || qx >= width || qy >= height || solid.data[qy * width + qx]) break;
          d += stepPx;
        }
        return Math.min(d, cap);
      });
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
      best = { score, x, y, dirX: dirs[dir][0], dirY: dirs[dir][1] };
    }
  }
  if (!best) {
    const spot = findOpenSpot(mask, { x: Math.round(c.x), y: Math.round(c.y) }, r);
    return { ...spot, dirX: 0, dirY: 1 };
  }
  return { x: best.x, y: best.y, dirX: best.dirX, dirY: best.dirY };
}
