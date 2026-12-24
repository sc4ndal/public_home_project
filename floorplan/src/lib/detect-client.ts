import type { DetectRequest, DetectResponse } from "../workers/detect.worker";
import { analyzePlan, type PlanAnalysis } from "./analyze";
import type { DetectParams, Door } from "./types";

let worker: Worker | null = null;
let seq = 0;
type Raw = PlanAnalysis;
const pending = new Map<number, (r: Raw) => void>();

function getWorker() {
  if (worker) return worker;
  try {
    worker = new Worker(new URL("../workers/detect.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<DetectResponse>) => {
      const { id, ...result } = e.data;
      pending.get(id)?.(result);
      pending.delete(id);
    };
  } catch {
    worker = null;
  }
  return worker;
}

/** 찾은 결과. 문에는 id 를 붙인다 */
export type DetectResult = Omit<PlanAnalysis, "doors"> & { doors: Door[] };

const withIds = (r: Raw): DetectResult => ({
  mask: r.mask,
  doors: r.doors.map((d) => ({ ...d, id: crypto.randomUUID() })),
  style: r.style,
  threshold: r.threshold,
  tatami: r.tatami,
  tubs: r.tubs,
  fittings: r.fittings,
});

/** 별도 스레드에서 벽(과 창문·문, 다다미·욕조·설비)을 찾는다. 워커를 쓸 수 없으면 이 스레드에서 계산한다. */
export function detectInBackground(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  params: DetectParams,
  cmPx: number | null,
): Promise<DetectResult> {
  const w = getWorker();
  if (!w) return Promise.resolve(withIds(analyzePlan(pixels, width, height, params, cmPx)));
  const id = ++seq;
  return new Promise((resolve) => {
    pending.set(id, (r) => resolve(withIds(r)));
    // 원본 픽셀은 계속 써야 하므로 복사해서 보낸다
    const copy = new Uint8ClampedArray(pixels);
    w.postMessage({ id, pixels: copy, width, height, params, cmPx } satisfies DetectRequest, [copy.buffer]);
  });
}
