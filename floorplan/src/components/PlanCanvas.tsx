import { useCallback, useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { doorFrame, leafTip, pickDoor } from "../lib/doors";
import { corners, pick } from "../lib/furniture";
import type { AreaMark, Door, Furniture, Point, WallMask } from "../lib/types";
import { paintCapsule, WALL, WINDOW, type Cell } from "../lib/walls";

export type Tool = "pan" | "calibrate" | "brush" | "erase" | "wall" | "window" | "door" | "area" | "furniture";

export type PlanCanvasHandle = {
  fit(): void;
  zoom(factor: number): void;
  /** 지금 화면 가운데에 보이는 도면 좌표 */
  viewCenter(): Point;
  redrawMask(): void;
};

type Props = {
  ref?: Ref<PlanCanvasHandle>;
  bitmap: ImageBitmap;
  mask: WallMask;
  maskVersion: number;
  showWalls: boolean;
  cmPx: number | null;
  calibA: Point | null;
  calibB: Point | null;
  calibLabel?: string;
  furniture: Furniture[];
  doors: Door[];
  selectedDoorId?: string | null;
  selectedId: string | null;
  conflicts: Set<string>;
  tool: Tool;
  brushRadiusPx: number;
  wallThicknessPx: number;
  onCalibPoint?: (which: "a" | "b", p: Point, done: boolean) => void;
  onMaskEditStart?: () => void;
  onMaskEditEnd?: () => void;
  /** 벽(WALL)이나 창문(WINDOW)을 a 에서 b 까지 그었다 */
  onWall?: (a: Point, b: Point, value: Cell) => void;
  /** 문 도구: 경첩 a 에서 반대쪽 끝 b 까지 문을 그었다 */
  onDoor?: (a: Point, b: Point) => void;
  onSelectDoor?: (id: string | null) => void;
  /** 집 밖 칸 (1). 주면 집 안은 마루색, 집 밖은 회색으로 칠한다 (집 밖 도구) */
  areas?: Uint8Array | null;
  /** 손으로 정한 집 안·집 밖 자리 */
  areaMarks?: AreaMark[];
  /** 집 밖 도구: 끌지 않고 누른 도면 점 */
  onArea?: (p: Point) => void;
  onSelect?: (id: string | null) => void;
  onMove?: (id: string, x: number, y: number, done: boolean) => void;
  onRotate?: (id: string, deg: number, done: boolean) => void;
};

type Gesture =
  | { kind: "pan"; last: Point }
  | { kind: "pinch"; startDist: number; startScale: number; planMid: Point }
  | { kind: "stroke"; last: Point; value: 0 | 1 }
  | { kind: "wall"; a: Point; b: Point; value: Cell }
  | { kind: "door"; a: Point; b: Point; start: Point }
  | { kind: "tap"; screen: Point; pt: Point }
  | { kind: "move"; id: string; dx: number; dy: number; x: number; y: number }
  | { kind: "rotate"; id: string; deg: number }
  | { kind: "calib"; which: "a" | "b"; p: Point };

const OVERLAY_RGBA = [31, 79, 209, 150];
const WINDOW_RGBA = [14, 165, 233, 190];
const MIN_SCALE = 0.05;
const MAX_SCALE = 16;
const ROTATE_HANDLE_GAP = 26; // 화면 px
const DOOR_RGB = "217,119,6";
/** 집 밖 도구: 집 안(마루색)과 집 밖(회색) */
const INDOOR_RGBA = [214, 170, 110, 70];
const OUTDOOR_RGBA = [70, 74, 82, 120];
const TAP_SLOP = 6; // 화면 px: 이만큼 움직이면 누르기가 아니라 끌기(이동)다

/**
 * 도면 편집 캔버스. 도면 이미지, 벽 표시, 가구, 축척 점을 그리고 손가락·마우스 조작을 처리한다.
 * 두 손가락은 어떤 도구에서든 확대·이동이다. 마우스는 휠로 확대, 가운데·오른쪽 버튼으로 이동한다.
 */
export function PlanCanvas(props: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // touched: 사용자가 확대/이동했는지. 안 했으면 화면 크기가 바뀔 때 다시 맞춘다
  const view = useRef({ scale: 1, ox: 0, oy: 0, touched: false });
  const wrapSize = useRef({ w: 0, h: 0 });
  const overlay = useRef<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; img: ImageData } | null>(null);
  const areaLayer = useRef<HTMLCanvasElement | null>(null);
  const live = useRef(props);
  live.current = props;
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const hover = useRef<Point | null>(null);
  const frame = useRef(0);
  /** 스페이스바를 누르고 있는 동안은 어떤 도구든 끌면 도면을 옮긴다 */
  const spaceHeld = useRef(false);
  const pointerInside = useRef(false);
  const lastMouse = useRef<Point>({ x: 0, y: 0 });

  const toPlan = (sx: number, sy: number): Point => {
    const { scale, ox, oy } = view.current;
    return { x: (sx - ox) / scale, y: (sy - oy) / scale };
  };
  const toScreen = (p: Point): Point => {
    const { scale, ox, oy } = view.current;
    return { x: p.x * scale + ox, y: p.y * scale + oy };
  };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const p = live.current;
    const dpr = window.devicePixelRatio || 1;
    const { scale, ox, oy } = view.current;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#e6e4df";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
    ctx.imageSmoothingEnabled = scale < 3;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, p.bitmap.width, p.bitmap.height);
    ctx.drawImage(p.bitmap, 0, 0);
    if (p.areas && areaLayer.current) ctx.drawImage(areaLayer.current, 0, 0);
    if (p.showWalls && overlay.current) ctx.drawImage(overlay.current.canvas, 0, 0);
    // 손으로 정한 집 안·집 밖 자리
    if (p.areas) {
      for (const m of p.areaMarks ?? []) {
        ctx.beginPath();
        ctx.arc(m.x, m.y, 6 / scale, 0, Math.PI * 2);
        ctx.fillStyle = m.outside ? "#464a52" : "#c08a45";
        ctx.fill();
        ctx.lineWidth = 2 / scale;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      }
    }

    // 가구 (도면 좌표)
    const cm = p.cmPx;
    // 문: 열린 문짝과 열림 궤적
    for (const d of p.showWalls ? p.doors : []) {
      const selected = d.id === p.selectedDoorId;
      drawDoor(ctx, d, scale, selected ? "31,79,209" : DOOR_RGB, selected ? 3 : 2, p.tool === "furniture" ? 0.55 : 0.95);
    }
    if (cm) {
      // 벽에 건 물건(거울, 상부장)은 바닥 가구 위에 비치게 그린다
      const order = [...p.furniture].sort((a, b) => Number((a.elevation ?? 0) > 0) - Number((b.elevation ?? 0) > 0));
      for (const f of order) {
        const pts = corners(f, cm);
        const raised = (f.elevation ?? 0) > 0;
        ctx.beginPath();
        pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.closePath();
        ctx.globalAlpha = raised ? 0.4 : f.h <= 3 ? 0.45 : 0.85;
        ctx.fillStyle = f.color;
        ctx.fill();
        ctx.globalAlpha = 1;
        const bad = p.conflicts.has(f.id);
        ctx.lineWidth = (bad ? 2.5 : 1.25) / scale;
        ctx.strokeStyle = bad ? "#c42b2b" : "rgba(28,28,30,0.55)";
        ctx.setLineDash(bad ? [6 / scale, 4 / scale] : raised ? [3 / scale, 3 / scale] : []);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // 여기부터는 화면 좌표 (선 굵기와 글자 크기가 확대와 상관없이 같다)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (cm) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const f of p.furniture) {
        const c = toScreen(f);
        const wPx = (f.w / cm) * scale;
        const dPx = (f.d / cm) * scale;
        const selected = f.id === p.selectedId;
        ctx.font = "600 12px Pretendard Variable, Pretendard, sans-serif";
        const label = f.name;
        const room = Math.max(wPx, dPx);
        if (selected || (room > ctx.measureText(label).width + 10 && Math.min(wPx, dPx) > 16)) {
          drawLabel(ctx, label, c.x, c.y - (selected ? 8 : 0), selected ? "#193fa6" : "#1c1c1e");
          if (selected) {
            ctx.font = "12px Pretendard Variable, Pretendard, sans-serif";
            drawLabel(ctx, `${f.w}×${f.d}`, c.x, c.y + 9, "#48484d");
          }
        }
        if (selected) {
          const pts = corners(f, cm).map(toScreen);
          ctx.beginPath();
          pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
          ctx.closePath();
          ctx.lineWidth = 2;
          ctx.strokeStyle = "#1f4fd1";
          ctx.stroke();
          const h = rotateHandle(f, cm, scale);
          const hs = toScreen(h.handle);
          const es = toScreen(h.edge);
          ctx.beginPath();
          ctx.moveTo(es.x, es.y);
          ctx.lineTo(hs.x, hs.y);
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(hs.x, hs.y, 9, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(hs.x, hs.y, 4, -Math.PI * 0.9, Math.PI * 0.5);
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }

    // 축척 두 점
    const { calibA: a, calibB: b } = p;
    if (a || b) {
      const sa = a && toScreen(a);
      const sb = b && toScreen(b);
      if (sa && sb) {
        ctx.beginPath();
        ctx.moveTo(sa.x, sa.y);
        ctx.lineTo(sb.x, sb.y);
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#1f4fd1";
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        if (p.calibLabel) {
          ctx.font = "600 13px Pretendard Variable, Pretendard, sans-serif";
          drawLabel(ctx, p.calibLabel, (sa.x + sb.x) / 2, aboveOrBelow((sa.y + sb.y) / 2, 16), "#193fa6");
        }
      }
      for (const [s, name] of [
        [sa, "A"],
        [sb, "B"],
      ] as const) {
        if (!s) continue;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 11, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#1f4fd1";
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(s.x - 16, s.y);
        ctx.lineTo(s.x + 16, s.y);
        ctx.moveTo(s.x, s.y - 16);
        ctx.lineTo(s.x, s.y + 16);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.font = "700 12px Pretendard Variable, Pretendard, sans-serif";
        drawLabel(ctx, name, s.x + 18, aboveOrBelow(s.y, 16), "#193fa6");
      }
    }

    // 벽 그리기 미리보기
    const g = gesture.current;
    if (g?.kind === "wall") {
      const sa = toScreen(g.a);
      const sb = toScreen(g.b);
      ctx.beginPath();
      ctx.moveTo(sa.x, sa.y);
      ctx.lineTo(sb.x, sb.y);
      ctx.lineCap = "butt";
      ctx.lineWidth = Math.max(2, p.wallThicknessPx * scale);
      ctx.strokeStyle = g.value === WINDOW ? "rgba(14,165,233,0.75)" : "rgba(31,79,209,0.6)";
      ctx.stroke();
      if (cm) {
        const len = Math.round(Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y) * cm);
        ctx.font = "600 13px Pretendard Variable, Pretendard, sans-serif";
        drawLabel(ctx, `${len}cm`, (sa.x + sb.x) / 2, aboveOrBelow((sa.y + sb.y) / 2, 18), "#193fa6");
      }
    }

    // 문 그리기 미리보기
    if (g?.kind === "door") {
      const len = Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y);
      if (len > 0) {
        drawDoor(ctx2Plan(ctx, dpr, view.current), { id: "", hinge: g.a, end: g.b, side: 1, thickness: p.wallThicknessPx }, scale, "31,79,209", 2.5, 0.9);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (cm) {
          const sa = toScreen(g.a);
          const sb = toScreen(g.b);
          ctx.font = "600 13px Pretendard Variable, Pretendard, sans-serif";
          drawLabel(ctx, `문 ${Math.round(len * cm)}cm`, (sa.x + sb.x) / 2, aboveOrBelow((sa.y + sb.y) / 2, 18), "#193fa6");
        }
      }
    }

    // 붓 크기 미리보기 (마우스)
    if ((p.tool === "brush" || p.tool === "erase") && hover.current && !g && !spaceHeld.current) {
      const s = toScreen(hover.current);
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(2, p.brushRadiusPx * scale), 0, Math.PI * 2);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = p.tool === "brush" ? "#1f4fd1" : "#c42b2b";
      ctx.stroke();
    }

    // 1m 막대
    if (cm) {
      const len = (100 / cm) * scale;
      if (len > 12 && len < 400) {
        const h = canvas.height / dpr;
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.fillRect(8, h - 30, len + 40, 22);
        ctx.fillStyle = "#1c1c1e";
        ctx.fillRect(14, h - 20, len, 3);
        ctx.fillRect(14, h - 25, 1.5, 13);
        ctx.fillRect(14 + len - 1.5, h - 25, 1.5, 13);
        ctx.font = "600 11px Pretendard Variable, Pretendard, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText("1m", 20 + len, h - 18);
      }
    }
  }, []);

  const requestDraw = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      draw();
    });
  }, [draw]);

  /** 벽 마스크를 반투명 그림으로 만든다 (벽 파란색, 창문 하늘색). 영역을 주면 그 부분만 다시 칠한다. */
  const paintOverlay = useCallback((x0 = 0, y0 = 0, x1?: number, y1?: number) => {
    const { mask } = live.current;
    if (!overlay.current || overlay.current.canvas.width !== mask.width || overlay.current.canvas.height !== mask.height) {
      const c = document.createElement("canvas");
      c.width = mask.width;
      c.height = mask.height;
      const ctx = c.getContext("2d")!;
      overlay.current = { canvas: c, ctx, img: ctx.createImageData(mask.width, mask.height) };
      x0 = 0;
      y0 = 0;
      x1 = undefined;
      y1 = undefined;
    }
    const { ctx, img } = overlay.current;
    const xa = Math.max(0, Math.floor(x0));
    const ya = Math.max(0, Math.floor(y0));
    const xb = Math.min(mask.width, Math.ceil(x1 ?? mask.width));
    const yb = Math.min(mask.height, Math.ceil(y1 ?? mask.height));
    const d = img.data;
    for (let y = ya; y < yb; y++) {
      for (let x = xa; x < xb; x++) {
        const i = y * mask.width + x;
        const p = i * 4;
        const v = mask.data[i];
        if (v) {
          const c = v === WINDOW ? WINDOW_RGBA : OVERLAY_RGBA;
          d[p] = c[0];
          d[p + 1] = c[1];
          d[p + 2] = c[2];
          d[p + 3] = c[3];
        } else d[p + 3] = 0;
      }
    }
    if (xb > xa && yb > ya) ctx.putImageData(img, 0, 0, xa, ya, xb - xa, yb - ya);
  }, []);

  const fit = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const { width, height } = live.current.bitmap;
    const cw = wrap.clientWidth;
    const ch = wrap.clientHeight;
    if (!cw || !ch) return;
    const scale = Math.min(cw / width, ch / height) * 0.94;
    view.current = { scale, ox: (cw - width * scale) / 2, oy: (ch - height * scale) / 2, touched: false };
    requestDraw();
  }, [requestDraw]);

  const zoomAt = useCallback(
    (factor: number, sx: number, sy: number) => {
      const v = view.current;
      const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, v.scale * factor));
      const planX = (sx - v.ox) / v.scale;
      const planY = (sy - v.oy) / v.scale;
      view.current = { scale: next, ox: sx - planX * next, oy: sy - planY * next, touched: true };
      requestDraw();
    },
    [requestDraw],
  );

  useImperativeHandle(
    props.ref,
    () => ({
      fit,
      zoom: (f) => {
        const wrap = wrapRef.current;
        if (wrap) zoomAt(f, wrap.clientWidth / 2, wrap.clientHeight / 2);
      },
      viewCenter: () => {
        const wrap = wrapRef.current;
        return wrap ? toPlan(wrap.clientWidth / 2, wrap.clientHeight / 2) : { x: 0, y: 0 };
      },
      redrawMask: () => {
        paintOverlay();
        requestDraw();
      },
    }),
    [fit, zoomAt, paintOverlay, requestDraw],
  );

  // 집 안·집 밖 그림
  useEffect(() => {
    const { areas, mask } = live.current;
    if (!areas) {
      areaLayer.current = null;
      requestDraw();
      return;
    }
    const c = document.createElement("canvas");
    c.width = mask.width;
    c.height = mask.height;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(mask.width, mask.height);
    for (let i = 0; i < areas.length; i++) {
      if (mask.data[i]) continue;
      img.data.set(areas[i] ? OUTDOOR_RGBA : INDOOR_RGBA, i * 4);
    }
    ctx.putImageData(img, 0, 0);
    areaLayer.current = c;
    requestDraw();
  }, [props.areas, requestDraw]);

  // 벽 마스크가 바뀌면 다시 칠한다
  useEffect(() => {
    paintOverlay();
    requestDraw();
  }, [props.mask, props.maskVersion, paintOverlay, requestDraw]);

  // 그 밖의 값이 바뀌면 다시 그린다
  useEffect(() => {
    requestDraw();
  });

  // 크기 맞추기
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(wrap.clientWidth * dpr));
      canvas.height = Math.max(1, Math.round(wrap.clientHeight * dpr));
      const prev = wrapSize.current;
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      wrapSize.current = { w, h };
      const v = view.current;
      if (!v.touched || !prev.w) return fit();
      // 사용자가 맞춘 화면은 가운데를 그대로 둔다
      view.current = { ...v, ox: v.ox + (w - prev.w) / 2, oy: v.oy + (h - prev.h) / 2 };
      requestDraw();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [fit, requestDraw]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // 이미지가 바뀌면 다시 맞춘다
  useEffect(() => {
    fit();
  }, [props.bitmap, fit]);

  // 휠 확대 (passive 가 아니어야 페이지 스크롤을 막을 수 있다)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), e.clientX - rect.left, e.clientY - rect.top);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  // 스페이스바: 도면 위에 마우스가 있을 때만 가로챈다 (버튼·글자 칸에 쓰는 스페이스는 그대로 둔다)
  useEffect(() => {
    // 글자를 적는 칸에서만 스페이스를 그대로 둔다 (숫자 칸에는 띄어쓰기가 들어가지 않는다)
    const typing = (t: EventTarget | null) =>
      t instanceof HTMLElement &&
      (t.isContentEditable ||
        t.tagName === "TEXTAREA" ||
        t.tagName === "SELECT" ||
        (t instanceof HTMLInputElement && /^(text|search|email|url|tel|password)$/.test(t.type)));
    const setCursor = () => {
      if (pointerInside.current) updateCursor(lastMouse.current);
      requestDraw();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || typing(e.target)) return;
      if (!spaceHeld.current && !pointerInside.current) return;
      e.preventDefault();
      if (spaceHeld.current) return;
      spaceHeld.current = true;
      setCursor();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !spaceHeld.current) return;
      // 버튼은 스페이스를 뗄 때 눌리므로 여기서도 막는다
      e.preventDefault();
      spaceHeld.current = false;
      setCursor();
    };
    const onBlur = () => {
      spaceHeld.current = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
    // updateCursor 는 ref 만 읽으므로 requestDraw 가 바뀔 때만 다시 건다
  }, [requestDraw]);

  const local = (e: React.PointerEvent): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  /** 진행 중인 동작을 마무리한다 (두 번째 손가락이 닿았을 때 등) */
  const finishGesture = (cancel: boolean) => {
    const g = gesture.current;
    const p = live.current;
    gesture.current = null;
    if (!g) return;
    if (g.kind === "stroke") p.onMaskEditEnd?.();
    else if (g.kind === "move") p.onMove?.(g.id, g.x, g.y, true);
    else if (g.kind === "rotate") p.onRotate?.(g.id, g.deg, true);
    else if (g.kind === "calib") p.onCalibPoint?.(g.which, g.p, true);
    else if (g.kind === "tap" && !cancel) p.onArea?.(g.pt);
    else if (g.kind === "wall" && !cancel) {
      const len = Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y);
      if (len * view.current.scale >= 6) p.onWall?.(g.a, g.b, g.value);
    } else if (g.kind === "door" && !cancel) {
      const len = Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y);
      // 거의 안 끌었으면 누른 곳의 문을 고른다
      if (len * view.current.scale >= 10) p.onDoor?.(g.a, g.b);
      else p.onSelectDoor?.(pickDoor(p.doors, g.start, 10 / view.current.scale)?.id ?? null);
    }
    requestDraw();
  };

  const paintAt = (from: Point, to: Point, value: 0 | 1) => {
    const p = live.current;
    const r = p.brushRadiusPx;
    paintCapsule(p.mask, from, to, r, value);
    paintOverlay(Math.min(from.x, to.x) - r - 2, Math.min(from.y, to.y) - r - 2, Math.max(from.x, to.x) + r + 2, Math.max(from.y, to.y) + r + 2);
    requestDraw();
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const canvas = canvasRef.current!;
    canvas.setPointerCapture(e.pointerId);
    const s = local(e);
    pointers.current.set(e.pointerId, s);
    const p = live.current;

    if (pointers.current.size === 2) {
      finishGesture(true);
      const [p1, p2] = [...pointers.current.values()];
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      gesture.current = {
        kind: "pinch",
        startDist: Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
        startScale: view.current.scale,
        planMid: toPlan(mid.x, mid.y),
      };
      return;
    }
    if (pointers.current.size > 2) return;

    if (e.button === 1 || e.button === 2 || spaceHeld.current) {
      gesture.current = { kind: "pan", last: s };
      updateCursor(s);
      return;
    }
    const pt = toPlan(s.x, s.y);

    switch (p.tool) {
      case "calibrate": {
        const near = (q: Point | null) => q && Math.hypot(toScreen(q).x - s.x, toScreen(q).y - s.y) <= 24;
        if (near(p.calibB)) gesture.current = { kind: "calib", which: "b", p: p.calibB! };
        else if (near(p.calibA)) gesture.current = { kind: "calib", which: "a", p: p.calibA! };
        else if (!p.calibA) {
          p.onCalibPoint?.("a", pt, false);
          gesture.current = { kind: "calib", which: "a", p: pt };
        } else if (!p.calibB) {
          p.onCalibPoint?.("b", pt, false);
          gesture.current = { kind: "calib", which: "b", p: pt };
        } else gesture.current = { kind: "pan", last: s };
        break;
      }
      case "brush":
      case "erase": {
        const value = p.tool === "brush" ? 1 : 0;
        p.onMaskEditStart?.();
        paintAt(pt, pt, value);
        gesture.current = { kind: "stroke", last: pt, value };
        break;
      }
      case "wall":
      case "window":
        gesture.current = { kind: "wall", a: pt, b: pt, value: p.tool === "window" ? WINDOW : WALL };
        break;
      case "door":
        gesture.current = { kind: "door", a: pt, b: pt, start: pt };
        break;
      case "area":
        gesture.current = { kind: "tap", screen: s, pt };
        break;
      case "furniture": {
        const cm = p.cmPx;
        const sel = p.furniture.find((f) => f.id === p.selectedId);
        if (cm && sel) {
          const h = toScreen(rotateHandle(sel, cm, view.current.scale).handle);
          if (Math.hypot(h.x - s.x, h.y - s.y) <= 20) {
            gesture.current = { kind: "rotate", id: sel.id, deg: sel.rotation };
            break;
          }
        }
        const hit = cm ? pick(p.furniture, pt, cm, 6 / view.current.scale) : null;
        if (hit) {
          p.onSelect?.(hit.id);
          gesture.current = { kind: "move", id: hit.id, dx: pt.x - hit.x, dy: pt.y - hit.y, x: hit.x, y: hit.y };
        } else {
          p.onSelect?.(null);
          gesture.current = { kind: "pan", last: s };
        }
        break;
      }
      default:
        gesture.current = { kind: "pan", last: s };
    }
    requestDraw();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const s = local(e);
    const p = live.current;
    if (e.pointerType === "mouse") {
      lastMouse.current = s;
      hover.current = toPlan(s.x, s.y);
      if (p.tool === "brush" || p.tool === "erase") requestDraw();
      updateCursor(s);
    }
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, s);
    const g = gesture.current;
    if (!g) return;
    const pt = toPlan(s.x, s.y);

    switch (g.kind) {
      case "pinch": {
        const [p1, p2] = [...pointers.current.values()];
        if (!p1 || !p2) return;
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, (g.startScale * dist) / g.startDist));
        view.current = { scale, ox: mid.x - g.planMid.x * scale, oy: mid.y - g.planMid.y * scale, touched: true };
        requestDraw();
        break;
      }
      case "pan":
        view.current = { ...view.current, ox: view.current.ox + s.x - g.last.x, oy: view.current.oy + s.y - g.last.y, touched: true };
        g.last = s;
        requestDraw();
        break;
      case "tap":
        // 끌면 누르기가 아니라 도면 옮기기
        if (Math.hypot(s.x - g.screen.x, s.y - g.screen.y) > TAP_SLOP) {
          view.current = { ...view.current, ox: view.current.ox + s.x - g.screen.x, oy: view.current.oy + s.y - g.screen.y, touched: true };
          gesture.current = { kind: "pan", last: s };
          requestDraw();
        }
        break;
      case "stroke":
        paintAt(g.last, pt, g.value);
        g.last = pt;
        break;
      case "wall":
      case "door":
        g.b = snapOrthogonal(g.a, pt);
        requestDraw();
        break;
      case "move":
        g.x = pt.x - g.dx;
        g.y = pt.y - g.dy;
        p.onMove?.(g.id, g.x, g.y, false);
        break;
      case "rotate": {
        const f = p.furniture.find((x) => x.id === g.id);
        if (!f) return;
        let deg = (Math.atan2(pt.y - f.y, pt.x - f.x) * 180) / Math.PI + 90;
        const snapped = Math.round(deg / 15) * 15;
        deg = Math.abs(deg - snapped) <= 4 ? snapped : Math.round(deg);
        g.deg = ((deg % 360) + 360) % 360;
        p.onRotate?.(g.id, g.deg, false);
        break;
      }
      case "calib":
        g.p = pt;
        p.onCalibPoint?.(g.which, pt, false);
        break;
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.kind === "pinch") {
      if (pointers.current.size < 2) gesture.current = null;
      return;
    }
    finishGesture(e.type === "pointercancel");
    if (e.pointerType === "mouse") updateCursor(local(e));
  };

  const updateCursor = (s: Point) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const p = live.current;
    let cursor = "grab";
    if (gesture.current?.kind === "pan") cursor = "grabbing";
    else if (spaceHeld.current) cursor = "grab";
    else if (p.tool === "calibrate" || p.tool === "wall" || p.tool === "window" || p.tool === "door") cursor = "crosshair";
    else if (p.tool === "brush" || p.tool === "erase") cursor = "none";
    else if (p.tool === "area") cursor = "pointer";
    else if (p.tool === "furniture" && p.cmPx) {
      const pt = toPlan(s.x, s.y);
      cursor = pick(p.furniture, pt, p.cmPx, 6 / view.current.scale) ? "move" : "default";
    }
    canvas.style.cursor = cursor;
  };

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden bg-canvas">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="평면도 편집 화면"
        className="absolute inset-0 h-full w-full touch-none select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerEnter={() => {
          pointerInside.current = true;
        }}
        onPointerLeave={() => {
          pointerInside.current = false;
          hover.current = null;
          requestDraw();
        }}
        onContextMenu={(e) => e.preventDefault()}
      />
    </div>
  );
}

/** 선 위(y - gap)에 쓸 글자 자리. 화면 위 끝에 잘리면 선 아래에 쓴다 */
function aboveOrBelow(y: number, gap: number) {
  return y - gap < 12 ? y + gap + 4 : y - gap;
}

function drawLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineJoin = "round";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** 회전 손잡이: 가구 위쪽 변 가운데에서 바깥으로 조금 떨어진 곳 */
function rotateHandle(f: Furniture, cmPx: number, scale: number) {
  const rad = (f.rotation * Math.PI) / 180;
  const up = { x: Math.sin(rad), y: -Math.cos(rad) };
  const half = f.d / cmPx / 2;
  const gap = ROTATE_HANDLE_GAP / scale;
  return {
    edge: { x: f.x + up.x * half, y: f.y + up.y * half },
    handle: { x: f.x + up.x * (half + gap), y: f.y + up.y * (half + gap) },
  };
}

/** 화면 그리기 상태를 도면 좌표로 바꾼다 */
function ctx2Plan(ctx: CanvasRenderingContext2D, dpr: number, v: { scale: number; ox: number; oy: number }) {
  ctx.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * v.ox, dpr * v.oy);
  return ctx;
}

/** 평면도 문 기호: 90도 열린 문짝과 닫히는 궤적 (도면 좌표로 그린다) */
function drawDoor(ctx: CanvasRenderingContext2D, d: Door, scale: number, rgb: string, width: number, alpha: number) {
  const { len, u, n } = doorFrame(d);
  const tip = leafTip(d, 1);
  ctx.save();
  ctx.strokeStyle = `rgba(${rgb},${alpha})`;
  ctx.lineWidth = width / scale;
  ctx.lineCap = "round";
  // 문틀 (벽 틈)
  ctx.beginPath();
  ctx.moveTo(d.hinge.x, d.hinge.y);
  ctx.lineTo(d.end.x, d.end.y);
  ctx.setLineDash([4 / scale, 3 / scale]);
  ctx.stroke();
  ctx.setLineDash([]);
  // 문짝
  ctx.beginPath();
  ctx.moveTo(d.hinge.x, d.hinge.y);
  ctx.lineTo(tip.x, tip.y);
  ctx.lineWidth = (width + 1.5) / scale;
  ctx.stroke();
  // 궤적
  const an = Math.atan2(n.y, n.x);
  const au = Math.atan2(u.y, u.x);
  let delta = au - an;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta <= -Math.PI) delta += Math.PI * 2;
  ctx.beginPath();
  ctx.arc(d.hinge.x, d.hinge.y, len, an, au, delta < 0);
  ctx.lineWidth = (width * 0.6) / scale;
  ctx.stroke();
  // 경첩
  ctx.beginPath();
  ctx.arc(d.hinge.x, d.hinge.y, 3 / scale, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(${rgb},${alpha})`;
  ctx.fill();
  ctx.restore();
}

/** 수평·수직에 가까우면 맞춘다 (8도 이내) */
export function snapOrthogonal(a: Point, b: Point): Point {
  const angle = Math.abs((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI);
  if (angle <= 8 || angle >= 172) return { x: b.x, y: a.y };
  if (Math.abs(angle - 90) <= 8) return { x: a.x, y: b.y };
  return b;
}
