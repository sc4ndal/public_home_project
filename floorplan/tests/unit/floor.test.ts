import { describe, expect, it } from "vitest";
import type { DoorShape } from "../../src/lib/doors";
import type { Furniture, WallMask } from "../../src/lib/types";
import { findAreas, findRails, floorRegions } from "../../src/three/floor";

const W = 200;
const H = 150;
const CM = 3; // 1 px = 3cm: 방 하나가 약 7m², 두 방을 합치면 14m²

/** 바깥 벽 (20~180, 20~130, 두께 6) 과 가운데 벽(x 97~103). 가운데 벽 y 60~84 는 문틈이다 */
function plan(opts: { outerGap?: boolean } = {}): WallMask {
  const data = new Uint8Array(W * H);
  const fill = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[y * W + x] = 1;
  };
  fill(20, 20, 180, 26);
  fill(20, 124, 180, 130);
  fill(20, 20, 26, 130);
  fill(174, 20, 180, 130);
  fill(97, 26, 103, 60);
  fill(97, 84, 103, 124);
  if (opts.outerGap) for (let y = 60; y < 90; y++) for (let x = 20; x < 26; x++) data[y * W + x] = 0;
  return { width: W, height: H, data };
}

/** plan() 아래에 발코니(y 130~165: 깊이 105cm, 길이 약 4.8m)를 붙인다. 방과는 창으로 막혀 있다. rail 이면 난간 벽까지 있다 */
function withBalcony(rail: boolean): WallMask {
  const height = 200;
  const data = new Uint8Array(W * height);
  data.set(plan().data);
  const fill = (x0: number, y0: number, x1: number, y1: number, v: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[y * W + x] = v;
  };
  fill(40, 124, 90, 130, 2);
  fill(20, 130, 26, 167, 1);
  fill(174, 130, 180, 167, 1);
  if (rail) fill(20, 165, 180, 167, 1);
  return { width: W, height, data };
}

const door: DoorShape = { hinge: { x: 100, y: 60 }, end: { x: 100, y: 84 }, side: 1, thickness: 6 };
const tub = { id: "t", type: "bathtub", name: "욕조", x: 140, y: 75, rotation: 0, w: 120, d: 70, h: 55, color: "#fff" } as Furniture;
const at = (r: Uint8Array, x: number, y: number) => r[y * W + x];

describe("걸어볼 때 바닥 나누기", () => {
  it("욕조가 있는 방만 욕실로 칠한다 (문은 닫힌 것으로 본다)", () => {
    const { baths } = floorRegions(plan(), CM, [door], [tub]);
    expect(baths).toHaveLength(1);
    expect(at(baths[0], 140, 75)).toBe(1);
    expect(at(baths[0], 170, 30)).toBe(1);
    expect(at(baths[0], 60, 75)).toBe(0);
    expect(at(baths[0], 100, 40)).toBe(0); // 벽
  });

  it("문을 못 찾아 옆방까지 새면 욕실로 칠하지 않는다", () => {
    expect(floorRegions(plan(), CM, [], [tub]).baths).toHaveLength(0);
  });

  it("욕조가 아닌 가구는 욕실을 만들지 않는다", () => {
    expect(floorRegions(plan(), CM, [door], [{ ...tub, type: "bed" }]).baths).toHaveLength(0);
  });

  it("벽 밖은 집 밖, 벽 안은 집 안이다", () => {
    const { outside } = floorRegions(plan(), CM, [door], []);
    expect(outside).not.toBeNull();
    expect(at(outside!, 5, 5)).toBe(1);
    expect(at(outside!, 190, 140)).toBe(1);
    expect(at(outside!, 60, 75)).toBe(0);
    expect(at(outside!, 140, 75)).toBe(0);
    expect(at(outside!, 22, 75)).toBe(0); // 벽
  });

  it("바깥 벽 틈(빠진 창)으로 이어진 방은 집 안으로 남는다", () => {
    const { outside } = floorRegions(plan({ outerGap: true }), CM, [door], []);
    expect(outside).not.toBeNull();
    expect(at(outside!, 5, 5)).toBe(1);
    expect(at(outside!, 10, 75)).toBe(1); // 틈 바로 밖
    for (const [x, y] of [[60, 75], [30, 75], [60, 40], [90, 110]]) expect(at(outside!, x, y)).toBe(0);
  });

  it("마주 보는 두 벽에서 창이 빠져도 방은 집 안으로 남는다", () => {
    const mask = plan({ outerGap: true });
    for (let y = 60; y < 90; y++) for (let x = 174; x < 180; x++) mask.data[y * W + x] = 0;
    const { outside } = floorRegions(mask, CM, [door], []);
    expect(outside).not.toBeNull();
    expect(at(outside!, 5, 75)).toBe(1);
    expect(at(outside!, 195, 75)).toBe(1);
    for (const [x, y] of [[60, 75], [30, 75], [140, 75], [170, 75], [60, 40]]) expect(at(outside!, x, y)).toBe(0);
  });

  it("모서리에 붙은 창 틈도 막아 방은 집 안으로 남는다", () => {
    const mask = plan();
    for (let y = 90; y < 124; y++) for (let x = 20; x < 26; x++) mask.data[y * W + x] = 0;
    const { outside } = floorRegions(mask, CM, [door], []);
    expect(at(outside!, 10, 110)).toBe(1);
    expect(at(outside!, 30, 110)).toBe(0);
    expect(at(outside!, 60, 110)).toBe(0);
  });

  it("발코니는 난간이 있어도 없어도 집 밖이다", () => {
    for (const rail of [true, false]) {
      const mask = withBalcony(rail);
      const { outside } = floorRegions(mask, CM, [door], []);
      expect(outside).not.toBeNull();
      const on = (x: number, y: number) => outside![y * W + x];
      expect(on(100, 150)).toBe(1); // 발코니
      expect(on(30, 140)).toBe(1);
      expect(on(100, 190)).toBe(1); // 난간 밖
      expect(on(60, 75)).toBe(0);
      expect(on(140, 100)).toBe(0);
    }
  });

  it("ㄱ자 집의 꺾인 바깥 모퉁이는 집 밖이다", () => {
    const mask = plan();
    // 오른쪽 아래 (110~180, 80~130) 를 집에서 떼어 낸다
    for (let y = 80; y < 130; y++) for (let x = 103; x < 180; x++) mask.data[y * W + x] = 0;
    for (let y = 80; y < 86; y++) for (let x = 103; x < 180; x++) mask.data[y * W + x] = 1;
    const { outside } = floorRegions(mask, CM, [door], []);
    expect(at(outside!, 150, 110)).toBe(1);
    expect(at(outside!, 140, 50)).toBe(0);
  });

  it("벽이 없으면 집 밖을 가르지 않는다 (천장을 다 덮는다)", () => {
    expect(floorRegions({ width: W, height: H, data: new Uint8Array(W * H) }, CM, [], []).outside).toBeNull();
  });
});

describe("손으로 정한 집 안·집 밖", () => {
  it("발코니를 집 안으로, 방을 집 밖으로 바꾼다. 문으로 나뉜 옆방은 그대로다", () => {
    const mask = withBalcony(true);
    const on = (r: Uint8Array, x: number, y: number) => r[y * W + x];
    const { outside } = findAreas(mask, CM, [door], [
      { x: 100, y: 150, outside: false },
      { x: 140, y: 75, outside: true },
    ]);
    expect(outside).not.toBeNull();
    expect(on(outside!, 100, 150)).toBe(0); // 발코니
    expect(on(outside!, 30, 140)).toBe(0);
    expect(on(outside!, 140, 75)).toBe(1); // 오른쪽 방
    expect(on(outside!, 170, 40)).toBe(1);
    expect(on(outside!, 60, 75)).toBe(0); // 왼쪽 방
    expect(on(outside!, 100, 190)).toBe(1); // 난간 밖
  });

  it("같은 칸에 표시가 여럿이면 나중 것을 따른다", () => {
    const marks = [
      { x: 60, y: 75, outside: true },
      { x: 40, y: 40, outside: false },
    ];
    expect(at(findAreas(plan(), CM, [door], marks).outside!, 60, 75)).toBe(0);
  });

  it("자동으로 집 밖을 가리지 못한 도면도 고른 칸만 집 밖이 된다", () => {
    // 집에서 멀리 떨어진 점(글자 등) 때문에 벽 범위 대부분이 집 밖이라 자동으로는 가리지 않는다
    const BW = 400;
    const data = new Uint8Array(BW * 300);
    const small = plan().data;
    for (let y = 0; y < H; y++) data.set(small.subarray(y * W, (y + 1) * W), y * BW);
    data[290 * BW + 390] = data[295 * BW + 5] = 1;
    const mask = { width: BW, height: 300, data };
    const auto = findAreas(mask, CM, [door]);
    expect(auto.leaked).toBe(true);
    expect(auto.outside).toBeNull();
    const { outside, leaked } = findAreas(mask, CM, [door], [{ x: 140, y: 75, outside: true }]);
    const on = (x: number, y: number) => outside![y * BW + x];
    expect(leaked).toBe(true);
    expect(on(140, 75)).toBe(1);
    expect(on(60, 75)).toBe(0);
    expect(on(300, 200)).toBe(0);
  });

  it("칸 번호: 같은 방은 같고, 문으로 나뉜 방은 다르고, 벽 위는 -1 이다", () => {
    const { regionAt } = findAreas(plan(), CM, [door]);
    expect(regionAt(40, 40)).toBeGreaterThanOrEqual(0);
    expect(regionAt(40, 40)).toBe(regionAt(80, 110));
    expect(regionAt(27, 75)).toBe(regionAt(60, 75)); // 벽 바로 옆도 그 방
    expect(regionAt(140, 75)).not.toBe(regionAt(60, 75));
    expect(regionAt(22, 75)).toBe(-1);
    expect(regionAt(100, 72)).toBe(-1); // 닫힌 문
    expect(regionAt(-5, 10)).toBe(-1);
  });
});

describe("발코니 난간", () => {
  const on = (r: Uint8Array, x: number, y: number) => r[y * W + x];

  it("집 밖에만 닿은 벽이 난간이고, 집 안에 닿은 벽·창문은 그대로다", () => {
    const mask = withBalcony(true);
    const rails = findRails(mask, findAreas(mask, CM, [door]).outside!, CM);
    expect(on(rails, 100, 166)).toBe(1); // 난간
    expect(on(rails, 22, 150)).toBe(1); // 발코니 옆벽
    expect(on(rails, 22, 131)).toBe(1);
    expect(on(rails, 120, 127)).toBe(0); // 방과 발코니 사이 벽
    expect(on(rails, 60, 127)).toBe(0); // 방과 발코니 사이 창
    expect(on(rails, 22, 75)).toBe(0); // 바깥벽
    expect(on(rails, 100, 40)).toBe(0); // 방 사이 벽
    expect(on(rails, 100, 150)).toBe(0); // 빈칸
  });

  it("발코니를 집 안으로 바꾸면 난간이 아니다", () => {
    const mask = withBalcony(true);
    const { outside } = findAreas(mask, CM, [door], [{ x: 100, y: 150, outside: false }]);
    expect(on(findRails(mask, outside!, CM), 100, 166)).toBe(0);
  });
});
