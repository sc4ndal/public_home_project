/// <reference lib="webworker" />
import { analyzePlan, type PlanAnalysis } from "../lib/analyze";
import type { DetectParams } from "../lib/types";

export type DetectRequest = {
  id: number;
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
  params: DetectParams;
  cmPx: number | null;
};

export type DetectResponse = PlanAnalysis & { id: number };

// 슬라이더를 움직일 때 화면이 멈추지 않도록 벽 찾기는 별도 스레드에서 한다
self.onmessage = (e: MessageEvent<DetectRequest>) => {
  const { id, pixels, width, height, params, cmPx } = e.data;
  const result = analyzePlan(pixels, width, height, params, cmPx);
  (self as unknown as Worker).postMessage({ id, ...result } satisfies DetectResponse, [result.mask.buffer]);
};
