/** 화면 좌표가 아닌 도면 이미지의 픽셀 좌표 */
export type Point = { x: number; y: number };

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
};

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
};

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
