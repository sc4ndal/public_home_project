import type { DoorShape } from "./doors";
import { findFixtures } from "./fixtures";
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
};

/** 벽·창문·문을 찾고, 축척을 알면 다다미와 욕조도 찾는다 */
export function analyzePlan(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  params: DetectParams,
  cmPx: number | null,
): PlanAnalysis {
  const plan = detectPlan(rgba, width, height, params, cmPx);
  const fixtures = cmPx ? findFixtures(rgba, plan.mask, width, height, cmPx, plan.doors) : { tatami: [], tubs: [] };
  return { ...plan, ...fixtures };
}
