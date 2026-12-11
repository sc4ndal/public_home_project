import type { DetectParams } from "./types";

/**
 * 두 줄 벽 찾기.
 *
 * 일본·해외 분양 평면도나 CAD 도면은 벽을 칠하지 않고 얇은 선 두 줄(벽의 양쪽 면)로 그리는 경우가 많다.
 * 칠한 벽만 찾는 방식(열림 연산)은 얇은 선을 모두 지우므로 이런 도면에서는 벽이 하나도 남지 않는다.
 *
 * 1) 가로·세로로 훑으며 "얇은 선 – 빈 틈 – 얇은 선" 이 벽 두께(6~40cm) 안에 있는 곳을 벽 단면으로 본다.
 *    세 줄 이상이 붙어 있으면 창문(벽 면 두 줄 + 유리·창틀 선)이므로 벽으로 보지 않는다.
 * 2) 벽 단면이 벽 방향으로 60cm 넘게 이어진 덩어리만 남긴다. 글자 획, 점선, 문짝은 짧아서 빠진다.
 *    짧은 덩어리(12cm~)는 긴 벽에 붙어 있을 때만 남긴다 (문틀 옆 짧은 벽).
 * 3) 모서리와 T자 이음은 한쪽 방향으로만 훑어서는 비므로, 벽 끝에서 벽 방향으로 나아가며
 *    벽 두께 안에 닫는 선(벽 끝 마감선, 바깥 면)이나 다른 벽을 만나면 그만큼 이어 붙인다.
 * 4) 벽 사이에 남은 작은 구멍을 메운다.
 */

const T_MIN_CM = 6;
const T_MAX_CM = 40;
const LINE_MAX_CM = 5;
const LONG_CM = 60;
const SHORT_CM = 12;
/** 두 선 간격의 이 배 안에 세 번째 선이 있으면 벽이 아니다 */
const CROWD = 2;
const GAP_CROWD = 1.25;
/** 두 선 사이 틈은 선 굵기의 이 배 이상이어야 벽 속이다 */
const MIN_GAP_RATIO = 1.3;
/** 옆 틈의 이 배보다 좁은 틈은 벽 면에 바짝 붙은 선(가구 테두리, 난간) 사이다 */
const HUG = 0.5;
/** 벽 면에 "붙은" 선으로 볼 최대 틈. cm. 벽 속(칸막이도 6cm 넘음)보다 좁다 */
const HUG_CM = 4;
/** 다른 벽과 이어지지 않고 혼자 닫힌 고리를 이루는 작은 덩어리(욕조·수납장 테두리)는 벽이 아니다. cm */
const RING_MAX_CM = 250;

/** 선 후보: 칠한 벽보다 넉넉한 밝기 기준으로, 색이 거의 없는 어두운 칸 */
export function lineMask(rgba: Uint8ClampedArray, width: number, height: number, params: DetectParams) {
  const n = width * height;
  const out = new Uint8Array(n);
  const threshold = Math.min(235, params.threshold + 50);
  const maxChroma = params.maxSaturation * 255;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = rgba[p + 3] / 255;
    const r = rgba[p] * a + 255 * (1 - a);
    const g = rgba[p + 1] * a + 255 * (1 - a);
    const b = rgba[p + 2] * a + 255 * (1 - a);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (lum < threshold && chroma <= maxChroma) out[i] = 1;
  }
  return out;
}

/** 축척을 모를 때: 도면 긴 변이 15m 쯤이라고 본다 */
export function guessCmPx(width: number, height: number) {
  return 1500 / Math.max(width, height);
}

export function detectOutlineWalls(lines: Uint8Array, width: number, height: number, cmPx: number): Uint8Array {
  const px = (cm: number) => cm / cmPx;
  const tMin = Math.max(3, Math.round(px(T_MIN_CM)));
  const tMax = Math.max(tMin + 2, Math.round(px(T_MAX_CM)));
  const lineMax = Math.max(2, Math.round(px(LINE_MAX_CM)));
  const longLen = Math.max(8, Math.round(px(LONG_CM)));
  const shortLen = Math.max(3, Math.round(px(SHORT_CM)));
  const n = width * height;

  const hugMax = Math.max(2, Math.round(px(HUG_CM)));
  // 0: 세로 벽 (행을 훑어 찾음), 1: 가로 벽 (열을 훑어 찾음)
  const found = [findSlices(lines, width, height, true, tMin, tMax, lineMax, hugMax), findSlices(lines, width, height, false, tMin, tMax, lineMax, hugMax)];
  // 붐비지 않은 단면에서 시작해 같은 자리로 이어지는 붐빈 단면을 더한 뒤, 벽 방향으로 긴 덩어리만 남긴다
  const build = (sliced: Slice[][][]) => {
    const kept = keepLong(sliced, width, height, longLen, shortLen, lineMax + 2);
    const walls = new Uint8Array(n);
    for (let i = 0; i < n; i++) walls[i] = kept[0][i] | kept[1][i];
    const ext = new Uint8Array(n);
    extendEnds(kept[0], kept[1], lines, ext, width, height, true, tMax + lineMax);
    extendEnds(kept[1], kept[0], lines, ext, width, height, false, tMax + lineMax);
    for (let i = 0; i < n; i++) walls[i] |= ext[i];
    return walls;
  };
  // 1차: 붐비지 않은 단면에서 이어 간다
  const first = build(found.map((f) => continueCrowded(f.clean, f.cands, null)));
  // 2차: 1차로 찾은 벽(모서리·T자 이음 포함)의 단면에서도 이어 간다.
  // 벽 전체에 난간·가구 선이 바짝 붙어 붐비지 않은 단면이 하나도 없는 벽은 모서리에서부터 이어진다.
  const walls = build(
    found.map((f, b) =>
      continueCrowded(f.clean, f.cands, (v) => maskRuns(first, width, height, b === 0, v, tMin, tMax + lineMax)),
    ),
  );
  fillSmallHoles(walls, width, height, Math.max(2, Math.round(tMax * 0.6)));
  removeSmallRings(walls, width, height, Math.round(px(RING_MAX_CM)));
  return walls;
}

/** 마스크의 한 줄(rows 면 행 v, 아니면 열 v)에서 벽 두께만 한 칸 묶음 */
function maskRuns(mask: Uint8Array, width: number, height: number, rows: boolean, v: number, min: number, max: number): Slice[] {
  const U = rows ? width : height;
  const base = rows ? v * width : v;
  const step = rows ? 1 : width;
  const out: Slice[] = [];
  let u = 0;
  while (u < U) {
    if (!mask[base + u * step]) {
      u++;
      continue;
    }
    const s = u;
    while (u < U && mask[base + u * step]) u++;
    if (u - s >= min && u - s <= max) out.push({ s, e: u, k: -1, span: u - s, crowded: false });
  }
  return out;
}

type Slice = { s: number; e: number; k: number; span: number; crowded: boolean };

/**
 * 한 방향으로 훑어 "얇은 선 – 틈 – 얇은 선" 벽 단면을 칠한다. rows=true 면 행을 훑어 세로 벽을 찾는다.
 *
 * 두 선 바로 옆(두 선 간격의 CROWD 배 안)에 세 번째 선이 있는 단면은 "붐빈" 단면이다.
 * 창문(벽 면 두 줄 + 유리 선)이 그렇지만, 벽에 바짝 붙은 수납장 선도 그렇다.
 * 붐빈 단면은 앞뒤 줄에서 같은 자리의 벽 단면이 이어져 올 때만 벽으로 본다 (continueCrowded).
 * 창문은 양 끝이 벽 끝 마감선으로 끊겨 있어 이어져 오는 벽이 없다.
 */
function findSlices(lines: Uint8Array, width: number, height: number, rows: boolean, tMin: number, tMax: number, lineMax: number, hugMax: number) {
  const U = rows ? width : height; // 벽을 가로지르는 방향
  const V = rows ? height : width; // 벽을 따라가는 방향
  const step = rows ? 1 : width;
  const starts = new Int32Array(U);
  const ends = new Int32Array(U);
  const cands: Slice[][] = new Array(V);
  const clean: Slice[][] = new Array(V);
  for (let v = 0; v < V; v++) {
    const base = rows ? v * width : v;
    let r = 0;
    let u = 0;
    while (u < U) {
      if (!lines[base + u * step]) {
        u++;
        continue;
      }
      const s = u;
      while (u < U && lines[base + u * step]) u++;
      starts[r] = s;
      ends[r] = u;
      r++;
    }
    const list: Slice[] = [];
    // 선 k 와 k+1 사이 틈. 길게 이어진 선(옆 벽 면)은 가까운 쪽 끝 lineMax 만 선으로 본다
    const near0 = (k: number) => Math.max(starts[k], ends[k] - lineMax);
    const near1 = (k: number) => Math.min(ends[k], starts[k] + lineMax);
    const gapOf = (k: number) => starts[k + 1] - ends[k];
    for (let k = 0; k < r - 1; k++) {
      const span = ends[k + 1] - starts[k];
      const lineA = ends[k] - starts[k];
      const lineB = ends[k + 1] - starts[k + 1];
      if (lineA > lineMax || lineB > lineMax || span < tMin || span > tMax) continue;
      const gap = gapOf(k);
      // 벽 속은 선보다 넉넉히 넓다
      if (gap < Math.max(2, Math.max(lineA, lineB) * MIN_GAP_RATIO)) continue;
      // 양옆 세 번째 선까지의 틈 (없으면 Infinity)
      const gl = k > 0 ? gapOf(k - 1) : Infinity;
      const gr = k + 2 < r ? gapOf(k + 1) : Infinity;
      // 이 짝 자체가 벽 면과 바짝 붙은 선(가구 테두리, 난간) 사이의 좁은 틈이면 벽이 아니다
      const rightWall = k + 2 < r && near1(k + 2) - starts[k + 1] <= tMax;
      const leftWall = k > 0 && ends[k] - near0(k - 1) <= tMax;
      if (gap <= hugMax && ((rightWall && gap < gr * HUG) || (leftWall && gap < gl * HUG))) continue;
      // 벽 면에 바짝 붙은 선은 세지 않는다. 그 밖에 가까운 세 번째 선이 있으면 붐빈다 (창문, 글자)
      const hugLeft = gl <= hugMax && gl < gap * HUG;
      const hugRight = gr <= hugMax && gr < gap * HUG;
      const crowdLeft = k > 0 && !hugLeft && (ends[k + 1] - near0(k - 1) <= span * CROWD || gl <= gap * GAP_CROWD);
      const crowdRight = k + 2 < r && !hugRight && (near1(k + 2) - starts[k] <= span * CROWD || gr <= gap * GAP_CROWD);
      list.push({ s: starts[k], e: ends[k + 1], k, span, crowded: crowdLeft || crowdRight });
    }
    cands[v] = list;
    clean[v] = pickThinner(list.filter((c) => !c.crowded));
  }

  return { cands, clean };
}

/**
 * 붐빈 단면 이어 붙이기: 붐비지 않은 단면(seed)에서 앞뒤로 나아가며, 바로 앞 줄 벽 단면과 같은 자리의 붐빈 단면을 더한다.
 * known 을 주면 그 줄에 이미 아는 벽 단면(1차로 찾은 벽 칸)도 바로 앞 줄 단면으로 쓴다.
 */
function continueCrowded(seed: Slice[][], cands: Slice[][], known: ((v: number) => Slice[]) | null) {
  const V = seed.length;
  const tol = 2;
  const out: Slice[][] = seed.map((l) => l.slice());
  for (const dir of [1, -1]) {
    let prev: Slice[] = [];
    for (let i = 0; i < V; i++) {
      const v = dir === 1 ? i : V - 1 - i;
      const chosen = seed[v].slice();
      const used = new Set<number>();
      for (const c of chosen) used.add(c.k).add(c.k + 1);
      for (const c of cands[v]) {
        if (!c.crowded || used.has(c.k) || used.has(c.k + 1)) continue;
        if (prev.some((p) => Math.abs(p.s - c.s) <= tol && Math.abs(p.e - c.e) <= tol)) {
          chosen.push(c);
          used.add(c.k).add(c.k + 1);
          if (!out[v].some((o) => o.k === c.k)) out[v].push(c);
        }
      }
      prev = known ? chosen.concat(known(v)) : chosen;
    }
  }
  // 앞뒤 두 방향에서 서로 다른 단면이 이어져 와 한 선을 나눠 쓰면 더 얇은 쪽을 남긴다
  return out.map((l) => pickThinner(l.sort((a, b) => a.k - b.k)));
}

/** 한 선을 나눠 쓰는 두 단면(벽 면 + 바깥 치수선 등)이 있으면 더 얇은 쪽을 고른다 */
function pickThinner(list: Slice[]) {
  const out: Slice[] = [];
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const next = list[i + 1];
    if (next && next.k === c.k + 1 && next.span < c.span) continue;
    out.push(c);
    if (next && next.k === c.k + 1) i++;
  }
  return out;
}

/**
 * 벽 단면을 벽 방향으로 이어 덩어리로 묶고, 벽 방향으로 긴 덩어리만 남긴다.
 * 이웃한 줄의 두 단면은 많이 겹치고 두께가 비슷할 때만 같은 벽으로 잇는다.
 * (벽 면과 바깥 치수선으로 잘못 짝지은 단면이 진짜 벽에 붙어 살아남지 않도록)
 * 짧은 덩어리는 벽 방향으로 두께보다 길고, 긴 덩어리(두 방향 모두)에서 near 픽셀 안에 있을 때만 남긴다.
 */
function keepLong(bands: Slice[][][], width: number, height: number, longLen: number, shortLen: number, near: number) {
  const n = width * height;
  const kept = bands.map(() => new Uint8Array(n));
  const longAll = new Uint8Array(n);
  const shortComps: { b: number; v: number[]; slices: Slice[] }[] = [];
  const paint = (mask: Uint8Array, b: number, v: number, c: Slice) => {
    for (let u = c.s; u < c.e; u++) mask[b === 0 ? v * width + u : u * width + v] = 1;
  };
  bands.forEach((band, b) => {
    // 단면마다 번호를 매기고 같은 벽끼리 합친다
    const offset = new Int32Array(band.length + 1);
    for (let v = 0; v < band.length; v++) offset[v + 1] = offset[v] + band[v].length;
    const total = offset[band.length];
    const parent = new Int32Array(total);
    for (let i = 0; i < total; i++) parent[i] = i;
    const find = (i: number): number => {
      while (parent[i] !== i) (parent[i] = parent[parent[i]]), (i = parent[i]);
      return i;
    };
    for (let v = 0; v + 1 < band.length; v++) {
      band[v].forEach((a, ia) => {
        band[v + 1].forEach((c, ic) => {
          const overlap = Math.min(a.e, c.e) - Math.max(a.s, c.s);
          if (overlap < Math.min(a.span, c.span) * 0.6) return;
          if (Math.abs(a.span - c.span) > Math.max(3, Math.max(a.span, c.span) * 0.3)) return;
          const ra = find(offset[v] + ia);
          const rc = find(offset[v + 1] + ic);
          if (ra !== rc) parent[ra] = rc;
        });
      });
    }
    const comps = new Map<number, { lo: number; hi: number; alo: number; ahi: number; v: number[]; slices: Slice[] }>();
    for (let v = 0; v < band.length; v++) {
      band[v].forEach((c, i) => {
        const root = find(offset[v] + i);
        let comp = comps.get(root);
        if (!comp) comps.set(root, (comp = { lo: v, hi: v, alo: c.s, ahi: c.e, v: [], slices: [] }));
        comp.hi = v;
        comp.alo = Math.min(comp.alo, c.s);
        comp.ahi = Math.max(comp.ahi, c.e);
        comp.v.push(v);
        comp.slices.push(c);
      });
    }
    for (const comp of comps.values()) {
      const len = comp.hi - comp.lo + 1;
      if (len >= longLen) {
        comp.slices.forEach((c, i) => {
          paint(kept[b], b, comp.v[i], c);
          paint(longAll, b, comp.v[i], c);
        });
      } else if (len >= shortLen && len >= (comp.ahi - comp.alo) * 1.2) {
        shortComps.push({ b, v: comp.v, slices: comp.slices });
      }
    }
  });
  if (shortComps.length) {
    const sat = integralOf(longAll, width, height);
    for (const comp of shortComps) {
      const touches = comp.slices.some((c, i) => {
        const v = comp.v[i];
        const [x0, y0, x1, y1] = comp.b === 0 ? [c.s, v, c.e, v + 1] : [v, c.s, v + 1, c.e];
        return sat(x0 - near, y0 - near, x1 + near, y1 + near) > 0;
      });
      if (touches) comp.slices.forEach((c, i) => paint(kept[comp.b], comp.b, comp.v[i], c));
    }
  }
  return kept;
}

/**
 * 벽 끝에서 벽 방향으로 나아가며, limit 픽셀 안에 같은 방향 벽이 다시 나오거나
 * 선을 지나 다시 빈 곳이 나오면(벽 끝 마감선·바깥 면) 그 사이를 벽으로 잇는다.
 * 문틀처럼 끝이 열린 곳은 빈 곳만 이어지므로 늘어나지 않는다.
 */
function extendEnds(
  band: Uint8Array,
  other: Uint8Array,
  lines: Uint8Array,
  out: Uint8Array,
  width: number,
  height: number,
  vertical: boolean,
  limit: number,
) {
  const step = vertical ? width : 1;
  const V = vertical ? height : width;
  for (let i = 0; i < band.length; i++) {
    if (!band[i]) continue;
    const x = i % width;
    const y = (i - x) / width;
    const v = vertical ? y : x;
    for (const dir of [-1, 1]) {
      const next = v + dir;
      if (next < 0 || next >= V || band[i + dir * step]) continue;
      let seenDark = false;
      let stop = 0;
      for (let k = 1; k <= limit; k++) {
        const vv = v + dir * k;
        if (vv < 0 || vv >= V) break;
        const p = i + dir * k * step;
        // 같은 방향 벽이 다시 이어지면 끊긴 곳을 잇는다
        if (band[p]) {
          stop = k;
          break;
        }
        // 다른 방향 벽은 바로 붙어 있을 때만 (떨어진 가구 테두리를 벽에 잇지 않도록)
        if (other[p]) {
          stop = k <= 3 ? k : 0;
          break;
        }
        if (lines[p]) seenDark = true;
        else if (seenDark) {
          stop = k;
          break;
        }
      }
      for (let k = 1; k < stop; k++) out[i + dir * k * step] = 1;
    }
  }
}

/** 벽으로 둘러싸인 작은 빈칸(가로·세로 maxSide 픽셀 이하, 테두리에 닿지 않음)을 메운다 */
function fillSmallHoles(walls: Uint8Array, width: number, height: number, maxSide: number) {
  const n = width * height;
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const members = new Int32Array(n);
  for (let start = 0; start < n; start++) {
    if (walls[start] || seen[start]) continue;
    let top = 0;
    let count = 0;
    stack[top++] = start;
    seen[start] = 1;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    let border = false;
    while (top > 0) {
      const i = stack[--top];
      members[count++] = i;
      const x = i % width;
      const y = (i - x) / width;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) border = true;
      if (x > 0 && !walls[i - 1] && !seen[i - 1]) (seen[i - 1] = 1), (stack[top++] = i - 1);
      if (x < width - 1 && !walls[i + 1] && !seen[i + 1]) (seen[i + 1] = 1), (stack[top++] = i + 1);
      if (y > 0 && !walls[i - width] && !seen[i - width]) (seen[i - width] = 1), (stack[top++] = i - width);
      if (y < height - 1 && !walls[i + width] && !seen[i + width]) (seen[i + width] = 1), (stack[top++] = i + width);
    }
    if (!border && x1 - x0 < maxSide && y1 - y0 < maxSide) for (let m = 0; m < count; m++) walls[members[m]] = 1;
  }
}

/**
 * 가로·세로 maxSide 픽셀 이하이면서 안쪽에 빈 곳을 감싸는(닫힌 고리) 덩어리를 지운다.
 * 벽은 서로 이어져 큰 덩어리가 되지만, 욕조·수납장의 두 줄 테두리는 따로 떨어진 작은 고리가 된다.
 */
function removeSmallRings(walls: Uint8Array, width: number, height: number, maxSide: number) {
  const n = width * height;
  const label = new Int32Array(n);
  const stack = new Int32Array(n);
  const members = new Int32Array(n);
  let next = 0;
  for (let start = 0; start < n; start++) {
    if (!walls[start] || label[start]) continue;
    const id = ++next;
    let top = 0;
    let count = 0;
    stack[top++] = start;
    label[start] = id;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    while (top > 0) {
      const i = stack[--top];
      members[count++] = i;
      const x = i % width;
      const y = (i - x) / width;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && walls[i - 1] && !label[i - 1]) (label[i - 1] = id), (stack[top++] = i - 1);
      if (x < width - 1 && walls[i + 1] && !label[i + 1]) (label[i + 1] = id), (stack[top++] = i + 1);
      if (y > 0 && walls[i - width] && !label[i - width]) (label[i - width] = id), (stack[top++] = i - width);
      if (y < height - 1 && walls[i + width] && !label[i + width]) (label[i + width] = id), (stack[top++] = i + width);
    }
    if (x1 - x0 >= maxSide || y1 - y0 >= maxSide) continue;
    // 상자 둘레(1칸 바깥)에서 이 덩어리가 아닌 칸을 따라 퍼진다. 닿지 못한 빈칸이 있으면 고리다
    const bx = x0 - 1;
    const by = y0 - 1;
    const bw = x1 - x0 + 3;
    const bh = y1 - y0 + 3;
    const inside = (lx: number, ly: number) => {
      const x = bx + lx;
      const y = by + ly;
      return x < 0 || y < 0 || x >= width || y >= height || label[y * width + x] !== id;
    };
    const reached = new Uint8Array(bw * bh);
    const local = new Int32Array(bw * bh);
    let lt = 0;
    for (let lx = 0; lx < bw; lx++)
      for (const ly of [0, bh - 1]) if (!reached[ly * bw + lx]) (reached[ly * bw + lx] = 1), (local[lt++] = ly * bw + lx);
    for (let ly = 0; ly < bh; ly++)
      for (const lx of [0, bw - 1]) if (!reached[ly * bw + lx]) (reached[ly * bw + lx] = 1), (local[lt++] = ly * bw + lx);
    while (lt > 0) {
      const c = local[--lt];
      const lx = c % bw;
      const ly = (c - lx) / bw;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = lx + dx;
        const ny = ly + dy;
        if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
        const ci = ny * bw + nx;
        if (reached[ci] || !inside(nx, ny)) continue;
        reached[ci] = 1;
        local[lt++] = ci;
      }
    }
    let hole = false;
    for (let ly = 1; ly < bh - 1 && !hole; ly++) for (let lx = 1; lx < bw - 1 && !hole; lx++) if (inside(lx, ly) && !reached[ly * bw + lx]) hole = true;
    if (hole) for (let m = 0; m < count; m++) walls[members[m]] = 0;
  }
}

function integralOf(data: Uint8Array, width: number, height: number) {
  const w1 = width + 1;
  const sat = new Uint32Array(w1 * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += data[y * width + x];
      sat[(y + 1) * w1 + x + 1] = sat[y * w1 + x + 1] + row;
    }
  }
  return (x0: number, y0: number, x1: number, y1: number) => {
    x0 = Math.max(0, Math.min(width, x0));
    x1 = Math.max(0, Math.min(width, x1));
    y0 = Math.max(0, Math.min(height, y0));
    y1 = Math.max(0, Math.min(height, y1));
    if (x1 <= x0 || y1 <= y0) return 0;
    return sat[y1 * w1 + x1] - sat[y0 * w1 + x1] - sat[y1 * w1 + x0] + sat[y0 * w1 + x0];
  };
}
