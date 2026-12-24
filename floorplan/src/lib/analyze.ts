import { findAreas } from "../three/floor";
import type { DoorShape } from "./doors";
import { clearTubRims, darkLines, findFixtures } from "./fixtures";
import { clearFittingWalls, findFittings, type Fitting } from "./fittings";
import type { DetectParams, Rect, WallStyle } from "./types";
import { detectPlan } from "./walls";

export type PlanAnalysis = {
  mask: Uint8Array;
  doors: DoorShape[];
  /** 실제로 쓴 벽 찾기 방식 (자동일 때 어느 쪽을 골랐는지) */
  style: Exclude<WallStyle, "auto">;
  /** 실제로 쓴 어두운 정도 (자동일 때 연한 회색 벽에 맞춰 올렸을 수 있다) */
  threshold: number;
  /** 다다미 한 장 한 장 */
  tatami: Rect[];
  /** 도면에 그려진 욕조 자리 */
  tubs: Rect[];
  /** 도면에 그려진 변기·세면대·싱크대·붙박이장·세탁기 자리 */
  fittings: Fitting[];
};

/**
 * 벽·창문·문을 찾고, 축척을 알면 다다미·욕조·설비도 찾는다.
 * 욕조 테두리, 조리대 앞 선, 붙박이장 앞 선처럼 벽으로 잘못 잡은 선은 지운다.
 */
export function analyzePlan(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  params: DetectParams,
  cmPx: number | null,
): PlanAnalysis {
  const plan = detectPlan(rgba, width, height, params, cmPx);
  const fixtures = cmPx ? findFixtures(rgba, plan.mask, width, height, cmPx, plan.doors) : { tatami: [], tubs: [] };
  // 욕조 앞 테두리 선을 벽으로 잡았으면 지운다 (욕조가 벽에 갇혀 3D에서 들어갈 수 없게 된다)
  if (cmPx) clearTubRims(plan.mask, width, height, fixtures.tubs, cmPx);
  let fittings: Fitting[] = [];
  if (cmPx) {
    const dark = darkLines(rgba, plan.mask, width, height);
    // 발코니 실외기 같은 집 밖의 것은 설비로 보지 않는다
    const outside = findAreas({ width, height, data: plan.mask }, cmPx, plan.doors).outside;
    fittings = findFittings(rgba, plan.mask, width, height, cmPx, dark, fixtures.tubs, plan.doors, outside);
    // 설비를 가두던 선(조리대 앞, 붙박이장 앞, 세탁기 자리 테두리)을 지운다
    clearFittingWalls(plan.mask, width, height, fittings);
  }
  return { ...plan, ...fixtures, fittings };
}
