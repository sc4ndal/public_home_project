/// <reference lib="webworker" />
import { detectWalls } from "../lib/walls";
import type { DetectParams } from "../lib/types";

export type DetectRequest = {
  id: number;
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
  params: DetectParams;
  cmPx: number | null;
};

export type DetectResponse = { id: number; mask: Uint8Array };

// 슬라이더를 움직일 때 화면이 멈추지 않도록 벽 찾기는 별도 스레드에서 한다
self.onmessage = (e: MessageEvent<DetectRequest>) => {
  const { id, pixels, width, height, params, cmPx } = e.data;
  const mask = detectWalls(pixels, width, height, params, cmPx);
  (self as unknown as Worker).postMessage({ id, mask } satisfies DetectResponse, [mask.buffer]);
};
