import { Camera, DoorClosed, DoorOpen, Eye, Footprints, Maximize, Orbit, PanelTopClose, RotateCcw, RotateCw, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { downloadBlob, safeFileName } from "../lib/image";
import type { AreaMark, Door, Furniture, Rect, WallMask } from "../lib/types";
import { Viewer, type DoorsState, type SelectionScreen, type ViewMode, type WalkPose } from "../three/viewer";
import { Button, cn, IconButton, Segmented, Slider } from "./ui";

type Props = {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  cmPx: number;
  mask: WallMask;
  wallHeight: number;
  windowSill: number;
  hasWindows: boolean;
  furniture: Furniture[];
  doors: Door[];
  tatami: Rect[];
  areaMarks: AreaMark[];
  name: string;
  onWallHeight: (cm: number) => void;
  onWindowSill: (cm: number) => void;
  /** 가구 고치기 (둘러보기에서) */
  selectedId: string | null;
  conflicts: ReadonlySet<string>;
  onSelect: (id: string | null) => void;
  onMove: (id: string, x: number, y: number, done: boolean) => void;
  onRotate: (id: string, deg: number, done: boolean) => void;
  /** 선택한 가구를 delta 도 더 돌린다 */
  onRotateBy: (delta: number) => void;
  onDelete: () => void;
};

/** 3D 보기 (three.js 는 이 화면을 열 때만 불러온다) */
export default function View3D(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<ViewMode>("orbit");
  const [cutaway, setCutaway] = useState(false);
  const [saving, setSaving] = useState(false);
  const [doors, setDoors] = useState<DoorsState>({ total: props.doors.length, open: 0, near: null });
  const labelRef = useRef<HTMLDivElement>(null);
  const pose = useRef<WalkPose | null>(null);
  const mapMarker = useRef<HTMLDivElement | null>(null);
  // 뷰어 콜백은 한 번만 넘기고, 늘 최신 props 를 부르게 한다
  const latest = useRef(props);
  latest.current = props;

  /** 선택한 가구 이름표를 가구 위에 붙인다 (매 프레임, React 를 거치지 않는다) */
  const placeLabel = (s: SelectionScreen | null) => {
    const host = hostRef.current;
    const label = labelRef.current;
    if (host) {
      host.dataset.selCenter = s ? `${Math.round(s.center.x)},${Math.round(s.center.y)}` : "";
      host.dataset.selKnob = s ? `${Math.round(s.knob.x)},${Math.round(s.knob.y)}` : "";
    }
    if (!label) return;
    label.style.visibility = s ? "visible" : "hidden";
    if (s) label.style.transform = `translate(${s.top.x}px, ${s.top.y}px) translate(-50%, -100%)`;
  };

  /** 미니맵의 지금 자리 표시를 옮긴다 (React 를 거치지 않는다) */
  const placeMarker = useCallback(() => {
    const el = mapMarker.current;
    const p = pose.current;
    const host = hostRef.current;
    if (host) host.dataset.walkPos = p ? `${Math.round(p.x)},${Math.round(p.y)}` : "";
    if (!el || !p) return;
    el.style.left = `${(p.x / latest.current.width) * 100}%`;
    el.style.top = `${(p.y / latest.current.height) * 100}%`;
    // 표시는 위쪽(도면 -y)을 보고 그렸으니 보는 방향만큼 시계 방향으로 돌린다
    el.style.transform = `translate(-50%, -50%) rotate(${(Math.atan2(p.dirX, -p.dirY) * 180) / Math.PI}deg)`;
  }, []);
  const markerRef = useCallback(
    (el: HTMLDivElement | null) => {
      mapMarker.current = el;
      placeMarker();
    },
    [placeMarker],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let v: Viewer;
    try {
      v = new Viewer(host, {
        image: props.bitmap,
        width: props.width,
        height: props.height,
        cmPx: props.cmPx,
        mask: props.mask,
        wallHeight: props.wallHeight,
        windowSill: props.windowSill,
        furniture: props.furniture,
        doors: props.doors,
        tatami: props.tatami,
        areaMarks: props.areaMarks,
      });
    } catch {
      setError("이 기기에서는 3D(WebGL)를 쓸 수 없어요. 다른 브라우저로 열어 보세요.");
      return;
    }
    viewer.current = v;
    v.setHandlers({
      onSelect: (id) => latest.current.onSelect(id),
      onMove: (id, x, y, done) => latest.current.onMove(id, x, y, done),
      onRotate: (id, deg, done) => latest.current.onRotate(id, deg, done),
      onSelectionScreen: placeLabel,
      onDoors: setDoors,
      onWalkPose: (p) => {
        pose.current = p;
        placeMarker();
      },
    });
    v.setSelected(props.selectedId);
    v.setConflicts(props.conflicts);
    v.playIntro();
    return () => {
      v.dispose();
      viewer.current = null;
    };
    // 3D 화면은 열릴 때의 도면으로 한 번 만든다. 벽 높이 등은 아래에서 따로 반영한다.
  }, []);

  useEffect(() => viewer.current?.setWallHeight(props.wallHeight), [props.wallHeight]);
  useEffect(() => viewer.current?.setWindowSill(props.windowSill), [props.windowSill]);
  useEffect(() => viewer.current?.setCutaway(cutaway), [cutaway]);
  useEffect(() => viewer.current?.updateFurniture(props.furniture), [props.furniture]);
  useEffect(() => viewer.current?.setSelected(props.selectedId), [props.selectedId]);
  useEffect(() => viewer.current?.setConflicts(props.conflicts), [props.conflicts]);

  const changeMode = (m: ViewMode) => {
    setMode(m);
    viewer.current?.setMode(m);
    if (m === "walk") props.onSelect(null); // 걸을 때 방향키가 가구를 옮기지 않게
  };

  const selected = mode === "orbit" ? props.furniture.find((f) => f.id === props.selectedId) : undefined;
  const conflict = selected ? props.conflicts.has(selected.id) : false;

  const shoot = async () => {
    if (!viewer.current) return;
    setSaving(true);
    try {
      const blob = await viewer.current.screenshot();
      downloadBlob(blob, `${safeFileName(props.name)}-3d.png`);
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return <div className="flex h-full items-center justify-center p-6 text-center text-[15px] text-ink-2">{error}</div>;
  }

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <div className="relative min-h-0 flex-1">
        <div ref={hostRef} className="absolute inset-0" data-testid="viewer-3d" />
        <div
          ref={labelRef}
          className={cn(
            "pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium text-white shadow",
            conflict ? "bg-danger" : "bg-black/70",
          )}
          style={{ visibility: "hidden" }}
          data-testid="selection-label"
          aria-hidden
        >
          {selected && `${selected.name} · ${Math.round(selected.rotation)}°${conflict ? " · 겹침" : ""}`}
        </div>
        {mode === "orbit" && !selected && props.furniture.length > 0 && (
          <p className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/55 px-3 py-1.5 text-[13px] text-white">
            가구를 끌어 옮기고, 고리를 끌어 돌려요
          </p>
        )}
        {selected && (
          <div
            role="toolbar"
            aria-label="선택한 가구"
            className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-2xl border border-line bg-surface/95 p-1 shadow-lg backdrop-blur-sm"
          >
            <IconButton label="왼쪽으로 15도 돌리기" onClick={() => props.onRotateBy(-15)}>
              <RotateCcw className="size-5" />
            </IconButton>
            <IconButton label="오른쪽으로 15도 돌리기" onClick={() => props.onRotateBy(15)}>
              <RotateCw className="size-5" />
            </IconButton>
            <Button size="sm" aria-label="90도 돌리기" onClick={() => props.onRotateBy(90)}>
              90°
            </Button>
            <IconButton label="가구 삭제" onClick={props.onDelete}>
              <Trash2 className="size-5 text-danger" />
            </IconButton>
            <IconButton label="선택 해제" onClick={() => props.onSelect(null)}>
              <X className="size-5" />
            </IconButton>
          </div>
        )}
        {mode === "walk" && <Joystick onChange={(x, y) => viewer.current?.setMoveInput(x, y)} />}
        {mode === "walk" && <MiniMap bitmap={props.bitmap} width={props.width} height={props.height} markerRef={markerRef} />}
        {mode === "walk" && doors.near && (
          <button
            type="button"
            onClick={() => doors.near && viewer.current?.toggleDoor(doors.near.id)}
            className="absolute bottom-8 right-5 flex h-14 items-center gap-2 rounded-full bg-surface/95 px-5 text-[15px] font-semibold shadow-lg backdrop-blur-sm"
          >
            {doors.near.open ? <DoorClosed className="size-5" /> : <DoorOpen className="size-5" />}
            {doors.near.open ? "문 닫기" : "문 열기"}
            <kbd className="hidden rounded border border-line px-1.5 text-[12px] font-medium text-ink-3 lg:inline">F</kbd>
          </button>
        )}
        {mode === "walk" && (
          <p className="pointer-events-none absolute left-1/2 top-3 hidden -translate-x-1/2 rounded-full bg-black/55 px-3 py-1.5 text-[13px] text-white lg:block">
            W·A·S·D 또는 방향키로 걷고, 끌어서 둘러봐요{doors.total > 0 && " · F 로 문 열고 닫기"}
          </p>
        )}
      </div>

      <div className="shrink-0 border-t border-line bg-surface p-4 pb-safe lg:w-[360px] lg:border-l lg:border-t-0">
        <h2 className="sr-only">3D 보기 설정</h2>
        <Segmented
          label="보기 방식"
          value={mode}
          onChange={changeMode}
          options={[
            { value: "orbit", label: "둘러보기", icon: <Orbit className="size-4" /> },
            { value: "walk", label: "걸어보기", icon: <Footprints className="size-4" /> },
          ]}
        />
        <div className="mt-3 flex flex-wrap items-center gap-1">
          <IconButton
            label="위에서 보기"
            onClick={() => {
              setMode("orbit");
              viewer.current?.topView();
            }}
          >
            <PanelTopClose className="size-5" />
          </IconButton>
          <IconButton
            label="처음 시점으로"
            onClick={() => {
              setMode("orbit");
              viewer.current?.resetView();
            }}
          >
            <Maximize className="size-5" />
          </IconButton>
          <IconButton label="낮은 벽으로 보기" active={cutaway} onClick={() => setCutaway((v) => !v)}>
            <Eye className="size-5" />
          </IconButton>
          <Button size="sm" className="ml-auto" onClick={shoot} disabled={saving}>
            <Camera className="size-4" /> 사진 저장
          </Button>
        </div>
        {doors.total > 0 && (
          <div className="mt-3 flex items-center justify-between gap-2">
            <p className="text-[14px] text-ink-2">
              문 {doors.total}개 · 열림 {doors.open}
              <span className="hidden text-ink-3 lg:inline"> · 문을 누르거나 F</span>
            </p>
            <Button size="sm" onClick={() => viewer.current?.setAllDoors(doors.open < doors.total)}>
              {doors.open < doors.total ? <DoorOpen className="size-4" /> : <DoorClosed className="size-4" />}
              {doors.open < doors.total ? "모든 문 열기" : "모든 문 닫기"}
            </Button>
          </div>
        )}
        <div className="mt-3">
          <Slider label="천장 높이" value={props.wallHeight} min={210} max={300} step={5} unit="cm" onChange={props.onWallHeight} />
        </div>
        {props.hasWindows && (
          <div className="mt-3">
            <Slider
              label="창문 아래 벽 높이"
              value={props.windowSill}
              min={0}
              max={150}
              step={5}
              unit="cm"
              onChange={props.onWindowSill}
              hint="거실 큰 창처럼 바닥까지 내려온 창은 0cm"
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** 미니맵 긴 변 (작게/크게, CSS px) */
const MAP_SMALL = 180;
const MAP_LARGE = 320;
/** 작은 미니맵이 조이스틱(왼쪽 아래 120px, 아래 여백 20px)을 가리지 않게 화면 높이에서 비워 둘 높이와, 그래도 지킬 최소 높이 (CSS px) */
const MAP_JOYSTICK_CLEAR = 12 + 20 + 120 + 8;
const MAP_MIN_H = 64;

/** 걸어보기 미니맵: 화면 왼쪽 위에 도면 사진을 띄우고 지금 자리와 보는 방향을 표시한다. 누르면 커지고 작아진다 */
function MiniMap({
  bitmap,
  width,
  height,
  markerRef,
}: {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  markerRef: (el: HTMLDivElement | null) => void;
}) {
  const [large, setLarge] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // 3D 화면 크기: 휴대폰처럼 낮은 화면에서는 작은 미니맵이 조이스틱 위에서 끝나게 줄인다
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const host = buttonRef.current?.parentElement;
    if (!host) return;
    const measure = () => setBox({ w: host.clientWidth, h: host.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    return () => ro.disconnect();
  }, []);
  let k = (large ? MAP_LARGE : MAP_SMALL) / Math.max(width, height);
  if (box) {
    // 크게 볼 때는 조이스틱 뒤로 들어가도 된다 (조이스틱이 위에 그려진다). 다시 누르면 작아진다
    const maxW = box.w * (large ? 0.7 : 0.45);
    const maxH = large ? box.h - 24 : Math.max(MAP_MIN_H, box.h - MAP_JOYSTICK_CLEAR);
    k = Math.min(k, maxW / width, maxH / height);
  }
  const w = Math.max(1, Math.round(width * k));
  const h = Math.max(1, Math.round(height * k));

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  }, [bitmap, w, h]);

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={() => setLarge((v) => !v)}
      aria-label={large ? "도면 작게 보기" : "도면 크게 보기"}
      data-testid="walk-map"
      className="absolute left-3 top-3 overflow-hidden rounded-xl border border-white/80 bg-white shadow-lg"
      style={{ width: w, height: h }}
    >
      <canvas ref={canvasRef} className="block h-full w-full opacity-90" aria-hidden />
      <div ref={markerRef} className="pointer-events-none absolute left-1/2 top-1/2 size-10" aria-hidden>
        <svg viewBox="-20 -20 40 40" className="size-full overflow-visible">
          <path d="M0 0 L-12 -17 A21 21 0 0 1 12 -17 Z" fill="rgba(229,72,77,0.35)" />
          <circle r="5" fill="#e5484d" stroke="white" strokeWidth="2" />
        </svg>
      </div>
    </button>
  );
}

/** 걸어보기용 가상 조이스틱 (화면 왼쪽 아래) */
function Joystick({ onChange }: { onChange: (x: number, y: number) => void }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const active = useRef<number | null>(null);
  const center = useRef({ x: 0, y: 0 });
  const R = 44;

  const update = (e: React.PointerEvent) => {
    let dx = e.clientX - center.current.x;
    let dy = e.clientY - center.current.y;
    const len = Math.hypot(dx, dy);
    if (len > R) (dx = (dx / len) * R), (dy = (dy / len) * R);
    setKnob({ x: dx, y: dy });
    onChange(dx / R, -dy / R);
  };
  const end = () => {
    active.current = null;
    setKnob({ x: 0, y: 0 });
    onChange(0, 0);
  };

  return (
    <div
      role="application"
      aria-label="걷기 조이스틱"
      className="absolute bottom-5 left-5 z-10 flex size-[120px] touch-none items-center justify-center rounded-full border border-white/50 bg-black/25 backdrop-blur-sm"
      onPointerDown={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        center.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        active.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        update(e);
      }}
      onPointerMove={(e) => active.current === e.pointerId && update(e)}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div className="size-12 rounded-full bg-white/90 shadow" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
