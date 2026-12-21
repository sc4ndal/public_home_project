import { describe, expect, it } from "vitest";
import { dilate, networkCoverage } from "../../src/lib/linewalls";
import { DEFAULT_DETECT } from "../../src/lib/types";
import { detectPlan, WALL, WINDOW } from "../../src/lib/walls";

/**
 * 시험용 "가는 선" 평면도. 작은 분양 광고 사진처럼 벽을 글자만큼 가는 선으로 그린다. 1px = 1cm.
 * - 바깥벽: 2px 선 두 줄이 2px 틈으로 바짝 붙어 있다 (두 줄 벽 찾기로는 안 잡힌다)
 * - 칸막이: 2px 선 한 줄. 문 자리에도 선(문턱)이 끊기지 않고 이어진다
 * - 문 A: 문짝을 벽과 정확히 수직으로 그렸다 (문짝도 긴 직선이라 벽으로 잡히기 쉽다)
 * - 문 B: 문짝이 조금 기울었다 (85도)
 * - 벽으로 착각하기 쉬운 것: 하늘색 조리대 테두리, 치수선, 점선 천장선, 칸막이 위에 겹친 색 있는 기호
 */
const W = 720;
const H = 540;
const INK = 70;

function render() {
  const rgba = new Uint8ClampedArray(W * H * 4).fill(255);
  const put = (x: number, y: number, rgb: [number, number, number]) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const p = (y * W + x) * 4;
    rgba[p] = rgb[0];
    rgba[p + 1] = rgb[1];
    rgba[p + 2] = rgb[2];
  };
  const ink = (x: number, y: number) => put(x, y, [INK, INK, INK]);
  const hline = (x0: number, x1: number, y: number, w = 2) => {
    for (let x = x0; x < x1; x++) for (let k = 0; k < w; k++) ink(x, y + k);
  };
  const vline = (x: number, y0: number, y1: number, w = 2) => {
    for (let y = y0; y < y1; y++) for (let k = 0; k < w; k++) ink(x + k, y);
  };
  const rect = (x0: number, y0: number, x1: number, y1: number) => {
    hline(x0, x1, y0);
    hline(x0, x1, y1 - 2);
    vline(x0, y0, y1);
    vline(x1 - 2, y0, y1);
  };
  const segment = (ax: number, ay: number, bx: number, by: number) => {
    const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 2);
    for (let k = 0; k <= steps; k++) {
      const x = ax + ((bx - ax) * k) / steps;
      const y = ay + ((by - ay) * k) / steps;
      ink(x, y);
      ink(x + 1, y);
    }
  };
  const arc = (cx: number, cy: number, r: number, from: number, to: number) => {
    for (let d = from; d <= to; d += 0.25) {
      const a = (d * Math.PI) / 180;
      ink(cx + r * Math.cos(a), cy + r * Math.sin(a));
    }
  };

  // 하늘색 조리대 (선보다 먼저 칠한다): 오른쪽 위 방, 위·오른쪽 벽에 붙어 있다
  for (let y = 66; y < 126; y++) for (let x = 480; x < 655; x++) put(x, y, [180, 220, 240]);
  rect(480, 64, 656, 126);

  // 바깥벽: 바짝 붙은 두 줄
  rect(60, 60, 660, 480);
  rect(64, 64, 656, 476);
  // 칸막이
  vline(360, 64, 476);
  hline(64, 360, 270);

  // 문 A: 세로 칸막이, 경첩 (361, 210), 위로 80cm, 오른쪽 방으로 열림. 문짝은 정확히 수평
  arc(361, 210, 80, -90, 0);
  hline(361, 441, 209);
  // 문 B: 가로 칸막이, 경첩 (150, 271), 오른쪽으로 80cm, 아래 방으로 열림. 문짝은 85도
  arc(150, 271, 80, 0, 85);
  segment(150, 271, 150 + 80 * Math.cos((85 * Math.PI) / 180), 271 + 80 * Math.sin((85 * Math.PI) / 180));

  // 치수선과 눈금
  hline(60, 660, 30, 1);
  vline(60, 24, 37, 1);
  vline(659, 24, 37, 1);
  // 점선 천장선
  for (let x = 380; x < 640; x += 14) hline(x, x + 8, 400, 1);
  // 가로 칸막이 위에 겹친 청록색 기호 (콘센트 등)
  for (let y = 258; y <= 284; y++) for (let x = 248; x <= 274; x++) if (Math.hypot(x - 261, y - 271) <= 9) put(x, y, [70, 180, 190]);
  return rgba;
}

describe("가는 선 벽 도면", () => {
  const img = render();
  const result = detectPlan(img, W, H, DEFAULT_DETECT, 1);
  const cell = (x: number, y: number) => result.mask[y * W + x];

  it("자동 모드에서 가는 선 방식을 고른다", () => {
    expect(result.style).toBe("lines");
  });

  it("바깥벽과 칸막이를 벽으로 찾고, 기호가 겹친 칸막이도 끊기지 않는다", () => {
    for (const [x, y] of [
      [200, 62],
      [200, 478],
      [62, 300],
      [658, 300],
      [361, 400],
      [100, 271],
      [261, 271],
      [300, 271],
    ]) {
      expect(cell(x, y), `${x},${y}`).toBe(WALL);
    }
  });

  it("조리대 테두리, 치수선, 점선, 벽으로 잡힌 문짝은 벽으로 남지 않는다", () => {
    for (const [x, y] of [
      [560, 125],
      [481, 100],
      [300, 30],
      [500, 400],
      [420, 210],
    ]) {
      expect(cell(x, y), `${x},${y}`).not.toBe(WALL);
    }
  });

  it("문턱 선이 이어진 문 자리를 궤적과 문짝으로 찾아 벽 틈으로 만든다", () => {
    expect(result.doors).toHaveLength(2);
    const has = (hx: number, hy: number, ex: number, ey: number) =>
      result.doors.some((d) => Math.hypot(d.hinge.x - hx, d.hinge.y - hy) < 6 && Math.hypot(d.end.x - ex, d.end.y - ey) < 8);
    expect(has(361, 210, 361, 130), "문 A").toBe(true);
    expect(has(150, 271, 230, 271), "문 B").toBe(true);
    expect(cell(361, 170)).not.toBe(WALL);
    expect(cell(190, 271)).not.toBe(WALL);
  });

  it("창문으로 잘못 칠한 곳이 없다", () => {
    expect(result.mask.some((v) => v === WINDOW)).toBe(false);
  });

  it("가는 선 방식을 직접 골라도 같은 벽을 찾는다", () => {
    const forced = detectPlan(img, W, H, { ...DEFAULT_DETECT, style: "lines" }, 1);
    expect(forced.style).toBe("lines");
    let same = 0;
    let total = 0;
    for (let i = 0; i < forced.mask.length; i++) {
      if (forced.mask[i] !== WALL && result.mask[i] !== WALL) continue;
      total++;
      if (forced.mask[i] === result.mask[i]) same++;
    }
    expect(same / total).toBeGreaterThan(0.98);
  });
});

describe("가는 선 도구", () => {
  it("dilate 는 정사각형으로 r 칸 넓힌다", () => {
    const w = 9;
    const src = new Uint8Array(w * w);
    src[4 * w + 4] = 1;
    const out = dilate(src, w, w, 2);
    let count = 0;
    for (const v of out) count += v;
    expect(count).toBe(25);
    expect(out[2 * w + 2]).toBe(1);
    expect(out[1 * w + 4]).toBe(0);
  });

  it("networkCoverage 는 그물 칸 중 마스크 가까이 있는 비율이다", () => {
    const w = 100;
    const net = new Uint8Array(w * 10);
    const mask = new Uint8Array(w * 10);
    for (let x = 0; x < 100; x++) net[5 * w + x] = 1;
    for (let x = 0; x < 40; x++) mask[6 * w + x] = 1;
    expect(networkCoverage(net, mask, w, 10, 1)).toBeCloseTo(0.41, 2);
    // 그물이 거의 없으면 1 (가는 선 방식을 고르지 않게)
    expect(networkCoverage(new Uint8Array(w * 10), mask, w, 10, 1)).toBe(1);
  });
});
