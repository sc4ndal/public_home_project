import type { Calibration, Point } from "./types";

export function distance(a: Point, b: Point) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** 도면 1픽셀이 실제로 몇 cm 인지. 축척을 정하지 않았거나 두 점이 너무 가까우면 null */
export function cmPerPx(calibration: Calibration | null): number | null {
  if (!calibration) return null;
  const px = distance(calibration.a, calibration.b);
  if (px < 5 || !(calibration.lengthMm > 0)) return null;
  return calibration.lengthMm / 10 / px;
}

/** 도면 전체 크기를 m 로 */
export function planSizeMeters(width: number, height: number, cmPx: number) {
  return { w: (width * cmPx) / 100, h: (height * cmPx) / 100 };
}

export function formatMeters(m: number) {
  return `${m.toFixed(m >= 10 ? 1 : 2)}m`;
}

/** 축척이 현실적인 범위인지 (일반 평면도 사진 기준) */
export function isPlausibleScale(cmPx: number, width: number, height: number) {
  const { w, h } = planSizeMeters(width, height, cmPx);
  return Math.max(w, h) >= 3 && Math.max(w, h) <= 80;
}
