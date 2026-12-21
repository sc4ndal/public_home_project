import { z } from "zod";
import { SIZE_LIMITS } from "./catalog";
import { DEFAULT_WINDOW_SILL, type Project } from "./types";
import { packMask, unpackMask } from "./walls";

/**
 * 프로젝트는 이 기기의 브라우저(IndexedDB)에만 저장한다. 서버로 보내지 않는다.
 * 벽 마스크는 1칸 1비트로 줄여 저장한다.
 */
const DB_NAME = "floorplan";
const STORE = "projects";

/**
 * 저장 형식. windowSill·mask.windows 는 창문 기능 전에, doors 는 문 기능 전에, tatami 는 다다미 기능 전에,
 * areaMarks 는 집 안·집 밖 고르기 전에 저장한 작업에는 없다
 */
type StoredProject = Omit<Project, "mask" | "windowSill" | "doors" | "tatami" | "areaMarks"> & {
  windowSill?: number;
  doors?: Project["doors"];
  tatami?: Project["tatami"];
  areaMarks?: Project["areaMarks"];
  mask: { width: number; height: number; bits: Uint8Array; windows?: Uint8Array | null };
};

export type ProjectSummary = Pick<Project, "id" | "name" | "updatedAt" | "thumbnail"> & { furnitureCount: number };

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("indexeddb_unavailable"));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexeddb_open_failed"));
  });
  dbPromise.catch(() => (dbPromise = null));
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        t.oncomplete = () => resolve(req.result);
        t.onerror = () => reject(t.error ?? new Error("indexeddb_failed"));
        t.onabort = () => reject(t.error ?? new Error("indexeddb_aborted"));
      }),
  );
}

function toStored(p: Project): StoredProject {
  const { bits, windows } = packMask(p.mask.data);
  return { ...p, mask: { width: p.mask.width, height: p.mask.height, bits, windows } };
}

function fromStored(s: StoredProject): Project {
  const { width, height, bits, windows } = s.mask;
  return {
    ...s,
    windowSill: s.windowSill ?? DEFAULT_WINDOW_SILL,
    doors: s.doors ?? [],
    tatami: s.tatami ?? [],
    areaMarks: s.areaMarks ?? [],
    mask: { width, height, data: unpackMask(bits, windows, width * height) },
  };
}

/** IndexedDB 를 쓸 수 없는 브라우저(일부 사생활 보호 모드)에서는 이 창이 열려 있는 동안만 메모리에 둔다 */
const memory = new Map<string, StoredProject>();
let mode: "indexeddb" | "memory" = "indexeddb";

export function storageMode() {
  return mode;
}

async function withFallback<T>(run: () => Promise<T>, fallback: () => T): Promise<T> {
  if (mode === "memory") return fallback();
  try {
    return await run();
  } catch {
    mode = "memory";
    return fallback();
  }
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const all = await withFallback(
    () => tx<StoredProject[]>("readonly", (s) => s.getAll() as IDBRequest<StoredProject[]>),
    () => [...memory.values()],
  );
  return all
    .map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, thumbnail: p.thumbnail, furnitureCount: p.furniture.length }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getProject(id: string): Promise<Project | null> {
  const s = await withFallback(
    () => tx<StoredProject | undefined>("readonly", (st) => st.get(id) as IDBRequest<StoredProject | undefined>),
    () => memory.get(id),
  );
  return s ? fromStored(s) : null;
}

export async function saveProject(p: Project) {
  const stored = toStored(p);
  await withFallback(
    () => tx("readwrite", (s) => s.put(stored)).then(() => undefined),
    () => void memory.set(p.id, stored),
  );
}

export async function deleteProject(id: string) {
  await withFallback(
    () => tx("readwrite", (s) => s.delete(id)).then(() => undefined),
    () => void memory.delete(id),
  );
}

// ---------------------------------------------------------------------------
// 파일로 내보내기 / 가져오기 (다른 기기로 옮기거나 백업할 때)
// ---------------------------------------------------------------------------

export const EXPORT_VERSION = 1;
export const MAX_IMPORT_BYTES = 40 * 1024 * 1024;
const MAX_SIDE = 4096;
/** 다다미 장 수 상한 (큰 집도 몇십 장이다) */
const MAX_TATAMI = 500;
/** 집 안·집 밖 표시 수 상한 (칸마다 하나다) */
export const MAX_AREA_MARKS = 300;

// CSP 가 eval 을 막으므로 zod 의 new Function 최적화(와 그 탐지 시도)를 끈다
z.config({ jitless: true });

const point = z.object({ x: z.number().finite(), y: z.number().finite() });
const size = z.number().finite().min(SIZE_LIMITS.min).max(SIZE_LIMITS.max);

const exportSchema = z.object({
  app: z.literal("floorplan"),
  version: z.literal(EXPORT_VERSION),
  name: z.string().trim().min(1).max(60),
  width: z.number().int().min(16).max(MAX_SIDE),
  height: z.number().int().min(16).max(MAX_SIDE),
  image: z.string().regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/),
  calibration: z.object({ a: point, b: point, lengthMm: z.number().finite().positive().max(1_000_000) }).nullable(),
  detect: z.object({
    threshold: z.number().min(0).max(255),
    maxSaturation: z.number().min(0).max(1),
    minThicknessCm: z.number().min(0).max(100),
    style: z.enum(["auto", "filled", "outline", "lines"]).optional(),
  }),
  mask: z.string().regex(/^[A-Za-z0-9+/]*=*$/),
  /** 창문 칸 (없으면 창문 없음) */
  windows: z.string().regex(/^[A-Za-z0-9+/]*=*$/).optional(),
  wallHeight: z.number().min(100).max(600),
  windowSill: z.number().min(0).max(300).optional(),
  furniture: z
    .array(
      z.object({
        type: z.string().max(40),
        name: z.string().trim().min(1).max(40),
        x: z.number().finite(),
        y: z.number().finite(),
        rotation: z.number().finite(),
        w: size,
        d: size,
        h: size,
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        elevation: z.number().finite().min(0).max(SIZE_LIMITS.max).optional(),
        mount: z.literal("wall").optional(),
        auto: z.literal(true).optional(),
      }),
    )
    .max(500),
  /** 문 (없으면 문 없음) */
  doors: z
    .array(
      z.object({
        hinge: point,
        end: point,
        side: z.union([z.literal(1), z.literal(-1)]),
        thickness: z.number().finite().positive().max(1000),
      }),
    )
    .max(300)
    .optional(),
  /** 다다미 한 장 한 장 (없으면 다다미 없음) */
  tatami: z
    .array(z.object({ x: z.number().finite(), y: z.number().finite(), w: z.number().finite().positive(), h: z.number().finite().positive() }))
    .max(MAX_TATAMI)
    .optional(),
  /** 손으로 정한 집 안·집 밖 (없으면 자동으로 가린 대로) */
  areaMarks: z
    .array(z.object({ x: z.number().finite(), y: z.number().finite(), outside: z.boolean() }))
    .max(MAX_AREA_MARKS)
    .optional(),
});

export type ExportFile = z.infer<typeof exportSchema>;

function bytesToBase64(bytes: Uint8Array) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

function base64ToBytes(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function packedForExport(data: Uint8Array) {
  const { bits, windows } = packMask(data);
  return windows ? { mask: bytesToBase64(bits), windows: bytesToBase64(windows) } : { mask: bytesToBase64(bits) };
}

export async function toExportFile(p: Project): Promise<ExportFile> {
  const imageBytes = new Uint8Array(await p.image.arrayBuffer());
  const type = /^image\/(png|jpeg|webp)$/.test(p.image.type) ? p.image.type : "image/jpeg";
  return {
    app: "floorplan",
    version: EXPORT_VERSION,
    name: p.name,
    width: p.width,
    height: p.height,
    image: `data:${type};base64,${bytesToBase64(imageBytes)}`,
    calibration: p.calibration,
    detect: p.detect,
    ...packedForExport(p.mask.data),
    wallHeight: p.wallHeight,
    windowSill: p.windowSill,
    furniture: p.furniture.map(({ type, name, x, y, rotation, w, d, h, color, elevation, mount, auto }) => ({
      type,
      name,
      x,
      y,
      rotation,
      w,
      d,
      h,
      color,
      ...(elevation ? { elevation } : {}),
      ...(mount ? { mount } : {}),
      ...(auto ? { auto } : {}),
    })),
    doors: p.doors.map(({ hinge, end, side, thickness }) => ({ hinge, end, side, thickness })),
    tatami: p.tatami.map(({ x, y, w, h }) => ({ x, y, w, h })),
    areaMarks: p.areaMarks.map(({ x, y, outside }) => ({ x, y, outside })),
  };
}

export class ImportError extends Error {}

/**
 * 가져온 파일은 믿지 않는다. 크기, 형식, 값의 범위를 모두 확인하고 새 id 를 붙인다.
 * 이미지가 실제로 열리는지는 화면 쪽에서 한 번 더 확인한다.
 */
export function parseExportFile(text: string): Omit<Project, "id" | "createdAt" | "updatedAt" | "thumbnail"> & { imageType: string } {
  if (text.length > MAX_IMPORT_BYTES * 1.4) throw new ImportError("파일이 너무 커요.");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ImportError("평면도 파일 형식이 아니에요.");
  }
  const parsed = exportSchema.safeParse(json);
  if (!parsed.success) throw new ImportError("평면도 파일 내용이 올바르지 않아요.");
  const f = parsed.data;
  const bits = base64ToBytes(f.mask);
  const windows = f.windows ? base64ToBytes(f.windows) : null;
  const packedLength = Math.ceil((f.width * f.height) / 8);
  if (bits.length !== packedLength || (windows && windows.length !== packedLength)) {
    throw new ImportError("벽 정보가 도면 크기와 맞지 않아요.");
  }
  const [, imageType, b64] = /^data:(image\/[a-z]+);base64,(.*)$/.exec(f.image)!;
  const image = new Blob([base64ToBytes(b64)], { type: imageType });
  return {
    name: f.name,
    width: f.width,
    height: f.height,
    image,
    imageType,
    calibration: f.calibration,
    detect: f.detect,
    mask: { width: f.width, height: f.height, data: unpackMask(bits, windows, f.width * f.height) },
    wallHeight: f.wallHeight,
    windowSill: f.windowSill ?? DEFAULT_WINDOW_SILL,
    furniture: f.furniture.map((item) => ({ ...item, id: crypto.randomUUID() })),
    // 도면 밖에 있거나 길이가 없는 문은 버린다
    doors: (f.doors ?? [])
      .filter((d) => [d.hinge, d.end].every((p) => p.x >= 0 && p.y >= 0 && p.x <= f.width && p.y <= f.height))
      .filter((d) => Math.hypot(d.end.x - d.hinge.x, d.end.y - d.hinge.y) >= 1)
      .map((d) => ({ ...d, id: crypto.randomUUID() })),
    // 도면 밖으로 나가는 다다미는 버린다
    tatami: (f.tatami ?? []).filter((t) => t.x >= 0 && t.y >= 0 && t.x + t.w <= f.width && t.y + t.h <= f.height),
    // 도면 밖의 표시는 버린다
    areaMarks: (f.areaMarks ?? []).filter((m) => m.x >= 0 && m.y >= 0 && m.x < f.width && m.y < f.height),
  };
}
