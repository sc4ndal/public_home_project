/**
 * 시험용 "두 줄 벽" 평면도. 일본식 분양 도면처럼 벽을 칠하지 않고 벽 양쪽 면만 얇은 선으로 그린다.
 * 1px = 1cm. 창문은 벽 면 두 줄 + 가운데 유리 선, 문은 열린 문짝과 1/4 원 궤적.
 * 벽으로 착각하기 쉬운 것도 넣는다: 글자(세로 획 두 개), 점선 천장선, 치수선, 욕조 테두리, 벽에 붙은 조리대, 색 칠한 수납장.
 */

export const OUTLINE_W = 800;
export const OUTLINE_H = 1000;
export const OUTLINE_CM_PX = 1;

type Rect = { x0: number; y0: number; x1: number; y1: number };
type Opening = { axis: "h" | "v"; at: number; from: number; to: number; kind: "window" | "door"; hingeAtStart?: boolean; swing?: 1 | -1 };

const EXT = 18;
const INT = 10;
const L = 50;
const T = 50;
const R = 750;
const B = 950;

/** 벽 [축, 벽 중심선 위치, 시작, 끝, 두께] 과 틈 */
const WALLS: { axis: "h" | "v"; at: number; from: number; to: number; t: number }[] = [
  { axis: "h", at: T + EXT / 2, from: L, to: R, t: EXT },
  { axis: "h", at: B - EXT / 2, from: L, to: R, t: EXT },
  { axis: "v", at: L + EXT / 2, from: T, to: B, t: EXT },
  { axis: "v", at: R - EXT / 2, from: T, to: B, t: EXT },
  { axis: "v", at: 405, from: T + EXT, to: B - EXT, t: INT },
  { axis: "h", at: 505, from: L + EXT, to: 400, t: INT },
  { axis: "h", at: 405, from: 410, to: R - EXT, t: INT },
  { axis: "v", at: 605, from: 410, to: 520, t: INT },
];

export const OUTLINE_OPENINGS: Opening[] = [
  { axis: "h", at: T + EXT / 2, from: 150, to: 350, kind: "window" },
  { axis: "h", at: T + EXT / 2, from: 500, to: 650, kind: "window" },
  { axis: "h", at: B - EXT / 2, from: 200, to: 500, kind: "window" },
  { axis: "v", at: L + EXT / 2, from: 300, to: 450, kind: "window" },
  { axis: "v", at: R - EXT / 2, from: 700, to: 790, kind: "door", hingeAtStart: true, swing: -1 },
  { axis: "v", at: 405, from: 200, to: 280, kind: "door", hingeAtStart: true, swing: 1 },
  { axis: "v", at: 405, from: 600, to: 680, kind: "door", hingeAtStart: false, swing: -1 },
  { axis: "h", at: 505, from: 250, to: 330, kind: "door", hingeAtStart: true, swing: 1 },
  { axis: "h", at: 405, from: 450, to: 530, kind: "door", hingeAtStart: false, swing: 1 },
];

function wallOf(o: Opening) {
  return WALLS.find((w) => w.axis === o.axis && w.at === o.at)!;
}

/** 벽 칸 (틈 빼고) */
export function outlineWallRects(): Rect[] {
  const rects: Rect[] = [];
  for (const w of WALLS) {
    const gaps = OUTLINE_OPENINGS.filter((o) => o.axis === w.axis && o.at === w.at).sort((a, b) => a.from - b.from);
    let s = w.from;
    for (const g of [...gaps, { from: w.to, to: w.to }]) {
      if (g.from > s) rects.push(seg(w, s, g.from));
      s = g.to;
    }
  }
  return rects;
}

export function outlineWindowRects(): Rect[] {
  return OUTLINE_OPENINGS.filter((o) => o.kind === "window").map((o) => seg(wallOf(o), o.from, o.to));
}

function seg(w: { axis: "h" | "v"; at: number; t: number }, a: number, b: number): Rect {
  const lo = Math.round(w.at - w.t / 2);
  const hi = lo + w.t;
  return w.axis === "h" ? { x0: a, y0: lo, x1: b, y1: hi } : { x0: lo, y0: a, x1: hi, y1: b };
}

export function outlineDoorCount() {
  return OUTLINE_OPENINGS.filter((o) => o.kind === "door").length;
}

export function renderOutlinePlan(): Uint8ClampedArray {
  const W = OUTLINE_W;
  const H = OUTLINE_H;
  const r = new Float32Array(W * H).fill(255);
  const g = new Float32Array(W * H).fill(255);
  const b = new Float32Array(W * H).fill(255);
  const set = (x: number, y: number, v: number) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x;
    r[i] = Math.min(r[i], v);
    g[i] = Math.min(g[i], v);
    b[i] = Math.min(b[i], v);
  };
  const fill = (x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) (r[y * W + x] = rgb[0]), (g[y * W + x] = rgb[1]), (b[y * W + x] = rgb[2]);
  };
  const hline = (x0: number, x1: number, y: number, w = 2, v = 40) => {
    for (let x = x0; x < x1; x++) for (let k = 0; k < w; k++) set(x, y + k, v);
  };
  const vline = (x: number, y0: number, y1: number, w = 2, v = 40) => {
    for (let y = y0; y < y1; y++) for (let k = 0; k < w; k++) set(x + k, y, v);
  };
  const box = (x0: number, y0: number, x1: number, y1: number, w = 2) => {
    hline(x0, x1, y0, w);
    hline(x0, x1, y1 - w, w);
    vline(x0, y0, y1, w);
    vline(x1 - w, y0, y1, w);
  };

  // 색 칠한 수납장과 벽에 붙은 조리대 (선보다 먼저 칠한다)
  fill(80, 80, 140, 160, [190, 225, 240]);
  fill(672, 80, 732, 380, [235, 235, 228]);

  // 벽: 벽 칸 모양의 바깥 테두리 2px 만 선으로 그린다 (속은 비어 있음)
  const wall = new Uint8Array(W * H);
  for (const rc of outlineWallRects()) for (let y = rc.y0; y < rc.y1; y++) for (let x = rc.x0; x < rc.x1; x++) wall[y * W + x] = 1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!wall[y * W + x]) continue;
      let edge = false;
      for (let dy = -2; dy <= 2 && !edge; dy++)
        for (let dx = -2; dx <= 2 && !edge; dx++) {
          if (Math.abs(dx) + Math.abs(dy) > 2) continue;
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H || !wall[yy * W + xx]) edge = true;
        }
      if (edge) set(x, y, 40);
    }
  }

  for (const o of OUTLINE_OPENINGS) {
    const w = wallOf(o);
    const rc = seg(w, o.from, o.to);
    if (o.kind === "window") {
      // 벽 면 두 줄 + 가운데 유리 선
      if (o.axis === "h") {
        hline(rc.x0, rc.x1, rc.y0, 1, 60);
        hline(rc.x0, rc.x1, rc.y1 - 1, 1, 60);
        hline(rc.x0, rc.x1, Math.round((rc.y0 + rc.y1) / 2) - 1, 2, 60);
      } else {
        vline(rc.x0, rc.y0, rc.y1, 1, 60);
        vline(rc.x1 - 1, rc.y0, rc.y1, 1, 60);
        vline(Math.round((rc.x0 + rc.x1) / 2) - 1, rc.y0, rc.y1, 2, 60);
      }
      continue;
    }
    // 문: 경첩에서 수직으로 열린 문짝 + 1/4 원
    const len = o.to - o.from;
    const hingeU = o.hingeAtStart ? o.from : o.to;
    const endU = o.hingeAtStart ? o.to : o.from;
    const face = o.swing === 1 ? w.at + w.t / 2 : w.at - w.t / 2;
    const toXY = (u: number, v: number) => (o.axis === "h" ? { x: u, y: v } : { x: v, y: u });
    const hinge = toXY(hingeU, face);
    const tip = toXY(hingeU, face + (o.swing ?? 1) * len);
    for (let t = 0; t <= 1; t += 1 / (len * 2)) {
      set(hinge.x + (tip.x - hinge.x) * t, hinge.y + (tip.y - hinge.y) * t, 50);
      set(hinge.x + (tip.x - hinge.x) * t + (o.axis === "h" ? 1 : 0), hinge.y + (tip.y - hinge.y) * t + (o.axis === "v" ? 1 : 0), 50);
    }
    const end = toXY(endU, face);
    const a0 = Math.atan2(tip.y - hinge.y, tip.x - hinge.x);
    let a1 = Math.atan2(end.y - hinge.y, end.x - hinge.x);
    while (a1 - a0 > Math.PI) a1 -= Math.PI * 2;
    while (a1 - a0 < -Math.PI) a1 += Math.PI * 2;
    for (let k = 0; k <= 200; k++) {
      const a = a0 + ((a1 - a0) * k) / 200;
      set(hinge.x + Math.cos(a) * len, hinge.y + Math.sin(a) * len, 90);
    }
  }

  // 수납장 테두리, 조리대 (오른쪽 벽 안쪽 면에 붙음)
  box(80, 80, 140, 160);
  box(672, 80, 734, 380);
  // 욕조: 바깥 테두리와 안쪽 테두리 두 줄
  box(80, 520, 230, 595);
  box(87, 527, 223, 588);
  // 점선 천장선 두 겹
  for (const inset of [0, 15]) {
    const x0 = 460 + inset;
    const y0 = 560 + inset;
    const x1 = 700 - inset;
    const y1 = 880 - inset;
    for (let u = x0; u < x1; u += 10) (hline(u, Math.min(u + 6, x1), y0, 1, 80), hline(u, Math.min(u + 6, x1), y1, 1, 80));
    for (let v = y0; v < y1; v += 10) (vline(x0, v, Math.min(v + 6, y1), 1, 80), vline(x1, v, Math.min(v + 6, y1), 1, 80));
  }
  // 치수선
  hline(L, R, 25, 1, 70);
  for (const x of [L, 400, R]) vline(x, 18, 33, 1, 70);
  vline(775, T, B, 1, 70);
  for (const y of [T, 500, B]) hline(768, 783, y, 1, 70);
  // 글자: 세로 획 두 개짜리 글자(H, M, N 같은) 줄
  const word = (x: number, y: number, count: number, size: number) => {
    for (let c = 0; c < count; c++) {
      const gx = x + c * (size * 0.9);
      vline(gx, y, y + size, 2, 30);
      vline(gx + Math.round(size * 0.55), y, y + size, 2, 30);
      hline(gx, gx + Math.round(size * 0.55) + 2, y + Math.round(size / 2), 2, 30);
    }
  };
  word(150, 240, 7, 14);
  word(480, 230, 6, 18);
  word(150, 700, 8, 14);
  word(520, 700, 5, 14);

  // 인쇄·압축된 사진처럼 살짝 번지게
  const out = new Uint8ClampedArray(W * H * 4);
  const k = [1, 2, 1];
  for (const [ch, src] of [r, g, b].entries()) {
    const tmp = new Float32Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let s = 0;
        let ws = 0;
        for (let d = -1; d <= 1; d++) {
          const xx = x + d;
          if (xx < 0 || xx >= W) continue;
          s += src[y * W + xx] * k[d + 1];
          ws += k[d + 1];
        }
        tmp[y * W + x] = s / ws;
      }
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let s = 0;
        let ws = 0;
        for (let d = -1; d <= 1; d++) {
          const yy = y + d;
          if (yy < 0 || yy >= H) continue;
          s += tmp[yy * W + x] * k[d + 1];
          ws += k[d + 1];
        }
        out[(y * W + x) * 4 + ch] = s / ws;
      }
  }
  for (let i = 0; i < W * H; i++) out[i * 4 + 3] = 255;
  return out;
}
