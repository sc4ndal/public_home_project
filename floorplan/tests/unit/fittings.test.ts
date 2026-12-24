import { describe, expect, it } from "vitest";
import { darkLines } from "../../src/lib/fixtures";
import { clearFittingWalls, findFittings, type Fitting } from "../../src/lib/fittings";
import { placeAutoFixtures } from "../../src/lib/furniture";
import { WALL } from "../../src/lib/walls";

/**
 * 시험용 가는 선 도면 (1px = 1cm, 400×300). 바깥벽(두께 10)은 마스크에 직접 칠한다.
 * - 변기: 위쪽 벽에 붙은 물탱크와 타원 그릇 (x 42~78)
 * - 세면대: 오른쪽 벽에 붙은 조리대 (x 330~389, y 100~170), 앞 선 x 330, 세로로 긴 타원 세면기
 * - 싱크대: 아래쪽 벽에 붙은 조리대 (x 150~310, y 230~289), 앞 선 y 230, 모서리가 둥근 개수대
 * - 옷장: 왼쪽 아래 구석의 벽 상자 (x 10~129, y 230~289), 앞 테두리(y 226~229)를 벽으로 잘못 잡았다. 가운데 점선 옷걸이 봉
 */
const W = 400;
const H = 300;

function plan() {
  const rgba = new Uint8ClampedArray(W * H * 4).fill(250);
  const mask = new Uint8Array(W * H);
  const dot = (x: number, y: number) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    rgba[i] = rgba[i + 1] = rgba[i + 2] = 40;
  };
  const line = (x0: number, y0: number, x1: number, y1: number, dash = 0) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let k = 0; k <= n; k++) {
      if (dash && Math.floor(k / dash) % 2) continue;
      const x = x0 + ((x1 - x0) * k) / n;
      const y = y0 + ((y1 - y0) * k) / n;
      dot(x, y);
      dot(x + (y0 === y1 ? 0 : 1), y + (y0 === y1 ? 1 : 0));
    }
  };
  const ellipse = (cx: number, cy: number, rx: number, ry: number) => {
    for (let k = 0; k < 720; k++) {
      const a = (k / 720) * Math.PI * 2;
      dot(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
      dot(cx + (rx - 1) * Math.cos(a), cy + (ry - 1) * Math.sin(a));
    }
  };
  const roundRect = (x0: number, y0: number, x1: number, y1: number, r: number) => {
    line(x0 + r, y0, x1 - r, y0);
    line(x0 + r, y1, x1 - r, y1);
    line(x0, y0 + r, x0, y1 - r);
    line(x1, y0 + r, x1, y1 - r);
    for (let k = 0; k <= 90; k++) {
      const a = (k / 180) * Math.PI;
      for (const d of [0, 1]) {
        const rr = r - d;
        dot(x1 - r + rr * Math.cos(a), y1 - r + rr * Math.sin(a));
        dot(x0 + r - rr * Math.cos(a), y1 - r + rr * Math.sin(a));
        dot(x1 - r + rr * Math.cos(a), y0 + r - rr * Math.sin(a));
        dot(x0 + r - rr * Math.cos(a), y0 + r - rr * Math.sin(a));
      }
    }
  };
  const wall = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        mask[y * W + x] = WALL;
        const i = (y * W + x) * 4;
        rgba[i] = rgba[i + 1] = rgba[i + 2] = 30;
      }
  };
  // 바깥벽
  wall(0, 0, W - 1, 9);
  wall(0, H - 10, W - 1, H - 1);
  wall(0, 0, 9, H - 1);
  wall(W - 10, 0, W - 1, H - 1);
  // 변기: 물탱크 (y 10~28) 와 타원 그릇 (36×48)
  line(40, 28, 80, 28);
  line(40, 10, 40, 28);
  line(80, 10, 80, 28);
  ellipse(60, 56, 18, 24);
  // 세면대 조리대: 앞 선, 양 끝 선, 타원 세면기 (30×46)
  line(330, 100, 330, 170);
  line(330, 100, 389, 100);
  line(330, 170, 389, 170);
  ellipse(365, 135, 15, 23);
  // 싱크대 조리대: 앞 선, 양 끝 선, 개수대 (46×40)
  line(150, 230, 310, 230);
  line(150, 230, 150, 289);
  line(310, 230, 310, 289);
  roundRect(200, 242, 246, 282, 10);
  // 옷장: 얇은 앞 테두리와 오른쪽 테두리를 벽으로 잡았다. 가운데 점선 봉
  wall(10, 226, 133, 229);
  wall(130, 230, 133, 289);
  line(15, 260, 125, 260, 4);
  return { rgba, mask };
}

function find() {
  const { rgba, mask } = plan();
  return { mask, fits: findFittings(rgba, mask, W, H, 1, darkLines(rgba, mask, W, H)) };
}

const one = (fits: Fitting[], kind: Fitting["kind"]) => {
  const got = fits.filter((f) => f.kind === kind);
  expect(got, kind).toHaveLength(1);
  return got[0];
};

describe("findFittings", () => {
  it("변기는 물탱크 쪽 벽에 등을 대고, 벽에서 그릇 앞 끝까지 길이로 놓는다", () => {
    const t = one(find().fits, "toilet");
    expect(t.back).toBe(0);
    expect(t.box.y).toBe(10);
    expect(Math.abs(t.box.y + t.box.h - 81)).toBeLessThanOrEqual(3);
    expect(Math.abs(t.box.x + t.box.w / 2 - 60)).toBeLessThanOrEqual(2);
  });

  it("세면기는 조리대 앞 선과 양 끝 선까지를 세면대로 보고, 등은 벽 쪽이다", () => {
    const b = one(find().fits, "washbasin");
    expect(b.back).toBe(90);
    expect(Math.abs(b.box.x - 330)).toBeLessThanOrEqual(3);
    expect(Math.abs(b.box.x + b.box.w - 390)).toBeLessThanOrEqual(2);
    expect(Math.abs(b.box.y - 102)).toBeLessThanOrEqual(3);
    expect(Math.abs(b.box.y + b.box.h - 169)).toBeLessThanOrEqual(3);
  });

  it("1.2m 넘게 이어진 조리대의 개수대는 싱크대다", () => {
    const s = one(find().fits, "sink");
    expect(s.back).toBe(180);
    expect(s.box.w).toBeGreaterThanOrEqual(150);
    expect(Math.abs(s.box.y - 230)).toBeLessThanOrEqual(3);
    expect(s.box.y + s.box.h).toBe(H - 10);
  });

  it("옷걸이 봉이 있는 벽 상자는 옷장이고, 앞 테두리만 벽에서 지운다", () => {
    const { mask, fits } = find();
    const w = one(fits, "wardrobe");
    expect(w.back).toBe(180);
    expect(w.clear).toEqual([{ x: 10, y: 226, w: 120, h: 4 }]);
    const before = mask[227 * W + 60];
    expect(before).toBe(WALL);
    clearFittingWalls(mask, W, H, fits);
    expect(mask[227 * W + 60]).toBe(0);
    // 옷장 옆 테두리와 바깥벽은 그대로
    expect(mask[260 * W + 131]).toBe(WALL);
    expect(mask[295 * W + 60]).toBe(WALL);
  });

  it("축척이 없으면 찾지 않는다", () => {
    const { rgba, mask } = plan();
    expect(findFittings(rgba, mask, W, H, 0, darkLines(rgba, mask, W, H))).toEqual([]);
  });

  it("집 밖에 있는 것은 버린다", () => {
    const { rgba, mask } = plan();
    const outside = new Uint8Array(W * H).fill(1);
    expect(findFittings(rgba, mask, W, H, 1, darkLines(rgba, mask, W, H), [], [], outside)).toEqual([]);
  });
});

describe("placeAutoFixtures", () => {
  const m = { width: W, height: H, data: new Uint8Array(W * H) };

  it("설비마다 가구를 놓고 등 쪽으로 돌린다 (등이 왼쪽·오른쪽이면 세로가 폭)", () => {
    const fits: Fitting[] = [
      { kind: "washbasin", box: { x: 330, y: 100, w: 60, h: 70 }, back: 90, clear: [] },
      { kind: "storage", box: { x: 10, y: 10, w: 60, h: 40 }, back: 0, clear: [] },
      { kind: "washer", box: { x: 100, y: 10, w: 52, h: 60 }, back: 0, clear: [] },
    ];
    const [basin, storage, washer] = placeAutoFixtures([], [], m, 1, fits);
    // 자리보다 한쪽마다 2cm 작게
    expect(basin).toMatchObject({ type: "washbasin", name: "세면대", x: 360, y: 135, w: 66, d: 56, rotation: 90, auto: true });
    expect(storage).toMatchObject({ type: "cabinet", name: "수납장", w: 56, d: 36, rotation: 0, auto: true });
    // 세탁기는 받침보다 조금 작게, 55~70cm 로
    expect(washer).toMatchObject({ type: "washer", w: 55, d: 55 });
  });

  it("손댄 가구가 이미 있는 자리에는 같은 종류를 다시 놓지 않는다", () => {
    const fit: Fitting = { kind: "toilet", box: { x: 40, y: 10, w: 40, h: 70 }, back: 0, clear: [] };
    const [auto] = placeAutoFixtures([], [], m, 1, [fit]);
    const mine = { ...auto, auto: undefined };
    delete mine.auto;
    expect(placeAutoFixtures([mine], [], m, 1, [fit])).toEqual([mine]);
    // 축척이 없으면 자동 가구는 모두 뺀다
    expect(placeAutoFixtures([auto], [], m, null, [fit])).toEqual([]);
  });
});
