import type { Calibration } from "./types";
import type { Rect } from "./walls";

/**
 * "샘플로 해보기" 용 가상의 아파트 평면도 (방 3개, 약 88㎡).
 * 1픽셀 = 1cm 로 그리며, 실제 분양 평면도처럼 벽은 짙은 회색, 문 궤적·창문·치수선·글자는 얇은 선이다.
 */
const M = 80; // 여백
const W = 1100; // 실내 가로 cm
const H = 800; // 실내 세로 cm
const BALCONY = 140;
const EXT = 20; // 외벽 두께
const INT = 12; // 내벽 두께

export const SAMPLE_WIDTH = W + M * 2;
export const SAMPLE_HEIGHT = H + BALCONY + M * 2;

/** 위쪽 치수선 (실내 전체 폭 11,000mm) */
export const SAMPLE_CALIBRATION: Calibration = {
  a: { x: M, y: M - 40 },
  b: { x: M + W, y: M - 40 },
  lengthMm: W * 10,
};

type Gap = { from: number; to: number; kind: "door" | "window" | "open"; hinge?: "start" | "end"; side?: 1 | -1 };

type Wall = { axis: "h" | "v"; at: number; from: number; to: number; t: number; gaps: Gap[] };

const WALLS: Wall[] = [
  // 외벽
  {
    axis: "h",
    at: 0,
    from: 0,
    to: W,
    t: EXT,
    gaps: [
      { from: 80, to: 300, kind: "window" },
      { from: 400, to: 500, kind: "door", hinge: "start", side: 1 },
      { from: 590, to: 760, kind: "window" },
      { from: 900, to: 1000, kind: "window" },
    ],
  },
  {
    axis: "h",
    at: H,
    from: 0,
    to: W,
    t: EXT,
    gaps: [
      { from: 80, to: 300, kind: "window" },
      { from: 420, to: 760, kind: "window" },
      { from: 850, to: 1050, kind: "window" },
    ],
  },
  {
    axis: "v",
    at: 0,
    from: 0,
    to: H,
    t: EXT,
    gaps: [
      { from: 60, to: 240, kind: "window" },
      { from: 540, to: 740, kind: "window" },
    ],
  },
  { axis: "v", at: W, from: 0, to: H, t: EXT, gaps: [{ from: 450, to: 720, kind: "window" }] },
  // 내벽
  { axis: "v", at: 380, from: 0, to: H, t: INT, gaps: [{ from: 310, to: 460, kind: "open" }] },
  { axis: "h", at: 300, from: 0, to: 380, t: INT, gaps: [{ from: 280, to: 370, kind: "door", hinge: "end", side: -1 }] },
  { axis: "h", at: 470, from: 0, to: 380, t: INT, gaps: [{ from: 270, to: 360, kind: "door", hinge: "end", side: 1 }] },
  { axis: "v", at: 240, from: 300, to: 470, t: INT, gaps: [{ from: 340, to: 420, kind: "door", hinge: "start", side: -1 }] },
  { axis: "v", at: 540, from: 0, to: 170, t: INT, gaps: [] },
  { axis: "h", at: 170, from: 380, to: 540, t: INT, gaps: [{ from: 395, to: 530, kind: "open" }] },
  { axis: "v", at: 800, from: 0, to: H, t: INT, gaps: [{ from: 400, to: 490, kind: "door", hinge: "start", side: 1 }] },
  { axis: "h", at: 380, from: 800, to: W, t: INT, gaps: [{ from: 820, to: 900, kind: "open" }] },
  { axis: "h", at: 230, from: 800, to: W, t: INT, gaps: [{ from: 1000, to: 1080, kind: "door", hinge: "end", side: 1 }] },
];

const HALL_FILL = "#f6f0e4";

export const SAMPLE_ROOMS = [
  { name: "침실3", x: 0, y: 0, w: 380, h: 300, fill: "#f3ead9" },
  { name: "욕실", x: 0, y: 300, w: 240, h: 170, fill: "#e6ebef" },
  { name: "침실2", x: 0, y: 470, w: 380, h: 330, fill: "#f3ead9" },
  { name: "현관", x: 380, y: 0, w: 160, h: 170, fill: "#ecebe8" },
  { name: "주방", x: 540, y: 0, w: 260, h: 300, fill: "#f6f0e4" },
  { name: "거실", x: 380, y: 300, w: 420, h: 500, fill: "#f6f0e4" },
  { name: "욕실", x: 800, y: 0, w: 300, h: 230, fill: "#e6ebef" },
  { name: "드레스룸", x: 800, y: 230, w: 300, h: 150, fill: "#f3ead9" },
  { name: "안방", x: 800, y: 380, w: 300, h: 420, fill: "#f3ead9" },
  { name: "발코니", x: 380, y: H, w: 720, h: BALCONY, fill: "#efefef" },
];

/** 벽(틈을 뺀 직사각형) 목록. 도면 픽셀 좌표. 테스트에서 정답으로도 쓴다. */
export function sampleWallRects(): Rect[] {
  const rects: Rect[] = [];
  for (const wall of WALLS) {
    const half = wall.t / 2;
    // 외벽은 모서리가 맞물리도록 양 끝을 반 두께씩 늘린다
    const from = wall.from - half;
    const to = wall.to + half;
    const cuts = [...wall.gaps].sort((a, b) => a.from - b.from);
    let cursor = from;
    for (const gap of [...cuts, { from: to, to }]) {
      if (gap.from > cursor) {
        const len = gap.from - cursor;
        rects.push(
          wall.axis === "h"
            ? { x: M + cursor, y: M + wall.at - half, w: len, h: wall.t }
            : { x: M + wall.at - half, y: M + cursor, w: wall.t, h: len },
        );
      }
      cursor = Math.max(cursor, gap.to);
    }
  }
  return rects.map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }));
}

/** 창문 자리(틈 길이 × 벽 두께) 목록. 테스트 정답용 */
export function sampleWindowRects(): Rect[] {
  const rects: Rect[] = [];
  for (const wall of WALLS) {
    const half = wall.t / 2;
    for (const gap of wall.gaps) {
      if (gap.kind !== "window") continue;
      const len = gap.to - gap.from;
      rects.push(
        wall.axis === "h"
          ? { x: M + gap.from, y: M + wall.at - half, w: len, h: wall.t }
          : { x: M + wall.at - half, y: M + gap.from, w: wall.t, h: len },
      );
    }
  }
  return rects;
}

type Line = [number, number, number, number];

/** 창문, 문, 발코니 난간, 치수선 같은 얇은 선 */
function thinLines(): { lines: Line[]; arcs: { cx: number; cy: number; r: number; a0: number; a1: number }[] } {
  const lines: Line[] = [];
  const arcs: { cx: number; cy: number; r: number; a0: number; a1: number }[] = [];
  for (const wall of WALLS) {
    for (const gap of wall.gaps) {
      const at = M + wall.at;
      const a = M + gap.from;
      const b = M + gap.to;
      if (gap.kind === "window") {
        for (const off of [-4, 4]) {
          lines.push(wall.axis === "h" ? [a, at + off, b, at + off] : [at + off, a, at + off, b]);
        }
      } else if (gap.kind === "door") {
        const len = b - a;
        const hinge = gap.hinge === "end" ? b : a;
        const side = gap.side ?? 1;
        const dir = gap.hinge === "end" ? -1 : 1;
        if (wall.axis === "h") {
          lines.push([hinge, at, hinge, at + side * len]);
          const a0 = side > 0 ? (dir > 0 ? 0 : Math.PI / 2) : dir > 0 ? -Math.PI / 2 : Math.PI;
          arcs.push({ cx: hinge, cy: at, r: len, a0, a1: a0 + Math.PI / 2 });
        } else {
          lines.push([at, hinge, at + side * len, hinge]);
          const a0 = side > 0 ? (dir > 0 ? 0 : -Math.PI / 2) : dir > 0 ? Math.PI / 2 : Math.PI;
          arcs.push({ cx: at, cy: hinge, r: len, a0, a1: a0 + Math.PI / 2 });
        }
      }
    }
  }
  // 발코니 난간
  lines.push([M + 380, M + H + BALCONY, M + W, M + H + BALCONY]);
  lines.push([M + 380, M + H, M + 380, M + H + BALCONY]);
  lines.push([M + W, M + H, M + W, M + H + BALCONY]);
  // 주방 싱크대 윤곽
  lines.push([M + 548, M + 12, M + 548, M + 60]);
  lines.push([M + 548, M + 60, M + 792, M + 60]);
  lines.push([M + 792, M + 60, M + 792, M + 300]);
  // 위쪽 치수선
  const { a, b } = SAMPLE_CALIBRATION;
  lines.push([a.x, a.y, b.x, b.y]);
  lines.push([a.x, a.y - 10, a.x, a.y + 10]);
  lines.push([b.x, b.y - 10, b.x, b.y + 10]);
  return { lines, arcs };
}

const WALL_COLOR = "#4b4b4d";
const LINE_COLOR = "#3c3c3e";

/** 브라우저에서 샘플 도면을 그린다 (글자 포함) */
export function drawSamplePlan(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  ctx.fillStyle = HALL_FILL; // 복도
  ctx.fillRect(M, M, W, H);
  for (const room of SAMPLE_ROOMS) {
    ctx.fillStyle = room.fill;
    ctx.fillRect(M + room.x, M + room.y, room.w, room.h);
  }
  ctx.fillStyle = WALL_COLOR;
  for (const r of sampleWallRects()) ctx.fillRect(r.x, r.y, r.w, r.h);

  const { lines, arcs } = thinLines();
  ctx.strokeStyle = LINE_COLOR;
  ctx.lineWidth = 1.5;
  for (const [x0, y0, x1, y1] of lines) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  for (const arc of arcs) {
    ctx.beginPath();
    ctx.arc(arc.cx, arc.cy, arc.r, arc.a0, arc.a1);
    ctx.stroke();
  }

  ctx.fillStyle = "#2d2d30";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const room of SAMPLE_ROOMS) {
    ctx.font = "600 22px Pretendard, sans-serif";
    ctx.fillText(room.name, M + room.x + room.w / 2, M + room.y + room.h / 2 - 12);
    ctx.font = "16px Pretendard, sans-serif";
    ctx.fillText(`${((room.w * room.h) / 10000).toFixed(1)}㎡`, M + room.x + room.w / 2, M + room.y + room.h / 2 + 14);
  }
  ctx.font = "16px Pretendard, sans-serif";
  ctx.fillText("11,000", M + W / 2, SAMPLE_CALIBRATION.a.y - 14);
  ctx.textAlign = "left";
  ctx.font = "600 18px Pretendard, sans-serif";
  ctx.fillText("SAMPLE · 3 ROOM 88㎡", M, SAMPLE_HEIGHT - 32);
}

/** 테스트용: 글자 대신 얇은 획 몇 개를 넣어 같은 도면을 RGBA 버퍼로 만든다 */
export function renderSampleBuffer(): Uint8ClampedArray {
  const w = SAMPLE_WIDTH;
  const h = SAMPLE_HEIGHT;
  const buf = new Uint8ClampedArray(w * h * 4).fill(255);
  const fill = (x: number, y: number, rw: number, rh: number, hex: string) => {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    for (let yy = Math.max(0, Math.floor(y)); yy < Math.min(h, Math.ceil(y + rh)); yy++) {
      for (let xx = Math.max(0, Math.floor(x)); xx < Math.min(w, Math.ceil(x + rw)); xx++) {
        const p = (yy * w + xx) * 4;
        buf[p] = r;
        buf[p + 1] = g;
        buf[p + 2] = b;
        buf[p + 3] = 255;
      }
    }
  };
  fill(M, M, W, H, HALL_FILL);
  for (const room of SAMPLE_ROOMS) fill(M + room.x, M + room.y, room.w, room.h, room.fill);
  for (const r of sampleWallRects()) fill(r.x, r.y, r.w, r.h, WALL_COLOR);
  const { lines } = thinLines();
  for (const [x0, y0, x1, y1] of lines) {
    fill(Math.min(x0, x1) - 1, Math.min(y0, y1) - 1, Math.abs(x1 - x0) + 2, Math.abs(y1 - y0) + 2, LINE_COLOR);
  }
  // 글자 흉내: 2px 굵기의 짧은 획
  for (const room of SAMPLE_ROOMS) {
    const cx = M + room.x + room.w / 2;
    const cy = M + room.y + room.h / 2;
    for (let i = -3; i <= 3; i++) {
      fill(cx + i * 9, cy - 10, 2, 18, "#2d2d30");
      fill(cx + i * 9 - 3, cy - 2, 8, 2, "#2d2d30");
    }
  }
  return buf;
}

/** 샘플에 미리 놓아 두는 가구: [카탈로그 이름, x, y, 회전] (도면 픽셀) */
export const SAMPLE_FURNITURE: [string, number, number, number][] = [
  ["TV + 거실장", 487, 620, 270],
  ["3인 소파", 828, 620, 90],
  ["러그", 680, 620, 90],
  ["거실 테이블", 690, 620, 90],
  ["4인 식탁", 735, 300, 0],
  ["의자", 700, 233, 0],
  ["의자", 770, 233, 0],
  ["의자", 700, 367, 180],
  ["의자", 770, 367, 180],
  ["4도어 냉장고", 827, 137, 90],
  ["퀸 침대", 1069, 690, 90],
  ["협탁", 1149, 575, 90],
  ["화분", 920, 840, 0],
  ["슈퍼싱글 침대", 191, 800, 270],
  ["책상", 230, 587, 0],
  ["사무용 의자", 230, 650, 180],
  ["옷장", 394, 121, 0],
  ["싱글 침대", 190, 220, 270],
];
