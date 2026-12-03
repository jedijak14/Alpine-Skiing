import * as THREE from "three";
import type { World } from "./world";
import type { Run } from "./types";
import { GB, lambertVC } from "./geom";
import { mulberry32 } from "./noise";

const JACKETS = ["#d6382f", "#2f6fdb", "#f2b632", "#2fa86a", "#e5e7eb", "#8b3fd1", "#ff7a1a", "#17b6c9", "#c2185b", "#3a3f4a"];
const PANTS = ["#23272f", "#2c3e5a", "#4a4f57", "#1b2a22", "#5b3a2a", "#101216"];
const SKIS = ["#1d4ed8", "#d6382f", "#111827", "#f2b632", "#2fa86a", "#ffffff", "#7c3aed"];

function buildNPC(rng: () => number) {
  const pick = <T,>(a: T[]) => a[Math.floor(rng() * a.length)];
  const jk = pick(JACKETS), pn = pick(PANTS), hm = pick(JACKETS), sk = pick(SKIS), glove = "#16181d";
  const up = new GB(), lo = new GB();
  up.box(0, 0.3, 0, 0.38, 0.5, 0.23, jk);
  up.box(0, 0.12, 0, 0.4, 0.06, 0.25, pick([jk, pn]));
  up.box(0, 0.62, 0, 0.13, 0.1, 0.13, "#222");
  up.box(0, 0.76, 0, 0.21, 0.23, 0.22, "#15171c");
  up.box(0, 0.82, -0.005, 0.235, 0.13, 0.245, hm);
  up.box(0, 0.77, 0.115, 0.19, 0.07, 0.03, pick(["#3aa0ff", "#ff9d2e", "#d0d4da", "#ff4d6d"]));
  for (const s of [1, -1]) {
    up.box(s * 0.26, 0.38, 0.18, 0.09, 0.4, 0.09, jk, 0, 1.0 + 0.0, 0);
    up.box(s * 0.27, 0.2, 0.36, 0.08, 0.08, 0.08, glove);
    up.cyl(s * 0.27, 0.22, 0.36, s * 0.3, -0.6, -0.45, 0.012, 0.012, 4, "#8a9099");
  }
  if (rng() < 0.3) up.box(0, 0.3, -0.2, 0.3, 0.4, 0.16, pick(["#2a3a55", "#444", "#6b2d2d"]));
  for (const s of [1, -1]) {
    lo.cyl(s * 0.1, 0.84, 0, s * 0.11, 0.46, 0.22, 0.085, 0.08, 6, pn);
    lo.cyl(s * 0.11, 0.46, 0.22, s * 0.11, 0.14, 0.0, 0.07, 0.065, 6, pn);
    lo.box(s * 0.11, 0.08, 0.05, 0.12, 0.14, 0.3, "#16181d");
    lo.box(s * 0.11, 0.0, 0.12, 0.1, 0.02, 1.5, sk);
    lo.box(s * 0.11, 0.0, 0.12 + 0.77, 0.1, 0.02, 0.2, sk, 0, -0.35, 0);
  }
  lo.box(0, 0.84, 0, 0.36, 0.16, 0.24, pn);
  return { upper: up.build(), lower: lo.build() };
}

interface NPC {
  root: THREE.Group; upper: THREE.Mesh; run: Run | null; d: number; speed: number; amp: number; ph: number; freq: number; wait: number;
}

const _up = new THREE.Vector3(0, 1, 0);
const _n = { x: 0, y: 1, z: 0 };
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3();

export class NPCSystem {
  group = new THREE.Group();
  npcs: NPC[] = [];
  private rng: () => number;
  private mat = lambertVC({ roughness: 0.7 });

  constructor(private w: World, count: number, shadows: boolean) {
    this.rng = mulberry32(w.def.seed + 1234);
    for (let i = 0; i < count; i++) this.npcs.push(this.make(shadows, true));
    // guests around lodges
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
    const u = new THREE.Mesh(upper, this.mat), l = new THREE.Mesh(lower, this.mat);
    u.position.y = 0.84; u.castShadow = l.castShadow = shadows;
    root.add(l, u);
    // geometry for upper was authored with origin at hips (y=0.84 world) -> offset handled above
    const npc: NPC = { root, upper: u, run: null, d: 0, speed: 10, amp: 4, ph: this.rng() * 6, freq: 0.04, wait: 0 };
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
      // heading includes lateral motion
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
      // slow down on flats, keep a minimum
      const nh = w.h(x1, z1);
      const slope = (y - nh) / 10;
      n.speed += (Math.max(4, Math.min(20, 6 + slope * 38)) - n.speed) * dt * 0.5;
    }
  }
}
