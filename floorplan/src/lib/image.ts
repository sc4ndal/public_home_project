import { SAMPLE_HEIGHT, SAMPLE_WIDTH, drawSamplePlan } from "./sample-plan";

/** 작업용 이미지의 긴 변 최대 길이. 휴대폰 사진(4000px)도 이 크기로 줄여 저장하고 계산한다. */
export const WORK_MAX_SIDE = 1800;
/** 부동산 사이트 평면도처럼 작은 그림(긴 변 1000px 미만)은 이 크기로 키운다. 1px 선과 좁은 벽 틈을 구분하기 쉬워진다. */
export const WORK_SMALL_SIDE = 1000;
export const WORK_UPSCALE_TO = 1400;
export const ACCEPT_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export type PreparedImage = { blob: Blob; width: number; height: number; bitmap: ImageBitmap };

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("canvas_unavailable");
  return { c, ctx };
}

function toBlob(c: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("encode_failed"))), type, quality),
  );
}

/** 작업 크기 배율: 큰 사진은 줄이고, 아주 작은 그림은 최대 3배까지 키운다 */
export function workScale(width: number, height: number) {
  const long = Math.max(width, height);
  if (long < WORK_SMALL_SIDE) return Math.min(3, WORK_UPSCALE_TO / long);
  return Math.min(1, WORK_MAX_SIDE / long);
}

/** 사진을 열어 작업 크기로 맞추고, 흰 배경 위에 그린 JPEG 로 만든다 */
export async function prepareImage(source: Blob): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(source);
  try {
    const scale = workScale(bitmap.width, bitmap.height);
    const w = Math.max(16, Math.round(bitmap.width * scale));
    const h = Math.max(16, Math.round(bitmap.height * scale));
    const { c, ctx } = canvas(w, h);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, w, h);
    const blob = await toBlob(c, "image/jpeg", 0.92);
    return { blob, width: w, height: h, bitmap: await createImageBitmap(c) };
  } finally {
    bitmap.close();
  }
}

export async function samplePlanImage(): Promise<PreparedImage> {
  await document.fonts?.ready;
  const { c, ctx } = canvas(SAMPLE_WIDTH, SAMPLE_HEIGHT);
  drawSamplePlan(ctx);
  // 샘플은 선이 많아 PNG 가 더 선명하다
  const blob = await toBlob(c, "image/png");
  return { blob, width: SAMPLE_WIDTH, height: SAMPLE_HEIGHT, bitmap: await createImageBitmap(c) };
}

export function readPixels(bitmap: ImageBitmap) {
  const { ctx } = canvas(bitmap.width, bitmap.height);
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
}

export function thumbnail(bitmap: ImageBitmap, max = 360) {
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const { c, ctx } = canvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 파일 이름에 쓸 수 없는 글자를 뺀다 */
export function safeFileName(name: string) {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").trim().slice(0, 60) || "평면도";
}
