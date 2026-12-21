import { describe, expect, it } from "vitest";
import { CATALOG } from "../../src/lib/catalog";
import { createFurniture } from "../../src/lib/furniture";
import { SAMPLE_FURNITURE, SAMPLE_HEIGHT, SAMPLE_WIDTH, renderSampleBuffer, sampleDoors } from "../../src/lib/sample-plan";
import { DEFAULT_DETECT } from "../../src/lib/types";
import { findEntrance } from "../../src/lib/entrance";
import { findInnerDoor, pickWalkStart, solidMask } from "../../src/lib/walk";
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

  it("현관문을 찾아 그 안쪽에서 집 안을 보며 선다", () => {
    const doors = sampleDoors();
    const e = findEntrance(mask, doors, 1);
    expect(e).not.toBeNull();
    // 샘플의 현관문은 위쪽 바깥벽 (y 80) 의 x 490~590 이다
    expect(Math.min(e!.door.hinge.x, e!.door.end.x)).toBe(490);
    expect(e!.door.hinge.y).toBe(80);
    expect(e!.out.y).toBeLessThan(-0.9);
    const s = pickWalkStart(mask, furniture, 1, doors);
    // 현관 칸 (x 460~640, y 80~310) 안, 집 안쪽(아래)을 본다
    expect(s.x).toBeGreaterThan(460);
    expect(s.x).toBeLessThan(640);
    expect(s.y).toBeGreaterThan(100);
    expect(s.y).toBeLessThan(310);
    expect(s.dirY).toBeGreaterThan(0.7);
    const solid = solidMask(mask, furniture, 1);
    for (let dy = -20; dy <= 20; dy += 4) for (let dx = -20; dx <= 20; dx += 4) expect(solid.data[(s.y + dy) * solid.width + s.x + dx]).toBe(0);
  });

  it("현관문이 없으면 (방 문만 있으면) 집 한가운데 넓은 곳에서 선다", () => {
    const inner = sampleDoors().filter((d) => d.hinge.y !== 80);
    expect(findEntrance(mask, inner, 1)).toBeNull();
    expect(pickWalkStart(mask, furniture, 1, inner)).toEqual(pickWalkStart(mask, furniture, 1));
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

/**
 * 1px = 3cm 인 작은 집: 바깥 벽 (20~180, 20~130). 왼쪽 바깥벽 y 92~122 에 현관문,
 * 현관·복도 (x 26~60) 위쪽에 화장실 (y 26~50, 문 x 32~56), 복도와 거실 (x 66~174) 사이 벽(x 60~66)에 중문 (y 90~114).
 */
function hallPlan(opts: { openHall?: boolean; noInnerDoor?: boolean } = {}) {
  const W = 200;
  const H = 150;
  const data = new Uint8Array(W * H);
  const fill = (x0: number, y0: number, x1: number, y1: number, v = 1) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[y * W + x] = v;
  };
  fill(20, 20, 180, 26);
  fill(20, 124, 180, 130);
  fill(20, 20, 26, 130);
  fill(174, 20, 180, 130);
  fill(20, 92, 26, 122, 0);
  fill(26, 50, 60, 56);
  fill(26, 50, 32, 56);
  fill(32, 50, 56, 56, 0);
  if (!opts.openHall) {
    fill(60, 26, 66, 124);
    if (!opts.noInnerDoor) fill(60, 90, 66, 114, 0);
  }
  const front = { hinge: { x: 23, y: 92 }, end: { x: 23, y: 122 }, side: 1 as const, thickness: 6 };
  const toilet = { hinge: { x: 32, y: 53 }, end: { x: 56, y: 53 }, side: 1 as const, thickness: 6 };
  const inner = { hinge: { x: 63, y: 90 }, end: { x: 63, y: 114 }, side: 1 as const, thickness: 6 };
  return { mask: { width: W, height: H, data }, front, toilet, inner };
}

describe("현관 중문", () => {
  it("현관에서 거실로 가는 문을 고른다 (화장실 문은 고르지 않는다)", () => {
    const { mask, front, toilet, inner } = hallPlan();
    expect(findEntrance(mask, [front, toilet, inner], 3)?.door).toBe(front);
    expect(findInnerDoor(mask, [front, toilet, inner], 3)).toBe(inner);
    expect(findInnerDoor(mask, [toilet, inner, front], 3)).toBe(inner);
  });

  it("현관에서 방 문(현관보다 좁은 방)만 있으면 고르지 않는다", () => {
    const { mask, front, toilet } = hallPlan({ noInnerDoor: true });
    expect(findInnerDoor(mask, [front, toilet], 3)).toBeNull();
  });

  it("현관이 집 안으로 트였거나 현관문을 못 찾으면 null", () => {
    const open = hallPlan({ openHall: true });
    expect(findInnerDoor(open.mask, [open.front, open.toilet], 3)).toBeNull();
    const { mask, toilet, inner } = hallPlan();
    expect(findInnerDoor(mask, [toilet, inner], 3)).toBeNull();
  });

  it("샘플 도면에서는 현관 아래쪽 문이 중문이다", () => {
    const d = findInnerDoor(mask, sampleDoors(), 1);
    expect(d).not.toBeNull();
    expect(d!.hinge).toEqual({ x: 480, y: 310 });
  });
});

