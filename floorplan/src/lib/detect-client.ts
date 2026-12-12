import type { DetectRequest, DetectResponse } from "../workers/detect.worker";
import type { DoorShape } from "./doors";
import type { DetectParams, Door, WallStyle } from "./types";
import { detectPlan } from "./walls";

let worker: Worker | null = null;
let seq = 0;
type Raw = { mask: Uint8Array; doors: DoorShape[]; style: Exclude<WallStyle, "auto">; threshold: number };
const pending = new Map<number, (r: Raw) => void>();

function getWorker() {
  if (worker) return worker;
  try {
    worker = new Worker(new URL("../workers/detect.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<DetectResponse>) => {
      pending.get(e.data.id)?.(e.data);
      pending.delete(e.data.id);
    };
  } catch {
    worker = null;
  }
  return worker;
}

/**
 * style: 실제로 쓴 벽 찾기 방식 (자동일 때 어느 쪽을 골랐는지).
 * threshold: 실제로 쓴 어두운 정도 (자동일 때 연한 회색 벽에 맞춰 올렸을 수 있다)
 */
export type DetectResult = { mask: Uint8Array; doors: Door[]; style: Exclude<WallStyle, "auto">; threshold: number };

const withIds = (r: Raw): DetectResult => ({
  mask: r.mask,
  doors: r.doors.map((d) => ({ ...d, id: crypto.randomUUID() })),
  style: r.style,
  threshold: r.threshold,
});

/** 별도 스레드에서 벽(과 창문·문)을 찾는다. 워커를 쓸 수 없으면 이 스레드에서 계산한다. */
export function detectInBackground(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  params: DetectParams,
  cmPx: number | null,
): Promise<DetectResult> {
  const w = getWorker();
  if (!w) return Promise.resolve(withIds(detectPlan(pixels, width, height, params, cmPx)));
  const id = ++seq;
  return new Promise((resolve) => {
    pending.set(id, (r) => resolve(withIds(r)));
    // 원본 픽셀은 계속 써야 하므로 복사해서 보낸다
    const copy = new Uint8ClampedArray(pixels);
    w.postMessage({ id, pixels: copy, width, height, params, cmPx } satisfies DetectRequest, [copy.buffer]);
  });
}
