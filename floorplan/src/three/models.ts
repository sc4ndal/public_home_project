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

export function disposeMaterials() {
  for (const m of materials.values()) m.dispose();
  materials.clear();
}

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
      const r = Math.min(W, H) * 0.3;
      const door = b.cylinder(r, r, 0.03, 0, H * 0.45, D / 2 + 0.01, "#3c4650", 32);
      door.rotation.x = Math.PI / 2;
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
