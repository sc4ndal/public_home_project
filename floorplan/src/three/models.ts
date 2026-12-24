import * as THREE from "three";
import type { Furniture } from "../lib/types";

/**
 * 가구 3D 모형. 외부 모델 파일 없이 상자와 원기둥을 조합해 만든다.
 * 기준: 바닥 중심이 원점, 가로(w)는 X, 깊이(d)는 Z, 회전 0일 때 등받이·머리판은 -Z(도면 위쪽)에 있다.
 */

const materials = new Map<string, THREE.MeshStandardMaterial>();

function mat(color: string, opts: { roughness?: number; metalness?: number; emissive?: string } = {}) {
  const key = `${color}|${opts.roughness ?? 0.8}|${opts.metalness ?? 0}|${opts.emissive ?? ""}`;
  let m = materials.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.8,
      metalness: opts.metalness ?? 0,
      emissive: opts.emissive ?? "#000000",
    });
    materials.set(key, m);
  }
  return m;
}

const glassMaterials = new Map<string, THREE.MeshStandardMaterial>();

/** 유리 (샤워부스). 뒤가 비쳐 보이게 깊이 기록을 끈다 */
function glass(color: string) {
  let m = glassMaterials.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.1, depthWrite: false });
    glassMaterials.set(color, m);
  }
  return m;
}

export function disposeMaterials() {
  for (const m of materials.values()) m.dispose();
  materials.clear();
  for (const m of glassMaterials.values()) m.dispose();
  glassMaterials.clear();
}

const CHROME = "#c9cdd2";
const PORCELAIN = "#fbfaf7";

/** 색을 밝게(+) 또는 어둡게(-) */
function shade(hex: string, amount: number) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l + amount)));
  return `#${c.getHexString()}`;
}

class Builder {
  readonly group = new THREE.Group();
  /** 재질을 직접 주는 상자 (유리, 거울 등) */
  boxWith(w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material, shadow = true) {
    if (w <= 0 || h <= 0 || d <= 0) return;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    this.group.add(mesh);
    return mesh;
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: string, roughness = 0.8) {
    if (w <= 0 || h <= 0 || d <= 0) return;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, { roughness }));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }
  cylinder(rTop: number, rBottom: number, h: number, x: number, y: number, z: number, color: string, segments = 20) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, segments), mat(color));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }
}

function legs(b: Builder, W: number, D: number, H: number, size: number, inset: number, color: string) {
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) b.box(size, H, size, sx * (W / 2 - inset), H / 2, sz * (D / 2 - inset), color);
  }
}

function sofa(b: Builder, W: number, D: number, H: number, color: string, chaise: boolean) {
  const seatH = Math.min(0.45, H * 0.55);
  const backT = Math.min(0.22, D * 0.25);
  const armW = Math.min(0.18, W * 0.12);
  const mainD = chaise ? Math.min(D, 0.95) : D;
  const cushion = shade(color, 0.06);
  // 등받이와 앉는 부분
  b.box(W, seatH * 0.6, mainD, 0, (seatH * 0.6) / 2, -D / 2 + mainD / 2, color);
  b.box(W - armW * 2, seatH * 0.4, mainD - backT, 0, seatH * 0.6 + (seatH * 0.4) / 2, -D / 2 + backT + (mainD - backT) / 2, cushion);
  b.box(W, H, backT, 0, H / 2, -D / 2 + backT / 2, color);
  // 팔걸이
  b.box(armW, H * 0.75, mainD, -W / 2 + armW / 2, (H * 0.75) / 2, -D / 2 + mainD / 2, color);
  if (chaise) {
    const cw = Math.min(0.95, W * 0.45);
    b.box(cw, seatH * 0.6, D - mainD, W / 2 - cw / 2, (seatH * 0.6) / 2, -D / 2 + mainD + (D - mainD) / 2, color);
    b.box(cw - armW, seatH * 0.4, D - mainD, W / 2 - cw / 2 - armW / 2, seatH * 0.6 + (seatH * 0.4) / 2, -D / 2 + mainD + (D - mainD) / 2, cushion);
    b.box(armW, H * 0.75, D, W / 2 - armW / 2, (H * 0.75) / 2, 0, color);
  } else {
    b.box(armW, H * 0.75, D, W / 2 - armW / 2, (H * 0.75) / 2, 0, color);
  }
}

/** 문짝 이음매와 손잡이 (앞면 z = front) */
function fronts(b: Builder, W: number, y0: number, h: number, front: number, color: string, handleAt: "top" | "bottom" | "side") {
  const doors = Math.max(1, Math.round(W / 0.6));
  const seam = shade(color, -0.16);
  for (let i = 1; i < doors; i++) b.box(0.006, h - 0.02, 0.01, -W / 2 + (i * W) / doors, y0 + h / 2, front + 0.003, seam);
  for (let i = 0; i < doors; i++) {
    const cx = -W / 2 + ((i + 0.5) * W) / doors;
    if (handleAt === "side") {
      const x = cx + (i % 2 === 0 ? 1 : -1) * (W / doors / 2 - 0.05);
      b.box(0.015, Math.min(0.25, h * 0.3), 0.02, x, y0 + h / 2, front + 0.01, "#9a9a9e");
    } else {
      const y = handleAt === "top" ? y0 + h - 0.05 : y0 + 0.04;
      b.box(Math.min(0.3, (W / doors) * 0.6), 0.012, 0.02, cx, y, front + 0.01, "#9a9a9e");
    }
  }
}

/** 아래 수납장 + 상판. 싱크대·조리대 공통. 상판 높이를 돌려준다 */
function baseCabinet(b: Builder, W: number, D: number, H: number, color: string) {
  const top = 0.04;
  const kick = 0.1;
  b.box(W, H - top - kick, D - 0.03, 0, kick + (H - top - kick) / 2, -0.015, color, 0.7);
  b.box(W, kick, D - 0.1, 0, kick / 2, -0.05, shade(color, -0.3));
  b.box(W, top, D, 0, H - top / 2, 0, "#d8d4cc", 0.35);
  fronts(b, W, kick, H - top - kick, D / 2 - 0.03, color, "top");
  return H;
}

function faucet(b: Builder, x: number, y: number, z: number, reach: number) {
  b.cylinder(0.018, 0.022, 0.28, x, y + 0.14, z, CHROME, 14);
  b.box(0.025, 0.025, reach, x, y + 0.27, z + reach / 2, CHROME, 0.25);
}

export function buildFurniture(f: Furniture): THREE.Group {
  const b = new Builder();
  const W = f.w / 100;
  const D = f.d / 100;
  const H = f.h / 100;
  const c = f.color;
  const dark = shade(c, -0.18);

  switch (f.type) {
    case "bed": {
      const frameH = H * 0.5;
      b.box(W, frameH, D, 0, frameH / 2, 0, c);
      b.box(W - 0.04, H - frameH, D - 0.06, 0, frameH + (H - frameH) / 2, 0.02, "#f5f3ef", 0.95);
      const headH = Math.max(H + 0.45, 0.9);
      b.box(W, headH, 0.08, 0, headH / 2, -D / 2 + 0.04, dark);
      const pillows = W >= 1.3 ? 2 : 1;
      const pw = (W - 0.2) / pillows - 0.06;
      for (let i = 0; i < pillows; i++) {
        const x = pillows === 1 ? 0 : (i === 0 ? -1 : 1) * (pw / 2 + 0.04);
        b.box(pw, 0.12, 0.38, x, H + 0.06, -D / 2 + 0.32, "#ffffff", 0.95);
      }
      b.box(W - 0.02, 0.05, D * 0.58, 0, H + 0.02, D / 2 - D * 0.29, "#c6d0da", 0.95);
      break;
    }
    case "sofa":
    case "armchair":
      sofa(b, W, D, H, c, false);
      break;
    case "sofa-l":
      sofa(b, W, D, H, c, true);
      break;
    case "tv": {
      const standH = Math.min(0.5, H * 0.4);
      b.box(W, standH, D, 0, standH / 2, 0, c);
      b.box(W - 0.02, 0.01, D - 0.02, 0, standH + 0.005, 0, dark);
      const sw = Math.min(W * 0.8, 1.45);
      const sh = Math.min(H - standH - 0.08, sw * 0.5625);
      if (sh > 0.1) {
        b.box(0.08, 0.06, 0.08, 0, standH + 0.03, 0, "#222222");
        b.box(sw, sh, 0.04, 0, standH + 0.06 + sh / 2, 0, "#111214", 0.3);
      }
      break;
    }
    case "coffee-table":
    case "table":
    case "desk": {
      const top = 0.04;
      b.box(W, top, D, 0, H - top / 2, 0, c, 0.6);
      legs(b, W, D, H - top, 0.05, 0.06, dark);
      break;
    }
    case "chair": {
      const seat = Math.min(0.46, H * 0.55);
      b.box(W, 0.05, D, 0, seat, 0, c);
      legs(b, W, D, seat - 0.025, 0.035, 0.04, dark);
      b.box(W, H - seat, 0.04, 0, seat + (H - seat) / 2, -D / 2 + 0.02, c);
      break;
    }
    case "office-chair": {
      const r = Math.min(W, D) / 2;
      b.cylinder(r, r, 0.05, 0, 0.05, 0, "#2b2b2d", 5);
      b.cylinder(0.03, 0.03, 0.35, 0, 0.25, 0, "#9a9a9e");
      b.box(W * 0.85, 0.08, D * 0.8, 0, 0.46, 0.02, c);
      b.box(W * 0.8, H - 0.6, 0.06, 0, 0.6 + (H - 0.6) / 2, -D / 2 + 0.05, c);
      break;
    }
    case "fridge": {
      b.box(W, H, D, 0, H / 2, 0, c, 0.4);
      b.box(0.006, H - 0.04, 0.01, 0, H / 2, D / 2 + 0.003, dark);
      if (H > 1.4) b.box(W - 0.02, 0.006, 0.01, 0, H * 0.4, D / 2 + 0.003, dark);
      break;
    }
    case "washer": {
      b.box(W, H, D, 0, H / 2, 0, c, 0.5);
      // 드럼 문: 밝은 테두리 안에 비치는 유리
      const r = Math.min(W, H) * 0.3;
      const rim = b.cylinder(r, r, 0.03, 0, H * 0.45, D / 2 + 0.01, "#d4d8dc", 32);
      rim.rotation.x = Math.PI / 2;
      const glassDoor = b.cylinder(r * 0.74, r * 0.74, 0.012, 0, H * 0.45, D / 2 + 0.022, "#6f7c88", 32);
      glassDoor.rotation.x = Math.PI / 2;
      b.box(W - 0.04, 0.08, 0.01, 0, H - 0.07, D / 2 + 0.003, dark);
      break;
    }
    case "bookshelf": {
      const t = 0.025;
      b.box(t, H, D, -W / 2 + t / 2, H / 2, 0, c);
      b.box(t, H, D, W / 2 - t / 2, H / 2, 0, c);
      b.box(W, H, t, 0, H / 2, -D / 2 + t / 2, shade(c, -0.08));
      const shelves = Math.max(2, Math.round(H / 0.36));
      for (let i = 0; i <= shelves; i++) b.box(W - t * 2, t, D, 0, (i * (H - t)) / shelves + t / 2, 0, c);
      // 책
      const colors = ["#8a5a44", "#4f6d7a", "#b8a06a", "#6b7f5a", "#9c4f4f"];
      for (let i = 0; i < shelves; i++) {
        let x = -W / 2 + t + 0.02;
        let k = i;
        while (x < W / 2 - t - 0.06) {
          const bw = 0.025 + ((k * 7) % 4) * 0.008;
          const bh = Math.min((H - t) / shelves - 0.05, 0.22 + ((k * 5) % 3) * 0.03);
          b.box(bw, bh, D * 0.7, x + bw / 2, (i * (H - t)) / shelves + t + bh / 2, 0.01, colors[k % colors.length]);
          x += bw + 0.004;
          k++;
          if ((k + i) % 9 === 0) x += 0.08;
        }
      }
      break;
    }
    case "wardrobe":
    case "cabinet":
    case "dresser":
    case "nightstand":
    case "vanity": {
      const bodyH = f.type === "vanity" ? Math.min(H, 0.75) : H;
      b.box(W, bodyH, D, 0, bodyH / 2, 0, c, 0.7);
      const doors = Math.max(1, Math.round(W / (f.type === "wardrobe" ? 0.5 : 0.45)));
      if (f.type === "wardrobe" || f.type === "cabinet") {
        for (let i = 1; i < doors; i++) b.box(0.006, bodyH - 0.04, 0.01, -W / 2 + (i * W) / doors, bodyH / 2, D / 2 + 0.003, dark);
        for (let i = 0; i < doors; i++) {
          const x = -W / 2 + ((i + 0.5) * W) / doors + (i % 2 === 0 ? 1 : -1) * (W / doors / 2 - 0.05);
          b.box(0.015, Math.min(0.3, bodyH * 0.3), 0.02, x, bodyH * 0.5, D / 2 + 0.01, "#9a9a9e");
        }
      } else {
        const rows = Math.max(1, Math.round(bodyH / 0.25));
        for (let i = 1; i < rows; i++) b.box(W - 0.04, 0.006, 0.01, 0, (i * bodyH) / rows, D / 2 + 0.003, dark);
      }
      if (f.type === "vanity") b.box(Math.min(W * 0.7, 0.6), 0.6, 0.02, 0, bodyH + 0.35, -D / 2 + 0.03, "#dfe7ec");
      break;
    }
    case "rug":
      b.box(W, Math.max(0.008, H), D, 0, Math.max(0.008, H) / 2, 0, c, 1);
      break;
    case "wall-tv":
      b.box(W, H, Math.max(0.02, D * 0.6), 0, H / 2, -D / 2 + Math.max(0.02, D * 0.6) / 2, c, 0.4);
      b.box(W - 0.02, H - 0.02, 0.005, 0, H / 2, -D / 2 + Math.max(0.02, D * 0.6) + 0.002, "#0e0f11", 0.2);
      break;
    case "sink-counter":
    case "counter": {
      const top = baseCabinet(b, W, D, H, c);
      if (f.type === "counter") break;
      // 개수대 (왼쪽)
      const bw = Math.min(0.8, W * 0.38);
      const bd = Math.min(0.45, D * 0.72);
      const sx = -W / 2 + Math.min(0.15, W * 0.06) + bw / 2;
      b.box(bw, 0.006, bd, sx, top + 0.003, 0.02, "#b9bdc2", 0.25);
      b.box(bw - 0.06, 0.008, bd - 0.06, sx, top + 0.004, 0.02, "#7d8287", 0.3);
      faucet(b, sx, top, -bd / 2 - 0.01, 0.2);
      // 인덕션 (오른쪽, 1.5m 이상일 때)
      if (W >= 1.5) {
        const cw = Math.min(0.6, W * 0.25);
        const cx = W / 2 - Math.min(0.15, W * 0.06) - cw / 2;
        b.box(cw, 0.008, 0.5, cx, top + 0.004, 0, "#1b1c1f", 0.15);
        for (const [dx, dz, r] of [
          [-cw * 0.25, -0.12, 0.09],
          [cw * 0.25, -0.12, 0.08],
          [-cw * 0.25, 0.12, 0.08],
          [cw * 0.25, 0.12, 0.1],
        ]) {
          const ring = b.cylinder(r, r, 0.002, cx + dx, top + 0.009, dz, "#4b4d52", 28);
          ring.receiveShadow = false;
        }
      }
      break;
    }
    case "wall-cabinet": {
      b.box(W, H, D, 0, H / 2, 0, c, 0.7);
      b.box(W, 0.012, D, 0, 0.006, 0, shade(c, -0.12));
      fronts(b, W, 0, H, D / 2, c, "bottom");
      break;
    }
    case "hood": {
      b.box(W, H * 0.45, D, 0, (H * 0.45) / 2, 0, c, 0.35);
      b.box(W - 0.04, 0.006, D - 0.06, 0, 0.003, 0.01, "#6c7076", 0.4);
      b.box(W * 0.45, H * 0.55, D * 0.5, 0, H * 0.45 + (H * 0.55) / 2, -D / 4, c, 0.35);
      break;
    }
    case "toilet": {
      const tankD = Math.min(0.2, D * 0.28);
      const seatH = Math.min(0.4, H * 0.52);
      b.box(W, H - seatH + 0.02, tankD, 0, seatH - 0.02 + (H - seatH + 0.02) / 2, -D / 2 + tankD / 2, c, 0.25);
      b.box(W + 0.01, 0.025, tankD + 0.01, 0, H + 0.0125, -D / 2 + tankD / 2, c, 0.25);
      b.cylinder(0.018, 0.018, 0.01, 0, H + 0.03, -D / 2 + tankD / 2, CHROME, 14);
      const bowlD = D - tankD;
      const bz = -D / 2 + tankD + bowlD / 2;
      const r = W / 2;
      const foot = b.cylinder(r * 0.55, r * 0.6, seatH * 0.6, 0, (seatH * 0.6) / 2, bz - bowlD * 0.08, c, 24);
      foot.scale.z = (bowlD * 0.8) / W;
      const bowl = b.cylinder(r, r * 0.7, seatH * 0.45, 0, seatH * 0.6 + (seatH * 0.45) / 2 - 0.02, bz, c, 28);
      bowl.scale.z = bowlD / W;
      const seat = b.cylinder(r * 1.02, r * 1.02, 0.03, 0, seatH + 0.015, bz, shade(c, -0.03), 28);
      seat.scale.z = bowlD / W;
      const hole = b.cylinder(r * 0.62, r * 0.62, 0.002, 0, seatH + 0.031, bz + 0.02, "#d9dee2", 24);
      hole.scale.z = (bowlD / W) * 0.95;
      break;
    }
    case "washbasin": {
      const topH = 0.13;
      const cabH = Math.max(0.2, Math.min(0.5, H - topH - 0.25));
      // 벽에 건 수납장과 그 위 세면볼
      b.box(W - 0.02, cabH, D - 0.04, 0, H - topH - cabH / 2, -0.02, c, 0.6);
      fronts(b, W - 0.02, H - topH - cabH, cabH, D / 2 - 0.04, c, "top");
      b.box(W, topH, D, 0, H - topH / 2, 0, PORCELAIN, 0.2);
      const bowl = b.cylinder(Math.min(W, D) * 0.36, Math.min(W, D) * 0.36, 0.004, 0, H + 0.002, 0.03, "#d5dade", 28);
      bowl.scale.x = W / D;
      faucet(b, 0, H, -D / 2 + 0.06, 0.12);
      break;
    }
    case "bathtub": {
      const t = Math.min(0.08, W * 0.1, D * 0.15);
      const inner = "#e9f0f3";
      b.box(W, H, t, 0, H / 2, -D / 2 + t / 2, c, 0.25);
      b.box(W, H, t, 0, H / 2, D / 2 - t / 2, c, 0.25);
      b.box(t, H, D - t * 2, -W / 2 + t / 2, H / 2, 0, c, 0.25);
      b.box(t, H, D - t * 2, W / 2 - t / 2, H / 2, 0, c, 0.25);
      b.box(W - t * 2, 0.08, D - t * 2, 0, 0.04, 0, inner, 0.2);
      b.boxWith(W - t * 2, 0.004, D - t * 2, 0, H * 0.55, 0, glass("#9fd0e3"), false); // 물
      faucet(b, -W / 2 + 0.25, H, -D / 2 + t / 2, 0.1);
      break;
    }
    case "shower": {
      const trayH = 0.06;
      const gh = H - trayH;
      b.box(W, trayH, D, 0, trayH / 2, 0, PORCELAIN, 0.3);
      b.box(W * 0.12, 0.004, W * 0.12, 0, trayH + 0.002, 0, "#9aa0a6", 0.3);
      const g = glass(c);
      const t = 0.008;
      b.boxWith(W, gh, t, 0, trayH + gh / 2, D / 2 - t / 2, g, false);
      b.boxWith(t, gh, D - t, -W / 2 + t / 2, trayH + gh / 2, -t / 2, g, false);
      b.boxWith(t, gh, D - t, W / 2 - t / 2, trayH + gh / 2, -t / 2, g, false);
      // 위쪽 틀, 손잡이
      b.box(W, 0.02, 0.02, 0, H - 0.01, D / 2 - 0.01, CHROME, 0.25);
      b.box(0.02, 0.02, D, -W / 2 + 0.01, H - 0.01, 0, CHROME, 0.25);
      b.box(0.02, 0.02, D, W / 2 - 0.01, H - 0.01, 0, CHROME, 0.25);
      b.box(0.02, 0.3, 0.03, W * 0.25, 1.05, D / 2 + 0.015, CHROME, 0.25);
      // 샤워기
      b.cylinder(0.012, 0.012, 1.1, 0, 1.0 + 0.55, -D / 2 + 0.04, CHROME, 12);
      const head = b.cylinder(0.1, 0.1, 0.02, 0, Math.min(H - 0.08, 2.0), -D / 2 + 0.14, CHROME, 24);
      head.rotation.x = 0.35;
      b.box(0.12, 0.08, 0.05, 0, 1.0, -D / 2 + 0.03, CHROME, 0.25);
      break;
    }
    case "mirror": {
      const back = Math.max(0.01, D);
      b.box(W, H, back, 0, H / 2, -D / 2 + back / 2, shade(c, -0.35), 0.5);
      b.boxWith(W - 0.02, H - 0.02, 0.004, 0, H / 2, -D / 2 + back + 0.002, mat(c, { roughness: 0.08, metalness: 0.35 }), false);
      break;
    }
    case "towel-bar": {
      for (const sx of [-1, 1]) b.box(0.025, 0.04, D, sx * (W / 2 - 0.02), H / 2, 0, CHROME, 0.25);
      const bar = b.cylinder(0.01, 0.01, W - 0.02, 0, H / 2, D / 2 - 0.015, CHROME, 12);
      bar.rotation.z = Math.PI / 2;
      // 걸어 둔 수건
      b.box(W * 0.7, 0.5, 0.02, 0, H / 2 - 0.24, D / 2 - 0.004, c, 1);
      break;
    }
    case "paper-holder": {
      b.box(Math.min(W, 0.15), 0.02, 0.02, 0, H - 0.01, -D / 2 + 0.01, CHROME, 0.25);
      b.box(0.015, 0.03, D * 0.7, -Math.min(W, 0.15) / 2 + 0.0075, H - 0.015, -D / 2 + (D * 0.7) / 2, CHROME, 0.25);
      const roll = b.cylinder(0.055, 0.055, Math.min(W, 0.15) * 0.75, 0, H - 0.065, -D / 2 + 0.065, "#ffffff", 20);
      roll.rotation.z = Math.PI / 2;
      break;
    }
    case "plant": {
      const r = Math.min(W, D) / 2;
      const potH = Math.min(0.35, H * 0.32);
      b.cylinder(r * 0.7, r * 0.55, potH, 0, potH / 2, 0, "#b5835a");
      const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat(c, { roughness: 0.9 }));
      leaves.scale.set(1, (H - potH) / (2 * r), 1);
      leaves.position.set(0, potH + (H - potH) / 2, 0);
      leaves.castShadow = true;
      b.group.add(leaves);
      break;
    }
    case "lamp": {
      const r = Math.min(W, D) / 2;
      b.cylinder(r * 0.6, r * 0.7, 0.03, 0, 0.015, 0, "#3a3a3c");
      b.cylinder(0.012, 0.012, H - 0.3, 0, (H - 0.3) / 2, 0, "#3a3a3c");
      const shadeMesh = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.6, r, 0.3, 24, 1, true), mat(c, { emissive: "#5a4a30" }));
      shadeMesh.position.set(0, H - 0.15, 0);
      (shadeMesh.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      b.group.add(shadeMesh);
      break;
    }
    default:
      b.box(W, H, D, 0, H / 2, 0, c);
  }
  return b.group;
}

/** 그룹 안의 도형을 정리한다 (재질은 공유하므로 따로 정리) */
export function disposeGroup(group: THREE.Object3D) {
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
  });
}
