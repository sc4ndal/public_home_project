import { describe, expect, it } from "vitest";
import { CATALOG } from "../../src/lib/catalog";
import { createFurniture } from "../../src/lib/furniture";
import { SAMPLE_FURNITURE, SAMPLE_HEIGHT, SAMPLE_WIDTH, renderSampleBuffer } from "../../src/lib/sample-plan";
import { DEFAULT_DETECT } from "../../src/lib/types";
import { pickWalkStart, solidMask } from "../../src/lib/walk";
import { detectWalls } from "../../src/lib/walls";

const item = (name: string) => CATALOG.find((c) => c.name === name)!;
const mask = { width: SAMPLE_WIDTH, height: SAMPLE_HEIGHT, data: detectWalls(renderSampleBuffer(), SAMPLE_WIDTH, SAMPLE_HEIGHT, DEFAULT_DETECT, 1) };
const furniture = SAMPLE_FURNITURE.map(([name, x, y, rotation]) => ({ ...createFurniture(item(name), { x, y }), rotation }));

/** 시작 자리에서 바라보는 쪽으로 몇 px 까지 트였는지 */
function clearAhead(s: ReturnType<typeof pickWalkStart>, solid: ReturnType<typeof solidMask>) {
  let d = 0;
  while (d < 2000) {
    const x = Math.floor(s.x + s.dirX * d);
    const y = Math.floor(s.y + s.dirY * d);
    if (x < 0 || y < 0 || x >= solid.width || y >= solid.height || solid.data[y * solid.width + x]) break;
    d++;
  }
  return d;
}

describe("걷기 시작 자리", () => {
  it("집 안, 벽·가구에서 떨어진 곳에서 트인 쪽을 본다", () => {
    const s = pickWalkStart(mask, furniture, 1);
    const solid = solidMask(mask, furniture, 1);
    // 샘플 도면의 집 안쪽 (여백 80px, 11m × 8m)
    expect(s.x).toBeGreaterThan(80);
    expect(s.x).toBeLessThan(1180);
    expect(s.y).toBeGreaterThan(80);
    expect(s.y).toBeLessThan(880);
    for (let dy = -40; dy <= 40; dy += 4) for (let dx = -40; dx <= 40; dx += 4) expect(solid.data[(s.y + dy) * solid.width + s.x + dx]).toBe(0);
    expect(clearAhead(s, solid), JSON.stringify(s)).toBeGreaterThan(150);
  });

  it("벽이 없어도 도면 안에 선다", () => {
    const empty = { width: 400, height: 300, data: new Uint8Array(400 * 300) };
    const s = pickWalkStart(empty, [], 1);
    expect(s.x).toBeGreaterThan(0);
    expect(s.x).toBeLessThan(400);
    expect(s.y).toBeGreaterThan(0);
    expect(s.y).toBeLessThan(300);
    expect(Math.hypot(s.dirX, s.dirY)).toBeCloseTo(1);
  });
});
