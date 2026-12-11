import { describe, expect, it } from "vitest";
import { CATALOG } from "../../src/lib/catalog";
import { corners, createFurniture, findConflicts, findFreePlace, hitTest, overlapsEachOther, overlapsWall, pick } from "../../src/lib/furniture";
import { cmPerPx, isPlausibleScale } from "../../src/lib/scale";
import { DEFAULT_DETECT, type Furniture } from "../../src/lib/types";
import { detectWalls } from "../../src/lib/walls";
import {
  SAMPLE_CALIBRATION,
  SAMPLE_FURNITURE,
  SAMPLE_HEIGHT,
  SAMPLE_WIDTH,
  renderSampleBuffer,
} from "../../src/lib/sample-plan";

const item = (name: string) => CATALOG.find((c) => c.name === name)!;
const f = (patch: Partial<Furniture>): Furniture => ({ ...createFurniture(item("상자(직접 입력)"), { x: 50, y: 50 }), ...patch });

describe("축척", () => {
  it("두 점 거리와 실제 길이로 1px 당 cm 를 구한다", () => {
    expect(cmPerPx({ a: { x: 0, y: 0 }, b: { x: 300, y: 400 }, lengthMm: 5000 })).toBeCloseTo(1);
    expect(cmPerPx({ a: { x: 0, y: 0 }, b: { x: 2, y: 0 }, lengthMm: 5000 })).toBeNull();
    expect(cmPerPx({ a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, lengthMm: 0 })).toBeNull();
    expect(cmPerPx(SAMPLE_CALIBRATION)).toBeCloseTo(1);
  });

  it("말이 안 되는 축척을 알아챈다", () => {
    expect(isPlausibleScale(1, 1200, 900)).toBe(true);
    expect(isPlausibleScale(0.001, 1200, 900)).toBe(false);
    expect(isPlausibleScale(50, 1200, 900)).toBe(false);
  });
});

describe("가구 위치와 겹침", () => {
  it("회전한 가구의 꼭짓점과 클릭 판정", () => {
    const a = f({ x: 100, y: 100, w: 100, d: 20, rotation: 90 });
    const xs = corners(a, 1).map((p) => Math.round(p.x));
    expect(Math.min(...xs)).toBe(90);
    expect(Math.max(...xs)).toBe(110);
    expect(hitTest(a, { x: 100, y: 140 }, 1)).toBe(true);
    expect(hitTest(a, { x: 140, y: 100 }, 1)).toBe(false);
  });

  it("위에 놓인 가구부터 고른다", () => {
    const a = f({ id: "a", x: 50, y: 50 });
    const b = f({ id: "b", x: 60, y: 60 });
    expect(pick([a, b], { x: 55, y: 55 }, 1)?.id).toBe("b");
    expect(pick([a, b], { x: 500, y: 500 }, 1)).toBeNull();
  });

  it("가구끼리 겹침: 맞닿은 것은 괜찮고, 회전해서 겹치면 겹침", () => {
    const a = f({ x: 0, y: 0, w: 100, d: 100 });
    expect(overlapsEachOther(a, f({ x: 100, y: 0, w: 100, d: 100 }), 1)).toBe(false);
    expect(overlapsEachOther(a, f({ x: 90, y: 0, w: 100, d: 100 }), 1)).toBe(true);
    expect(overlapsEachOther(a, f({ x: 115, y: 0, w: 100, d: 100, rotation: 45 }), 1)).toBe(true);
    expect(overlapsEachOther(a, f({ x: 125, y: 0, w: 100, d: 100, rotation: 45 }), 1)).toBe(false);
    // 러그처럼 바닥에 까는 것은 겹쳐도 된다
    expect(overlapsEachOther(a, f({ x: 10, y: 0, h: 1 }), 1)).toBe(false);
  });

  it("벽을 파고들면 알려 준다 (회전 포함)", () => {
    const mask = { width: 200, height: 200, data: new Uint8Array(200 * 200) };
    for (let y = 0; y < 200; y++) for (let x = 100; x < 110; x++) mask.data[y * 200 + x] = 1;
    expect(overlapsWall(f({ x: 50, y: 100, w: 100, d: 40 }), mask, 1)).toBe(false); // 벽에 딱 붙음
    expect(overlapsWall(f({ x: 60, y: 100, w: 100, d: 40 }), mask, 1)).toBe(true);
    expect(overlapsWall(f({ x: 60, y: 100, w: 100, d: 40, rotation: 90 }), mask, 1)).toBe(false);
    expect(overlapsWall(f({ x: 70, y: 100, w: 100, d: 40, rotation: 30 }), mask, 1)).toBe(true);
  });

  it("샘플 도면에 미리 놓은 가구는 벽이나 서로 겹치지 않는다", () => {
    const data = detectWalls(renderSampleBuffer(), SAMPLE_WIDTH, SAMPLE_HEIGHT, DEFAULT_DETECT, 1);
    const list = SAMPLE_FURNITURE.map(([name, x, y, rotation]) => ({ ...createFurniture(item(name), { x, y }), rotation }));
    const bad = findConflicts(list, { width: SAMPLE_WIDTH, height: SAMPLE_HEIGHT, data }, 1);
    expect([...bad].map((id) => list.find((l) => l.id === id)!.name)).toEqual([]);
  });

  it("새 가구를 막힌 자리에 놓으면 가까운 빈자리로 옮긴다", () => {
    const mask = { width: SAMPLE_WIDTH, height: SAMPLE_HEIGHT, data: detectWalls(renderSampleBuffer(), SAMPLE_WIDTH, SAMPLE_HEIGHT, DEFAULT_DETECT, 1) };
    const list = SAMPLE_FURNITURE.map(([name, x, y, rotation]) => ({ ...createFurniture(item(name), { x, y }), rotation }));
    const bed = createFurniture(item("퀸 침대"), { x: 690, y: 620 }); // 거실 테이블 위
    expect(findConflicts([...list, bed], mask, 1).has(bed.id)).toBe(true);
    const at = findFreePlace(bed, list, mask, 1);
    const moved = { ...bed, ...at };
    expect(findConflicts([...list, moved], mask, 1).size).toBe(0);
    expect(Math.hypot(at.x - 690, at.y - 620)).toBeLessThan(400);
    // 이미 빈자리면 그대로
    const free = createFurniture(item("화분"), { x: 600, y: 450 });
    expect(findFreePlace(free, list, mask, 1)).toEqual({ x: 600, y: 450 });
  });
});
