import { describe, expect, it } from "vitest";
import { DEFAULT_DETECT } from "../../src/lib/types";
import {
  countWalls,
  detectWalls,
  findOpenSpot,
  integral,
  mergeRects,
  open,
  packBits,
  paintCapsule,
  paintWall,
  packMask,
  removeSmallComponents,
  unpackBits,
  unpackMask,
  WALL,
  WINDOW,
} from "../../src/lib/walls";
import { SAMPLE_HEIGHT, SAMPLE_WIDTH, renderSampleBuffer, sampleWallRects, sampleWindowRects } from "../../src/lib/sample-plan";

function rasterize(rects: { x: number; y: number; w: number; h: number }[], w: number, h: number) {
  const out = new Uint8Array(w * h);
  for (const r of rects) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out[y * w + x] = 1;
  return out;
}

describe("벽 찾기", () => {
  const W = SAMPLE_WIDTH;
  const H = SAMPLE_HEIGHT;
  const mask = detectWalls(renderSampleBuffer(), W, H, DEFAULT_DETECT, 1);
  const truth = rasterize(sampleWallRects(), W, H);

  it("샘플 도면의 벽을 거의 그대로 찾는다 (IoU 95% 이상)", () => {
    let inter = 0;
    let union = 0;
    for (let i = 0; i < mask.length; i++) {
      const wall = mask[i] === WALL;
      if (wall && truth[i]) inter++;
      if (wall || truth[i]) union++;
    }
    expect(inter / union).toBeGreaterThan(0.95);
  });

  it("창문 선, 치수선, 글자 획은 벽으로 남지 않는다", () => {
    // 벽 끝에 붙은 문짝 선은 벽을 1px 넓힐 수 있다. 떨어진 선과 글자는 하나도 남지 않아야 한다.
    let extra = 0;
    let wall = 0;
    for (let i = 0; i < mask.length; i++) {
      if (truth[i]) wall++;
      if (mask[i] === WALL && !truth[i]) extra++;
    }
    expect(extra / wall).toBeLessThan(0.002);
    const sat = integral({ width: W, height: H, data: truth });
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] !== WALL || truth[i]) continue;
      const x = i % W;
      const y = Math.floor(i / W);
      expect(sat.sum(x - 2, y - 2, x + 3, y + 3)).toBeGreaterThan(0);
    }
  });

  it("창문 선이 그어진 벽 틈은 창문으로, 문·뚫린 틈은 그대로 둔다", () => {
    const win = rasterize(sampleWindowRects(), W, H);
    let inter = 0;
    let union = 0;
    for (let i = 0; i < mask.length; i++) {
      const w = mask[i] === WINDOW;
      if (w && win[i]) inter++;
      if (w || win[i]) union++;
    }
    expect(inter / union).toBeGreaterThan(0.9);
    // 창문이 아닌 곳(문, 뚫린 틈, 방 안의 싱크대 선)에는 창문이 없다
    const sat = integral({ width: W, height: H, data: win });
    let stray = 0;
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] !== WINDOW || win[i]) continue;
      if (sat.sum((i % W) - 2, Math.floor(i / W) - 2, (i % W) + 3, Math.floor(i / W) + 3) === 0) stray++;
    }
    expect(stray).toBe(0);
  });

  it("축척을 모르면 창문은 찾지 않는다", () => {
    const m = detectWalls(renderSampleBuffer(), W, H, DEFAULT_DETECT, null);
    expect(countWalls({ width: W, height: H, data: m }, WINDOW)).toBe(0);
  });

  it("창문이 있는 마스크도 그대로 저장하고 되살린다", () => {
    const { bits, windows } = packMask(mask);
    expect(windows).not.toBeNull();
    expect(unpackMask(bits, windows, mask.length)).toEqual(mask);
    const plain = new Uint8Array([0, 1, 1, 0, 1]);
    expect(packMask(plain).windows).toBeNull();
    expect(unpackMask(packMask(plain).bits, null, 5)).toEqual(plain);
  });

  it("색이 있는 어두운 칸은 벽이 아니다", () => {
    const buf = new Uint8ClampedArray(40 * 40 * 4);
    for (let i = 0; i < 1600; i++) buf.set([30, 90, 160, 255], i * 4); // 짙은 파랑
    expect(countWalls({ width: 40, height: 40, data: detectWalls(buf, 40, 40, DEFAULT_DETECT, 1) })).toBe(0);
  });

  it("투명한 칸은 흰 종이로 본다", () => {
    const buf = new Uint8ClampedArray(40 * 40 * 4); // 전부 0 = 투명한 검정
    expect(countWalls({ width: 40, height: 40, data: detectWalls(buf, 40, 40, DEFAULT_DETECT, 1) })).toBe(0);
  });
});

describe("열림 연산", () => {
  it("k보다 얇은 선은 지우고 두꺼운 덩어리는 모양 그대로 남긴다", () => {
    const w = 30;
    const h = 20;
    const src = new Uint8Array(w * h);
    for (let x = 0; x < w; x++) src[2 * w + x] = 1; // 1px 선
    for (let y = 8; y < 16; y++) for (let x = 5; x < 20; x++) src[y * w + x] = 1; // 15×8 덩어리
    const out = open(src, w, h, 5);
    for (let x = 0; x < w; x++) expect(out[2 * w + x]).toBe(0);
    let same = true;
    for (let y = 8; y < 16; y++) for (let x = 5; x < 20; x++) if (!out[y * w + x]) same = false;
    expect(same).toBe(true);
    expect(out.reduce((a, b) => a + b, 0)).toBe(15 * 8);
  });

  it("작은 덩어리를 지운다", () => {
    const w = 10;
    const src = new Uint8Array(100);
    src[0] = src[1] = 1;
    for (let i = 50; i < 70; i++) src[i] = 1;
    const out = removeSmallComponents(src, w, 10, 5);
    expect(out[0]).toBe(0);
    expect(out[55]).toBe(1);
  });
});

describe("직사각형 묶기", () => {
  it("묶은 직사각형을 다시 칠하면 원래 마스크와 같다", () => {
    const w = SAMPLE_WIDTH;
    const h = SAMPLE_HEIGHT;
    const data = detectWalls(renderSampleBuffer(), w, h, DEFAULT_DETECT, 1);
    const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
    for (const value of [WALL, WINDOW] as const) {
      const rects = mergeRects({ width: w, height: h, data }, value);
      expect(same(rasterize(rects, w, h), data.map((v) => (v === value ? 1 : 0)))).toBe(true);
      // 직교 벽 도면은 상자 수가 적어야 3D가 가볍다
      expect(rects.length).toBeLessThan(200);
    }
    const all = mergeRects({ width: w, height: h, data });
    expect(same(rasterize(all, w, h), data.map((v) => (v ? 1 : 0)))).toBe(true);
  });
});

describe("벽 칠하기와 저장", () => {
  it("벽 그리기는 각진 끝, 붓은 둥근 끝으로 칠한다", () => {
    const mask = { width: 50, height: 50, data: new Uint8Array(2500) };
    paintWall(mask, { x: 10, y: 25 }, { x: 40, y: 25 }, 6);
    expect(mask.data[25 * 50 + 8]).toBe(1); // 끝을 반 두께만큼 늘림
    expect(mask.data[25 * 50 + 6]).toBe(0);
    expect(mask.data[22 * 50 + 25]).toBe(1);
    expect(mask.data[20 * 50 + 25]).toBe(0);
    paintCapsule(mask, { x: 25, y: 25 }, { x: 25, y: 25 }, 4, 0);
    expect(mask.data[25 * 50 + 25]).toBe(0);
    expect(mask.data[25 * 50 + 32]).toBe(1);
  });

  it("비트로 줄였다 풀면 같다", () => {
    const data = new Uint8Array(1003).map(() => (Math.random() > 0.5 ? 1 : 0));
    expect(unpackBits(packBits(data), data.length)).toEqual(data);
  });

  it("누적 합으로 영역 안 벽 칸 수를 구한다", () => {
    const mask = { width: 4, height: 3, data: new Uint8Array([1, 0, 0, 1, 0, 1, 1, 0, 1, 1, 1, 1]) };
    const sat = integral(mask);
    expect(sat.sum(0, 0, 4, 3)).toBe(8);
    expect(sat.sum(1, 1, 3, 2)).toBe(2);
    expect(sat.sum(-5, -5, 100, 100)).toBe(8);
  });

  it("걸어보기 시작 위치는 벽에서 떨어진 곳", () => {
    const mask = { width: 40, height: 40, data: new Uint8Array(1600) };
    for (let y = 15; y < 25; y++) for (let x = 15; x < 25; x++) mask.data[y * 40 + x] = 1;
    const p = findOpenSpot(mask, { x: 20, y: 20 }, 3);
    expect(integral(mask).sum(p.x - 3, p.y - 3, p.x + 3, p.y + 3)).toBe(0);
  });
});
