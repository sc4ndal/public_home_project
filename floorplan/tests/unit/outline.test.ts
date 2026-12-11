import { describe, expect, it } from "vitest";
import { detectOutlineWalls, lineMask } from "../../src/lib/outline";
import { DEFAULT_DETECT } from "../../src/lib/types";
import { detectPlan, WALL, WINDOW } from "../../src/lib/walls";
import { SAMPLE_HEIGHT, SAMPLE_WIDTH, renderSampleBuffer } from "../../src/lib/sample-plan";
import { OUTLINE_CM_PX, OUTLINE_H, OUTLINE_OPENINGS, OUTLINE_W, outlineDoorCount, outlineWallRects, outlineWindowRects, renderOutlinePlan } from "./outline-plan";

function rasterize(rects: { x0: number; y0: number; x1: number; y1: number }[]) {
  const out = new Uint8Array(OUTLINE_W * OUTLINE_H);
  for (const r of rects) for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) out[y * OUTLINE_W + x] = 1;
  return out;
}

function iou(mask: Uint8Array, value: number, truth: Uint8Array) {
  let inter = 0;
  let union = 0;
  for (let i = 0; i < mask.length; i++) {
    const m = mask[i] === value;
    if (m && truth[i]) inter++;
    if (m || truth[i]) union++;
  }
  return inter / union;
}

describe("두 줄 벽 도면", () => {
  const img = renderOutlinePlan();
  const result = detectPlan(img, OUTLINE_W, OUTLINE_H, DEFAULT_DETECT, OUTLINE_CM_PX);

  it("자동 모드에서 두 줄 벽 방식을 골라 벽을 거의 그대로 찾는다 (IoU 95% 이상)", () => {
    expect(result.style).toBe("outline");
    expect(iou(result.mask, WALL, rasterize(outlineWallRects()))).toBeGreaterThan(0.95);
  });

  it("벽 면 두 줄 + 유리 선이 그어진 틈은 벽이 아니라 창문이다", () => {
    expect(iou(result.mask, WINDOW, rasterize(outlineWindowRects()))).toBeGreaterThan(0.9);
  });

  it("치수선, 글자, 점선 천장선, 욕조 테두리, 벽에 붙은 가구 선은 벽으로 남지 않는다", () => {
    const truth = rasterize(outlineWallRects());
    let extra = 0;
    for (let i = 0; i < truth.length; i++) if (result.mask[i] === WALL && !truth[i]) extra++;
    // 벽 끝 마감선 바깥 1px 정도만 허용
    expect(extra).toBeLessThan(300);
  });

  it("열림 궤적이 그려진 벽 틈을 모두 문으로 찾는다", () => {
    expect(result.doors).toHaveLength(outlineDoorCount());
    for (const o of OUTLINE_OPENINGS.filter((g) => g.kind === "door")) {
      const mid = (o.from + o.to) / 2;
      const hit = result.doors.some((d) => {
        const along = o.axis === "h" ? (d.hinge.x + d.end.x) / 2 : (d.hinge.y + d.end.y) / 2;
        const across = o.axis === "h" ? (d.hinge.y + d.end.y) / 2 : (d.hinge.x + d.end.x) / 2;
        return Math.abs(along - mid) < 6 && Math.abs(across - o.at) < 12 && Math.abs(Math.hypot(d.end.x - d.hinge.x, d.end.y - d.hinge.y) - (o.to - o.from)) < 8;
      });
      expect(hit, `${o.axis} ${o.at} ${o.from}-${o.to}`).toBe(true);
    }
  });

  it("벽을 칠한 도면(샘플)은 자동 모드에서 칠한 벽 방식을 그대로 쓴다", () => {
    expect(detectPlan(renderSampleBuffer(), SAMPLE_WIDTH, SAMPLE_HEIGHT, DEFAULT_DETECT, 1).style).toBe("filled");
  });

  it("칠한 벽 방식만 고르면 두 줄 벽 도면에서는 벽이 거의 없다 (예전 동작)", () => {
    const filled = detectPlan(img, OUTLINE_W, OUTLINE_H, { ...DEFAULT_DETECT, style: "filled" }, OUTLINE_CM_PX);
    let walls = 0;
    for (const v of filled.mask) walls += v === WALL ? 1 : 0;
    expect(walls).toBeLessThan(2000);
  });

  it("축척을 몰라도 벽 모양은 찾는다", () => {
    const walls = detectOutlineWalls(lineMask(img, OUTLINE_W, OUTLINE_H, DEFAULT_DETECT), OUTLINE_W, OUTLINE_H, 1500 / OUTLINE_H);
    let inter = 0;
    let union = 0;
    const truth = rasterize(outlineWallRects());
    for (let i = 0; i < walls.length; i++) {
      if (walls[i] && truth[i]) inter++;
      if (walls[i] || truth[i]) union++;
    }
    expect(inter / union).toBeGreaterThan(0.8);
  });
});
