import { makeDoorShape, type DoorShape } from "./doors";
import type { Calibration, Furniture } from "./types";
import type { Rect } from "./walls";

/**
 * "샘플로 해보기" 용 가상의 아파트 평면도 (방 3개, 욕실 2개, 드레스룸, 다용도실, 실내 약 128㎡).
 * 1픽셀 = 1cm 로 그리며, 실제 분양 평면도처럼 벽은 짙은 회색, 문 궤적·창문·치수선·글자는 얇은 선이다.
 */
const M = 80; // 여백
const W = 1360; // 실내 가로 cm
const H = 940; // 실내 세로 cm
const BALCONY = 150;
const EXT = 20; // 외벽 두께
const INT = 12; // 내벽 두께

export const SAMPLE_WIDTH = W + M * 2;
export const SAMPLE_HEIGHT = H + BALCONY + M * 2;

/** 위쪽 치수선 (실내 전체 폭 13,600mm) */
export const SAMPLE_CALIBRATION: Calibration = {
  a: { x: M, y: M - 40 },
  b: { x: M + W, y: M - 40 },
  lengthMm: W * 10,
};

/**
 * 벽 틈. 문은 경첩(hinge: 틈의 시작/끝)과 열리는 쪽(swing)을 정한다.
 * swing 은 가로 벽이면 +1 아래·-1 위, 세로 벽이면 +1 오른쪽·-1 왼쪽.
 */
type Gap = { from: number; to: number; kind: "door" | "window" | "open"; hinge?: "start" | "end"; swing?: 1 | -1 };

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
      { from: 80, to: 300, kind: "window" }, // 침실3
      { from: 410, to: 510, kind: "door", hinge: "end", swing: 1 }, // 현관문
      { from: 640, to: 860, kind: "window" }, // 주방
      { from: 980, to: 1070, kind: "window" }, // 다용도실
      { from: 1170, to: 1290, kind: "window" }, // 안방 욕실
    ],
  },
  {
    axis: "h",
    at: H,
    from: 0,
    to: W,
    t: EXT,
    gaps: [
      { from: 60, to: 300, kind: "window" }, // 침실2
      { from: 420, to: 900, kind: "window" }, // 거실
      { from: 990, to: 1310, kind: "window" }, // 안방
    ],
  },
  {
    axis: "v",
    at: 0,
    from: 0,
    to: H,
    t: EXT,
    gaps: [
      { from: 100, to: 260, kind: "window" },
      { from: 680, to: 860, kind: "window" },
    ],
  },
  { axis: "v", at: W, from: 0, to: H, t: EXT, gaps: [{ from: 270, to: 390, kind: "window" }] },
  // 내벽
  { axis: "v", at: 380, from: 0, to: H, t: INT, gaps: [{ from: 340, to: 580, kind: "open" }] },
  { axis: "h", at: 340, from: 0, to: 380, t: INT, gaps: [{ from: 270, to: 360, kind: "door", hinge: "end", swing: -1 }] }, // 침실3
  { axis: "v", at: 250, from: 340, to: 580, t: INT, gaps: [{ from: 380, to: 460, kind: "door", hinge: "start", swing: -1 }] }, // 욕실
  { axis: "h", at: 580, from: 0, to: 380, t: INT, gaps: [{ from: 270, to: 360, kind: "door", hinge: "end", swing: 1 }] }, // 침실2
  { axis: "v", at: 560, from: 0, to: 230, t: INT, gaps: [] },
  { axis: "h", at: 230, from: 380, to: 560, t: INT, gaps: [{ from: 400, to: 490, kind: "door", hinge: "start", swing: 1 }] }, // 중문
  {
    axis: "v",
    at: 940,
    from: 0,
    to: H,
    t: INT,
    gaps: [
      { from: 120, to: 200, kind: "door", hinge: "start", swing: 1 }, // 다용도실
      { from: 440, to: 530, kind: "door", hinge: "start", swing: 1 }, // 안방
    ],
  },
  { axis: "v", at: 1110, from: 0, to: 240, t: INT, gaps: [] },
  { axis: "h", at: 240, from: 940, to: W, t: INT, gaps: [{ from: 1130, to: 1210, kind: "door", hinge: "start", swing: -1 }] }, // 안방 욕실
  { axis: "h", at: 420, from: 940, to: W, t: INT, gaps: [{ from: 1260, to: 1340, kind: "door", hinge: "end", swing: -1 }] }, // 드레스룸
];

const HALL_FILL = "#f6f0e4";

const BED_FILL = "#f3ead9";
const BATH_FILL = "#e6ebef";
const UTIL_FILL = "#ecebe8";

export const SAMPLE_ROOMS = [
  { name: "침실3", x: 0, y: 0, w: 380, h: 340, fill: BED_FILL },
  { name: "욕실", x: 0, y: 340, w: 250, h: 240, fill: BATH_FILL },
  { name: "침실2", x: 0, y: 580, w: 380, h: 360, fill: BED_FILL },
  { name: "현관", x: 380, y: 0, w: 180, h: 230, fill: UTIL_FILL },
  { name: "주방", x: 560, y: 0, w: 380, h: 400, fill: HALL_FILL },
  { name: "다용도실", x: 940, y: 0, w: 170, h: 240, fill: UTIL_FILL },
  { name: "욕실", x: 1110, y: 0, w: 250, h: 240, fill: BATH_FILL },
  { name: "드레스룸", x: 940, y: 240, w: 420, h: 180, fill: BED_FILL },
  { name: "안방", x: 940, y: 420, w: 420, h: 520, fill: BED_FILL },
  { name: "거실", x: 380, y: 400, w: 560, h: 540, fill: HALL_FILL },
  { name: "발코니", x: 380, y: H, w: 980, h: BALCONY, fill: "#efefef" },
];

/** 실내 넓이 ㎡ */
export const SAMPLE_AREA = Math.round((W * H) / 10000);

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

/** 문 정답 (경첩은 벽 가운데 선 위). 테스트 정답용 */
export function sampleDoors(): DoorShape[] {
  const doors: DoorShape[] = [];
  for (const wall of WALLS) {
    for (const gap of wall.gaps) {
      if (gap.kind !== "door") continue;
      const at = M + wall.at;
      const [h, e] = gap.hinge === "end" ? [gap.to, gap.from] : [gap.from, gap.to];
      const swing = gap.swing ?? 1;
      if (wall.axis === "h") doors.push(makeDoorShape({ x: M + h, y: at }, { x: M + e, y: at }, { x: 0, y: swing }, wall.t));
      else doors.push(makeDoorShape({ x: at, y: M + h }, { x: at, y: M + e }, { x: swing, y: 0 }, wall.t));
    }
  }
  return doors;
}

type Line = [number, number, number, number];
type Arc = { cx: number; cy: number; r: number; a0: number; a1: number; ccw: boolean };

/** 창문, 문, 발코니 난간, 싱크대, 치수선 같은 얇은 선 */
function thinLines(): { lines: Line[]; arcs: Arc[] } {
  const lines: Line[] = [];
  const arcs: Arc[] = [];
  for (const wall of WALLS) {
    for (const gap of wall.gaps) {
      if (gap.kind !== "window") continue;
      const at = M + wall.at;
      const a = M + gap.from;
      const b = M + gap.to;
      for (const off of [-4, 4]) lines.push(wall.axis === "h" ? [a, at + off, b, at + off] : [at + off, a, at + off, b]);
    }
  }
  // 문: 90도 열린 문짝과 닫히는 궤적 (1/4 원)
  for (const d of sampleDoors()) {
    const dx = d.end.x - d.hinge.x;
    const dy = d.end.y - d.hinge.y;
    const r = Math.hypot(dx, dy);
    const n = { x: (-dy / r) * d.side, y: (dx / r) * d.side };
    lines.push([d.hinge.x, d.hinge.y, d.hinge.x + n.x * r, d.hinge.y + n.y * r]);
    const a0 = Math.atan2(n.y, n.x);
    let a1 = Math.atan2(dy, dx);
    let delta = a1 - a0;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta <= -Math.PI) delta += Math.PI * 2;
    a1 = a0 + delta;
    arcs.push({ cx: d.hinge.x, cy: d.hinge.y, r, a0, a1, ccw: delta < 0 });
  }
  // 발코니 난간
  lines.push([M + 380, M + H + BALCONY, M + W, M + H + BALCONY]);
  lines.push([M + 380, M + H, M + 380, M + H + BALCONY]);
  lines.push([M + W, M + H, M + W, M + H + BALCONY]);
  // 주방 싱크대 윤곽과 개수대
  lines.push([M + 566, M + 70, M + 836, M + 70]);
  lines.push([M + 836, M + 10, M + 836, M + 70]);
  lines.push([M + 590, M + 22, M + 680, M + 22], [M + 590, M + 58, M + 680, M + 58], [M + 590, M + 22, M + 590, M + 58], [M + 680, M + 22, M + 680, M + 58]);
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
    ctx.arc(arc.cx, arc.cy, arc.r, arc.a0, arc.a1, arc.ccw);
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
  ctx.fillText((W * 10).toLocaleString("en-US"), M + W / 2, SAMPLE_CALIBRATION.a.y - 14);
  ctx.textAlign = "left";
  ctx.font = "600 18px Pretendard, sans-serif";
  ctx.fillText(`SAMPLE · 3 ROOM · 2 BATH · ${SAMPLE_AREA}㎡`, M, SAMPLE_HEIGHT - 32);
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
  const { lines, arcs } = thinLines();
  for (const [x0, y0, x1, y1] of lines) {
    fill(Math.min(x0, x1) - 1, Math.min(y0, y1) - 1, Math.abs(x1 - x0) + 2, Math.abs(y1 - y0) + 2, LINE_COLOR);
  }
  // 문 궤적: 2px 굵기 점을 촘촘히 찍는다
  for (const arc of arcs) {
    const steps = Math.ceil(Math.abs(arc.a1 - arc.a0) * arc.r * 2);
    for (let i = 0; i <= steps; i++) {
      const a = arc.a0 + ((arc.a1 - arc.a0) * i) / steps;
      fill(Math.round(arc.cx + Math.cos(a) * arc.r) - 1, Math.round(arc.cy + Math.sin(a) * arc.r) - 1, 2, 2, LINE_COLOR);
    }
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

/** 샘플에 미리 놓아 두는 가구: [카탈로그 이름, x, y, 회전, 바꿀 값] (실내 좌표 cm, 벽 안쪽 면에 맞춰 둔다) */
const FURNISHING: [string, number, number, number, Partial<Furniture>?][] = [
  // 침실3
  ["싱글 침대", 110, 110, 270],
  ["책상", 344, 100, 90],
  ["사무용 의자", 270, 100, 270],
  ["옷장", 70, 304, 180],
  // 공용 욕실
  ["변기", 45, 420, 270],
  ["세면대", 130, 369, 0],
  ["욕실 거울", 130, 347.5, 0],
  ["샤워부스", 55, 529, 180],
  ["수건걸이", 240, 530, 90],
  ["휴지걸이", 16, 470, 270],
  // 침실2
  ["슈퍼싱글 침대", 110, 830, 270],
  ["책상", 100, 616, 0],
  ["사무용 의자", 100, 690, 180],
  ["책장", 359, 760, 90],
  ["서랍장", 280, 907.5, 180],
  // 현관
  ["신발장", 535, 70, 90],
  // 주방
  ["싱크대", 701, 40, 0],
  ["4도어 냉장고", 887.5, 56, 0],
  ["상부장", 626, 27.5, 0],
  ["상부장", 723.5, 27.5, 0, { w: 75 }],
  ["레인지 후드", 791, 32.5, 0],
  ["4인 식탁", 760, 290, 0],
  ["의자", 725, 215, 0],
  ["의자", 795, 215, 0],
  ["의자", 725, 365, 180],
  ["의자", 795, 365, 180],
  // 다용도실
  ["세탁기", 983, 47.5, 0],
  ["건조기", 1060, 47.5, 0],
  // 안방 욕실
  ["욕조", 1275, 47.5, 0],
  ["변기", 1315, 170, 90],
  ["세면대", 1139, 120, 270],
  ["욕실 거울", 1117.5, 120, 270],
  ["수건걸이", 1250, 230, 180],
  ["휴지걸이", 1344, 215, 90],
  // 드레스룸
  ["붙박이장(3m)", 1096, 384, 180],
  ["서랍장", 1000, 268.5, 0],
  ["화장대", 1330, 290, 90],
  // 안방
  ["킹 침대", 1247.5, 680, 90],
  ["협탁", 1330, 572, 90],
  ["협탁", 1330, 788, 90],
  ["벽걸이 TV", 949, 680, 270],
  ["1인 의자", 1010, 870, 0],
  ["화분", 1320, 900, 0],
  // 거실
  ["TV + 거실장", 406, 760, 270],
  ["3인 소파", 845, 760, 90],
  ["러그", 640, 760, 90],
  ["거실 테이블", 700, 760, 90],
  ["스탠드 조명", 900, 610, 0],
  ["화분", 900, 895, 0],
  // 발코니
  ["화분", 450, 1015, 0],
  ["화분", 1300, 1015, 0],
];

/** 샘플에 미리 놓아 두는 가구: [카탈로그 이름, x, y, 회전, 바꿀 값] (도면 픽셀) */
export const SAMPLE_FURNITURE: [string, number, number, number, Partial<Furniture>?][] = FURNISHING.map(([name, x, y, rot, patch]) => [
  name,
  M + x,
  M + y,
  rot,
  patch,
]);
