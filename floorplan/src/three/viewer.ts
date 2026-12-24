import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { distToSegment, doorFrame } from "../lib/doors";
import type { AreaMark, Door, Furniture, WallMask } from "../lib/types";
import { findInnerDoor, pickWalkStart } from "../lib/walk";
import { integral, mergeRects, WALL, WINDOW, type Rect } from "../lib/walls";
import { DOOR_TOP, WINDOW_TOP } from "../lib/types";
import { findAreas, findRails, paintWalkFloor } from "./floor";
import { buildFurniture, disposeGroup, disposeMaterials } from "./models";

export type ViewerInput = {
  image: CanvasImageSource & { width: number; height: number };
  width: number;
  height: number;
  cmPx: number;
  mask: WallMask;
  wallHeight: number;
  /** 창문 아래 벽 높이 cm */
  windowSill: number;
  furniture: Furniture[];
  doors: Door[];
  /** 다다미 한 장 한 장 (도면 픽셀). 바닥 그림 위에 다다미를 그린다 */
  tatami?: Rect[];
  /** 손으로 정한 집 안·집 밖 */
  areaMarks?: AreaMark[];
};

export type ViewMode = "orbit" | "walk";

type ScreenPoint = { x: number; y: number };

/** 선택한 가구의 화면 위치 (캔버스 기준 px) */
export type SelectionScreen = {
  /** 가구 가운데 (높이 절반) */
  center: ScreenPoint;
  /** 가구 바로 위: 이름표 자리 */
  top: ScreenPoint;
  /** 회전 손잡이 */
  knob: ScreenPoint;
};

/** 3D 화면에서 가구를 고치는 콜백. 좌표는 도면 이미지 픽셀, 각도는 도(시계 방향) */
export type ViewerHandlers = {
  /** 가구를 누르면 그 가구, 빈 곳을 누르면 null */
  onSelect?: (id: string | null) => void;
  onMove?: (id: string, x: number, y: number, done: boolean) => void;
  onRotate?: (id: string, deg: number, done: boolean) => void;
  /** 매 프레임 선택한 가구의 화면 위치. 선택이 없거나 화면 밖이면 null */
  onSelectionScreen?: (s: SelectionScreen | null) => void;
  /** 문이 열리고 닫히거나, 걸어보기에서 가까운 문이 바뀌면 */
  onDoors?: (s: DoorsState) => void;
  /** 걸어보기에서 자리나 방향이 바뀌면 (도면 픽셀). 걸어보기를 그만두면 null */
  onWalkPose?: (p: WalkPose | null) => void;
};

/** 걸어보기 자리: 도면 픽셀 좌표와 보는 방향 (도면 기준 단위 벡터) */
export type WalkPose = { x: number; y: number; dirX: number; dirY: number };

/** 문 상태: 전체 수, 열린 수, 걸어보기에서 바로 앞의 문 */
export type DoorsState = { total: number; open: number; near: { id: string; open: boolean } | null };

/** 3D 문 하나 */
type DoorView = {
  id: string;
  /** 경첩 축. rotation.y = baseYaw + openYaw × 열린 정도 */
  pivot: THREE.Group;
  /** 문틀과 문짝: 보이는 벽 높이가 문보다 낮으면 같이 줄인다 */
  frame: THREE.Group;
  lintel: THREE.Mesh;
  baseYaw: number;
  openYaw: number;
  leafLen: number;
  /** 문 가운데 (월드) */
  cx: number;
  cz: number;
  open: boolean;
  /** 0 닫힘 ~ 1 열림 */
  t: number;
};

type Gesture = {
  pointerId: number;
  kind: "move" | "rotate";
  id: string;
  startX: number;
  startY: number;
  /** 손가락이 조금이라도 움직여야 시작한다 (그냥 누르기는 선택만) */
  active: boolean;
  /** 이 높이의 수평면 위에서 포인터를 따라간다 */
  plane: THREE.Plane;
  /** 옮기기: 가구 중심 - 잡은 점 */
  offset: { x: number; z: number };
  /** 돌리기: 시작 각도와 중심에서 포인터까지의 시작 방향 */
  startDeg: number;
  startAngle: number;
  x: number;
  y: number;
  deg: number;
};

const EYE = 1.6;
const BODY_RADIUS = 0.2;
const WALK_SPEED = 1.6; // m/s
const WALL_COLOR = "#f2f0eb";
const CEILING_COLOR = "#fbfaf7";
const BASEBOARD_COLOR = "#8a7663";
const BASEBOARD_H = 0.06; // 걸레받이 높이 (m)
const BASEBOARD_T = 0.008; // 벽에서 튀어나온 두께
/** 걸어볼 때 가로 시야각 (도). 사람 눈으로 방을 둘러볼 때와 비슷하게 넓힌다 */
const WALK_HFOV = 100;
const WALK_VFOV_MIN = 60;
const WALK_VFOV_MAX = 100;
/** 걸어볼 때 머리 위 조명 세기 (cd) */
const WALK_LAMP = 2.6;
/** 거리에 따라 어두워지는 정도. 물리값(2)이면 좁은 복도 벽이 하얗게 타서 조금 완만하게 한다 */
const WALK_LAMP_DECAY = 1.3;
/** 걸어볼 때 아래(바닥·벽에서 되비친 빛) 색. 천장이 회색으로 가라앉지 않게 밝게 둔다 */
const WALK_GROUND = "#eee8de";
const ORBIT_GROUND = "#d6cfc2";
const ORBIT_BACKGROUND = "#e8e6e1";
/** 걸어볼 때 천장 없는 집 밖(발코니)과 창 너머로 보이는 하늘 */
const WALK_SKY = "#d3e4f0";
const WALL_TOP = "#3b3b3e";
const SILL_TOP = "#e4e0d8";
/** 발코니 난간(집 밖에만 닿은 벽) 높이 (m) */
const PARAPET_H = 1.1;
const GLASS_COLOR = "#bfe0ee";
const FRAME_COLOR = "#fbfaf7";
const GLASS_HALF = 0.008; // 유리 두께의 반 (m)
const FRAME_HALF = 0.035; // 창틀 두께의 반
const FRAME_W = 0.05; // 창틀 폭
const ACCENT = "#1f4fd1";
const DANGER = "#c42b2b";
const DRAG_SLOP = 4; // 화면 px: 이만큼 움직여야 끌기로 본다
const KNOB_RADIUS = 0.09; // m
const KNOB_MIN_PX = 10; // 손잡이는 멀리서 봐도 이 반지름(px)보다 작아지지 않는다
const KNOB_HIT_PX = 24; // 손잡이를 누른 것으로 보는 반경 (손가락 고려)
const RING_HIT_PX = 14; // 고리 위를 누른 것으로 보는 폭의 반
const DOOR_COLOR = "#f1ece3";
const DOOR_FRAME = "#fbfaf7";
const DOOR_LEAF_T = 0.04; // 문짝 두께 (m)
const DOOR_JAMB = 0.03; // 문틀 폭
const DOOR_SECONDS = 0.45; // 여닫는 데 걸리는 시간
const DOOR_REACH = 2.2; // 걸어보기: 이만큼 가까운 문을 F 로 연다 (m)

/**
 * 평면도 3D 보기.
 * 바닥에 도면 이미지를 깔고, 벽 마스크를 직사각형으로 묶어 세운 뒤 가구 모형을 올린다.
 * 좌표: 1 = 1m, 도면 중심이 원점, 도면 아래쪽이 +Z.
 */
export class Viewer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private walls = new THREE.Group();
  /** 걸어볼 때만 보이는 걸레받이: 바닥과 벽의 경계가 보여야 방 크기가 눈에 들어온다 */
  private baseboard = new THREE.Group();
  private hemi = new THREE.HemisphereLight("#ffffff", ORBIT_GROUND, 1.5);
  private sun = new THREE.DirectionalLight("#fffaf0", 2.2);
  /** 걸어볼 때 머리 위에서 따라오는 방 조명. 가까운 벽은 밝고 먼 곳은 어두워 깊이가 보인다 */
  private lamp = new THREE.PointLight("#fff3e0", 0, 0, WALK_LAMP_DECAY);
  // 창문 조각: 아래 벽, 위 벽, 유리(+세로 창틀), 아래·위 가로 창틀
  private sill = new THREE.Group();
  private lintel = new THREE.Group();
  private glass = new THREE.Group();
  private railLow = new THREE.Group();
  private railHigh = new THREE.Group();
  /** 발코니 난간: 집 밖에만 닿은 벽을 난간 높이로 세운다 */
  private parapet = new THREE.Group();
  /** 천장을 덮지 않을 칸 (집 밖과 난간 위). 집 밖을 가리지 못했으면 null */
  private sky: Uint8Array | null = null;
  /** 난간 칸 */
  private rails: Uint8Array | null = null;
  private ownMaterials = new Set<THREE.Material>();
  private windowSill: number;
  private furniture = new THREE.Group();
  private doorGroup = new THREE.Group();
  private doors: DoorView[] = [];
  private doorTop: number;
  private lastDoors = "";
  /** 문을 누른 위치: 거의 안 움직이고 떼면 그 문을 여닫는다 */
  private doorTap: { id: number; x: number; y: number; door: string } | null = null;
  /** 바닥에 보이는 집(벽)의 범위. 처음 시점을 맞출 때 쓴다 (월드 m) */
  private bounds = { x0: 0, x1: 0, z0: 0, z1: 0 };
  private floorTexture: THREE.CanvasTexture;
  private floorMat: THREE.MeshStandardMaterial;
  /** 걸어볼 때 까는 바닥 (마루·타일·다다미). 처음 걸어볼 때 만든다. key 는 욕조 위치 */
  private walkFloor: { texture: THREE.CanvasTexture; key: string } | null = null;
  /** 걸어볼 때만 보이는 천장. 집 밖은 alphaMap 으로 뚫는다 */
  private ceiling: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial> | null = null;
  private resizeObserver: ResizeObserver;
  /** 프레임 사이 시간. 탭을 숨겼다 돌아오면 큰 값이 나오지 않게 페이지 보임 상태를 따른다 */
  private timer = new THREE.Timer();
  private disposed = false;

  private mode: ViewMode = "orbit";
  private cutaway = false;
  private wallHeight: number;
  private yaw = 0;
  private pitch = 0;
  private keys = new Set<string>();
  private moveInput = { x: 0, y: 0 };
  private dragging: { id: number; x: number; y: number; sx: number; sy: number } | null = null;
  // 가구 고치기
  private handlers: ViewerHandlers = {};
  /** 마지막으로 알린 걸어보기 자리 */
  private lastPose: WalkPose | null = null;
  private selectedId: string | null = null;
  private conflicts: ReadonlySet<string> = new Set();
  private gizmo = new THREE.Group();
  private gizmoMat = new THREE.MeshBasicMaterial({
    color: ACCENT,
    transparent: true,
    opacity: 0.9,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private gizmoRing = new THREE.Mesh(new THREE.BufferGeometry(), this.gizmoMat);
  private gizmoKnob = new THREE.Mesh(new THREE.SphereGeometry(KNOB_RADIUS, 20, 12), this.gizmoMat);
  private gizmoR = 0;
  private raycaster = new THREE.Raycaster();
  private gesture: Gesture | null = null;
  /** 빈 곳을 누른 위치: 거의 안 움직이고 떼면 선택을 푼다 */
  private tap: { id: number; x: number; y: number } | null = null;
  private hover: { x: number; y: number } | null = null;
  private lastScreen = "";
  /** 사용자가 카메라를 움직였는지. 안 움직였으면 화면 크기가 바뀔 때 다시 맞춘다 */
  private viewTouched = false;
  private intro: { t: number; duration: number } | null = null;
  private cameraTween: { from: THREE.Vector3; to: THREE.Vector3; fromTarget: THREE.Vector3; toTarget: THREE.Vector3; t: number } | null = null;
  private sat: ReturnType<typeof integral>;
  private readonly planW: number;
  private readonly planD: number;
  private readonly mPerPx: number;
  private readonly center: { x: number; y: number };

  constructor(
    private container: HTMLElement,
    private input: ViewerInput,
  ) {
    this.mPerPx = input.cmPx / 100;
    this.planW = input.width * this.mPerPx;
    this.planD = input.height * this.mPerPx;
    this.center = { x: input.width / 2, y: input.height / 2 };
    this.wallHeight = input.wallHeight / 100;
    this.windowSill = input.windowSill / 100;
    this.doorTop = Math.min(DOOR_TOP / 100, this.wallHeight);
    this.sat = integral(input.mask);
    this.timer.connect(document);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.touchAction = "none";
    this.renderer.domElement.setAttribute("aria-label", "3D 평면도");
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(ORBIT_BACKGROUND);
    const span = Math.max(this.planW, this.planD);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, span * 10 + 50);

    this.scene.add(this.hemi);
    const sun = this.sun;
    sun.position.set(span * 0.35, span * 0.9, span * 0.55);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const half = span * 0.75;
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 0.5, far: span * 3 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun, this.lamp);

    // 바닥: 도면 이미지
    const canvas = document.createElement("canvas");
    canvas.width = input.width;
    canvas.height = input.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(input.image, 0, 0, input.width, input.height);
    paintTatami(ctx, input.tatami ?? [], input.cmPx);
    this.floorTexture = new THREE.CanvasTexture(canvas);
    this.floorTexture.colorSpace = THREE.SRGBColorSpace;
    this.floorTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.floorMat = new THREE.MeshStandardMaterial({ map: this.floorTexture, roughness: 0.95 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(this.planW, this.planD), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // 집 밖(시멘트 바닥, 천장 없음)과 발코니 난간
    const { outside } = findAreas(input.mask, input.cmPx, input.doors, input.areaMarks ?? []);
    if (outside) {
      this.rails = findRails(input.mask, outside, input.cmPx);
      this.sky = outside.map((v, i) => v | this.rails![i]);
    }
    this.buildWalls();
    this.buildDoors();
    this.scene.add(this.walls, this.parapet, this.baseboard, this.sill, this.lintel, this.glass, this.railLow, this.railHigh, this.doorGroup);
    this.updateFurniture(input.furniture);
    this.scene.add(this.furniture);

    // 선택 표시: 바닥의 고리와 앞쪽 손잡이. 벽에 가려도 보이게 맨 위에 그린다.
    this.ownMaterials.add(this.gizmoMat);
    this.gizmoRing.renderOrder = 10;
    this.gizmoKnob.renderOrder = 11;
    this.gizmo.add(this.gizmoRing, this.gizmoKnob);
    this.gizmo.visible = false;
    this.scene.add(this.gizmo);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;
    this.controls.minDistance = 1;
    this.controls.maxDistance = span * 4;
    this.controls.addEventListener("start", this.onControlsStart);
    this.resetView(false);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", this.onPointerDown);
    el.addEventListener("pointermove", this.onPointerMove);
    el.addEventListener("pointerup", this.onPointerUp);
    el.addEventListener("pointercancel", this.onPointerUp);
    // 가구 끌기는 OrbitControls 보다 먼저 받아야 하므로 부모에서 capture 로 듣는다
    container.addEventListener("pointerdown", this.onEditDown, true);
    container.addEventListener("pointermove", this.onEditMove, true);
    container.addEventListener("pointerup", this.onEditUp, true);
    container.addEventListener("pointercancel", this.onEditUp, true);
    el.addEventListener("pointerleave", this.onLeave);

    this.renderer.setAnimationLoop(this.tick);
  }

  /**
   * 벽 상자: 옆면(밝은 색)과 윗면(잘린 단면처럼 짙은 색)을 따로 묶는다.
   * 창문 자리는 아래 벽(창턱), 위 벽(인방), 유리와 창틀로 나눠 만들고 높이는 applyHeights 에서 정한다.
   */
  private buildWalls() {
    // 난간 칸은 벽·창문에서 빼고 따로 낮게 세운다
    const rails = this.rails;
    const full = this.input.mask;
    const mask = rails ? { ...full, data: full.data.map((v, i) => (rails[i] ? 0 : v)) } : full;
    const toBox = (r: Rect): Box => ({
      x0: (r.x - this.center.x) * this.mPerPx,
      x1: (r.x + r.w - this.center.x) * this.mPerPx,
      z0: (r.y - this.center.y) * this.mPerPx,
      z1: (r.y + r.h - this.center.y) * this.mPerPx,
    });
    const material = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: 0.92, ...extra });
      this.ownMaterials.add(m);
      return m;
    };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, shadow = true) => {
      const o = new THREE.Mesh(g, m);
      o.castShadow = shadow;
      o.receiveShadow = shadow;
      return o;
    };
    const side = material(WALL_COLOR);
    const cap = material(WALL_TOP);

    // 높이 1 로 만들고 그룹 크기로 늘인다
    const wallBoxes = mergeRects(mask, WALL).map(toBox);
    const walls = boxGeometry(wallBoxes, 1);
    const railBoxes = rails ? mergeRects({ ...full, data: rails }, WALL).map(toBox) : [];
    if (railBoxes.length) {
      const g = boxGeometry(railBoxes, 1);
      this.parapet.add(mesh(g.side, side), mesh(g.top, material(SILL_TOP)));
    }
    const all = [...wallBoxes, ...railBoxes];
    if (all.length) {
      this.bounds = {
        x0: Math.min(...all.map((b) => b.x0)),
        x1: Math.max(...all.map((b) => b.x1)),
        z0: Math.min(...all.map((b) => b.z0)),
        z1: Math.max(...all.map((b) => b.z1)),
      };
    } else {
      this.bounds = { x0: -this.planW / 2, x1: this.planW / 2, z0: -this.planD / 2, z1: this.planD / 2 };
    }
    this.walls.add(mesh(walls.side, side), mesh(walls.top, cap));
    const grow = (b: Box): Box => ({ x0: b.x0 - BASEBOARD_T, x1: b.x1 + BASEBOARD_T, z0: b.z0 - BASEBOARD_T, z1: b.z1 + BASEBOARD_T });
    const skirt = boxGeometry([...wallBoxes, ...mergeRects(mask, WINDOW).map(toBox)].map(grow), BASEBOARD_H);
    skirt.top.dispose();
    this.baseboard.add(mesh(skirt.side, material(BASEBOARD_COLOR, { roughness: 0.7 }), false));
    this.baseboard.visible = false;

    const windows = mergeRects(mask, WINDOW).map(toBox);
    if (windows.length) {
      const body = boxGeometry(windows, 1);
      this.sill.add(mesh(body.side, side), mesh(body.top, material(SILL_TOP)));
      this.lintel.add(mesh(body.side.clone(), side), mesh(body.top.clone(), cap));
      const glass: Box[] = [];
      const posts: Box[] = [];
      const rails: Box[] = [];
      for (const b of windows) {
        const alongX = b.x1 - b.x0 >= b.z1 - b.z0;
        const start = alongX ? b.x0 : b.z0;
        const len = alongX ? b.x1 - b.x0 : b.z1 - b.z0;
        const mid = alongX ? (b.z0 + b.z1) / 2 : (b.x0 + b.x1) / 2;
        const slab = (a0: number, a1: number, half: number): Box =>
          alongX ? { x0: a0, x1: a1, z0: mid - half, z1: mid + half } : { x0: mid - half, x1: mid + half, z0: a0, z1: a1 };
        glass.push(slab(start, start + len, GLASS_HALF));
        rails.push(slab(start, start + len, FRAME_HALF));
        // 양 끝과 (1.2m 가 넘으면) 가운데 창틀
        const parts = len > 1.2 ? 2 : 1;
        for (let k = 0; k <= parts; k++) {
          const a0 = Math.max(start, Math.min(start + len - FRAME_W, start + (len * k) / parts - FRAME_W / 2));
          posts.push(slab(a0, a0 + FRAME_W, FRAME_HALF));
        }
      }
      const glassGeo = boxGeometry(glass, 1);
      const glassMat = material(GLASS_COLOR, { transparent: true, opacity: 0.32, roughness: 0.05, metalness: 0.1, depthWrite: false });
      this.glass.add(mesh(glassGeo.side, glassMat, false), mesh(glassGeo.top, glassMat, false));
      const frame = material(FRAME_COLOR, { roughness: 0.6 });
      const postGeo = boxGeometry(posts, 1);
      this.glass.add(mesh(postGeo.side, frame), mesh(postGeo.top, frame));
      const railGeo = boxGeometry(rails, FRAME_W);
      this.railLow.add(mesh(railGeo.side, frame), mesh(railGeo.top, frame));
      this.railHigh.add(mesh(railGeo.side.clone(), frame), mesh(railGeo.top.clone(), frame));
    }
    this.applyWallScale();
  }

  /**
   * 문: 문틀, 경첩에서 도는 문짝, 문 위의 벽(인방).
   * 문짝은 열리는 쪽 벽면에 붙여 달아, 90도 열면 벽면을 따라 방 안쪽으로 선다.
   */
  private buildDoors() {
    const side = new THREE.MeshStandardMaterial({ color: WALL_COLOR, roughness: 0.92 });
    const cap = new THREE.MeshStandardMaterial({ color: WALL_TOP, roughness: 0.92 });
    const leafMat = new THREE.MeshStandardMaterial({ color: DOOR_COLOR, roughness: 0.55 });
    const frameMat = new THREE.MeshStandardMaterial({ color: DOOR_FRAME, roughness: 0.6 });
    const knobMat = new THREE.MeshStandardMaterial({ color: "#b9bcc1", roughness: 0.3, metalness: 0.6 });
    for (const m of [side, cap, leafMat, frameMat, knobMat]) this.ownMaterials.add(m);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[]) => {
      const o = new THREE.Mesh(g, m);
      o.castShadow = true;
      o.receiveShadow = true;
      return o;
    };
    const top = this.doorTop;
    for (const d of this.input.doors) {
      const { len, u, n } = doorFrame(d);
      const L = len * this.mPerPx;
      const T = Math.max(0.05, d.thickness * this.mPerPx);
      if (L < 0.3) continue;
      const h = this.toWorld(d.hinge.x, d.hinge.y);
      const baseYaw = Math.atan2(-u.y, u.x);
      const cx = h.x + (u.x * L) / 2;
      const cz = h.z + (u.y * L) / 2;

      // 문틀(양옆 기둥과 윗틀)
      const frame = new THREE.Group();
      frame.position.set(cx, 0, cz);
      frame.rotation.y = baseYaw;
      for (const sx of [-1, 1]) {
        const post = mesh(new THREE.BoxGeometry(DOOR_JAMB, top, T + 0.012), frameMat);
        post.position.set(sx * (L / 2 - DOOR_JAMB / 2), top / 2, 0);
        frame.add(post);
      }
      const head = mesh(new THREE.BoxGeometry(L, DOOR_JAMB, T + 0.012), frameMat);
      head.position.set(0, top - DOOR_JAMB / 2, 0);
      frame.add(head);

      // 문짝: 경첩 축(pivot)의 +x 방향으로 뻗는다
      const leafLen = L - DOOR_JAMB * 2 - 0.004;
      const leafH = top - DOOR_JAMB - 0.01;
      const pivot = new THREE.Group();
      const off = T / 2 - DOOR_LEAF_T / 2 - 0.005;
      pivot.position.set(h.x + u.x * DOOR_JAMB + n.x * off, 0, h.z + u.y * DOOR_JAMB + n.y * off);
      pivot.userData.doorId = d.id;
      const leaf = mesh(new THREE.BoxGeometry(leafLen, leafH, DOOR_LEAF_T), leafMat);
      leaf.position.set(leafLen / 2, 0.005 + leafH / 2, 0);
      pivot.add(leaf);
      // 손잡이 (양쪽)
      for (const sz of [-1, 1]) {
        const knob = mesh(new THREE.BoxGeometry(0.12, 0.02, 0.02), knobMat);
        knob.position.set(leafLen - 0.1, 1.0, sz * (DOOR_LEAF_T / 2 + 0.03));
        const stem = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 10).rotateX(Math.PI / 2), knobMat);
        stem.position.set(leafLen - 0.06, 1.0, sz * (DOOR_LEAF_T / 2 + 0.015));
        pivot.add(knob, stem);
      }

      // 문 위 벽: 윗면만 짙은 색 (BoxGeometry 면 순서 +x, -x, +y, -y, +z, -z)
      const lintel = mesh(new THREE.BoxGeometry(L, 1, T), [side, side, cap, side, side, side]);
      lintel.position.set(cx, 0, cz);
      lintel.rotation.y = baseYaw;

      // 도면의 열리는 쪽 n 으로 돌도록: +90도 회전은 +x 를 (u.y, -u.x) 쪽(= -n0)으로 보낸다
      const openYaw = -d.side * (Math.PI / 2);
      this.doorGroup.add(frame, pivot, lintel);
      this.doors.push({ id: d.id, pivot, frame, lintel, baseYaw, openYaw, leafLen, cx, cz, open: false, t: 0 });
      pivot.rotation.y = baseYaw;
    }
  }

  /** 문 하나를 여닫는다 */
  toggleDoor(id: string) {
    const d = this.doors.find((x) => x.id === id);
    if (!d) return;
    d.open = !d.open;
    this.emitDoors(true);
  }

  /** 모든 문을 열거나 닫는다 */
  setAllDoors(open: boolean) {
    for (const d of this.doors) d.open = open;
    this.emitDoors(true);
  }

  /** F 키·화면 버튼: 걸어보기에서는 바로 앞의 문, 둘러보기에서는 모든 문 */
  toggleDoorsByKey() {
    if (this.mode === "walk") {
      const near = this.nearDoor();
      if (near) this.toggleDoor(near.id);
      return;
    }
    if (!this.doors.length) return;
    this.setAllDoors(this.doors.some((d) => !d.open));
  }

  /** 걸어보기: 가까우면서 앞쪽에 있는 문 */
  private nearDoor() {
    if (this.mode !== "walk") return null;
    const p = this.camera.position;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    let best: DoorView | null = null;
    let bestScore = Infinity;
    for (const d of this.doors) {
      const dx = d.cx - p.x;
      const dz = d.cz - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > DOOR_REACH) continue;
      const facing = dist > 1e-3 ? (dx * fx + dz * fz) / dist : 1;
      if (facing < -0.2 && dist > 1) continue; // 등 뒤의 문은 아주 가까울 때만
      const score = dist - facing * 0.8;
      if (score < bestScore) {
        bestScore = score;
        best = d;
      }
    }
    return best;
  }

  private emitDoors(force = false) {
    const cb = this.handlers.onDoors;
    if (!cb) return;
    const near = this.nearDoor();
    const state: DoorsState = {
      total: this.doors.length,
      open: this.doors.filter((d) => d.open).length,
      near: near ? { id: near.id, open: near.open } : null,
    };
    const key = `${state.total}|${state.open}|${state.near?.id ?? ""}|${state.near?.open ?? ""}`;
    if (!force && key === this.lastDoors) return;
    this.lastDoors = key;
    cb(state);
  }

  /** 문짝을 열린 정도만큼 돌린다 (실제 시간으로) */
  private animateDoors(elapsed: number) {
    for (const d of this.doors) {
      const target = d.open ? 1 : 0;
      if (d.t === target) continue;
      const step = elapsed / DOOR_SECONDS;
      d.t = target > d.t ? Math.min(target, d.t + step) : Math.max(target, d.t - step);
      d.pivot.rotation.y = d.baseYaw + d.openYaw * easeInOut(d.t);
    }
  }

  /** 걷기를 시작할 때 현관 중문은 열어 둔다 (닫힌 문만 보며 시작하지 않게). 열린 문짝이 선 자리에 걸리면 닫아 둔다 */
  private openInnerDoor() {
    const inner = findInnerDoor(this.input.mask, this.input.doors, this.input.cmPx);
    const d = inner && this.doors.find((v) => v.id === inner.id);
    if (!d || d.open) return;
    const set = (open: boolean) => {
      d.open = open;
      d.t = open ? 1 : 0;
      d.pivot.rotation.y = d.baseYaw + d.openYaw * d.t;
    };
    set(true);
    if (this.doorBlocks(this.camera.position.x, this.camera.position.z)) set(false);
  }

  /** 문짝이 걷는 사람을 막는가 (문짝을 선분으로 본다) */
  private doorBlocks(x: number, z: number) {
    for (const d of this.doors) {
      const yaw = d.pivot.rotation.y;
      const a = { x: d.pivot.position.x, y: d.pivot.position.z };
      const b = { x: a.x + Math.cos(yaw) * d.leafLen, y: a.y - Math.sin(yaw) * d.leafLen };
      if (distToSegment({ x, y: z }, a, b) < BODY_RADIUS + DOOR_LEAF_T / 2) return true;
    }
    return false;
  }

  private applyWallScale() {
    this.applyHeights(this.cutaway ? Math.min(1, this.wallHeight) : this.wallHeight);
    this.applySurfaces();
  }

  /**
   * 걸어볼 때는 도면 사진 대신 실제 바닥(마루·욕실 타일·다다미)을 깔고 천장을 덮어 집 안에 들어간 것처럼 보이게 한다.
   * 위에서 볼 때는 도면 사진을 그대로 깐다 (벽이 도면과 맞는지 보는 용도).
   */
  private applySurfaces() {
    const walk = this.mode === "walk";
    if (walk) this.ensureWalkFloor();
    const map = walk && this.walkFloor ? this.walkFloor.texture : this.floorTexture;
    if (this.floorMat.map !== map) {
      this.floorMat.map = map;
      this.floorMat.needsUpdate = true;
    }
    if (this.ceiling) {
      this.ceiling.visible = walk && !this.cutaway;
      this.ceiling.position.y = Math.max(0.01, this.wallHeight - 0.002);
    }
    this.baseboard.visible = walk;
    // 걸어볼 때: 하늘빛은 줄이고 머리 위 조명으로 밝힌다. 해는 창문으로 드는 정도만 남긴다
    const roofed = walk && !this.cutaway;
    this.hemi.intensity = roofed ? 1.2 : 1.5;
    this.hemi.groundColor.set(roofed ? WALK_GROUND : ORBIT_GROUND);
    (this.scene.background as THREE.Color).set(walk ? WALK_SKY : ORBIT_BACKGROUND);
    this.sun.intensity = roofed ? 0.35 : 2.2;
    this.lamp.intensity = roofed ? WALK_LAMP : 0;
    // 가까운 벽이 조명에 하얗게 타지 않게 밝은 곳을 눌러 준다 (색은 거의 그대로)
    const tone = roofed ? THREE.NeutralToneMapping : THREE.NoToneMapping;
    if (this.renderer.toneMapping !== tone) this.renderer.toneMapping = tone;
  }

  private ensureWalkFloor() {
    const { mask, cmPx, doors, tatami } = this.input;
    const tubs = this.input.furniture.filter((f) => f.type === "bathtub");
    const key = tubs.map((f) => `${Math.round(f.x)},${Math.round(f.y)}`).join(";");
    if (this.walkFloor?.key === key) return;
    const max = Math.min(4096, this.renderer.capabilities.maxTextureSize);
    const { floor, indoor } = paintWalkFloor({
      mask,
      cmPx,
      doors,
      furniture: tubs,
      tatami: tatami ?? [],
      sky: this.sky,
      paintMats: paintTatami,
      maxTexture: max,
    });
    this.walkFloor?.texture.dispose();
    const texture = new THREE.CanvasTexture(floor);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    this.walkFloor = { texture, key };
    if (!this.ceiling) {
      const alpha = indoor ? new THREE.CanvasTexture(indoor) : null;
      const mat = new THREE.MeshStandardMaterial({
        color: CEILING_COLOR,
        // 천장은 바닥·벽에서 되비친 빛을 많이 받는다. 머리 위 조명만으로는 회색으로 가라앉아 조금 스스로 밝힌다
        emissive: CEILING_COLOR,
        emissiveIntensity: 0.35,
        roughness: 1,
        side: THREE.BackSide, // 바닥과 같은 방향으로 눕히고 아랫면을 보인다 (그림 방향이 바닥과 같다)
        alphaMap: alpha,
        alphaTest: alpha ? 0.5 : 0,
      });
      this.ceiling = new THREE.Mesh(new THREE.PlaneGeometry(this.planW, this.planD), mat);
      this.ceiling.rotation.x = -Math.PI / 2;
      this.ceiling.visible = false;
      this.scene.add(this.ceiling);
    }
  }

  /** 지금 보이는 벽 높이 h(m)에 맞춰 벽과 창문 조각의 높이를 정한다 (낮은 벽 보기, 시작 장면 포함) */
  private applyHeights(h: number) {
    const H = Math.max(0.001, h);
    this.walls.scale.y = H;
    const fullTop = Math.min(Math.max(WINDOW_TOP / 100, this.windowSill + 0.3), this.wallHeight);
    const sill = Math.min(this.windowSill, H);
    const top = Math.min(fullTop, H);
    const place = (g: THREE.Group, y: number, height: number) => {
      g.visible = height > 0.002;
      g.position.y = y;
      g.scale.y = Math.max(0.001, height);
    };
    place(this.parapet, 0, Math.min(PARAPET_H, H));
    place(this.sill, 0, sill);
    place(this.lintel, top, H - top);
    place(this.glass, sill, top - sill);
    const railsOn = top - sill > FRAME_W * 2.5;
    this.railLow.visible = railsOn;
    this.railLow.position.y = sill;
    this.railHigh.visible = railsOn && top >= fullTop - 1e-6;
    this.railHigh.position.y = top - FRAME_W;
    // 문: 보이는 벽이 문보다 낮으면 문틀·문짝을 같이 줄이고, 높으면 문 위에 벽을 올린다
    const doorScale = Math.min(1, H / this.doorTop);
    const lintelH = H - this.doorTop;
    for (const d of this.doors) {
      d.frame.scale.y = doorScale;
      d.pivot.scale.y = doorScale;
      d.frame.visible = d.pivot.visible = H > 0.02;
      d.lintel.visible = lintelH > 0.002;
      d.lintel.scale.y = Math.max(0.001, lintelH);
      d.lintel.position.y = this.doorTop + Math.max(0.001, lintelH) / 2;
    }
  }

  /** 가구 목록을 반영한다. 모양이 같으면 위치·방향만 바꾸고, 크기·종류·색이 바뀐 것만 새로 만든다. */
  updateFurniture(list: Furniture[]) {
    const prev = new Map(this.input.furniture.map((f) => [f.id, f]));
    this.input = { ...this.input, furniture: list };
    const groups = new Map<string, THREE.Object3D>();
    for (const g of this.furniture.children) groups.set(g.userData.id as string, g);
    const keep = new Set<string>();
    for (const f of list) {
      keep.add(f.id);
      let g = groups.get(f.id);
      const old = prev.get(f.id);
      if (g && (!old || old.type !== f.type || old.w !== f.w || old.d !== f.d || old.h !== f.h || old.color !== f.color)) {
        disposeGroup(g);
        this.furniture.remove(g);
        g = undefined;
      }
      if (!g) {
        g = buildFurniture(f);
        g.userData.id = f.id;
        this.furniture.add(g);
      }
      const p = this.toWorld(f.x, f.y);
      g.position.x = p.x;
      g.position.z = p.z;
      g.userData.baseY = (f.elevation ?? 0) / 100;
      if (!this.intro) g.position.y = g.userData.baseY;
      g.rotation.y = (-f.rotation * Math.PI) / 180;
    }
    for (const [id, g] of groups) {
      if (keep.has(id)) continue;
      disposeGroup(g);
      this.furniture.remove(g);
    }
    if (this.gesture && !keep.has(this.gesture.id)) this.endGesture(false);
    this.updateGizmo();
  }

  setHandlers(h: ViewerHandlers) {
    this.handlers = h;
  }

  setSelected(id: string | null) {
    this.selectedId = id;
    this.updateGizmo();
  }

  setConflicts(ids: ReadonlySet<string>) {
    this.conflicts = ids;
    this.updateGizmo();
  }

  private selected() {
    return this.selectedId ? this.input.furniture.find((f) => f.id === this.selectedId) : undefined;
  }

  private groupOf(id: string) {
    return this.furniture.children.find((g) => g.userData.id === id);
  }

  /** 선택한 가구를 둘러싼 고리와 손잡이 */
  private updateGizmo() {
    const f = this.selected();
    if (!f || this.mode !== "orbit" || this.intro) {
      this.gizmo.visible = false;
      return;
    }
    const r = Math.hypot(f.w, f.d) / 200 + 0.2;
    if (Math.abs(r - this.gizmoR) > 1e-4) {
      this.gizmoR = r;
      this.gizmoRing.geometry.dispose();
      this.gizmoRing.geometry = new THREE.RingGeometry(r - 0.025, r + 0.025, 72).rotateX(-Math.PI / 2);
      this.gizmoKnob.position.set(0, KNOB_RADIUS, -r);
    }
    // 끄는 중에는 화면에서 바로 옮긴 가구 모형을 따라간다 (React 반영이 한 박자 늦을 수 있다)
    const g = this.gesture?.id === f.id ? this.groupOf(f.id) : undefined;
    if (g) {
      this.gizmo.position.set(g.position.x, 0.02, g.position.z);
      this.gizmo.rotation.y = g.rotation.y;
    } else {
      const p = this.toWorld(f.x, f.y);
      this.gizmo.position.set(p.x, 0.02, p.z);
      this.gizmo.rotation.y = (-f.rotation * Math.PI) / 180;
    }
    this.gizmoMat.color.set(this.conflicts.has(f.id) ? DANGER : ACCENT);
    this.gizmo.visible = true;
  }


  setWallHeight(cm: number) {
    this.wallHeight = cm / 100;
    this.applyWallScale();
  }

  getDoorsState(): DoorsState {
    const near = this.nearDoor();
    return { total: this.doors.length, open: this.doors.filter((d) => d.open).length, near: near ? { id: near.id, open: near.open } : null };
  }

  setWindowSill(cm: number) {
    this.windowSill = cm / 100;
    this.applyWallScale();
  }

  setCutaway(on: boolean) {
    this.cutaway = on;
    this.applyWallScale();
  }

  setMoveInput(x: number, y: number) {
    this.moveInput = { x, y };
  }

  getMode() {
    return this.mode;
  }

  setMode(mode: ViewMode) {
    if (mode === this.mode) return;
    this.endGesture(true);
    this.mode = mode;
    this.cameraTween = null;
    this.applyFov();
    this.applySurfaces();
    if (mode === "walk") {
      this.controls.enabled = false;
      // 현관문을 찾으면 그 안쪽에서 시작한다
      const start = pickWalkStart(this.input.mask, this.input.furniture, this.input.cmPx, this.input.doors);
      const p = this.toWorld(start.x, start.y);
      this.camera.position.set(p.x, EYE, p.z);
      // 카메라 정면 (-sin yaw, -cos yaw) 이 도면 방향 (dirX, dirY) 가 되도록
      this.yaw = Math.atan2(-start.dirX, -start.dirY);
      this.pitch = -0.05;
      this.applyLook();
      this.openInnerDoor();
    } else {
      this.controls.enabled = true;
      this.resetView(false);
    }
    this.updateGizmo();
    this.emitDoors(true);
    this.lastPose = null;
    if (mode !== "walk") this.handlers.onWalkPose?.(null);
  }

  /**
   * 걸어볼 때는 사람 눈처럼 가로로 넓게 본다 (가로 WALK_HFOV 도).
   * 세로 화면은 세로 시야가 너무 커져 벽이 휘어 보이지 않게 WALK_VFOV_MAX 에서 멈춘다.
   */
  private applyFov() {
    let fov = 50;
    if (this.mode === "walk") {
      const half = (WALK_HFOV * Math.PI) / 360;
      const v = (2 * Math.atan(Math.tan(half) / Math.max(0.1, this.camera.aspect)) * 180) / Math.PI;
      fov = Math.round(Math.min(WALK_VFOV_MAX, Math.max(WALK_VFOV_MIN, v)) * 10) / 10;
    }
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** 비스듬히 내려다보는 기본 시점. 집(벽 범위)이 화면 가로·세로에 꽉 차게 거리를 정한다 */
  resetView(animate = true) {
    const { x0, x1, z0, z1 } = this.bounds;
    const target = new THREE.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const dir = new THREE.Vector3(0.05, 0.85, 0.75).normalize();
    const dist = this.fitDistance(x1 - x0, (z1 - z0) * 0.78 + this.wallHeight * 0.6, 1.06);
    this.moveCamera(target.clone().addScaledVector(dir, dist), target, animate);
  }

  topView() {
    const { x0, x1, z0, z1 } = this.bounds;
    const target = new THREE.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const dist = this.fitDistance(x1 - x0, z1 - z0, 1.1) + this.wallHeight;
    this.moveCamera(new THREE.Vector3(target.x, dist, target.z + 0.01), target, true);
  }

  /** 가로 w, 세로 h(m)가 화면에 들어오는 카메라 거리 */
  private fitDistance(w: number, h: number, margin: number) {
    const v = (this.camera.fov * Math.PI) / 360;
    const hor = Math.atan(Math.tan(v) * Math.max(0.2, this.camera.aspect));
    return Math.max(w / 2 / Math.tan(hor), h / 2 / Math.tan(v), 2) * margin;
  }

  private moveCamera(to: THREE.Vector3, target: THREE.Vector3, animate: boolean) {
    if (this.mode === "walk") this.setMode("orbit");
    if (!animate || prefersReducedMotion()) {
      this.camera.position.copy(to);
      this.controls.target.copy(target);
      this.controls.update();
      return;
    }
    this.cameraTween = {
      from: this.camera.position.clone(),
      to,
      fromTarget: this.controls.target.clone(),
      toTarget: target,
      t: 0,
    };
  }

  /** 벽이 솟아오르고 가구가 내려앉는 시작 장면 */
  playIntro() {
    if (prefersReducedMotion()) return;
    this.intro = { t: 0, duration: 1.6 };
  }

  async screenshot(): Promise<Blob> {
    this.renderer.render(this.scene, this.camera);
    return new Promise((resolve, reject) =>
      this.renderer.domElement.toBlob((b) => (b ? resolve(b) : reject(new Error("screenshot_failed"))), "image/png"),
    );
  }

  private toWorld(px: number, py: number) {
    return { x: (px - this.center.x) * this.mPerPx, z: (py - this.center.y) * this.mPerPx };
  }

  private blocked(x: number, z: number) {
    const px = x / this.mPerPx + this.center.x;
    const py = z / this.mPerPx + this.center.y;
    const r = BODY_RADIUS / this.mPerPx;
    if (px < 0 || py < 0 || px > this.input.width || py > this.input.height) return true;
    return this.sat.sum(px - r, py - r, px + r, py + r) > 0 || this.doorBlocks(x, z);
  }

  private applyLook() {
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  private tick = () => {
    if (this.disposed) return;
    // 연출(시작 장면, 카메라 이동)은 실제 시간으로 진행해 느린 기기에서도 제때 끝나게 하고,
    // 걷기 이동은 충돌 검사가 건너뛰지 않게 한 프레임을 짧게 자른다.
    this.timer.update();
    const elapsed = Math.min(1, this.timer.getDelta());
    const dt = Math.min(0.05, elapsed);

    if (this.intro) {
      this.intro.t += elapsed;
      const p = Math.min(1, this.intro.t / this.intro.duration);
      const wallP = easeOut(Math.min(1, p / 0.6));
      const target = this.cutaway ? Math.min(1, this.wallHeight) : this.wallHeight;
      this.applyHeights(target * wallP);
      const n = this.furniture.children.length;
      this.furniture.children.forEach((g, i) => {
        const start = 0.45 + (0.4 * i) / Math.max(1, n);
        const fp = easeOut(Math.max(0, Math.min(1, (p - start) / 0.25)));
        g.position.y = ((g.userData.baseY as number) ?? 0) + (1 - fp) * 1.2;
        g.visible = p >= start;
      });
      if (p >= 1) {
        this.intro = null;
        this.applyWallScale();
        this.furniture.children.forEach((g) => ((g.position.y = (g.userData.baseY as number) ?? 0), (g.visible = true)));
        this.updateGizmo();
      }
    }

    this.animateDoors(elapsed);

    if (this.cameraTween) {
      const tw = this.cameraTween;
      tw.t = Math.min(1, tw.t + elapsed / 0.6);
      const e = easeInOut(tw.t);
      this.camera.position.lerpVectors(tw.from, tw.to, e);
      this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, e);
      if (tw.t >= 1) this.cameraTween = null;
    }

    if (this.mode === "walk") {
      const p = this.camera.position;
      this.lamp.position.set(p.x, Math.max(EYE, this.wallHeight - 0.3), p.z);
      let fx = this.moveInput.x;
      let fy = this.moveInput.y;
      if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) fy += 1;
      if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) fy -= 1;
      if (this.keys.has("KeyA")) fx -= 1;
      if (this.keys.has("KeyD")) fx += 1;
      if (this.keys.has("ArrowLeft")) this.yaw += 1.8 * dt;
      if (this.keys.has("ArrowRight")) this.yaw -= 1.8 * dt;
      const len = Math.hypot(fx, fy);
      if (len > 1) (fx /= len), (fy /= len);
      if (len > 0.01) {
        const sin = Math.sin(this.yaw);
        const cos = Math.cos(this.yaw);
        // 카메라 정면은 -Z, 오른쪽은 +X 를 yaw 만큼 돌린 방향
        const dx = (fx * cos - fy * sin) * WALK_SPEED * dt;
        const dz = (-fx * sin - fy * cos) * WALK_SPEED * dt;
        const pos = this.camera.position;
        if (!this.blocked(pos.x + dx, pos.z + dz)) {
          pos.x += dx;
          pos.z += dz;
        } else if (!this.blocked(pos.x + dx, pos.z)) {
          pos.x += dx;
        } else if (!this.blocked(pos.x, pos.z + dz)) {
          pos.z += dz;
        }
      }
      this.applyLook();
    } else {
      this.controls.update();
    }

    if (this.hover) this.updateHover();
    if (this.gizmo.visible) {
      // 손잡이는 멀리서도 누를 만한 크기로
      const k = this.gizmoKnob.getWorldPosition(new THREE.Vector3());
      const need = KNOB_MIN_PX * this.metersPerPixel(this.camera.position.distanceTo(k));
      this.gizmoKnob.scale.setScalar(Math.max(1, need / KNOB_RADIUS));
    }

    this.renderer.render(this.scene, this.camera);
    this.emitSelectionScreen();
    if (this.mode === "walk") {
      this.emitDoors();
      this.emitWalkPose();
    }
  };

  /** 미니맵용 지금 자리. 거의 안 움직였으면 부르지 않는다 */
  private emitWalkPose() {
    const cb = this.handlers.onWalkPose;
    if (!cb) return;
    const p = this.camera.position;
    const pose: WalkPose = {
      x: p.x / this.mPerPx + this.center.x,
      y: p.z / this.mPerPx + this.center.y,
      dirX: -Math.sin(this.yaw),
      dirY: -Math.cos(this.yaw),
    };
    const last = this.lastPose;
    if (last && Math.abs(last.x - pose.x) < 0.5 && Math.abs(last.y - pose.y) < 0.5 && Math.abs(last.dirX - pose.dirX) < 0.005 && Math.abs(last.dirY - pose.dirY) < 0.005)
      return;
    this.lastPose = pose;
    cb(pose);
  }

  /** 카메라에서 dist 만큼 떨어진 곳에서 화면 1px 이 몇 m 인지 */
  private metersPerPixel(dist: number) {
    const h = Math.max(1, this.renderer.domElement.clientHeight);
    return (2 * Math.tan((this.camera.fov * Math.PI) / 360) * dist) / h;
  }

  /** 월드 좌표 → 캔버스 기준 화면 px. 카메라 뒤면 null */
  private toScreen(v: THREE.Vector3): ScreenPoint | null {
    const el = this.renderer.domElement;
    const p = v.clone().project(this.camera);
    if (p.z < -1 || p.z > 1) return null;
    return { x: ((p.x + 1) / 2) * el.clientWidth, y: ((1 - p.y) / 2) * el.clientHeight };
  }

  private emitSelectionScreen() {
    const cb = this.handlers.onSelectionScreen;
    if (!cb) return;
    const f = this.selected();
    let s: SelectionScreen | null = null;
    if (f && this.gizmo.visible) {
      const c = this.gizmo.position;
      const base = (f.elevation ?? 0) / 100;
      const center = this.toScreen(new THREE.Vector3(c.x, base + f.h / 200, c.z));
      const top = this.toScreen(new THREE.Vector3(c.x, base + f.h / 100 + 0.15, c.z));
      const knob = this.toScreen(this.gizmoKnob.getWorldPosition(new THREE.Vector3()));
      if (center && top && knob) s = { center, top, knob };
    }
    const key = s ? [s.center, s.top, s.knob].map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ") : "";
    if (key === this.lastScreen) return;
    this.lastScreen = key;
    cb(s);
  }

  private resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyFov();
    if (!this.viewTouched && this.mode === "orbit" && !this.cameraTween) this.resetView(false);
  }

  private onControlsStart = () => {
    this.viewTouched = true;
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
    if (e.code === "KeyF" && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      this.toggleDoorsByKey();
      return;
    }
    if (this.mode !== "walk") return;
    if (/^(Key[WASD]|Arrow(Up|Down|Left|Right))$/.test(e.code)) {
      this.keys.add(e.code);
      e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onBlur = () => {
    this.keys.clear();
    this.moveInput = { x: 0, y: 0 };
  };

  private onPointerDown = (e: PointerEvent) => {
    if (this.mode !== "walk" || this.dragging) return;
    this.dragging = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY };
    this.renderer.domElement.setPointerCapture(e.pointerId);
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.mode !== "walk" || !this.dragging || this.dragging.id !== e.pointerId) return;
    const dx = e.clientX - this.dragging.x;
    const dy = e.clientY - this.dragging.y;
    this.dragging.x = e.clientX;
    this.dragging.y = e.clientY;
    this.yaw -= dx * 0.005;
    this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch - dy * 0.005));
  };

  private onPointerUp = (e: PointerEvent) => {
    const d = this.dragging;
    if (d?.id !== e.pointerId) return;
    this.dragging = null;
    // 걸어보기에서 문을 톡 누르면 (가까운 문만) 여닫는다
    if (e.type !== "pointerup" || Math.hypot(e.clientX - d.sx, e.clientY - d.sy) >= DRAG_SLOP) return;
    const hit = this.pickAt(e.clientX, e.clientY);
    if (hit?.kind === "door" && hit.point.distanceTo(this.camera.position) <= DOOR_REACH + 1) this.toggleDoor(hit.id);
  };

  // -------------------------------------------------------------------------
  // 가구 끌어 옮기기·돌리기 (둘러보기에서만)
  // -------------------------------------------------------------------------

  private setRay(clientX: number, clientY: number) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
  }

  private planePoint(clientX: number, clientY: number, plane: THREE.Plane) {
    this.setRay(clientX, clientY);
    return this.raycaster.ray.intersectPlane(plane, new THREE.Vector3());
  }

  /** 누른 곳에서 가장 앞에 보이는 가구나 문짝. 벽이 앞을 가리면 null */
  private pickAt(clientX: number, clientY: number): { kind: "furniture" | "door"; id: string; point: THREE.Vector3 } | null {
    this.setRay(clientX, clientY);
    const hit = this.raycaster.intersectObjects([this.furniture, this.doorGroup, this.walls, this.sill, this.lintel], true)[0];
    if (!hit) return null;
    let o: THREE.Object3D | null = hit.object;
    while (o && o.parent !== this.furniture && o.parent !== this.doorGroup) o = o.parent;
    if (!o) return null;
    if (o.parent === this.doorGroup) return o.userData.doorId ? { kind: "door", id: o.userData.doorId as string, point: hit.point } : null;
    return { kind: "furniture", id: o.userData.id as string, point: hit.point };
  }


  /** 선택한 가구의 손잡이나 고리 위를 눌렀는가 */
  private onRotateHandle(clientX: number, clientY: number) {
    if (!this.gizmo.visible) return false;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const knob = this.toScreen(this.gizmoKnob.getWorldPosition(new THREE.Vector3()));
    if (knob && Math.hypot(clientX - rect.left - knob.x, clientY - rect.top - knob.y) <= KNOB_HIT_PX) return true;
    const p = this.planePoint(clientX, clientY, new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
    if (!p) return false;
    const c = this.gizmo.position;
    const tol = Math.max(0.12, RING_HIT_PX * this.metersPerPixel(this.camera.position.distanceTo(p)));
    return Math.abs(Math.hypot(p.x - c.x, p.z - c.z) - this.gizmoR) <= tol;
  }

  private onEditDown = (e: PointerEvent) => {
    const el = this.renderer.domElement;
    if (e.target !== el || this.mode !== "orbit" || this.intro || this.gesture) return;
    if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return; // 두 손가락, 오른쪽 버튼은 카메라 조작
    const base = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      offset: { x: 0, z: 0 },
      startDeg: 0,
      startAngle: 0,
      deg: 0,
    };
    const sel = this.selected();
    let g: Gesture | null = null;
    if (sel && this.onRotateHandle(e.clientX, e.clientY)) {
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const p = this.planePoint(e.clientX, e.clientY, plane);
      if (p) {
        const c = this.gizmo.position;
        g = {
          ...base,
          kind: "rotate",
          id: sel.id,
          plane,
          startDeg: sel.rotation,
          startAngle: Math.atan2(p.z - c.z, p.x - c.x),
          deg: sel.rotation,
          x: sel.x,
          y: sel.y,
        };
      }
    }
    if (!g) {
      const hit = this.pickAt(e.clientX, e.clientY);
      if (hit?.kind === "door") {
        // 문짝: 톡 누르면 여닫는다. 끌면 카메라를 돌린다
        this.doorTap = { id: e.pointerId, x: e.clientX, y: e.clientY, door: hit.id };
        return;
      }
      const f = hit && this.input.furniture.find((x) => x.id === hit.id);
      if (!hit || !f) {
        this.tap = { id: e.pointerId, x: e.clientX, y: e.clientY };
        return; // 빈 곳: 카메라를 돌린다
      }
      if (f.id !== this.selectedId) {
        this.setSelected(f.id);
        this.handlers.onSelect?.(f.id);
      }
      const c = this.toWorld(f.x, f.y);
      g = {
        ...base,
        kind: "move",
        id: f.id,
        plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -hit.point.y),
        offset: { x: c.x - hit.point.x, z: c.z - hit.point.z },
        x: f.x,
        y: f.y,
        deg: f.rotation,
      };
    }
    this.gesture = g;
    this.tap = null;
    this.controls.enabled = false;
    e.stopPropagation(); // OrbitControls 가 카메라를 돌리지 않게
    el.setPointerCapture(e.pointerId);
    el.style.cursor = "grabbing";
  };

  private onEditMove = (e: PointerEvent) => {
    const g = this.gesture;
    if (!g) {
      if (e.pointerType === "mouse" && e.buttons === 0 && this.mode === "orbit") this.hover = { x: e.clientX, y: e.clientY };
      return;
    }
    if (g.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (!g.active) {
      if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < DRAG_SLOP) return;
      g.active = true;
    }
    const obj = this.groupOf(g.id);
    const p = this.planePoint(e.clientX, e.clientY, g.plane);
    if (!obj || !p) return;
    if (g.kind === "move") {
      const x = Math.max(0, Math.min(this.input.width, (p.x + g.offset.x) / this.mPerPx + this.center.x));
      const y = Math.max(0, Math.min(this.input.height, (p.z + g.offset.z) / this.mPerPx + this.center.y));
      if (x === g.x && y === g.y) return;
      g.x = x;
      g.y = y;
      const w = this.toWorld(x, y);
      obj.position.x = w.x;
      obj.position.z = w.z;
      this.updateGizmo();
      this.handlers.onMove?.(g.id, x, y, false);
    } else {
      const c = this.gizmo.position;
      let deg = g.startDeg + ((Math.atan2(p.z - c.z, p.x - c.x) - g.startAngle) * 180) / Math.PI;
      // 2D 화면과 같이 15도 눈금 4도 안이면 맞춘다
      const snapped = Math.round(deg / 15) * 15;
      deg = Math.abs(deg - snapped) <= 4 ? snapped : Math.round(deg);
      deg = ((deg % 360) + 360) % 360;
      if (deg === g.deg) return;
      g.deg = deg;
      obj.rotation.y = (-deg * Math.PI) / 180;
      this.updateGizmo();
      this.handlers.onRotate?.(g.id, deg, false);
    }
  };

  private onEditUp = (e: PointerEvent) => {
    const g = this.gesture;
    if (g && g.pointerId === e.pointerId) {
      e.stopPropagation();
      this.endGesture(true);
      return;
    }
    const dt = this.doorTap;
    if (dt && dt.id === e.pointerId) {
      this.doorTap = null;
      if (e.type === "pointerup" && Math.hypot(e.clientX - dt.x, e.clientY - dt.y) < DRAG_SLOP) this.toggleDoor(dt.door);
    }
    const t = this.tap;
    if (t && t.id === e.pointerId) {
      this.tap = null;
      // 빈 곳을 톡 누르면 선택을 푼다 (끌어서 카메라를 돌린 것은 제외)
      if (e.type === "pointerup" && this.selectedId && Math.hypot(e.clientX - t.x, e.clientY - t.y) < DRAG_SLOP) {
        this.setSelected(null);
        this.handlers.onSelect?.(null);
      }
    }
  };

  /** 끌기를 끝낸다. commit 이면 마지막 값을 done=true 로 알린다 */
  private endGesture(commit: boolean) {
    const g = this.gesture;
    if (!g) return;
    this.gesture = null;
    const el = this.renderer.domElement;
    if (el.hasPointerCapture(g.pointerId)) el.releasePointerCapture(g.pointerId);
    el.style.cursor = "";
    this.controls.enabled = this.mode === "orbit";
    if (commit && g.active) {
      if (g.kind === "move") this.handlers.onMove?.(g.id, g.x, g.y, true);
      else this.handlers.onRotate?.(g.id, g.deg, true);
    }
    this.updateGizmo();
  }

  private onLeave = () => {
    this.hover = null;
    if (!this.gesture) this.renderer.domElement.style.cursor = "";
  };

  /** 마우스가 가구 위면 옮기기, 고리 위면 돌리기 커서 */
  private updateHover() {
    const h = this.hover!;
    this.hover = null;
    if (this.gesture || this.mode !== "orbit" || this.intro) return;
    const hit = this.onRotateHandle(h.x, h.y) ? null : this.pickAt(h.x, h.y);
    const cursor = this.onRotateHandle(h.x, h.y) ? "grab" : hit?.kind === "furniture" ? "move" : hit?.kind === "door" ? "pointer" : "";
    this.renderer.domElement.style.cursor = cursor;
  }

  dispose() {
    this.timer.dispose();
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.container.removeEventListener("pointerdown", this.onEditDown, true);
    this.container.removeEventListener("pointermove", this.onEditMove, true);
    this.container.removeEventListener("pointerup", this.onEditUp, true);
    this.container.removeEventListener("pointercancel", this.onEditUp, true);
    this.controls.removeEventListener("start", this.onControlsStart);
    this.controls.dispose();
    this.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      // 바닥 재질은 여기서, 벽·창문 재질은 ownMaterials 에서 정리한다. 가구 재질은 공유 캐시(disposeMaterials)에서 정리한다.
      if (o.parent === this.scene) (o.material as THREE.Material).dispose();
    });
    for (const m of this.ownMaterials) m.dispose();
    this.floorTexture.dispose();
    this.walkFloor?.texture.dispose();
    this.ceiling?.material.alphaMap?.dispose();
    disposeMaterials();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

function easeOut(t: number) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function prefersReducedMotion() {
  return typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type Box = { x0: number; x1: number; z0: number; z1: number };

/** 바닥(y=0)에서 높이 h 까지 선 상자들. 옆면과 윗면을 따로 돌려준다 (윗면은 다른 색을 칠한다) */
function boxGeometry(boxes: Box[], h: number) {
  const side: number[] = [];
  const sideN: number[] = [];
  const top: number[] = [];
  const topN: number[] = [];
  const quad = (pos: number[], nor: number[], pts: number[][], n: number[]) => {
    const [a, b, c, d] = pts;
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < 6; i++) nor.push(...n);
  };
  for (const { x0, x1, z0, z1 } of boxes) {
    quad(top, topN, [[x0, h, z0], [x0, h, z1], [x1, h, z1], [x1, h, z0]], [0, 1, 0]);
    quad(side, sideN, [[x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1]], [0, 0, 1]);
    quad(side, sideN, [[x1, 0, z0], [x0, 0, z0], [x0, h, z0], [x1, h, z0]], [0, 0, -1]);
    quad(side, sideN, [[x1, 0, z1], [x1, 0, z0], [x1, h, z0], [x1, h, z1]], [1, 0, 0]);
    quad(side, sideN, [[x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0]], [-1, 0, 0]);
  }
  const make = (pos: number[], nor: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    return g;
  };
  return { side: make(side, sideN), top: make(top, topN) };
}

/** 다다미 색: 골풀 돗자리, 가장자리 천(헤리), 이음매 */
const TATAMI_FACE = ["#d3c98f", "#cbc287"];
const TATAMI_WEAVE = "rgba(110, 98, 52, 0.22)";
const TATAMI_HERI = "#2f362c";
const TATAMI_SEAM = "rgba(60, 52, 30, 0.55)";
/** 헤리 폭, 돗자리 줄 간격 cm */
const HERI_CM = 3;
const WEAVE_CM = 2;

/**
 * 바닥 그림의 다다미 자리에 다다미를 그린다.
 * 골풀 줄은 짧은 변과 나란히, 헤리(검은 천)는 긴 두 변을 따라 그린다. 이웃한 장은 결 방향이 달라 밝기가 조금 다르다.
 */
function paintTatami(ctx: CanvasRenderingContext2D, mats: Rect[], cmPx: number) {
  if (!mats.length || !(cmPx > 0)) return;
  const heri = Math.max(1, HERI_CM / cmPx);
  const step = Math.max(2, WEAVE_CM / cmPx);
  mats.forEach((m, k) => {
    const long = Math.max(m.w, m.h);
    const short = Math.min(m.w, m.h);
    // 반 장(정사각형)도 한쪽 두 변에 헤리를 둔다
    const horizontal = m.w >= m.h;
    ctx.save();
    ctx.fillStyle = TATAMI_FACE[k % 2];
    ctx.fillRect(m.x, m.y, m.w, m.h);
    ctx.strokeStyle = TATAMI_WEAVE;
    ctx.lineWidth = Math.max(0.6, step * 0.25);
    ctx.beginPath();
    for (let t = step; t < long; t += step) {
      if (horizontal) {
        ctx.moveTo(m.x + t, m.y);
        ctx.lineTo(m.x + t, m.y + m.h);
      } else {
        ctx.moveTo(m.x, m.y + t);
        ctx.lineTo(m.x + m.w, m.y + t);
      }
    }
    ctx.stroke();
    ctx.fillStyle = TATAMI_HERI;
    const band = Math.min(heri, short / 6);
    if (horizontal) {
      ctx.fillRect(m.x, m.y, m.w, band);
      ctx.fillRect(m.x, m.y + m.h - band, m.w, band);
    } else {
      ctx.fillRect(m.x, m.y, band, m.h);
      ctx.fillRect(m.x + m.w - band, m.y, band, m.h);
    }
    ctx.strokeStyle = TATAMI_SEAM;
    ctx.lineWidth = Math.max(0.8, 0.4 / cmPx);
    ctx.strokeRect(m.x, m.y, m.w, m.h);
    ctx.restore();
  });
}
