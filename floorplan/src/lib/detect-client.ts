import type { DetectRequest, DetectResponse } from "../workers/detect.worker";
import type { DetectParams } from "./types";
import { detectWalls } from "./walls";

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, (mask: Uint8Array) => void>();

function getWorker() {
  if (worker) return worker;
  try {
    worker = new Worker(new URL("../workers/detect.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<DetectResponse>) => {
      pending.get(e.data.id)?.(e.data.mask);
      pending.delete(e.data.id);
    };
  } catch {
    worker = null;
  }
  return worker;
}

/** 별도 스레드에서 벽을 찾는다. 워커를 쓸 수 없으면 이 스레드에서 계산한다. */
export function detectInBackground(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  params: DetectParams,
  cmPx: number | null,
): Promise<Uint8Array> {
  const w = getWorker();
  if (!w) return Promise.resolve(detectWalls(pixels, width, height, params, cmPx));
  const id = ++seq;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    // 원본 픽셀은 계속 써야 하므로 복사해서 보낸다
    const copy = new Uint8ClampedArray(pixels);
    w.postMessage({ id, pixels: copy, width, height, params, cmPx } satisfies DetectRequest, [copy.buffer]);
  });
}
