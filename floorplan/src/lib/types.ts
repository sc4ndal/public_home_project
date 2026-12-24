/** 화면 좌표가 아닌 도면 이미지의 픽셀 좌표 */
export type Point = { x: number; y: number };

/** 도면 이미지 픽셀 네모 (x, y 는 왼쪽 위) */
export type Rect = { x: number; y: number; w: number; h: number };

export type Calibration = {
  a: Point;
  b: Point;
  /** 두 점 사이의 실제 길이 (mm) */
  lengthMm: number;
};

export type DetectParams = {
  /** 이 밝기(0~255)보다 어두운 칸을 벽 후보로 본다 */
  threshold: number;
  /** 이보다 채도가 높은(색이 있는) 칸은 벽이 아니다. 0~1 */
  maxSaturation: number;
  /** 이보다 얇은 선(글자, 치수선, 문 궤적)은 지운다. cm */
  minThicknessCm: number;
  /** 벽을 그린 방식. 없으면 auto: 칠한 벽과 두 줄 벽을 모두 찾아 더 많이 찾은 쪽을 쓴다 */
  style?: WallStyle;
};

/** filled: 벽을 칠한 도면, outline: 벽을 얇은 선 두 줄로 그린 도면 */
/** filled: 칠한 벽, outline: 두 줄 벽 (outline.ts), lines: 실제보다 얇은 한 줄·붙은 두 줄 선 벽 (linewalls.ts) */
export type WallStyle = "auto" | "filled" | "outline" | "lines";

export type Furniture = {
  id: string;
  type: string;
  name: string;
  /** 가구 중심. 도면 이미지 픽셀 좌표 */
  x: number;
  y: number;
  /** 도 단위, 시계 방향 */
  rotation: number;
  /** cm */
  w: number;
  d: number;
  h: number;
  color: string;
  /** 바닥에서 가구 아랫면까지 높이 cm (벽에 거는 거울·상부장 등). 없으면 0 */
  elevation?: number;
  /** "wall": 벽에 붙여 쓰는 물건 (끌어다 놓으면 가까운 벽에 붙는다) */
  mount?: "wall";
  /** 도면의 욕조·설비 표시를 보고 자동으로 놓았다. 옮기거나 고치면 없어지고, 남아 있으면 벽을 다시 찾을 때 새로 놓는다 */
  auto?: true;
};

/**
 * 여닫이문. 경첩(hinge)에서 반대쪽 문틀(end)까지가 문 폭이다.
 * side 는 문이 열리는 쪽: 경첩→끝 방향 u 에 대해 도면 좌표의 (-u.y, u.x) 쪽이 +1.
 */
export type Door = {
  id: string;
  hinge: Point;
  end: Point;
  side: 1 | -1;
  /** 벽 두께 (도면 픽셀) */
  thickness: number;
};

/**
 * 집 안·집 밖을 손으로 정한 자리. 이 점이 든 칸(벽·창문·닫힌 문으로 나뉜 곳)을 outside 면 집 밖(시멘트 바닥, 천장 없음),
 * 아니면 집 안으로 본다. 자동으로 가린 집 밖보다 앞선다.
 */
export type AreaMark = { x: number; y: number; outside: boolean };

/** 벽 마스크. 도면 이미지와 같은 크기이며 0 빈칸, 1 벽, 2 창문이다. */
export type WallMask = {
  width: number;
  height: number;
  data: Uint8Array;
};

export type Project = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** 작업용으로 줄인 도면 이미지 */
  image: Blob;
  width: number;
  height: number;
  calibration: Calibration | null;
  detect: DetectParams;
  mask: WallMask;
  /** 벽 높이 cm */
  wallHeight: number;
  /** 창문 아래 벽(창턱) 높이 cm */
  windowSill: number;
  furniture: Furniture[];
  doors: Door[];
  /** 도면에서 찾은 다다미 한 장 한 장. 3D 바닥에 다다미를 깐다 */
  tatami: Rect[];
  /** 손으로 정한 집 안·집 밖 */
  areaMarks: AreaMark[];
  thumbnail: string;
};

export const DEFAULT_DETECT: DetectParams = {
  threshold: 120,
  maxSaturation: 0.22,
  minThicknessCm: 7,
};

export const DEFAULT_WALL_HEIGHT = 230;
export const DEFAULT_WINDOW_SILL = 90;
/** 창문 윗변 높이 cm (벽이 이보다 낮으면 벽 높이까지) */
export const WINDOW_TOP = 210;
/** 문 윗변 높이 cm (벽이 이보다 낮으면 벽 높이까지) */
export const DOOR_TOP = 210;
