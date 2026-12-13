import { describe, expect, it } from "vitest";
import type { DoorShape } from "../../src/lib/doors";
import type { Furniture, WallMask } from "../../src/lib/types";
import { floorRegions } from "../../src/three/floor";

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
