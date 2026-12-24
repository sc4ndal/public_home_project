import { describe, expect, it } from "vitest";
import { clearTubRims, findBathtubs, findFixtures } from "../../src/lib/fixtures";
import { placeAutoFixtures, touched } from "../../src/lib/furniture";
import type { Furniture, Rect } from "../../src/lib/types";
import { WALL } from "../../src/lib/walls";

/**
 * 시험용 일본식 평면도 (1px = 1cm). 벽은 칠한 벽(마스크도 직접 만든다).
 * - A: 6帖 다다미방 (x 32~302, y 32~392). 가운데 이름표가 다다미 선 일부를 가린다
 * - D: 4.5帖 다다미방 (x 314~584, y 32~302). 가운데 반 장 안에 이름표가 있다
 * - B: 나뭇결 줄무늬 마루 (x 596~1068, y 32~392) — 다다미가 아니다
 * - 욕실 (x 32~260, y 404~668): 위쪽 벽에 붙은 욕조 (바깥 160×75, 안쪽은 모서리가 둥근 네모)
 * - 화장실 (x 272~400): 타원 변기 — 욕조가 아니다
 * - 부엌 (x 412~1068): 조리대와 작은 개수대 — 욕조가 아니다
 */
const W = 1100;
const H = 700;
const BG = 245;
const LINE = 110;

function plan(opts: { tatami?: boolean; dashed?: boolean } = {}) {
  const tatami = opts.tatami ?? true;
  const rgba = new Uint8ClampedArray(W * H * 4).fill(BG);
  const mask = new Uint8Array(W * H);
  const put = (x: number, y: number, v: number) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const p = (y * W + x) * 4;
    rgba[p] = rgba[p + 1] = rgba[p + 2] = v;
  };
  const fill = (x0: number, y0: number, x1: number, y1: number, v: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) put(x, y, v);
  };
  const wall = (x0: number, y0: number, x1: number, y1: number) => {
    fill(x0, y0, x1, y1, 40);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) mask[y * W + x] = WALL;
  };
  const hline = (x0: number, x1: number, y: number) => fill(x0, y - 1, x1, y + 1, LINE);
  const vline = (x: number, y0: number, y1: number) => fill(x - 1, y0, x + 1, y1, LINE);
  /** 모서리가 둥근 네모 선 */
  const rounded = (x0: number, y0: number, x1: number, y1: number, r: number) => {
    hline(x0 + r, x1 - r, y0);
    hline(x0 + r, x1 - r, y1);
    vline(x0, y0 + r, y1 - r);
    vline(x1, y0 + r, y1 - r);
    for (const [cx, cy, from] of [
      [x0 + r, y0 + r, 180],
      [x1 - r, y0 + r, 270],
      [x1 - r, y1 - r, 0],
      [x0 + r, y1 - r, 90],
    ]) {
      for (let d = from; d <= from + 90; d += 1) {
        const a = (d * Math.PI) / 180;
        for (const k of [-0.5, 0.5]) put(cx + (r + k) * Math.cos(a), cy + (r + k) * Math.sin(a), LINE);
      }
    }
  };
  /** 이름표: 흰 네모와 글자 획 */
  const label = (x0: number, y0: number, x1: number, y1: number) => {
    fill(x0, y0, x1, y1, 255);
    for (let k = 0; k < 4; k++) {
      fill(x0 + 10 + k * 18, y0 + 12, x0 + 13 + k * 18, y1 - 12, 60);
      fill(x0 + 6 + k * 18, y0 + 20 + k * 6, x0 + 20 + k * 18, y0 + 23 + k * 6, 60);
    }
  };

  // 벽
  wall(20, 20, 1080, 32);
  wall(20, 668, 1080, 680);
  wall(20, 20, 32, 680);
  wall(1068, 20, 1080, 680);
  wall(302, 32, 314, 392);
  wall(314, 302, 596, 314);
  wall(584, 32, 596, 314);
  wall(32, 392, 1068, 404);
  wall(260, 404, 272, 668);
  wall(400, 404, 412, 668);

  if (tatami) {
    // 점선이면 다다미 경계선을 일점쇄선(40cm 선, 3cm 틈, 8cm 점)으로 긋는다 (천장 높이 표시 같은 점선 네모)
    const seamH = (x0: number, x1: number, y: number) => {
      if (!opts.dashed) return hline(x0, x1, y);
      for (let x = x0; x < x1; x += 54) hline(x, Math.min(x1, x + 40), y), hline(Math.min(x1, x + 43), Math.min(x1, x + 51), y);
    };
    const seamV = (x: number, y0: number, y1: number) => {
      if (!opts.dashed) return vline(x, y0, y1);
      for (let y = y0; y < y1; y += 54) vline(x, y, Math.min(y1, y + 40)), vline(x, Math.min(y1, y + 43), Math.min(y1, y + 51));
    };
    // A: 6帖 (반 장 90cm 칸 3×4)
    const ax = 32;
    const ay = 32;
    seamV(ax + 90, ay + 90, ay + 270);
    seamV(ax + 180, ay, ay + 360);
    seamH(ax, ax + 180, ay + 90);
    seamH(ax + 180, ax + 270, ay + 180);
    seamH(ax, ax + 180, ay + 270);
    label(120, 170, 220, 250);
    // D: 4.5帖 (3×3, 가운데 반 장)
    const dx = 314;
    const dy = 32;
    seamH(dx, dx + 180, dy + 90);
    seamV(dx + 180, dy, dy + 180);
    seamH(dx + 90, dx + 270, dy + 180);
    seamV(dx + 90, dy + 90, dy + 270);
    label(dx + 100, dy + 110, dx + 172, dy + 160);
  }
  // B: 나뭇결 마루
  for (let y = 44; y < 392; y += 12) hline(596, 1068, y);

  // 욕조: 바깥 테두리 오른쪽·아래 선, 안쪽 둥근 네모 (8cm 안쪽)
  vline(192, 404, 480);
  hline(32, 192, 479);
  rounded(41, 413, 183, 470, 14);
  // 변기: 타원과 물탱크
  for (let d = 0; d < 360; d += 0.5) {
    const a = (d * Math.PI) / 180;
    for (const k of [-0.5, 0.5]) put(336 + (22 + k) * Math.cos(a), 500 + (34 + k) * Math.sin(a), LINE);
  }
  fill(310, 412, 362, 414, LINE);
  fill(310, 440, 362, 442, LINE);
  vline(310, 412, 442);
  vline(362, 412, 442);
  // 부엌: 조리대와 개수대
  hline(600, 800, 464);
  vline(800, 404, 464);
  rounded(640, 414, 700, 454, 8);

  return { rgba, mask };
}

const area = (r: Rect) => r.w * r.h;
function inside(r: Rect, box: Rect, slack = 4) {
  return r.x >= box.x - slack && r.y >= box.y - slack && r.x + r.w <= box.x + box.w + slack && r.y + r.h <= box.y + box.h + slack;
}

describe("다다미와 욕조 찾기", () => {
  const { rgba, mask } = plan();
  const found = findFixtures(rgba, mask, W, H, 1);

  it("6帖 방에 다다미 6장을 깐다 (이름표에 가린 선은 나머지 선으로 메운다)", () => {
    const room = { x: 32, y: 32, w: 270, h: 360 };
    const mats = found.tatami.filter((m) => inside(m, room));
    expect(mats).toHaveLength(6);
    for (const m of mats) {
      expect(Math.max(m.w, m.h)).toBeGreaterThan(170);
      expect(Math.max(m.w, m.h)).toBeLessThan(190);
      expect(Math.min(m.w, m.h)).toBeGreaterThan(80);
      expect(Math.min(m.w, m.h)).toBeLessThan(100);
    }
    expect(mats.reduce((s, m) => s + area(m), 0)).toBeGreaterThan(area(room) * 0.9);
  });

  it("4.5帖 방은 4장과 가운데 반 장이다", () => {
    const room = { x: 314, y: 32, w: 270, h: 270 };
    const mats = found.tatami.filter((m) => inside(m, room));
    expect(mats).toHaveLength(5);
    const half = mats.filter((m) => Math.abs(m.w - m.h) < 15);
    expect(half).toHaveLength(1);
    expect(half[0].x + half[0].w / 2).toBeCloseTo(314 + 135, -1);
    expect(half[0].y + half[0].h / 2).toBeCloseTo(32 + 135, -1);
  });

  it("나뭇결 마루와 욕실·부엌에는 다다미를 깔지 않는다", () => {
    expect(found.tatami.every((m) => m.x < 596 && m.y < 392)).toBe(true);
  });

  it("욕조 표시 자리를 바깥 테두리까지 찾고, 변기·개수대는 욕조로 보지 않는다", () => {
    expect(found.tubs).toHaveLength(1);
    const [t] = found.tubs;
    // 벽 안쪽에서 바깥 테두리 선까지 (32~192 × 404~479)
    expect(Math.abs(t.x - 32)).toBeLessThanOrEqual(3);
    expect(Math.abs(t.y - 404)).toBeLessThanOrEqual(3);
    expect(Math.abs(t.x + t.w - 193)).toBeLessThanOrEqual(4);
    expect(Math.abs(t.y + t.h - 480)).toBeLessThanOrEqual(4);
    for (let y = t.y; y < t.y + t.h; y++) for (let x = t.x; x < t.x + t.w; x++) expect(mask[y * W + x]).toBe(0);
  });

  it("점선으로 나뉜 방(양실의 천장 높이 표시 등)에는 다다미를 깔지 않는다", () => {
    const dashed = plan({ dashed: true });
    expect(findFixtures(dashed.rgba, dashed.mask, W, H, 1).tatami).toHaveLength(0);
  });

  it("다다미 선이 없는 같은 도면에서는 다다미를 찾지 않는다", () => {
    const bare = plan({ tatami: false });
    expect(findFixtures(bare.rgba, bare.mask, W, H, 1).tatami).toHaveLength(0);
  });

  it("축척을 모르면 아무것도 찾지 않는다", () => {
    expect(findFixtures(rgba, mask, W, H, 0)).toEqual({ tatami: [], tubs: [] });
  });
});

/** 작은 시험 도면 (1px = 1cm): 바깥 벽 12cm, 선은 ink 밝기로 굵기 2. lined 면 벽을 두 줄 선으로 그린다 */
function sketch(w: number, h: number, lined = false) {
  const rgba = new Uint8ClampedArray(w * h * 4).fill(BG);
  const mask = new Uint8Array(w * h);
  const put = (x: number, y: number, v: number) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = (y * w + x) * 4;
    rgba[p] = rgba[p + 1] = rgba[p + 2] = v;
  };
  const fill = (x0: number, y0: number, x1: number, y1: number, v: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) put(x, y, v);
  };
  const wall = (x0: number, y0: number, x1: number, y1: number) => {
    fill(x0, y0, x1, y1, 40);
    if (lined) fill(x0 + 2, y0 + 2, x1 - 2, y1 - 2, BG);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) mask[y * w + x] = WALL;
  };
  const rounded = (x0: number, y0: number, x1: number, y1: number, r: number, ink: number) => {
    fill(x0 + r, y0 - 1, x1 - r, y0 + 1, ink);
    fill(x0 + r, y1 - 1, x1 - r, y1 + 1, ink);
    fill(x0 - 1, y0 + r, x0 + 1, y1 - r, ink);
    fill(x1 - 1, y0 + r, x1 + 1, y1 - r, ink);
    for (const [cx, cy, from] of [
      [x0 + r, y0 + r, 180],
      [x1 - r, y0 + r, 270],
      [x1 - r, y1 - r, 0],
      [x0 + r, y1 - r, 90],
    ])
      for (let d = from; d <= from + 90; d += 1) {
        const a = (d * Math.PI) / 180;
        for (const k of [-0.5, 0.5]) put(cx + (r + k) * Math.cos(a), cy + (r + k) * Math.sin(a), ink);
      }
  };
  wall(0, 0, w, 12);
  wall(0, h - 12, w, h);
  wall(0, 0, 12, h);
  wall(w - 12, 0, w, h);
  return { rgba, mask, fill, wall, rounded };
}

describe("흐린 욕조와 테두리 벽", () => {
  it("연회색으로 흐리게 그린 욕조(유닛 욕실)도 찾는다", () => {
    const s = sketch(300, 260);
    const ink = BG - 18; // 기본 선 기준(30)보다 옅다
    s.rounded(20, 20, 180, 95, 4, ink); // 바깥 테두리
    s.rounded(28, 28, 172, 87, 15, ink); // 물 담는 곳
    expect(findBathtubs(s.rgba, s.mask, 300, 260, 1)).toHaveLength(0);
    const { tubs } = findFixtures(s.rgba, s.mask, 300, 260, 1);
    expect(tubs).toHaveLength(1);
    expect(Math.abs(tubs[0].x - 20)).toBeLessThanOrEqual(4);
    expect(Math.abs(tubs[0].x + tubs[0].w - 181)).toBeLessThanOrEqual(4);
  });

  it("조리대 끝의 개수대는 욕조 크기여도 욕조로 보지 않는다 (앞 선이 옆으로 계속 간다)", () => {
    const s = sketch(300, 260);
    s.fill(12, 76, 288, 78, LINE); // 조리대 앞 선
    s.rounded(205, 22, 280, 70, 12, LINE); // 개수대 (오른쪽 벽 옆)
    expect(findFixtures(s.rgba, s.mask, 300, 260, 1).tubs).toHaveLength(0);
  });

  it("욕조 앞 테두리를 벽으로 잡았으면 그 벽만 지우고 욕실 벽은 남긴다", () => {
    const s = sketch(184, 300);
    s.wall(12, 186, 172, 193); // 욕조 앞 테두리 선을 벽으로 잡은 띠
    s.rounded(20, 200, 164, 280, 15, LINE); // 물 담는 곳 (벽에서 8cm 안)
    const { tubs } = findFixtures(s.rgba, s.mask, 184, 300, 1);
    expect(tubs).toHaveLength(1);
    const mask = s.mask.slice();
    expect(clearTubRims(mask, 184, 300, tubs, 1)).toBeGreaterThan(0);
    for (const x of [20, 90, 160]) expect(mask[189 * 184 + x]).toBe(0);
    // 옆 벽과 바닥 쪽 바깥 벽은 그대로
    expect(mask[189 * 184 + 6]).toBe(WALL);
    expect(mask[189 * 184 + 177]).toBe(WALL);
    expect(mask[294 * 184 + 90]).toBe(WALL);
  });

  it("틈 없이 벽에 박힌, 모서리가 조금만 둥근 욕조도 찾는다 (테두리를 모두 벽으로 잡은 도면)", () => {
    const s = sketch(150, 296, true);
    s.wall(12, 186, 138, 193);
    s.rounded(13, 194, 137, 283, 9, LINE); // 선이 네 변 모두 벽에 붙어 있다
    const { tubs } = findFixtures(s.rgba, s.mask, 150, 296, 1);
    expect(tubs).toHaveLength(1);
    const mask = s.mask.slice();
    expect(clearTubRims(mask, 150, 296, tubs, 1)).toBeGreaterThan(0);
    expect(mask[189 * 150 + 75]).toBe(0);
  });

  it("한쪽 긴 변이 트인 욕조 옆 벽은 지우지 않는다", () => {
    const { rgba, mask } = plan();
    const { tubs } = findFixtures(rgba, mask, W, H, 1);
    expect(clearTubRims(mask.slice(), W, H, tubs, 1)).toBe(0);
  });
});

describe("자동 욕조 놓기", () => {
  const { mask: data } = plan();
  const mask = { width: W, height: H, data };
  const box = { x: 32, y: 404, w: 160, h: 75 };

  it("찾은 자리에 욕조를 놓고, 수도꼭지 쪽(등)을 가까운 벽으로 돌린다", () => {
    const [tub] = placeAutoFixtures([], [box], mask, 1);
    expect(tub).toMatchObject({ type: "bathtub", x: 112, y: 441.5, w: 160, d: 75, rotation: 0, auto: true });
    // 세로로 긴 자리: 오른쪽 벽이 가까우면 오른쪽(90도)
    const tall = placeAutoFixtures([], [{ x: 1000, y: 420, w: 68, h: 150 }], mask, 1);
    expect(tall[0]).toMatchObject({ w: 150, d: 68, rotation: 90 });
  });

  it("다시 찾으면 손대지 않은 자동 욕조만 바꾸고, 손댄 욕조와 다른 가구는 그대로 둔다", () => {
    const first = placeAutoFixtures([], [box], mask, 1);
    const sofa: Furniture = { id: "s", type: "sofa", name: "소파", x: 700, y: 200, rotation: 0, w: 200, d: 90, h: 80, color: "#888888" };
    const again = placeAutoFixtures([...first, sofa], [box], mask, 1);
    expect(again).toHaveLength(2);
    expect(again.find((f) => f.type === "bathtub")!.id).not.toBe(first[0].id);
    expect(again).toContainEqual(sofa);

    // 사용자가 옮긴 욕조는 자동 표시가 없어지고, 그 자리에는 새로 놓지 않는다
    const moved = touched({ ...first[0], x: 120 });
    expect(moved.auto).toBeUndefined();
    const kept = placeAutoFixtures([moved, sofa], [box], mask, 1);
    expect(kept).toEqual([moved, sofa]);
  });

  it("축척이 없으면 자동 욕조를 모두 뺀다", () => {
    const first = placeAutoFixtures([], [box], mask, 1);
    expect(placeAutoFixtures(first, [box], mask, null)).toEqual([]);
  });
});
