import { ArrowLeft, Box, Check, Download, Maximize2, MoreHorizontal, Redo2, Ruler, Sofa, Trash2, Undo2, Minus, Plus, BrickWall } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CatalogItem } from "../lib/catalog";
import { detectInBackground } from "../lib/detect-client";
import { flipHinge, flipSide, makeDoorShape } from "../lib/doors";
import { createFurniture, findConflicts, findFreePlace, newId, placeAutoFixtures, snapToWall, touched } from "../lib/furniture";
import { downloadBlob, readPixels, safeFileName } from "../lib/image";
import { cmPerPx } from "../lib/scale";
import { deleteProject, getProject, MAX_AREA_MARKS, saveProject, storageMode, toExportFile } from "../lib/storage";
import type { DetectParams, Furniture, Point, Project, WallStyle } from "../lib/types";
import { countWalls, integral, paintWall, thicknessToPx, WINDOW, type Cell } from "../lib/walls";
import { findAreas } from "../three/floor";
import { PlanCanvas, type PlanCanvasHandle, type Tool } from "./PlanCanvas";
import { Catalog, Inspector, PanelTitle, PlacedList, ScalePanel, WallsPanel } from "./panels";
import { Button, IconButton, Notice, cn } from "./ui";
import { useHistory } from "./useHistory";

const View3D = lazy(() => import("./View3D"));

type Step = "scale" | "walls" | "furnish" | "view";

const STEPS: { id: Step; label: string; icon: React.ReactNode }[] = [
  { id: "scale", label: "축척", icon: <Ruler className="size-4" /> },
  { id: "walls", label: "벽", icon: <BrickWall className="size-4" /> },
  { id: "furnish", label: "가구", icon: <Sofa className="size-4" /> },
  { id: "view", label: "3D", icon: <Box className="size-4" /> },
];

type SaveState = "saved" | "saving" | "error";

export function Editor({ id, onExit }: { id: string; onExit: () => void }) {
  const [project, setProject] = useState<Project | null>(null);
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [missing, setMissing] = useState(false);
  const [maskVersion, setMaskVersion] = useState(0);
  const [step, setStep] = useState<Step>("scale");
  const [wallTool, setWallTool] = useState<Tool>("pan");
  const [brushCm, setBrushCm] = useState(10);
  const [wallCm, setWallCm] = useState(12);
  const [showWalls, setShowWalls] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDoorId, setSelectedDoorId] = useState<string | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [manualEdits, setManualEdits] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [menuOpen, setMenuOpen] = useState(false);
  const [calibA, setCalibA] = useState<Point | null>(null);
  const [calibB, setCalibB] = useState<Point | null>(null);
  const [lengthMm, setLengthMm] = useState(3000);

  const canvas = useRef<PlanCanvasHandle>(null);
  const pixels = useRef<Uint8ClampedArray | null>(null);
  const dragging = useRef(false);
  const history = useHistory();
  const latest = useRef<{ project: Project | null; maskVersion: number }>({ project: null, maskVersion: 0 });
  latest.current = { project, maskVersion };

  // 불러오기
  useEffect(() => {
    let cancelled = false;
    let bmp: ImageBitmap | null = null;
    (async () => {
      const p = await getProject(id);
      if (cancelled) return;
      if (!p) return setMissing(true);
      bmp = await createImageBitmap(p.image);
      if (cancelled) return bmp.close();
      setBitmap(bmp);
      setProject(p);
      if (p.calibration) {
        setCalibA(p.calibration.a);
        setCalibB(p.calibration.b);
        setLengthMm(p.calibration.lengthMm);
        setStep(p.furniture.length ? "furnish" : "walls");
      }
    })().catch(() => !cancelled && setMissing(true));
    return () => {
      cancelled = true;
      bmp?.close();
    };
  }, [id]);

  const cmPx = cmPerPx(project?.calibration ?? null);

  // 자동 저장 (0.5초 동안 변화가 없으면)
  useEffect(() => {
    if (!project) return;
    setSaveState("saving");
    const t = setTimeout(() => {
      saveProject({ ...project, updatedAt: Date.now() })
        .then(() => setSaveState("saved"))
        .catch(() => setSaveState("error"));
    }, 500);
    return () => clearTimeout(t);
  }, [project, maskVersion]);

  const update = useCallback((fn: (p: Project) => Project, historyKey?: string | false) => {
    const { project: p, maskVersion: v } = latest.current;
    if (!p) return;
    if (historyKey !== false) history.push(p, v, historyKey);
    setProject(fn(p));
  }, [history]);

  const bumpMask = () => setMaskVersion((v) => v + 1);

  // -------------------------------------------------------------------------
  // 축척
  // -------------------------------------------------------------------------
  const applyCalibration = (a: Point | null, b: Point | null, mm: number) => {
    if (!a || !b) return;
    const next = { a, b, lengthMm: mm };
    if (!cmPerPx(next)) return;
    update((p) => ({ ...p, calibration: next }), "calibration");
  };

  const onCalibPoint = (which: "a" | "b", pt: Point, done: boolean) => {
    if (which === "a") setCalibA(pt);
    else setCalibB(pt);
    if (done) applyCalibration(which === "a" ? pt : calibA, which === "b" ? pt : calibB, lengthMm);
  };

  // -------------------------------------------------------------------------
  // 벽
  // -------------------------------------------------------------------------
  /** 마지막 자동 찾기에서 실제로 쓴 벽 찾기 방식 */
  const [usedStyle, setUsedStyle] = useState<Exclude<WallStyle, "auto"> | null>(null);
  /** 마지막 자동 찾기에서 실제로 쓴 어두운 정도 */
  const [usedThreshold, setUsedThreshold] = useState<number | null>(null);
  const runDetect = useCallback(
    async (params: DetectParams, withHistory = true) => {
      const p = latest.current.project;
      if (!p || !bitmap) return;
      setDetecting(true);
      try {
        pixels.current ??= readPixels(bitmap);
        const cm = cmPerPx(p.calibration);
        const { mask: data, doors, style, threshold, tatami, tubs, fittings } = await detectInBackground(pixels.current, p.width, p.height, params, cm);
        update((cur) => {
          const mask = { width: cur.width, height: cur.height, data };
          // 자동으로 놓고 손대지 않은 욕조·설비는 새로 찾은 자리로 바꾼다
          return { ...cur, detect: params, mask, doors, tatami, furniture: placeAutoFixtures(cur.furniture, tubs, mask, cm, fittings) };
        }, withHistory ? undefined : false);
        setUsedStyle(style);
        setUsedThreshold(threshold);
        setSelectedDoorId(null);
        bumpMask();
        setManualEdits(false);
      } finally {
        setDetecting(false);
      }
    },
    [bitmap, update],
  );

  // 처음 벽 단계에 들어왔는데 벽이 없으면 자동으로 찾는다
  useEffect(() => {
    if (step !== "walls" || !project || !cmPx || detecting) return;
    if (countWalls(project.mask) === 0 && !manualEdits) void runDetect(project.detect);
    // 단계가 바뀔 때만 확인한다
  }, [step, cmPx]);

  // 설정 슬라이더를 움직이면 (직접 고친 적이 없을 때) 바로 다시 찾는다
  const detectTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onDetectParams = (d: DetectParams) => {
    update((p) => ({ ...p, detect: d }), false);
    if (manualEdits) return;
    clearTimeout(detectTimer.current);
    detectTimer.current = setTimeout(() => void runDetect(d, true), 300);
  };

  const onWall = (a: Point, b: Point, value: Cell) => {
    const p = latest.current.project;
    if (!p) return;
    history.push(p, latest.current.maskVersion);
    paintWall(p.mask, a, b, thicknessToPx(wallCm, cmPx), value);
    setProject({ ...p });
    bumpMask();
    setManualEdits(true);
  };

  /** 문 도구: 경첩 a 에서 끝 b 까지 그은 문. 열리는 쪽은 일단 선의 왼쪽(도면 기준)으로 둔다 */
  const onDoor = (a: Point, b: Point) => {
    const p = latest.current.project;
    if (!p) return;
    const shape = makeDoorShape(a, b, { x: -(b.y - a.y), y: b.x - a.x }, thicknessToPx(wallCm, cmPx));
    const door = { ...shape, id: newId() };
    update((cur) => ({ ...cur, doors: [...cur.doors, door] }));
    setSelectedDoorId(door.id);
    setManualEdits(true);
  };

  const patchDoor = (fn: (d: Project["doors"][number]) => Project["doors"][number] | null) => {
    if (!selectedDoorId) return;
    update((p) => ({ ...p, doors: p.doors.flatMap((d) => (d.id === selectedDoorId ? (fn(d) ?? []) : [d])) }));
    setManualEdits(true);
  };

  // -------------------------------------------------------------------------
  // 집 안·집 밖 (걸어볼 때 집 밖은 시멘트 바닥, 천장 없음)
  // -------------------------------------------------------------------------
  const areaMap = useMemo(
    () => (project && cmPx && step === "walls" && wallTool === "area" ? findAreas(project.mask, cmPx, project.doors, project.areaMarks) : null),
    // 벽 마스크는 제자리에서 고치므로 maskVersion 으로 바뀐 것을 안다
    [project?.mask, maskVersion, project?.doors, project?.areaMarks, cmPx, step, wallTool],
  );

  const outsideCells = useMemo(() => areaMap?.outside?.reduce((n, v) => n + v, 0) ?? 0, [areaMap]);

  /** 누른 칸의 집 안·집 밖을 바꾼다. 그 칸에 있던 표시는 지우고 새 표시 하나를 둔다 */
  const onArea = (pt: Point) => {
    const p = latest.current.project;
    if (!p || !areaMap) return;
    const region = areaMap.regionAt(pt.x, pt.y);
    if (region < 0) return;
    const x = Math.round(pt.x);
    const y = Math.round(pt.y);
    const outside = Boolean(areaMap.outside?.[y * p.width + x]);
    const marks = p.areaMarks.filter((m) => areaMap.regionAt(m.x, m.y) !== region);
    marks.push({ x, y, outside: !outside });
    update((cur) => ({ ...cur, areaMarks: marks.slice(-MAX_AREA_MARKS) }));
  };

  // -------------------------------------------------------------------------
  // 가구
  // -------------------------------------------------------------------------
  const wallCells = useMemo(() => (project ? countWalls(project.mask) : 0), [project?.mask, maskVersion]);
  const windowCells = useMemo(() => (project ? countWalls(project.mask, WINDOW) : 0), [project?.mask, maskVersion]);
  const sat = useMemo(() => (project ? integral(project.mask) : null), [project?.mask, maskVersion]);
  const conflicts = useMemo(
    () => (project && cmPx && sat ? findConflicts(project.furniture, project.mask, cmPx, sat) : new Set<string>()),
    [project, cmPx, sat],
  );

  const addFurniture = (item: CatalogItem) => {
    const at = canvas.current?.viewCenter() ?? { x: 0, y: 0 };
    const f = createFurniture(item, { x: Math.round(at.x), y: Math.round(at.y) });
    // 화면 가운데가 막혀 있으면 가까운 빈자리에 놓는다. 벽에 거는 물건은 가까운 벽(2m 안)에 붙인다
    if (project && cmPx && sat) {
      Object.assign(f, findFreePlace(f, project.furniture, project.mask, cmPx, sat));
      if (f.mount === "wall") Object.assign(f, snapToWall(f, project.mask, cmPx, 200, sat) ?? {});
    }
    update((p) => ({ ...p, furniture: [...p.furniture, f] }));
    setSelectedId(f.id);
  };

  const patchFurniture = (fid: string, patch: Partial<Furniture>, historyKey?: string | false) =>
    update((p) => ({ ...p, furniture: p.furniture.map((f) => (f.id === fid ? touched({ ...f, ...patch }) : f)) }), historyKey);

  const onMove = (fid: string, x: number, y: number, done: boolean) => {
    if (!dragging.current) {
      const p = latest.current.project;
      if (p) history.push(p, latest.current.maskVersion);
      dragging.current = true;
    }
    patchFurniture(fid, { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }, false);
    if (done) {
      dragging.current = false;
      // 벽에 거는 물건은 벽 가까이(40cm 안) 내려놓으면 벽에 붙인다
      const p = latest.current.project;
      const f = p?.furniture.find((it) => it.id === fid);
      if (p && f?.mount === "wall" && cmPx) {
        const snap = snapToWall({ ...f, x, y }, p.mask, cmPx, 40, sat ?? undefined);
        if (snap) patchFurniture(fid, snap, false);
      }
    }
  };

  /** 고른 가구를 가장 가까운 벽에 붙인다 */
  const snapSelected = () => {
    const p = latest.current.project;
    const f = p?.furniture.find((it) => it.id === selectedId);
    if (!p || !f || !cmPx) return false;
    const snap = snapToWall(f, p.mask, cmPx, 60, sat ?? undefined);
    if (snap) patchFurniture(f.id, snap);
    return Boolean(snap);
  };

  const onRotate = (fid: string, deg: number, done: boolean) => {
    if (!dragging.current) {
      const p = latest.current.project;
      if (p) history.push(p, latest.current.maskVersion);
      dragging.current = true;
    }
    patchFurniture(fid, { rotation: deg }, false);
    if (done) dragging.current = false;
  };

  const removeSelected = () => {
    if (!selectedId) return;
    update((p) => ({ ...p, furniture: p.furniture.filter((f) => f.id !== selectedId) }));
    setSelectedId(null);
  };

  const duplicateSelected = () => {
    const src = project?.furniture.find((f) => f.id === selectedId);
    if (!src || !cmPx) return;
    const copy = { ...touched(src), id: newId(), x: src.x + 30 / cmPx, y: src.y + 30 / cmPx };
    update((p) => ({ ...p, furniture: [...p.furniture, copy] }));
    setSelectedId(copy.id);
  };

  // -------------------------------------------------------------------------
  // 되돌리기
  // -------------------------------------------------------------------------
  const undo = useCallback(() => {
    const { project: p, maskVersion: v } = latest.current;
    if (!p) return;
    const prev = history.undo(p, v);
    if (!prev) return;
    setProject(prev);
    bumpMask();
    setCalibA(prev.calibration?.a ?? null);
    setCalibB(prev.calibration?.b ?? null);
    if (prev.calibration) setLengthMm(prev.calibration.lengthMm);
  }, [history]);

  const redo = useCallback(() => {
    const { project: p, maskVersion: v } = latest.current;
    if (!p) return;
    const next = history.redo(p, v);
    if (!next) return;
    setProject(next);
    bumpMask();
    setCalibA(next.calibration?.a ?? null);
    setCalibB(next.calibration?.b ?? null);
    if (next.calibration) setLengthMm(next.calibration.lengthMm);
  }, [history]);

  // 단축키
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
      const mod = e.metaKey || e.ctrlKey;
      if (menuOpen && e.key === "Escape") {
        setMenuOpen(false);
        return;
      }
      if (mod && e.key.toLowerCase() === "z") {
        if (typing) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        if (typing) return;
        e.preventDefault();
        redo();
        return;
      }
      if (!mod && !typing && step === "walls" && selectedDoorId) {
        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          patchDoor(() => null);
          setSelectedDoorId(null);
        } else if (e.key === "Escape") setSelectedDoorId(null);
        return;
      }
      if (mod || typing || (step !== "furnish" && step !== "view") || !selectedId || !cmPx) return; // Ctrl+R 새로고침 등은 그대로
      const f = latest.current.project?.furniture.find((x) => x.id === selectedId);
      if (!f) return;
      const stepPx = (e.shiftKey ? 10 : 1) / cmPx;
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [-stepPx, 0],
        ArrowRight: [stepPx, 0],
        ArrowUp: [0, -stepPx],
        ArrowDown: [0, stepPx],
      };
      if (moves[e.key]) {
        e.preventDefault();
        const [dx, dy] = moves[e.key];
        patchFurniture(f.id, { x: f.x + dx, y: f.y + dy }, `nudge-${f.id}`);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeSelected();
      } else if (e.key.toLowerCase() === "r") {
        patchFurniture(f.id, { rotation: (f.rotation + 90) % 360 });
      } else if (e.key === "Escape") {
        setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // -------------------------------------------------------------------------
  // 메뉴
  // -------------------------------------------------------------------------
  const exportFile = async () => {
    setMenuOpen(false);
    if (!project) return;
    const data = await toExportFile(project);
    downloadBlob(new Blob([JSON.stringify(data)], { type: "application/json" }), `${safeFileName(project.name)}.floorplan.json`);
  };

  const remove = async () => {
    setMenuOpen(false);
    if (!project || !confirm(`'${project.name}'을(를) 삭제할까요? 되돌릴 수 없어요.`)) return;
    await deleteProject(project.id);
    onExit();
  };

  if (missing) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-[16px]">평면도를 찾을 수 없어요. 이 기기에 저장된 것만 열 수 있어요.</p>
        <Button variant="primary" onClick={onExit}>
          목록으로
        </Button>
      </div>
    );
  }
  if (!project || !bitmap) {
    return <div className="flex h-full items-center justify-center text-ink-3">불러오는 중…</div>;
  }

  const stepEnabled = (s: Step) => s === "scale" || Boolean(cmPx);
  const selected = project.furniture.find((f) => f.id === selectedId) ?? null;
  const tool: Tool = step === "scale" ? "calibrate" : step === "walls" ? wallTool : "furniture";
  const calibLabel = calibA && calibB ? `${lengthMm.toLocaleString()}mm` : undefined;

  const goto = (s: Step) => {
    if (!stepEnabled(s)) return;
    setStep(s);
    setSelectedDoorId(null);
    if (s !== "furnish" && s !== "view") setSelectedId(null); // 가구 단계와 3D 사이에서는 선택을 유지한다
  };

  return (
    <div className="flex h-full flex-col">
      <header className="pt-safe shrink-0 border-b border-line bg-surface">
        <div className="flex h-14 items-center gap-1 px-2">
          <IconButton label="목록으로" onClick={onExit}>
            <ArrowLeft className="size-5" />
          </IconButton>
          <label className="min-w-0 flex-1">
            <span className="sr-only">평면도 이름</span>
            <input
              value={project.name}
              maxLength={60}
              onChange={(e) => update((p) => ({ ...p, name: e.target.value }), false)}
              onBlur={(e) => !e.target.value.trim() && update((p) => ({ ...p, name: "내 평면도" }), false)}
              className="h-10 w-full min-w-0 truncate rounded-lg border border-transparent px-2 text-[16px] font-semibold hover:border-line focus:border-accent focus:outline-none"
            />
          </label>
          <span className="hidden items-center gap-1 px-1 text-[13px] text-ink-3 sm:flex" role="status">
            {saveState === "saved" && (
              <>
                <Check className="size-3.5" /> 저장됨
              </>
            )}
            {saveState === "saving" && "저장 중…"}
            {saveState === "error" && <span className="text-danger">저장 실패</span>}
          </span>
          <IconButton label="되돌리기" onClick={undo} disabled={!history.canUndo}>
            <Undo2 className="size-5" />
          </IconButton>
          <IconButton label="다시하기" onClick={redo} disabled={!history.canRedo}>
            <Redo2 className="size-5" />
          </IconButton>
          <div className="relative">
            <IconButton label="더보기" onClick={() => setMenuOpen((v) => !v)} aria-expanded={menuOpen}>
              <MoreHorizontal className="size-5" />
            </IconButton>
            {menuOpen && (
              <>
                <button type="button" aria-label="메뉴 닫기" className="fixed inset-0 z-10 cursor-default" onClick={() => setMenuOpen(false)} />
                <div role="menu" className="absolute right-0 top-11 z-20 w-56 overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-float">
                  <button role="menuitem" type="button" onClick={exportFile} className="flex h-11 w-full items-center gap-2 px-3 text-left text-[15px] hover:bg-raised">
                    <Download className="size-4" /> 파일로 내보내기
                  </button>
                  <button role="menuitem" type="button" onClick={remove} className="flex h-11 w-full items-center gap-2 px-3 text-left text-[15px] text-danger hover:bg-danger-soft">
                    <Trash2 className="size-4" /> 삭제
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        <nav aria-label="단계" className="grid grid-cols-4 gap-1 px-2 pb-2">
          {STEPS.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => goto(s.id)}
              disabled={!stepEnabled(s.id)}
              aria-current={step === s.id ? "step" : undefined}
              className={cn(
                "flex h-10 items-center justify-center gap-1.5 rounded-lg text-[14px] font-medium transition-colors disabled:opacity-40",
                step === s.id ? "bg-ink text-white" : "text-ink-2 hover:bg-raised",
              )}
            >
              <span className="tabular hidden text-[12px] opacity-70 sm:inline">{i + 1}</span>
              {s.icon}
              {s.label}
            </button>
          ))}
        </nav>
      </header>

      {storageMode() === "memory" && (
        <div className="shrink-0 px-3 pt-2">
          <Notice tone="warn">이 브라우저에서는 저장이 되지 않아요. 창을 닫기 전에 메뉴에서 파일로 내보내 두세요.</Notice>
        </div>
      )}

      <main className="min-h-0 flex-1">
        {step === "view" && cmPx ? (
          <Suspense fallback={<div className="flex h-full items-center justify-center text-ink-3">3D 준비 중…</div>}>
            <View3D
              bitmap={bitmap}
              width={project.width}
              height={project.height}
              cmPx={cmPx}
              mask={project.mask}
              wallHeight={project.wallHeight}
              windowSill={project.windowSill}
              hasWindows={windowCells > 0}
              furniture={project.furniture}
              doors={project.doors}
              tatami={project.tatami}
              areaMarks={project.areaMarks}
              name={project.name}
              onWallHeight={(cm) => update((p) => ({ ...p, wallHeight: cm }), "wall-height")}
              onWindowSill={(cm) => update((p) => ({ ...p, windowSill: cm }), "window-sill")}
              selectedId={selectedId}
              conflicts={conflicts}
              onSelect={setSelectedId}
              onMove={onMove}
              onRotate={onRotate}
              onRotateBy={(d) => {
                if (selected) patchFurniture(selected.id, { rotation: (((selected.rotation + d) % 360) + 360) % 360 }, `rot-${selected.id}-${Date.now()}`);
              }}
              onDelete={removeSelected}
            />
          </Suspense>
        ) : (
          <div className="flex h-full flex-col lg:flex-row">
            <div
              className="relative min-h-0 flex-1"
              data-testid="plan"
              data-wall-cells={wallCells}
              data-window-cells={windowCells}
              data-door-count={project.doors.length}
              data-area-marks={project.areaMarks.length}
              data-outside-cells={areaMap ? outsideCells : undefined}
            >
              <PlanCanvas
                ref={canvas}
                bitmap={bitmap}
                mask={project.mask}
                maskVersion={maskVersion}
                showWalls={step !== "scale" && showWalls}
                cmPx={cmPx}
                calibA={step === "scale" ? calibA : null}
                calibB={step === "scale" ? calibB : null}
                calibLabel={calibLabel}
                furniture={step === "furnish" ? project.furniture : []}
                doors={step === "scale" ? [] : project.doors}
                selectedDoorId={step === "walls" ? selectedDoorId : null}
                selectedId={selectedId}
                conflicts={conflicts}
                tool={tool}
                brushRadiusPx={thicknessToPx(brushCm, cmPx) / 2}
                wallThicknessPx={thicknessToPx(wallCm, cmPx)}
                onCalibPoint={onCalibPoint}
                onMaskEditStart={() => {
                  const p = latest.current.project;
                  if (p) history.push(p, latest.current.maskVersion);
                }}
                onMaskEditEnd={() => {
                  setManualEdits(true);
                  bumpMask();
                }}
                onWall={onWall}
                onDoor={onDoor}
                onSelectDoor={setSelectedDoorId}
                areas={areaMap ? (areaMap.outside ?? new Uint8Array(project.width * project.height)) : null}
                areaMarks={project.areaMarks}
                onArea={onArea}
                onSelect={setSelectedId}
                onMove={onMove}
                onRotate={onRotate}
              />
              <div className="absolute right-3 top-3 flex flex-col gap-1 rounded-xl bg-surface/95 p-1 shadow-float">
                <IconButton label="확대" onClick={() => canvas.current?.zoom(1.3)}>
                  <Plus className="size-5" />
                </IconButton>
                <IconButton label="축소" onClick={() => canvas.current?.zoom(1 / 1.3)}>
                  <Minus className="size-5" />
                </IconButton>
                <IconButton label="화면에 맞추기" onClick={() => canvas.current?.fit()}>
                  <Maximize2 className="size-5" />
                </IconButton>
              </div>
              {detecting && (
                <div role="status" className="absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-ink px-3 py-1.5 text-[13px] text-white">
                  벽을 찾는 중…
                </div>
              )}
            </div>

            <aside
              aria-label="도구"
              className="pb-safe max-h-[46dvh] shrink-0 overflow-y-auto border-t border-line bg-surface p-4 shadow-sheet lg:max-h-none lg:w-[360px] lg:border-l lg:border-t-0 lg:shadow-none"
            >
              {step === "scale" && (
                <ScalePanel
                  a={calibA}
                  b={calibB}
                  lengthMm={lengthMm}
                  cmPx={cmPx}
                  width={project.width}
                  height={project.height}
                  onLength={(mm) => {
                    setLengthMm(mm);
                    applyCalibration(calibA, calibB, mm);
                  }}
                  onReset={() => {
                    setCalibA(null);
                    setCalibB(null);
                  }}
                  onNext={() => goto("walls")}
                />
              )}
              {step === "walls" && (
                <WallsPanel
                  tool={wallTool}
                  onTool={setWallTool}
                  brushCm={brushCm}
                  onBrushCm={setBrushCm}
                  wallCm={wallCm}
                  onWallCm={setWallCm}
                  showWalls={showWalls}
                  onShowWalls={setShowWalls}
                  detect={project.detect}
                  onDetect={onDetectParams}
                  detecting={detecting}
                  usedStyle={usedStyle}
                  usedThreshold={usedThreshold}
                  manualEdits={manualEdits}
                  onRedetect={() => void runDetect(project.detect)}
                  onNext={() => goto("furnish")}
                  doorCount={project.doors.length}
                  tatamiCount={project.tatami.length}
                  tubCount={project.furniture.filter((f) => f.auto && f.type === "bathtub").length}
                  fittingNames={project.furniture.filter((f) => f.auto && f.type !== "bathtub").map((f) => f.name)}
                  onClearTatami={() => update((p) => ({ ...p, tatami: [] }))}
                  onClearFittings={() => update((p) => ({ ...p, furniture: p.furniture.filter((f) => !f.auto || f.type === "bathtub") }))}
                  areaLeaked={areaMap?.leaked ?? false}
                  areaMarkCount={project.areaMarks.length}
                  onClearAreaMarks={() => update((p) => ({ ...p, areaMarks: [] }))}
                  selectedDoor={project.doors.find((d) => d.id === selectedDoorId) ?? null}
                  onDoorFlipSide={() => patchDoor(flipSide)}
                  onDoorFlipHinge={() => patchDoor(flipHinge)}
                  onDoorDelete={() => {
                    patchDoor(() => null);
                    setSelectedDoorId(null);
                  }}
                />
              )}
              {step === "furnish" &&
                (selected ? (
                  <Inspector
                    item={selected}
                    conflict={conflicts.has(selected.id)}
                    onChange={(patch, key) => patchFurniture(selected.id, patch, key)}
                    onSnap={snapSelected}
                    onDuplicate={duplicateSelected}
                    onDelete={removeSelected}
                    onClose={() => setSelectedId(null)}
                  />
                ) : (
                  <div>
                    <PanelTitle step={3} title="가구 놓기">
                      가구를 누르면 화면 가운데에 놓여요. 끌어서 자리를 잡아 주세요.
                    </PanelTitle>
                    <Catalog onAdd={addFurniture} />
                    <PlacedList items={project.furniture} conflicts={conflicts} onSelect={setSelectedId} />
                    <Button variant="primary" className="mt-4 w-full" onClick={() => goto("view")}>
                      3D로 보기
                    </Button>
                  </div>
                ))}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
