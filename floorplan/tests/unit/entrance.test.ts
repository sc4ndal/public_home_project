import { describe, expect, it } from "vitest";
import { findEntrance } from "../../src/lib/entrance";
import { DEFAULT_DETECT } from "../../src/lib/types";
import { pickWalkStart } from "../../src/lib/walk";
import { detectPlan, WALL } from "../../src/lib/walls";

/**
 * 시험용 "가는 선" 평면도 (1px = 1cm). 왼쪽 바깥벽에 밖으로 열리는 현관문이 있고,
 * 현관(x 106~220, y 260~420)은 위·아래 칸막이와 오른쪽 선으로 둘러싸여 있다.
 * - step: 오른쪽이 현관 단차(上がり框). 12cm 떨어진 두 줄, 문 없음
 * - door: 오른쪽이 한 줄 칸막이이고 중문(여닫이)이 있다
 */
const W = 640;
const H = 560;
const INK = 70;

function render(right: "step" | "door") {
  const rgba = new Uint8ClampedArray(W * H * 4).fill(255);
  const ink = (x: number, y: number) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const p = (y * W + x) * 4;
    rgba[p] = rgba[p + 1] = rgba[p + 2] = INK;
  };
  const hline = (x0: number, x1: number, y: number) => {
    for (let x = x0; x < x1; x++) for (let k = 0; k < 2; k++) ink(x, y + k);
  };
  const vline = (x: number, y0: number, y1: number) => {
    for (let y = y0; y < y1; y++) for (let k = 0; k < 2; k++) ink(x + k, y);
  };
  const rect = (x0: number, y0: number, x1: number, y1: number) => {
    hline(x0, x1, y0);
    hline(x0, x1, y1 - 2);
    vline(x0, y0, y1);
    vline(x1 - 2, y0, y1);
  };
  const arc = (cx: number, cy: number, r: number, from: number, to: number) => {
    for (let d = from; d <= to; d += 0.25) ink(cx + r * Math.cos((d * Math.PI) / 180), cy + r * Math.sin((d * Math.PI) / 180));
  };

  // 바깥벽: 바짝 붙은 두 줄
  rect(100, 100, 600, 460);
  rect(104, 104, 596, 456);
  // 현관문: 왼쪽 바깥벽, 경첩 (101, 300), 아래로 80cm, 밖(왼쪽)으로 열림. 문짝은 수평
  arc(101, 300, 80, 90, 180);
  hline(21, 101, 299);
  // 현관 위·아래 칸막이
  hline(104, 234, 260);
  hline(104, 234, 420);
  if (right === "step") {
    vline(220, 260, 422);
    vline(232, 260, 422);
  } else {
    // 중문: 경첩 (221, 300), 아래로 80cm, 집 안(오른쪽)으로 열림
    vline(220, 260, 422);
    arc(221, 300, 80, 0, 90);
    hline(221, 301, 299);
  }
  // 집 안 칸막이 (방문 포함)
  vline(420, 104, 456);
  arc(421, 200, 80, 0, 90);
  hline(421, 501, 199);
  return rgba;
}

describe("현관 단차 선", () => {
  const step = detectPlan(render("step"), W, H, DEFAULT_DETECT, 1);
  const cell = (x: number, y: number) => step.mask[y * W + x];

  it("가는 선 도면에서 현관문을 찾는다", () => {
    expect(step.style).toBe("lines");
    const e = findEntrance({ width: W, height: H, data: step.mask }, step.doors, 1);
    expect(e).not.toBeNull();
    expect(Math.abs((e!.door.hinge.y + e!.door.end.y) / 2 - 340)).toBeLessThan(8);
    expect(e!.out.x).toBeLessThan(-0.9);
  });

  it("현관을 가두는 두 줄 단차 선은 벽에서 빠지고, 칸막이·바깥벽은 남는다", () => {
    for (const y of [280, 340, 400]) {
      expect(cell(221, y), `221,${y}`).not.toBe(WALL);
      expect(cell(233, y), `233,${y}`).not.toBe(WALL);
    }
    for (const [x, y] of [
      [160, 261],
      [160, 421],
      [102, 200],
      [102, 420],
      [421, 400],
    ])
      expect(cell(x, y), `${x},${y}`).toBe(WALL);
  });

  it("걷기는 현관 안에서 시작해 집 안으로 이어진다", () => {
    const s = pickWalkStart({ width: W, height: H, data: step.mask }, [], 1, step.doors);
    expect(s.x).toBeGreaterThan(106);
    expect(s.x).toBeLessThan(236);
    expect(s.y).toBeGreaterThan(262);
    expect(s.y).toBeLessThan(420);
    // 현관에서 집 안(오른쪽)까지 벽 없이 이어진다
    for (let x = s.x; x < 400; x++) expect(cell(x, s.y), `${x},${s.y}`).not.toBe(WALL);
  });

  it("중문이 있는 칸막이는 단차가 아니므로 남긴다", () => {
    const door = detectPlan(render("door"), W, H, DEFAULT_DETECT, 1);
    expect(door.mask[280 * W + 221]).toBe(WALL);
    expect(door.mask[400 * W + 221]).toBe(WALL);
  });
});
