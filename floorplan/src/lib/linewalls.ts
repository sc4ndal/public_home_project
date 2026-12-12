/**
 * 가는 선 벽 찾기.
 *
 * 해상도가 낮은 분양 광고 도면은 벽을 실제 두께보다 훨씬 얇은 선(한 줄이나 바짝 붙은 두 줄)으로 그린다.
 * 이런 선은 가구 테두리·치수선과 굵기가 같아서 굵기로는 가를 수 없으므로 모양으로 가른다.
 *
 * 1) 색이 없는 어두운·회색 칸 중 가로나 세로로 60cm 넘게 곧게 이어진 줄만 남긴다.
 *    점선, 글자, 문 열림 궤적, 작은 가구는 짧아서 빠진다.
 * 2) 하늘색으로 칠한 가구(신발장, 세탁기, 싱크대 등)에 바로 붙은 줄은 가구 테두리라서 뺀다.
 *    가구 옆을 지나는 벽은 가구보다 길게 이어지므로 줄 대부분이 가구에 붙었을 때만 뺀다.
 * 3) 이어진 덩어리 중 가로·세로 모두 1m 넘게 퍼진 것(벽들이 서로 이어진 그물)만 남긴다.
 *    치수선은 길기만 하고 폭이 좁아서 빠진다.
 * 4) 남은 선에 벽 두께를 준다 (양쪽으로 3cm). 바짝 붙은 두 줄로 그린 바깥벽은 한 벽으로 합쳐진다.
 */

const LONG_CM = 60;
/** 줄 안의 이만큼 작은 끊김은 이어 본다 (JPEG 얼룩). 점선의 빈칸보다 작다 */
const GAP_CM = 1.5;
/** 벽 그물로 볼 덩어리의 가로·세로 최소 폭 */
const NETWORK_CM = 100;
/** 선 한쪽에 줄 벽 두께 */
const GROW_CM = 3;
/** 선 바로 바깥 이만큼 안에 하늘색이 있으면 가구 테두리 */
const FIXTURE_NEAR_CM = 1.5;
/** 줄의 이 비율 넘게가 가구 테두리면 가구 선 */
const FIXTURE_SHARE = 0.6;
/** 벽 선 위에 색 있는 기호(콘센트·조명 등)가 겹쳐 끊긴 틈은 이만큼까지 이어 본다 */
const SYMBOL_GAP_CM = 25;

/** 하늘색으로 칠한 가구 칸 */
function isFixtureBlue(r: number, g: number, b: number) {
  return b - r >= 30 && b >= 190 && g >= 150;
}

/** 종이가 아닌 색 있는 칸 (선 위에 겹친 기호). 회색 바닥은 색이 없어 빠진다 */
function isTint(r: number, g: number, b: number) {
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum < 220 && Math.max(r, g, b) - Math.min(r, g, b) >= 40;
}

/**
 * lines: 선 후보 마스크 (outline.ts 의 lineMask).
 * network: 벽 그물로 남은 선 칸 (두께를 주기 전). walls: 두께를 준 벽.
 * marks: lines 에서 가구 테두리 줄을 뺀 것 (창문·문 찾기에 쓴다).
 */
export function detectLineWalls(rgba: Uint8ClampedArray, lines: Uint8Array, width: number, height: number, cmPx: number) {
  const n = width * height;
  const px = (cm: number) => cm / cmPx;
  const longLen = Math.max(8, Math.round(px(LONG_CM)));
  const gapMax = Math.max(1, Math.round(px(GAP_CM)));
  const near = Math.max(1, Math.round(px(FIXTURE_NEAR_CM)));

  const symbolGap = Math.round(px(SYMBOL_GAP_CM));

  const blue = new Uint8Array(n);
  const tint = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (isFixtureBlue(rgba[p], rgba[p + 1], rgba[p + 2])) blue[i] = 1;
    if (!lines[i] && isTint(rgba[p], rgba[p + 1], rgba[p + 2])) tint[i] = 1;
  }

  const straight = new Uint8Array(n);
  const furniture = new Uint8Array(n);
  for (const horizontal of [true, false]) {
    const fixture = fixtureEdges(lines, blue, width, height, horizontal, near);
    longRuns(lines, fixture, tint, straight, furniture, width, height, horizontal, longLen, gapMax, symbolGap);
  }
  const network = keepNetwork(straight, width, height, Math.round(px(NETWORK_CM)));
  const walls = dilate(network, width, height, Math.max(1, Math.round(px(GROW_CM))));
  // 가구 테두리로 버린 줄은 창문 유리 선·문 궤적으로도 보지 않는다
  const marks = new Uint8Array(lines);
  for (let i = 0; i < n; i++) if (furniture[i] && !network[i]) marks[i] = 0;
  return { network, walls, marks };
}

/**
 * 가구 테두리 칸: 선(horizontal 이면 가로선이라 위아래로 본다)의 바깥 near 칸 안에 하늘색이 있는 선 칸.
 * 선 굵기만큼은 건너뛰고 본다.
 */
function fixtureEdges(lines: Uint8Array, blue: Uint8Array, width: number, height: number, horizontal: boolean, near: number) {
  const out = new Uint8Array(lines.length);
  const step = horizontal ? width : 1;
  const lim = horizontal ? height : width;
  const maxLine = 8;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i]) continue;
    const x = i % width;
    const pos = horizontal ? (i - x) / width : x;
    for (const dir of [-1, 1]) {
      let k = 1;
      while (k < maxLine && pos + dir * k >= 0 && pos + dir * k < lim && lines[i + dir * k * step]) k++;
      for (let e = 0; e < near && !out[i]; e++) {
        const q = pos + dir * (k + e);
        if (q >= 0 && q < lim && blue[i + dir * (k + e) * step]) out[i] = 1;
      }
    }
  }
  return out;
}

/**
 * 한 방향으로 minLen 넘게 곧게 이어진 선 칸을 out 에 칠한다. gapMax 칸 이하 끊김은 이어 본다.
 * symbolGap 칸 이하 끊김도 그 틈이 모두 색 있는 칸(tint, 선 위에 겹친 기호)이면 이어 본다.
 * 줄 칸의 FIXTURE_SHARE 넘게가 가구 테두리(fixture)면 가구 선으로 보고 furniture 에 칠한다.
 * 가구에 붙은 벽은 가구 옆을 지나 더 길게 이어지므로 남는다.
 */
function longRuns(
  lines: Uint8Array,
  fixture: Uint8Array,
  tint: Uint8Array,
  out: Uint8Array,
  furniture: Uint8Array,
  width: number,
  height: number,
  horizontal: boolean,
  minLen: number,
  gapMax: number,
  symbolGap: number,
) {
  const lanes = horizontal ? height : width;
  const len = horizontal ? width : height;
  for (let l = 0; l < lanes; l++) {
    const at = (j: number) => (horizontal ? l * width + j : j * width + l);
    let start = -1;
    let last = -1;
    const flush = () => {
      if (start < 0 || last - start + 1 < minLen) return;
      let on = 0;
      let fx = 0;
      for (let k = start; k <= last; k++) {
        if (!lines[at(k)]) continue;
        on++;
        fx += fixture[at(k)];
      }
      if (fx > on * FIXTURE_SHARE) {
        for (let k = start; k <= last; k++) if (lines[at(k)]) furniture[at(k)] = 1;
        return;
      }
      // 기호가 덮은 틈도 벽 선으로 칠한다
      for (let k = start; k <= last; k++) if (lines[at(k)] || tint[at(k)]) out[at(k)] = 1;
    };
    const tinted = (a: number, b: number) => {
      for (let k = a; k < b; k++) if (!tint[at(k)]) return false;
      return true;
    };
    for (let j = 0; j < len; j++) {
      if (!lines[at(j)]) continue;
      const gap = j - last - 1;
      if (start < 0 || (gap > gapMax && (gap > symbolGap || !tinted(last + 1, j)))) {
        flush();
        start = j;
      }
      last = j;
    }
    flush();
  }
}

/** 이어진 덩어리(2칸 끊김까지 이음) 중 가로·세로 모두 minSpan 넘게 퍼진 것만 남긴다 */
function keepNetwork(src: Uint8Array, width: number, height: number, minSpan: number) {
  const n = src.length;
  const out = new Uint8Array(n);
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const members = new Int32Array(n);
  const reach = 2;
  for (let start = 0; start < n; start++) {
    if (!src[start] || seen[start]) continue;
    let top = 0;
    let count = 0;
    stack[top++] = start;
    seen[start] = 1;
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
      for (let dy = -reach; dy <= reach; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -reach; dx <= reach; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          const j = yy * width + xx;
          if (src[j] && !seen[j]) {
            seen[j] = 1;
            stack[top++] = j;
          }
        }
      }
    }
    if (x1 - x0 >= minSpan && y1 - y0 >= minSpan) for (let m = 0; m < count; m++) out[members[m]] = 1;
  }
  return out;
}

/** 각 칸에서 r 칸 안(정사각형)으로 넓힌다. 가로·세로로 나눠 계산한다 */
export function dilate(src: Uint8Array, width: number, height: number, r: number) {
  const pass = (a: Uint8Array, horizontal: boolean) => {
    const out = new Uint8Array(a.length);
    const lanes = horizontal ? height : width;
    const len = horizontal ? width : height;
    for (let l = 0; l < lanes; l++) {
      const at = (j: number) => (horizontal ? l * width + j : j * width + l);
      let last = -Infinity;
      for (let j = 0; j < len; j++) {
        if (a[at(j)]) last = j;
        if (j - last <= r) out[at(j)] = 1;
      }
      last = Infinity;
      for (let j = len - 1; j >= 0; j--) {
        if (a[at(j)]) last = j;
        if (last - j <= r) out[at(j)] = 1;
      }
    }
    return out;
  };
  return pass(pass(src, true), false);
}

/** network 칸 중 mask 에서 r 칸 안에 있는 비율. network 가 거의 없으면 1 */
export function networkCoverage(network: Uint8Array, mask: Uint8Array, width: number, height: number, r: number) {
  const near = dilate(mask, width, height, r);
  let total = 0;
  let hit = 0;
  for (let i = 0; i < network.length; i++) {
    if (!network[i]) continue;
    total++;
    hit += near[i];
  }
  return total < 50 ? 1 : hit / total;
}
