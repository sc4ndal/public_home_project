import { FileUp, ImagePlus, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CATALOG } from "../lib/catalog";
import { detectInBackground } from "../lib/detect-client";
import { createFurniture, newId, placeAutoFixtures } from "../lib/furniture";
import { ACCEPT_TYPES, MAX_UPLOAD_BYTES, prepareImage, readPixels, samplePlanImage, thumbnail, type PreparedImage } from "../lib/image";
import { SAMPLE_AREA, SAMPLE_CALIBRATION, SAMPLE_FURNITURE } from "../lib/sample-plan";
import { cmPerPx } from "../lib/scale";
import {
  ImportError,
  MAX_IMPORT_BYTES,
  deleteProject,
  listProjects,
  parseExportFile,
  saveProject,
  storageMode,
  type ProjectSummary,
} from "../lib/storage";
import { DEFAULT_DETECT, DEFAULT_WALL_HEIGHT, DEFAULT_WINDOW_SILL, type Calibration, type Furniture, type Project } from "../lib/types";
import { Button, Notice, buttonClass } from "./ui";

async function createProject(
  prep: PreparedImage,
  name: string,
  opts: { calibration?: Calibration; furniture?: Furniture[] } = {},
): Promise<Project> {
  const cmPx = opts.calibration ? cmPerPx(opts.calibration) : null;
  const detected = cmPx
    ? await detectInBackground(readPixels(prep.bitmap), prep.width, prep.height, DEFAULT_DETECT, cmPx)
    : { mask: new Uint8Array(prep.width * prep.height), doors: [], tatami: [], tubs: [], fittings: [] };
  const mask = { width: prep.width, height: prep.height, data: detected.mask };
  const now = Date.now();
  const project: Project = {
    id: newId(),
    name,
    createdAt: now,
    updatedAt: now,
    image: prep.blob,
    width: prep.width,
    height: prep.height,
    calibration: opts.calibration ?? null,
    detect: DEFAULT_DETECT,
    mask,
    doors: detected.doors,
    tatami: detected.tatami,
    areaMarks: [],
    wallHeight: DEFAULT_WALL_HEIGHT,
    windowSill: DEFAULT_WINDOW_SILL,
    // 가구를 정해 주지 않았으면 도면의 욕조·설비 표시 자리에 욕조·변기·세면대·싱크대·붙박이장·세탁기를 놓는다
    furniture: opts.furniture ?? placeAutoFixtures([], detected.tubs, mask, cmPx, detected.fittings),
    thumbnail: thumbnail(prep.bitmap),
  };
  await saveProject(project);
  return project;
}

export function Home({ onOpen }: { onOpen: (id: string) => void }) {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = () => listProjects().then(setProjects, () => setProjects([]));
  useEffect(() => {
    void refresh();
  }, []);

  const run = async (label: string, job: () => Promise<void>) => {
    setError(null);
    setBusy(label);
    try {
      await job();
    } catch (e) {
      setError(e instanceof ImportError ? e.message : "처리하지 못했어요. 다른 파일로 다시 시도해 주세요.");
    } finally {
      setBusy(null);
    }
  };

  const onPhoto = (file: File | undefined) =>
    file &&
    run("사진을 준비하는 중…", async () => {
      if (!ACCEPT_TYPES.includes(file.type)) throw new ImportError("PNG, JPG, WEBP 사진만 올릴 수 있어요.");
      if (file.size > MAX_UPLOAD_BYTES) throw new ImportError("사진이 너무 커요. 25MB 이하로 올려 주세요.");
      const prep = await prepareImage(file).catch(() => {
        throw new ImportError("사진을 열 수 없어요. 다른 사진으로 시도해 주세요.");
      });
      const name = file.name.replace(/\.[^.]+$/, "").slice(0, 60) || "내 평면도";
      const p = await createProject(prep, name);
      prep.bitmap.close();
      onOpen(p.id);
    });

  const onSample = () =>
    run("샘플을 만드는 중…", async () => {
      const prep = await samplePlanImage();
      const furniture = SAMPLE_FURNITURE.flatMap(([itemName, x, y, rotation, patch]) => {
        const item = CATALOG.find((c) => c.name === itemName);
        return item ? [{ ...createFurniture(item, { x, y }), rotation, ...patch }] : [];
      });
      const p = await createProject(prep, `샘플 아파트 (방 3개·욕실 2개, ${SAMPLE_AREA}㎡)`, { calibration: SAMPLE_CALIBRATION, furniture });
      prep.bitmap.close();
      onOpen(p.id);
    });

  const onImport = (file: File | undefined) =>
    file &&
    run("파일을 불러오는 중…", async () => {
      if (file.size > MAX_IMPORT_BYTES) throw new ImportError("파일이 너무 커요.");
      const parsed = parseExportFile(await file.text());
      // 이미지가 실제로 열리는지 확인하고 썸네일을 만든다
      const bitmap = await createImageBitmap(parsed.image).catch(() => {
        throw new ImportError("파일 속 도면 이미지를 열 수 없어요.");
      });
      if (bitmap.width !== parsed.width || bitmap.height !== parsed.height) {
        bitmap.close();
        throw new ImportError("도면 이미지 크기가 파일 정보와 맞지 않아요.");
      }
      const now = Date.now();
      const { imageType: _type, ...rest } = parsed;
      const project: Project = { ...rest, id: newId(), createdAt: now, updatedAt: now, thumbnail: thumbnail(bitmap) };
      bitmap.close();
      await saveProject(project);
      onOpen(project.id);
    });

  const remove = async (p: ProjectSummary) => {
    if (!confirm(`'${p.name}'을(를) 삭제할까요? 되돌릴 수 없어요.`)) return;
    await deleteProject(p.id);
    void refresh();
  };

  return (
    <div className="min-h-full">
      <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-safe sm:px-6">
        <header className="flex items-center gap-2.5 pb-2 pt-6">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="size-8" />
          <span className="text-[17px] font-semibold">평면도 꾸미기</span>
        </header>

        <section className="pt-6">
          <h1 className="text-[28px] font-bold leading-tight tracking-tight sm:text-[34px]">
            평면도 사진 한 장으로
            <br />
            가구 배치를 3D로 미리 보세요
          </h1>
          <p className="mt-3 max-w-xl text-[16px] leading-relaxed text-ink-2">
            치수 하나로 축척을 맞추면 벽이 자동으로 세워져요. 가구를 실제 크기로 놓고, 방 안을 걸어 볼 수 있어요. 사진은 이 기기 밖으로 나가지 않아요.
          </p>

          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <label className={buttonClass("primary", "md", "h-12 px-5 text-[16px]")}>
              <ImagePlus className="size-5" />
              평면도 사진 올리기
              <input
                ref={photoInput}
                type="file"
                accept={ACCEPT_TYPES.join(",")}
                className="sr-only"
                disabled={Boolean(busy)}
                onChange={(e) => {
                  void onPhoto(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <Button className="h-12 px-5 text-[16px]" onClick={() => void onSample()} disabled={Boolean(busy)}>
              <Sparkles className="size-5" />
              샘플로 해보기
            </Button>
            <label className={buttonClass("ghost", "md", "h-12")}>
              <FileUp className="size-5" />
              파일 가져오기
              <input
                ref={fileInput}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                disabled={Boolean(busy)}
                onChange={(e) => {
                  void onImport(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
          </div>

          <div className="mt-3 space-y-2" aria-live="polite">
            {busy && <Notice>{busy}</Notice>}
            {error && <Notice tone="danger">{error}</Notice>}
            {storageMode() === "memory" && (
              <Notice tone="warn">이 브라우저에서는 저장이 되지 않아요. 작업 후 메뉴에서 파일로 내보내 두세요.</Notice>
            )}
          </div>
        </section>

        <section className="mt-10" aria-labelledby="list-title">
          <h2 id="list-title" className="text-[18px] font-semibold">
            내 평면도
          </h2>
          {projects === null ? (
            <p className="mt-3 text-ink-3">불러오는 중…</p>
          ) : projects.length === 0 ? (
            <ol className="mt-3 grid gap-2 sm:grid-cols-3">
              {[
                ["1", "축척 맞추기", "치수선 양 끝을 누르고 길이를 넣어요."],
                ["2", "벽 확인", "자동으로 찾은 벽을 고쳐요."],
                ["3", "가구 놓고 3D로", "실제 크기 가구를 놓고 둘러봐요."],
              ].map(([n, t, d]) => (
                <li key={n} className="rounded-xl border border-line bg-surface p-4">
                  <span className="tabular text-[13px] font-semibold text-accent">{n}</span>
                  <p className="mt-1 text-[15px] font-semibold">{t}</p>
                  <p className="mt-0.5 text-[14px] text-ink-2">{d}</p>
                </li>
              ))}
            </ol>
          ) : (
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {projects.map((p) => (
                <li key={p.id} className="group relative overflow-hidden rounded-2xl border border-line bg-surface">
                  <button type="button" onClick={() => onOpen(p.id)} className="block w-full text-left">
                    <div className="aspect-[4/3] bg-raised">
                      {p.thumbnail && <img src={p.thumbnail} alt="" className="h-full w-full object-contain" />}
                    </div>
                    <div className="p-3 pr-12">
                      <p className="truncate text-[15px] font-semibold">{p.name}</p>
                      <p className="tabular mt-0.5 text-[13px] text-ink-3">
                        가구 {p.furnitureCount}개 · {new Date(p.updatedAt).toLocaleDateString("ko-KR")}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`${p.name} 삭제`}
                    onClick={() => void remove(p)}
                    className="absolute bottom-3 right-2 inline-flex size-9 items-center justify-center rounded-lg text-ink-3 hover:bg-danger-soft hover:text-danger"
                  >
                    <Trash2 className="size-4.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
