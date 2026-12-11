import { describe, expect, it } from "vitest";
import { CATALOG } from "../../src/lib/catalog";
import { distToSegment, flipHinge, flipSide, inSwing, leafTip, makeDoorShape, pickDoor } from "../../src/lib/doors";
import { corners, createFurniture, findConflicts } from "../../src/lib/furniture";
import { SAMPLE_FURNITURE, SAMPLE_HEIGHT, SAMPLE_WIDTH, renderSampleBuffer, sampleDoors } from "../../src/lib/sample-plan";
import { DEFAULT_DETECT, type Door } from "../../src/lib/types";
import { detectPlan } from "../../src/lib/walls";

const W = SAMPLE_WIDTH;
const H = SAMPLE_HEIGHT;
const detected = detectPlan(renderSampleBuffer(), W, H, DEFAULT_DETECT, 1);
const mask = { width: W, height: H, data: detected.mask };
const withId = (d: Omit<Door, "id">, id = "d"): Door => ({ ...d, id });

describe("문 찾기", () => {
  it("샘플 도면의 문 궤적을 모두 문으로 찾는다 (경첩, 열리는 쪽까지)", () => {
    const truth = sampleDoors();
    expect(truth.length).toBe(9);
    expect(detected.doors.length).toBe(truth.length);
    for (const t of truth) {
      const match = detected.doors.find((d) => Math.hypot(d.hinge.x - t.hinge.x, d.hinge.y - t.hinge.y) <= 4);
      expect(match, `경첩 ${t.hinge.x},${t.hinge.y}`).toBeDefined();
      expect(Math.hypot(match!.end.x - t.end.x, match!.end.y - t.end.y)).toBeLessThanOrEqual(4);
      expect(match!.side).toBe(t.side);
      expect(Math.abs(match!.thickness - t.thickness)).toBeLessThanOrEqual(2);
    }
  });

  it("축척을 모르면 문도 찾지 않는다", () => {
    expect(detectPlan(renderSampleBuffer(), W, H, DEFAULT_DETECT, null).doors).toEqual([]);
  });

  it("궤적 없는 벽 틈(창문, 뚫린 통로)은 문이 아니다", () => {
    // 위에서 9개 모두 정답과 짝지었으므로 남는 것이 없다. 창문 칸 위에도 문이 없다.
    for (const d of detected.doors) {
      const mid = { x: Math.round((d.hinge.x + d.end.x) / 2), y: Math.round((d.hinge.y + d.end.y) / 2) };
      expect(mask.data[mid.y * W + mid.x]).toBe(0);
    }
  });
});

describe("문 모양 계산", () => {
  const d = withId(makeDoorShape({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 1 }, 12));

  it("열리는 쪽: 가로 문이 아래로 열리면 문짝 끝이 아래에 있다", () => {
    expect(d.side).toBe(1);
    const tip = leafTip(d, 1);
    expect(tip.x).toBeCloseTo(0);
    expect(tip.y).toBeCloseTo(100);
    expect(leafTip(d, 0)).toEqual({ x: 100, y: 0 });
    expect(inSwing(d, { x: 30, y: 30 })).toBe(true);
    expect(inSwing(d, { x: 30, y: -30 })).toBe(false);
  });

  it("경첩을 바꿔도 열리는 쪽은 그대로, 여는 쪽을 바꾸면 반대", () => {
    const h = flipHinge(d);
    expect(h.hinge).toEqual({ x: 100, y: 0 });
    expect(leafTip(h, 1).y).toBeCloseTo(100);
    expect(leafTip(flipSide(d), 1).y).toBeCloseTo(-100);
  });

  it("누른 곳의 문을 고른다", () => {
    expect(pickDoor([d], { x: 50, y: 3 }, 5)?.id).toBe("d");
    expect(pickDoor([d], { x: 50, y: 40 }, 5)?.id).toBe("d"); // 궤적 안
    expect(pickDoor([d], { x: 50, y: -40 }, 5)).toBeNull();
    expect(distToSegment({ x: 150, y: 0 }, d.hinge, d.end)).toBe(50);
  });
});

describe("샘플 가구", () => {
  const furniture = SAMPLE_FURNITURE.map(([name, x, y, rotation, patch], i) => {
    const item = CATALOG.find((c) => c.name === name);
    expect(item, name).toBeDefined();
    return { ...createFurniture(item!, { x, y }), rotation, ...patch, id: `f${i}` };
  });

  it("벽이나 다른 가구와 겹치지 않는다 (싱크대 위 상부장, 세면대 위 거울 포함)", () => {
    expect([...findConflicts(furniture, mask, 1)].map((id) => furniture.find((f) => f.id === id)!.name)).toEqual([]);
  });

  it("문이 열리는 자리를 막지 않는다", () => {
    const doors = sampleDoors().map((d, i) => withId(d, `d${i}`));
    for (const f of furniture) {
      for (const d of doors) {
        const hit = corners(f, 1).some((c) => inSwing(d, c)) || inSwing(d, f);
        expect(hit, `${f.name} ↔ 문 ${d.hinge.x},${d.hinge.y}`).toBe(false);
      }
    }
  });

  it("욕실 비품과 주방 싱크대가 있다", () => {
    const names = furniture.map((f) => f.name);
    for (const n of ["싱크대", "상부장", "변기", "세면대", "욕조", "샤워부스", "욕실 거울", "세탁기"]) expect(names).toContain(n);
    expect(furniture.filter((f) => (f.elevation ?? 0) > 0).length).toBeGreaterThan(5);
  });
});
