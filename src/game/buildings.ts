import * as THREE from "three";
import type { World } from "./world";
import type { Building } from "./types";
import { BASE_Y } from "./mountains";
import { GB, lambertVC } from "./geom";

const WOOD = "#8a5a35", WOOD_D = "#5a3a22", STONE = "#7b7a78", SNOW = "#f2f6fb", ROOF = "#3c2e2a";

export function planBuildings(w: World, huts: { x: number; z: number; yaw: number }[]): Building[] {
  const out: Building[] = [];
  const lodgeWalls = (bw: number, bd: number, door = 1.9) => [
    [-bw / 2, -bd / 2 - 0.25, bw / 2, -bd / 2 + 0.25],
    [-bw / 2 - 0.25, -bd / 2, -bw / 2 + 0.25, bd / 2],
    [bw / 2 - 0.25, -bd / 2, bw / 2 + 0.25, bd / 2],
    [-bw / 2, bd / 2 - 0.25, -door, bd / 2 + 0.25],
    [door, bd / 2 - 0.25, bw / 2, bd / 2 + 0.25],
  ];
  w.def.bases.forEach((b, bi) => {
    const pk = [...w.def.peaks].sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z))[0];
    const yaw = Math.atan2(pk.x - b.x, pk.z - b.z);
    out.push({ id: out.length, name: b.name + " Lodge", kind: "lodge", x: b.x, z: b.z, yaw, y: BASE_Y, w: 34, d: 20, walls: lodgeWalls(34, 20) });
    const n = bi === 0 ? 7 : 5;
    for (let k = 0; k < n; k++) {
      const a = yaw + Math.PI + ((k + 0.5) / n) * Math.PI * 1.7 - Math.PI * 0.85 + Math.PI * 0.0;
      const r = 46 + (k % 2) * 6;
      const cw = 9 + (k % 3), cd = 7 + (k % 2);
      out.push({ id: out.length, name: "Chalet", kind: "hut", x: b.x + Math.sin(a) * r, z: b.z + Math.cos(a) * r, yaw: a + Math.PI, y: BASE_Y, w: cw, d: cd, walls: [[-cw / 2, -cd / 2, cw / 2, cd / 2]], solid: true });
    }
  });
  huts.forEach((h, i) => {
    out.push({ id: out.length, name: `Summit Hut ${i + 1}`, kind: "hut", x: h.x, z: h.z, yaw: h.yaw, y: w.h(h.x, h.z), w: 13, d: 9, walls: lodgeWalls(13, 9, 1.5) });
  });
  return out;
}

function signTexture(text: string) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 96;
  const g = c.getContext("2d")!;
  g.fillStyle = "#3a2615"; g.fillRect(0, 0, 512, 96);
  g.strokeStyle = "#d9b27a"; g.lineWidth = 5; g.strokeRect(6, 6, 500, 84);
  g.fillStyle = "#f4e3c4"; g.font = "600 40px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text.toUpperCase(), 256, 50);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildMesh(b: Building, glass: GB, fire: GB): GB {
  const g = new GB();
  const { w, d } = b;
  const isLodge = b.kind === "lodge";
  const H = b.solid ? 3.4 : isLodge ? 4.8 : 3.5;
  const rise = b.solid ? 2.2 : isLodge ? 4.2 : 2.6;
  const door = isLodge ? 1.9 : 1.5;
  // foundation + floor
  g.box(0, -0.35, 0, w + 0.9, 0.7, d + 0.9, STONE);
  g.box(0, 0.0, 0, w, 0.04, d, "#7c5a3b");
  const wallC = (cx: number, cz: number, sx: number, sz: number) => {
    g.box(cx, 0.95, cz, sx, 0.5, sz, STONE);
    g.box(cx, 0.7 + (H - 0.7) / 2, cz, sx - 0.05, H - 0.7, sz - 0.05, WOOD);
    for (let y = 1.2; y < H; y += 0.5) g.box(cx, y, cz, sx + 0.08, 0.06, sz + 0.08, WOOD_D);
  };
  wallC(0, -d / 2, w + 0.5, 0.5);
  wallC(-w / 2, 0, 0.5, d);
  wallC(w / 2, 0, 0.5, d);
  if (b.solid) wallC(0, d / 2, w + 0.5, 0.5);
  else {
    const fw = (w / 2 - door);
    wallC(-door - fw / 2, d / 2, fw, 0.5);
    wallC(door + fw / 2, d / 2, fw, 0.5);
    g.box(0, H - 0.6, d / 2, door * 2 + 0.4, 1.2, 0.5, WOOD_D); // lintel
    g.box(-door - 0.1, 1.5, d / 2, 0.22, 3, 0.62, WOOD_D);
    g.box(door + 0.1, 1.5, d / 2, 0.22, 3, 0.62, WOOD_D);
  }
  // roof
  const run = d / 2 + 1.6, rl = Math.hypot(run, rise), ang = Math.atan2(rise, run);
  for (const sgn of [1, -1]) {
    g.box(0, H + rise / 2 - 0.1, sgn * (run / 2 - 0.4), w + 3.2, 0.34, rl, ROOF, 0, sgn * ang, 0);
    g.box(0, H + rise / 2 + 0.16, sgn * (run / 2 - 0.4), w + 3.0, 0.3, rl - 0.1, SNOW, 0, sgn * ang, 0);
  }
  for (const sx of [-1, 1]) g.tri([sx * w / 2, H, -d / 2], [sx * w / 2, H, d / 2], [sx * w / 2, H + rise - 0.3, 0], WOOD);
  g.box(0, H + rise + 0.1, 0, w + 3.2, 0.3, 0.7, SNOW);
  // chimney
  g.box(-w * 0.28, H + rise * 0.7, -d * 0.2, 1.8, rise * 1.5, 1.8, STONE);
  g.box(-w * 0.28, H + rise * 1.5, -d * 0.2, 2.1, 0.3, 2.1, SNOW);
  // windows (glass is its own emissive mesh)
  const nWin = isLodge ? 5 : 2;
  for (let i = 0; i < nWin; i++) {
    const x = ((i + 0.5) / nWin - 0.5) * (w - 6) * (isLodge ? 1 : 0.9) + (isLodge ? 0 : 0);
    if (Math.abs(x) < door + 1.4) continue;
    for (const z of [d / 2, -d / 2]) {
      glass.box(x, 2.3, z, 1.6, 1.5, 0.56, "#ffffff");
      g.box(x, 2.3, z, 1.9, 0.12, 0.62, WOOD_D); g.box(x, 3.1, z, 1.9, 0.12, 0.62, WOOD_D); g.box(x, 1.52, z, 1.9, 0.12, 0.62, WOOD_D);
      g.box(x - 0.9, 2.3, z, 0.12, 1.7, 0.62, WOOD_D); g.box(x + 0.9, 2.3, z, 0.12, 1.7, 0.62, WOOD_D);
    }
  }
  for (const sx of [-1, 1]) for (const z of isLodge ? [-5, 0, 5] : [0]) {
    glass.box(sx * w / 2, 2.3, z, 0.56, 1.5, 1.6, "#ffffff");
    g.box(sx * w / 2, 2.3, z, 0.62, 0.12, 1.9, WOOD_D);
  }
  if (b.solid) { glass.box(0, 1.9, d / 2, 1.0, 1.9, 0.56, "#ffffff"); return g; }
  // porch
  const pz = d / 2 + 1.7;
  g.box(0, -0.07, pz, w + 0.9, 0.2, 3.4, "#6b4a2e");
  for (let x = -w / 2 + 0.6; x <= w / 2; x += isLodge ? 5.6 : 6) g.box(x, H / 2, d / 2 + 1.5, 0.3, H, 0.3, WOOD_D);
  // interior
  if (isLodge) {
    g.box(0, 2.6, -d / 2 + 0.9, 7, 5.2, 1.4, STONE); // fireplace mass
    fire.box(0, 0.9, -d / 2 + 1.55, 2.2, 1.0, 0.4, "#ffffff");
    for (let i = 0; i < 5; i++) {
      const tx = -w / 2 + 5 + (i % 3) * 7.5, tz = -2 + Math.floor(i / 3) * 6;
      if (Math.abs(tx) < 4 && tz < -4) continue;
      g.box(tx, 0.85, tz, 2.6, 0.12, 1.2, WOOD);
      g.box(tx, 0.45, tz, 0.2, 0.8, 0.2, WOOD_D);
      g.box(tx, 0.5, tz - 1.1, 2.6, 0.12, 0.5, WOOD_D); g.box(tx, 0.5, tz + 1.1, 2.6, 0.12, 0.5, WOOD_D);
    }
    g.box(w / 2 - 2, 0.55, 2, 1.2, 1.1, 10, WOOD_D); g.box(w / 2 - 2, 1.15, 2, 1.5, 0.14, 10.4, "#caa57c"); // bar counter
    for (let x = -w / 2 + 3; x < w / 2; x += 6) g.box(x, H - 0.2, 0, 0.35, 0.35, d - 1, WOOD_D);
    for (let i = 0; i < 4; i++) glass.box(-10 + i * 6.6, H - 1.1, 2, 0.5, 0.5, 0.5, "#ffffff");
    for (let i = 0; i < 6; i++) g.box(-w / 2 + 2 + i * 1.2, 1.3, d / 2 - 1.2, 0.08, 2.2, 0.08, "#222");
    for (let i = 0; i < 8; i++) g.box(-w / 2 + 1.0, 1.2, -d / 2 + 2 + i * 1.1, 0.14, 1.6, 0.14, ["#d94f4f", "#4f7fd9", "#e0c040", "#40b070"][i % 4]);
  } else {
    g.box(0, 0.55, -d / 2 + 1.4, 3.4, 1.1, 1.4, STONE);
    fire.box(0, 0.6, -d / 2 + 2.1, 1.0, 0.5, 0.2, "#ffffff");
    g.box(-3, 0.82, 0, 2.2, 0.1, 1.1, WOOD); g.box(-3, 0.4, 0, 0.18, 0.8, 0.18, WOOD_D);
    glass.box(0, H - 1, 0, 0.4, 0.4, 0.4, "#ffffff");
  }
  return g;
}

export class BuildingSet {
  group = new THREE.Group();
  windowMat = new THREE.MeshStandardMaterial({ color: "#a9c4d6", emissive: new THREE.Color("#ffb867"), emissiveIntensity: 0, roughness: 0.12, metalness: 0.2 });
  fireMat = new THREE.MeshStandardMaterial({ color: "#ff9a3a", emissive: new THREE.Color("#ff6a10"), emissiveIntensity: 2.2 });
  light = new THREE.PointLight("#ffb46b", 0, 46, 1.4);
  nearest: Building | null = null;
  constructor(public list: Building[]) {
    const mat = lambertVC();
    for (const b of list) {
      const glass = new GB(), fire = new GB();
      const gb = buildMesh(b, glass, fire);
      const g = new THREE.Group();
      g.position.set(b.x, b.y, b.z);
      g.rotation.y = b.yaw;
      const m = new THREE.Mesh(gb.build(), mat);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      if (glass.pos.length) g.add(new THREE.Mesh(glass.build(), this.windowMat));
      if (fire.pos.length) g.add(new THREE.Mesh(fire.build(), this.fireMat));
      if (b.kind === "lodge" || !b.solid) {
        const s = new THREE.Mesh(new THREE.PlaneGeometry(b.kind === "lodge" ? 9 : 5, b.kind === "lodge" ? 1.7 : 0.95), new THREE.MeshStandardMaterial({ map: signTexture(b.name), roughness: 0.8 }));
        s.position.set(0, (b.kind === "lodge" ? 5.4 : 3.9), b.d / 2 + 0.35);
        g.add(s);
      }
      this.group.add(g);
    }
    this.group.add(this.light);
  }
  private toLocal(b: Building, x: number, z: number) {
    const dx = x - b.x, dz = z - b.z, c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    return { lx: dx * c - dz * s, lz: dx * s + dz * c };
  }
  inside(x: number, z: number): Building | null {
    for (const b of this.list) {
      if (b.solid || Math.abs(x - b.x) > 30) continue;
      const { lx, lz } = this.toLocal(b, x, z);
      if (Math.abs(lx) < b.w / 2 - 0.3 && Math.abs(lz) < b.d / 2 - 0.3) return b;
    }
    return null;
  }
  nearDoor(x: number, z: number): Building | null {
    for (const b of this.list) {
      if (b.solid || Math.abs(x - b.x) > 40) continue;
      const { lx, lz } = this.toLocal(b, x, z);
      if (Math.abs(lx) < 6 && lz > b.d / 2 - 0.5 && lz < b.d / 2 + 7) return b;
    }
    return null;
  }
  /** Push (x,z) circle out of walls. Returns max penetration. */
  collide(p: { x: number; z: number }, r: number, skis: boolean): number {
    let worst = 0;
    for (const b of this.list) {
      if (Math.abs(p.x - b.x) > 32 || Math.abs(p.z - b.z) > 32) continue;
      const { lx, lz } = this.toLocal(b, p.x, p.z);
      const boxes = skis && !b.solid ? [...b.walls, [-1.9, b.d / 2 - 0.2, 1.9, b.d / 2 + 0.2]] : b.walls;
      let px = lx, pz = lz, hit = 0;
      for (const w of boxes) {
        const cx = Math.max(w[0], Math.min(w[2], px)), cz = Math.max(w[1], Math.min(w[3], pz));
        const dx = px - cx, dz = pz - cz, dd = Math.hypot(dx, dz);
        if (dd < r) {
          let nx = dx, nz = dz;
          if (dd < 1e-5) { // centre inside box: push along shortest axis
            const ex = Math.min(px - w[0], w[2] - px), ez = Math.min(pz - w[1], w[3] - pz);
            if (ex < ez) { nx = px - w[0] < w[2] - px ? -1 : 1; nz = 0; } else { nz = pz - w[1] < w[3] - pz ? -1 : 1; nx = 0; }
            px += nx * (Math.min(ex, ez) + r); pz += nz * (Math.min(ex, ez) + r);
          } else { px = cx + (dx / dd) * r; pz = cz + (dz / dd) * r; }
          hit = Math.max(hit, r - dd);
        }
      }
      if (hit > 0) {
        const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
        p.x = b.x + px * c + pz * s;
        p.z = b.z - px * s + pz * c;
        worst = Math.max(worst, hit);
      }
    }
    return worst;
  }
  update(night: number, time: number, px: number, pz: number) {
    this.windowMat.emissiveIntensity = 0.15 + night * 2.2;
    this.fireMat.emissiveIntensity = 1.8 + Math.sin(time * 11) * 0.3 + Math.sin(time * 23.7) * 0.25;
    let best: Building | null = null, bd = 1e9;
    for (const b of this.list) {
      if (b.solid) continue;
      const d = Math.hypot(b.x - px, b.z - pz);
      if (d < bd) { bd = d; best = b; }
    }
    this.nearest = best;
    if (best && bd < 70) {
      const c = Math.cos(best.yaw), s = Math.sin(best.yaw);
      this.light.position.set(best.x + s * (best.d * 0.1), best.y + 3.4, best.z + c * best.d * 0.1);
      this.light.intensity = (best.kind === "lodge" ? 90 : 35) * (0.8 + 0.2 * Math.sin(time * 9)) * Math.min(1, (70 - bd) / 30);
    } else this.light.intensity = 0;
  }
}
