/// <reference lib="webworker" />
import type { DoorShape } from "../lib/doors";
import { detectPlan } from "../lib/walls";
import type { DetectParams, WallStyle } from "../lib/types";

export type DetectRequest = {
  id: number;
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
  params: DetectParams;
  cmPx: number | null;
};

export type DetectResponse = { id: number; mask: Uint8Array; doors: DoorShape[]; style: Exclude<WallStyle, "auto">; threshold: number };

// 슬라이더를 움직일 때 화면이 멈추지 않도록 벽 찾기는 별도 스레드에서 한다
self.onmessage = (e: MessageEvent<DetectRequest>) => {
  const { id, pixels, width, height, params, cmPx } = e.data;
  const { mask, doors, style, threshold } = detectPlan(pixels, width, height, params, cmPx);
  (self as unknown as Worker).postMessage({ id, mask, doors, style, threshold } satisfies DetectResponse, [mask.buffer]);
};
