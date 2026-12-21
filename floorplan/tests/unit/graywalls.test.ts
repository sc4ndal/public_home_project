import { describe, expect, it } from "vitest";
import { DEFAULT_DETECT } from "../../src/lib/types";
import { findEntrance } from "../../src/lib/entrance";
import { pickWalkStart } from "../../src/lib/walk";
import { detectPlan, WALL } from "../../src/lib/walls";

// 1px = 1cm 인 합성 도면. 판매 사이트 도면처럼 벽을 연한 회색(밝기 180)으로 칠했다. 문 궤적만 검은 선이다.
const W = 700;
const H = 500;
const GRAY = 180;

function canvas() {
  const px = new Uint8ClampedArray(W * H * 4).fill(255);
  const set = (x: number, y: number, v: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const p = (Math.round(y) * W + Math.round(x)) * 4;
    px[p] = px[p + 1] = px[p + 2] = v;
  };
  const fill = (x0: number, y0: number, x1: number, y1: number, v: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, v);
  };
  /** 회색으로 칠한 벽 토막 (테두리 없음) */
  const wall = (x0: number, y0: number, x1: number, y1: number) => fill(x0, y0, x1, y1, GRAY);
  /** 경첩 (hx, hy) 를 중심으로 a0 → a1 (도) 궤적과, leaf 방향(도)의 열린 문짝 선 */
  const door = (hx: number, hy: number, r: number, a0: number, a1: number, leaf: number) => {
    for (let a = a0; a <= a1; a += 0.2) {
      const t = (a * Math.PI) / 180;
      set(hx + r * Math.cos(t), hy + r * Math.sin(t), 40);
      set(hx + r * Math.cos(t) + 1, hy + r * Math.sin(t), 40);
    }
    const t = (leaf * Math.PI) / 180;
    for (let k = 0; k <= r; k++) {
      set(hx + k * Math.cos(t), hy + k * Math.sin(t), 40);
      set(hx + k * Math.cos(t), hy + k * Math.sin(t) + 1, 40);
    }
  };
  return { px, fill, wall, door };
}

/** 바깥벽 (150,50)-(650,450) 두께 18, 가운데 칸막이 x=400, 왼쪽 바깥벽에 밖으로 열리는 현관문, 칸막이에 방문 */
function grayPlan() {
  const c = canvas();
  c.wall(150, 50, 650, 68); // 위
  c.wall(150, 432, 650, 450); // 아래
  c.wall(632, 50, 650, 450); // 오른쪽
  c.wall(150, 50, 168, 300); // 왼쪽 (현관문 위)
  c.wall(150, 390, 168, 450); // 왼쪽 (현관문 아래)
  c.door(159, 300, 90, 90, 180, 180); // 현관문: 경첩 (159,300), 끝 (159,390), 밖(왼쪽)으로 열린다
  c.wall(392, 50, 408, 200); // 칸막이 (방문 위)
  c.wall(392, 290, 408, 450); // 칸막이 (방문 아래)
  c.door(400, 200, 90, 0, 90, 0); // 방문: 경첩 (400,200), 끝 (400,290), 오른쪽 방으로 열린다
  return c.px;
}

describe("연한 회색으로 칠한 벽", () => {
  const px = grayPlan();
  const r = detectPlan(px, W, H, { ...DEFAULT_DETECT, style: "auto" }, 1);
  const at = (x: number, y: number) => r.mask[y * W + x];

  it("자동은 벽 회색을 찾아 어두운 정도를 올리고 칠한 벽으로 찾는다", () => {
    expect(r.style).toBe("filled");
    expect(r.threshold).toBeGreaterThan(GRAY);
    expect(r.threshold).toBeLessThanOrEqual(225);
    for (const [x, y] of [
      [300, 59],
      [500, 441],
      [641, 250],
      [159, 150],
      [400, 120],
      [400, 380],
    ])
      expect(at(x, y), `${x},${y}`).toBe(WALL);
    // 방 바닥과 문 자리는 비어 있다
    for (const [x, y] of [
      [280, 250],
      [520, 250],
      [159, 345],
      [400, 245],
    ])
      expect(at(x, y), `${x},${y}`).toBe(0);
  });

  it("문 두 개를 찾고, 바깥벽의 문을 현관으로 본다", () => {
    expect(r.doors.length).toBe(2);
    const e = findEntrance({ width: W, height: H, data: r.mask }, r.doors, 1);
    expect(e).not.toBeNull();
    const mid = { x: (e!.door.hinge.x + e!.door.end.x) / 2, y: (e!.door.hinge.y + e!.door.end.y) / 2 };
    expect(Math.abs(mid.x - 159)).toBeLessThan(10);
    expect(Math.abs(mid.y - 345)).toBeLessThan(10);
    expect(e!.out.x).toBeLessThan(-0.9);
  });

  it("걷기는 현관 안쪽에서 집 안을 보며 시작한다", () => {
    const s = pickWalkStart({ width: W, height: H, data: r.mask }, [], 1, r.doors);
    expect(s.x).toBeGreaterThan(168);
    expect(s.x).toBeLessThan(300);
    expect(s.y).toBeGreaterThan(290);
    expect(s.y).toBeLessThan(400);
    expect(s.dirX).toBeGreaterThan(0.4);
  });

  it("칠한 벽을 고르면 슬라이더 값 그대로 쓴다", () => {
    const f = detectPlan(px, W, H, { ...DEFAULT_DETECT, style: "filled" }, 1);
    expect(f.threshold).toBe(DEFAULT_DETECT.threshold);
  });
});

describe("회색으로 칠한 바닥", () => {
  it("넓게 칠한 회색은 벽으로 보지 않고 어두운 정도를 그대로 둔다", () => {
    const c = canvas();
    // 방 바닥을 밝기 200 회색으로 칠하고, 벽은 검은 가는 선(3px)으로만 그렸다
    c.fill(150, 50, 650, 450, 200);
    c.fill(150, 50, 650, 53, 30);
    c.fill(150, 447, 650, 450, 30);
    c.fill(150, 50, 153, 450, 30);
    c.fill(647, 50, 650, 450, 30);
    c.fill(399, 50, 402, 450, 30);
    const r = detectPlan(c.px, W, H, { ...DEFAULT_DETECT, style: "auto" }, 1);
    expect(r.threshold).toBe(DEFAULT_DETECT.threshold);
    expect(r.mask[250 * W + 280]).toBe(0);
    expect(r.mask[250 * W + 520]).toBe(0);
  });
});
