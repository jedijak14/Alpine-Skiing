import * as THREE from "three";
import type { World } from "./world";
import type { Run } from "./types";
import { mulberry32 } from "./noise";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const JACKETS = ["#d6382f", "#2f6fdb", "#f2b632", "#2fa86a", "#e5e7eb", "#8b3fd1", "#ff7a1a", "#17b6c9", "#c2185b", "#3a3f4a"];
const PANTS = ["#23272f", "#2c3e5a", "#4a4f57", "#1b2a22", "#5b3a2a", "#101216"];
const SKIS = ["#1d4ed8", "#d6382f", "#111827", "#f2b632", "#2fa86a", "#ffffff", "#7c3aed"];
const materials = new Map<string, THREE.MeshStandardMaterial>();
function material(color: string, roughness = 0.7, metalness = 0) {
  const key = `${color}:${roughness}:${metalness}`;
  let m = materials.get(key);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness, metalness }); materials.set(key, m); }
  return m;
}
const geo = {
  torso: new THREE.LatheGeometry([
    new THREE.Vector2(0.17, 0.02), new THREE.Vector2(0.205, 0.09), new THREE.Vector2(0.19, 0.22),
    new THREE.Vector2(0.215, 0.36), new THREE.Vector2(0.255, 0.48), new THREE.Vector2(0.235, 0.56), new THREE.Vector2(0.15, 0.6),
  ], 24),
  thigh: new THREE.CapsuleGeometry(0.082, 0.31, 5, 12),
  shin: new THREE.CapsuleGeometry(0.067, 0.29, 5, 12),
  arm: new THREE.CapsuleGeometry(0.057, 0.27, 5, 12),
  forearm: new THREE.CapsuleGeometry(0.048, 0.25, 5, 12),
  neck: new THREE.CylinderGeometry(0.067, 0.073, 0.105, 16),
  head: new THREE.SphereGeometry(0.105, 20, 16),
  helmet: new THREE.SphereGeometry(0.123, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
  goggle: new THREE.CapsuleGeometry(0.033, 0.116, 4, 12),
  joint: new THREE.SphereGeometry(0.073, 14, 12),
  boot: new RoundedBoxGeometry(0.145, 0.17, 0.3, 4, 0.045),
  ski: new RoundedBoxGeometry(0.09, 0.024, 1.58, 5, 0.04),
  pole: new THREE.CylinderGeometry(0.008, 0.012, 0.82, 10),
  cuff: new THREE.TorusGeometry(0.058, 0.012, 8, 16),
};

/** Hand-shaped, smoothly shaded ski-rider model with a distinct head, jacket, limbs, boots, skis and poles. */
function buildNPC(rng: () => number) {
  const pick = <T,>(a: T[]) => a[Math.floor(rng() * a.length)];
  const jacket = material(pick(JACKETS), 0.82), pants = material(pick(PANTS), 0.86);
  const helmet = material(pick(JACKETS), 0.42), skin = material("#bd8868", 0.9);
  const glove = material("#16181d", 0.8), bootM = material("#1a1d22", 0.58), skiM = material(pick(SKIS), 0.34, 0.15);
  const lens = material(pick(["#3aa0ff", "#ff9d2e", "#d0d4da", "#ff4d6d"]), 0.13, 0.72);
  const poleM = material("#9da8b4", 0.32, 0.68), trim = material("#e7e6df", 0.65);
  const upper = new THREE.Group(), lower = new THREE.Group();
  const mesh = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
    const o = new THREE.Mesh(geometry, mat); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = true; parent.add(o); return o;
  };
  // Lower body: layered snow pants, articulated knees and rounded alpine boots.
  mesh(lower, new THREE.SphereGeometry(0.19, 18, 14), pants, 0, 0.77, 0, 1.08, 0.72, 0.83);
  for (const side of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(side * 0.105, 0.72, 0); lower.add(leg);
    mesh(leg, geo.thigh, pants, 0, -0.12, 0, 0.96, 1.15, 0.92);
    mesh(leg, geo.joint, pants, 0, -0.34, 0.005, 0.88, 0.8, 0.88);
    mesh(leg, geo.shin, pants, 0, -0.48, 0.015, 0.82, 1.02, 0.9);
    mesh(leg, geo.boot, bootM, 0, -0.67, 0.065);
    mesh(leg, geo.ski, skiM, 0, -0.77, 0.19);
    mesh(leg, new THREE.SphereGeometry(0.046, 12, 10), skiM, 0, -0.756, 0.96, 0.85, 0.42, 1.1);
  }
  // Upper body: tailored jacket, soft shoulder silhouette and articulated sleeves.
  mesh(upper, geo.torso, jacket, 0, 0.12, 0, 1, 1, 0.86);
  mesh(upper, new THREE.SphereGeometry(0.075, 16, 12), skin, 0, 0.72, 0);
  mesh(upper, geo.neck, material("#26272b", 0.9), 0, 0.68, 0);
  mesh(upper, geo.head, skin, 0, 0.83, 0.015, 0.91, 1.12, 0.96);
  mesh(upper, geo.helmet, helmet, 0, 0.88, -0.006, 1, 1.02, 1.04);
  const goggles = mesh(upper, geo.goggle, lens, 0, 0.83, 0.108, 1.1, 0.8, 0.58); goggles.rotation.z = Math.PI / 2;
  mesh(upper, new THREE.CapsuleGeometry(0.009, 0.21, 3, 8), material("#20232a", 0.55), 0, 0.82, 0.082, 1, 0.75, 1);
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group(); shoulder.position.set(side * 0.225, 0.54, 0); upper.add(shoulder);
    mesh(shoulder, geo.joint, jacket, 0, 0, 0, 0.98, 0.9, 0.92);
    const sleeve = mesh(shoulder, geo.arm, jacket, side * 0.025, -0.13, 0.012, 1, 1, 1); sleeve.rotation.z = -side * 0.14;
    mesh(shoulder, geo.forearm, jacket, side * 0.065, -0.36, 0.045, 0.92, 1, 0.96).rotation.z = -side * 0.25;
    const mitt = mesh(shoulder, new THREE.SphereGeometry(0.057, 14, 12), glove, side * 0.085, -0.52, 0.09, 1, 1.05, 1.2);
    mitt.rotation.z = -side * 0.2;
    const pole = mesh(shoulder, geo.pole, poleM, side * 0.1, -0.92, 0.08); pole.rotation.z = -side * 0.12;
    const basket = mesh(shoulder, new THREE.TorusGeometry(0.034, 0.004, 5, 12), trim, side * 0.1, -1.29, 0.08); basket.rotation.x = Math.PI / 2;
    const cuff = mesh(shoulder, geo.cuff, trim, side * 0.064, -0.43, 0.045); cuff.rotation.x = Math.PI / 2;
  }
  return { upper, lower };
}

interface NPC {
  root: THREE.Group; upper: THREE.Group; run: Run | null; d: number; speed: number; amp: number; ph: number; freq: number; wait: number;
}

const _up = new THREE.Vector3(0, 1, 0);
const _n = { x: 0, y: 1, z: 0 };
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3();

export class NPCSystem {
  group = new THREE.Group();
  npcs: NPC[] = [];
  private rng: () => number;

  constructor(private w: World, count: number, shadows: boolean) {
    this.rng = mulberry32(w.def.seed + 1234);
    for (let i = 0; i < count; i++) this.npcs.push(this.make(shadows, true));
    for (const b of w.buildings.filter((b) => b.kind === "lodge")) {
      for (let i = 0; i < 9; i++) {
        const n = this.make(false, false);
        const a = b.yaw + (this.rng() - 0.5) * 2.4, r = b.d / 2 + 5 + this.rng() * 18;
        n.root.position.set(b.x + Math.sin(a) * r, 0, b.z + Math.cos(a) * r);
        n.root.position.y = w.h(n.root.position.x, n.root.position.z);
        n.root.rotation.y = this.rng() * 6.28;
        n.upper.rotation.x = 0.05;
        this.group.add(n.root);
      }
    }
  }

  private make(shadows: boolean, mobile: boolean): NPC {
    const { upper, lower } = buildNPC(this.rng);
    const root = new THREE.Group();
    upper.position.y = 0.84;
    root.add(lower, upper);
    root.traverse((o) => { o.castShadow = shadows; o.receiveShadow = shadows; });
    const npc: NPC = { root, upper, run: null, d: 0, speed: 10, amp: 4, ph: this.rng() * 6, freq: 0.04, wait: 0 };
    if (mobile) { root.visible = false; this.group.add(root); }
    return npc;
  }

  private assign(n: NPC, px: number, pz: number) {
    const w = this.w;
    const cands = w.runIndex.near(px, pz, 9 + Math.floor(this.rng() * 4));
    let v = -1;
    for (let t = 0; t < 12 && cands.length; t++) {
      const c = cands[Math.floor(this.rng() * cands.length)];
      const r = w.runs[(c / 1024) | 0], idx = c & 1023;
      if (idx < r.pts.length / 2 - 25) { v = c; break; }
    }
    if (v < 0) { const r = w.runs[Math.floor(this.rng() * w.runs.length)]; v = r.id * 1024 + Math.floor(this.rng() * 20); }
    n.run = w.runs[(v / 1024) | 0];
    n.d = (v & 1023) * 10;
    n.amp = n.run.kind === "groomed" ? 4 + this.rng() * 5 : 1.5 + this.rng() * 2;
    n.speed = 7 + this.rng() * 8 + n.run.diff * 1.5;
    n.freq = 0.03 + this.rng() * 0.03;
    n.wait = 0;
    n.root.visible = true;
  }

  update(dt: number, px: number, pz: number) {
    const w = this.w;
    for (const n of this.npcs) {
      if (!n.run || (Math.hypot(n.root.position.x - px, n.root.position.z - pz) > 1100 && n.wait <= 0)) { this.assign(n, px, pz); n.root.position.set(1e5, 0, 1e5); }
      const run = n.run!;
      const cnt = run.pts.length / 2;
      n.d += n.speed * dt;
      let i = Math.floor(n.d / 10);
      if (i >= cnt - 2) { this.assign(n, px, pz); continue; }
      const f = n.d / 10 - i;
      const x0 = run.pts[i * 2], z0 = run.pts[i * 2 + 1], x1 = run.pts[i * 2 + 2], z1 = run.pts[i * 2 + 3];
      let dx = x1 - x0, dz = z1 - z0;
      const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
      const wv = Math.sin(n.d * n.freq + n.ph), wc = Math.cos(n.d * n.freq + n.ph);
      const off = wv * n.amp;
      const x = x0 + (x1 - x0) * f - dz * off, z = z0 + (z1 - z0) * f + dx * off;
      const lat = wc * n.amp * n.freq;
      const hx = dx - dz * lat, hz = dz + dx * lat;
      const yaw = Math.atan2(hx, hz);
      const y = w.h(x, z);
      w.normal(x, z, _n, 3);
      _q1.setFromUnitVectors(_up, _v.set(_n.x, _n.y, _n.z));
      _q2.setFromAxisAngle(_up, yaw);
      n.root.quaternion.copy(_q1).multiply(_q2);
      n.root.position.set(x, y, z);
      n.upper.rotation.set(0.35, wc * 0.2, -wc * 0.35 * Math.min(1, n.amp / 4));
      const nh = w.h(x1, z1);
      const slope = (y - nh) / 10;
      n.speed += (Math.max(4, Math.min(20, 6 + slope * 38)) - n.speed) * dt * 0.5;
    }
  }
}
