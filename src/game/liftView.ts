import * as THREE from "three";
import type { World } from "./world";
import type { Lift } from "./types";
import { GB, lambertVC } from "./geom";
import { STATION_Y, HANG, cableAt, liftXZ, uAt, pathAt, speedAt, PathPt } from "./lifts";
import { clamp, hash2, smoothstep, lerp } from "./noise";

const ACCENTS = ["#e0701a", "#d6382f", "#2b6fd6", "#1e9e6a", "#c9a227", "#8b3fd1"];

export function seatLocal(l: Lift, i: number) {
  if (l.kind === "gondola") return i < 4 ? { x: (i - 1.5) * 0.55, z: -0.62, yaw: 0 } : { x: (i - 4 - 1.5) * 0.55, z: 0.62, yaw: Math.PI };
  return { x: (i - (l.seats - 1) / 2) * 0.58, z: 0, yaw: 0 };
}

function chairGeo(l: Lift, accent: string) {
  const g = new GB();
  const w = l.seats * 0.58 + 0.16;
  g.box(0, 0.08, 0, 0.26, 0.2, 0.34, "#2a2d33");
  g.cyl(0, 0, -0.02, 0, -2.5, -0.3, 0.035, 0.035, 6, "#5b6068");
  g.box(0, -2.45, -0.3, w, 0.06, 0.08, "#3a3e45");
  g.box(0, -3.28, 0, w, 0.07, 0.52, "#2d3036");
  g.box(0, -3.22, 0.0, w - 0.06, 0.07, 0.46, accent);
  g.box(0, -2.92, -0.27, w - 0.06, 0.7, 0.07, accent, 0, -0.1, 0);
  for (const s of [-1, 1]) {
    g.cyl(s * (w / 2 - 0.03), -2.45, -0.3, s * (w / 2 - 0.03), -3.25, -0.25, 0.025, 0.025, 6, "#3a3e45");
    g.box(s * (w / 2), -3.02, 0.02, 0.06, 0.05, 0.5, "#2d3036");
  }
  g.box(0, -3.78, 0.5, w, 0.04, 0.22, "#3a3e45");
  for (const s of [-1, 1]) g.cyl(s * (w / 2 - 0.03), -3.28, 0.0, s * (w / 2 - 0.03), -3.78, 0.5, 0.02, 0.02, 5, "#3a3e45");
  return g.build();
}
function barGeo(l: Lift) {
  const g = new GB();
  const w = l.seats * 0.58 + 0.1;
  for (const s of [-1, 1]) g.cyl(s * w / 2, 0, 0, s * w / 2, -0.16, 0.9, 0.025, 0.025, 6, "#c9ccd1");
  g.cyl(-w / 2, -0.16, 0.9, w / 2, -0.16, 0.9, 0.04, 0.04, 8, "#e8e8ea");
  g.box(0, -0.16, 0.9, w - 0.1, 0.03, 0.09, "#3a3e45");
  return g.build();
}
function cabinGeo(accent: string) {
  const g = new GB();
  g.cyl(0, 0, 0, 0, -1.3, 0, 0.05, 0.05, 6, "#5b6068");
  g.box(0, 0.1, 0, 0.32, 0.22, 0.46, "#2a2d33");
  g.box(0, -1.4, 0, 1.0, 0.2, 1.7, "#d9dde2");
  g.box(0, -3.45, 0, 2.5, 0.14, 2.35, "#2d3036");
  g.box(0, -3.15, 1.12, 2.5, 0.55, 0.1, accent);
  g.box(0, -3.15, -1.12, 2.5, 0.55, 0.1, accent);
  for (const s of [-1, 1]) g.box(s * 1.2, -3.15, 0, 0.1, 0.55, 2.35, accent);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.box(sx * 1.2, -2.35, sz * 1.12, 0.1, 1.1, 0.1, "#d9dde2");
  g.box(0, -1.85, 0, 2.5, 0.12, 2.35, "#d9dde2");
  for (const s of [-1, 1]) { g.box(0, -2.4 + 0, s * 0.62, 1.9, 0.07, 0.4, "#555a62"); }
  return g.build();
}
function glassGeo() {
  const g = new GB();
  g.box(0, -2.62, 0, 2.42, 1.0, 2.3, "#bfe0f5");
  return g.build();
}
function riderGeo() {
  const g = new GB();
  g.box(0, 0.36, -0.05, 0.38, 0.52, 0.24, "#ffffff");
  g.box(0, 0.74, -0.02, 0.2, 0.22, 0.22, "#15171c");
  g.box(0, 0.8, -0.02, 0.235, 0.12, 0.245, "#2a2f3a");
  g.box(0, 0.74, 0.1, 0.19, 0.07, 0.03, "#7fb8ff");
  for (const s of [-1, 1]) {
    g.box(s * 0.1, 0.08, 0.24, 0.15, 0.15, 0.48, "#2b3140");
    g.box(s * 0.1, -0.2, 0.5, 0.12, 0.46, 0.12, "#2b3140");
    g.box(s * 0.1, -0.5, 0.56, 0.12, 0.1, 0.28, "#16181d");
    g.box(s * 0.1, -0.58, 0.78, 0.1, 0.02, 1.4, "#404a60");
    g.box(s * 0.24, 0.32, 0.12, 0.09, 0.34, 0.12, "#ffffff", 0, 0.9, 0);
    g.box(s * 0.24, 0.26, 0.3, 0.08, 0.08, 0.08, "#16181d");
  }
  return g.build();
}

function signTex(l: Lift) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#14233a"; g.fillRect(0, 0, 512, 128);
  g.fillStyle = "#e0701a"; g.fillRect(0, 0, 512, 12);
  g.fillStyle = "#fff"; g.font = "700 46px system-ui, sans-serif"; g.textBaseline = "middle";
  g.fillText(l.name.toUpperCase(), 22, 62);
  g.font = "500 26px system-ui, sans-serif"; g.fillStyle = "#9fb4d0";
  const t = l.kind === "carpet" ? "MAGIC CARPET" : l.kind === "gondola" ? "GONDOLA" : `${l.seats}-PASSENGER CHAIRLIFT`;
  g.fillText(`${t}  |  ${Math.round(l.L)} m  |  +${Math.round(l.ty - l.by)} m`, 22, 106);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function beltTexture() {
  const c = document.createElement("canvas");
  c.width = 64; c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#1c1e22"; g.fillRect(0, 0, 64, 64);
  g.fillStyle = "#33363c";
  for (let i = 0; i < 64; i += 8) g.fillRect(0, i, 64, 3);
  g.fillStyle = "#e0701a"; g.fillRect(0, 0, 4, 64); g.fillRect(60, 0, 4, 64);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

interface Dyn { l: Lift; chair?: THREE.InstancedMesh; bar?: THREE.InstancedMesh; glass?: THREE.InstancedMesh; riders?: THREE.InstancedMesh; accent: string; lastTower: number[] }

export interface RideOut {
  x: number; y: number; z: number; yaw: number; mode: "walk" | "ski" | "sit" | "stand" | "carpet"; speed: number;
  exit?: { vx: number; vz: number; yaw: number };
}
interface Ride { lift: Lift; phase: "walk" | "wait" | "mount" | "ride" | "unload" | "carpet"; carrier: number; seat: number; lap: number; timer: number; sx: number; sz: number; sy: number }
export interface LiftEvent { name: "clack" | "bar" | "thud"; x: number; y: number; z: number }

const dummy = new THREE.Object3D();
const mA = new THREE.Matrix4(), mB = new THREE.Matrix4(), mC = new THREE.Matrix4();
const vA = new THREE.Vector3();
const pp: PathPt = { s: 0, lat: 0, tx: 1, tl: 0, side: 0 };
const xz = { x: 0, z: 0 };

export class LiftSystem {
  group = new THREE.Group();
  private dyn: Dyn[] = [];
  private belt = beltTexture();
  ride: Ride | null = null;
  playerSeatKey = "";
  events: LiftEvent[] = [];
  private out: RideOut = { x: 0, y: 0, z: 0, yaw: 0, mode: "stand", speed: 0 };
  private mat = lambertVC({ roughness: 0.6, metalness: 0.2 });
  private glassMat = new THREE.MeshStandardMaterial({ color: "#a9d4ee", transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.4, depthWrite: false });
  private riderMat = lambertVC({ roughness: 0.8 });

  constructor(private w: World, shadows: boolean) {
    const rg = riderGeo();
    for (const l of w.lifts) {
      const accent = ACCENTS[l.id % ACCENTS.length];
      const st = new GB();
      if (l.kind === "carpet") this.buildCarpet(l, st);
      else this.buildLine(l, st);
      const m = new THREE.Mesh(st.build(), this.mat);
      m.castShadow = shadows; m.receiveShadow = shadows;
      this.group.add(m);
      this.signFor(l);
      const d: Dyn = { l, accent, lastTower: l.towers.map(() => 0) };
      if (l.kind !== "carpet") {
        const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number) => {
          const im = new THREE.InstancedMesh(geo, mat, count);
          im.boundingSphere = new THREE.Sphere(new THREE.Vector3((l.ax + l.bx) / 2, (l.by + l.ty) / 2, (l.az + l.bz) / 2), l.L * 0.55 + 60);
          im.frustumCulled = true;
          im.castShadow = shadows;
          this.group.add(im);
          return im;
        };
        d.chair = mk(l.kind === "gondola" ? cabinGeo(accent) : chairGeo(l, accent), this.mat, l.n);
        if (l.kind === "chair") d.bar = mk(barGeo(l), this.mat, l.n);
        if (l.kind === "gondola") { d.glass = mk(glassGeo(), this.glassMat, l.n); d.glass.castShadow = false; }
        d.riders = mk(rg, this.riderMat, l.n * l.seats);
        const col = new THREE.Color();
        for (let k = 0; k < l.n * l.seats; k++) { col.setHSL(hash2(k, l.id, 4), 0.65, 0.5); d.riders.setColorAt(k, col); }
        if (d.riders.instanceColor) d.riders.instanceColor.needsUpdate = true;
      }
      this.dyn.push(d);
    }
  }

  private signFor(l: Lift) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshStandardMaterial({ map: signTex(l), roughness: 0.7 }));
    liftXZ(l, l.kind === "carpet" ? -2 : 12, l.kind === "carpet" ? 3.2 : l.off + 5.2, xz);
    const side = l.kind === "carpet" ? 1 : 1;
    s.position.set(xz.x, l.by + (l.kind === "carpet" ? 2.2 : 5.4), xz.z);
    s.rotation.y = Math.atan2(l.latX * side, l.latZ * side);
    this.group.add(s);
    const post = new GB();
    post.cyl(xz.x, l.by, xz.z, xz.x, l.by + 3.6, xz.z, 0.07, 0.07, 6, "#555");
  }

  private buildCarpet(l: Lift, g: GB) {
    const yaw = Math.atan2(l.dx, l.dz), pitch = -Math.atan2(l.ty - l.by, l.L);
    const P = (s: number, lat: number) => { liftXZ(l, s, lat, xz); return [xz.x, xz.z]; };
    const mid = P(l.L / 2, 0);
    const my = (l.by + l.ty) / 2, len = Math.hypot(l.L, l.ty - l.by);
    for (const sg of [-1, 1]) {
      const p = P(l.L / 2, sg * 1.0);
      g.box(p[0], my + 0.3, p[1], 0.12, 0.6, len, "#cfd3d8", yaw, pitch);
    }
    g.box(mid[0], my - 0.12, mid[1], 2.2, 0.2, len, "#3a3e45", yaw, pitch);
    for (const s of [0, l.L]) {
      const p = P(s, 0), y = cableAt(l, s);
      g.box(p[0], y + 0.5, p[1], 2.2, 1.0, 1.4, "#555b63", yaw);
      g.box(p[0], y + 1.05, p[1], 2.3, 0.1, 1.5, "#e0701a", yaw);
    }
    for (let s = 6; s < l.L; s += 12) {
      const y = cableAt(l, s);
      for (const sg of [-1, 1]) { const p = P(s, sg * 1.25); g.box(p[0], y + 1.3, p[1], 0.12, 2.6, 0.12, "#8d949c"); }
      const p = P(s, 0);
      g.box(p[0], y + 2.6, p[1], 2.8, 0.1, 0.14, "#e0701a", yaw);
      g.box(p[0], y + 2.72, p[1], 2.8, 0.1, 0.14, "#f4f7fb", yaw);
    }
    // belt (own mesh with scrolling texture)
    const a = P(0, -0.85), b = P(0, 0.85), c = P(l.L, -0.85), d = P(l.L, 0.85);
    const geo = new THREE.BufferGeometry();
    const y0 = cableAt(l, 0) + 0.1, y1 = cableAt(l, l.L) + 0.1;
    geo.setAttribute("position", new THREE.Float32BufferAttribute([a[0], y0, a[1], b[0], y0, b[1], c[0], y1, c[1], d[0], y1, d[1]], 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    const vv = Math.hypot(l.L, l.ty - l.by) / 0.64;
    geo.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, vv, 1, vv], 2));
    geo.setIndex([0, 2, 1, 1, 2, 3]);
    const flip = (l.latX * 0 + 1);
    void flip;
    const bm = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: this.belt, roughness: 0.9, side: THREE.DoubleSide }));
    bm.receiveShadow = true;
    this.group.add(bm);
  }

  private buildLine(l: Lift, g: GB) {
    const yaw = Math.atan2(l.dx, l.dz);
    const P = (s: number, lat: number) => { liftXZ(l, s, lat, xz); return [xz.x, xz.z]; };
    const box = (s: number, lat: number, y: number, sl: number, sy: number, sw: number, color: string) => { const p = P(s, lat); g.box(p[0], y, p[1], sw, sy, sl, color, yaw); };
    const off = l.off, W = off + 4.4;
    for (const t of l.towers) {
      const top = t.cy - 0.55;
      g.cyl(t.x, t.gy - 1.2, t.z, t.x, top, t.z, 0.4, 0.2, 8, "#7d858f");
      const p = P(t.s, 0);
      g.box(p[0], t.cy - 0.5, p[1], off * 2 + 3, 0.3, 0.32, "#5d646d", yaw);
      for (const sg of [-1, 1]) {
        const q = P(t.s, sg * off);
        g.box(q[0], t.cy - 0.22, q[1], 0.5, 0.26, 1.5, "#2f3237", yaw);
        g.cyl(q[0], t.cy - 0.45, q[1], q[0], t.cy - 0.1, q[1], 0.05, 0.05, 5, "#2f3237");
      }
      g.box(t.x, t.gy + 0.1, t.z, 1.6, 0.5, 1.6, "#9a9a98", yaw);
      g.box(t.x, t.cy - 0.1, t.z, 0.4, 0.5, 0.4, "#e0701a");
    }
    for (const sg of [-1, 1]) {
      const pts: number[][] = [];
      for (let s = -2.5; s <= l.L + 2.5; s += 6) { const p = P(s, sg * off); pts.push([p[0], cableAt(l, s), p[1]]); }
      const p = P(l.L + 2.5, sg * off); pts.push([p[0], cableAt(l, l.L + 2.5), p[1]]);
      g.tube(pts, 0.035, 4, "#2a2c30");
    }
    for (const top of [false, true]) {
      const y0 = top ? l.ty : l.by, cy = y0 + STATION_Y;
      const dir = top ? 1 : -1;
      const e = top ? l.L : 0;
      const hc = e + dir * 8.25;
      box(hc, 0, y0 + (STATION_Y + 2.2) / 2, 11.5, STATION_Y + 2.2, (off + 2.6) * 2, "#59616b");
      box(hc, 0, cy + 1.25, 11.6, 0.35, (off + 2.7) * 2, "#e0701a");
      box(hc, 0, cy + 1.55, 11.7, 0.3, (off + 2.8) * 2, "#f4f7fb");
      const rc = e - dir * 9.75;
      box(rc, 0, y0 - 0.07, 24.5, 0.2, W * 2, "#8e949b");
      box(rc, 0, y0 + 5.7, 24.5, 0.3, W * 2 + 1, "#3b4048");
      box(rc, 0, y0 + 5.98, 24.5, 0.3, W * 2 + 0.6, "#f4f7fb");
      for (const s of [3, 18]) for (const sg of [-1, 1]) box(top ? l.L - s : s, sg * (W - 0.4), y0 + 2.9, 0.3, 5.8, 0.3, "#6d747d");
    }
    // load line stripe + queue rails
    box(l.sLoad, off + 1.6, l.by + 0.16, 0.5, 0.04, 6, "#f2c200");
    for (let k = 0; k < 4; k++) box(l.sLoad - 3 - k * 3.0, off + 5.2, l.by + 0.9, 0.08, 0.08, 6, "#d6382f");
  }

  private carrier(l: Lift, i: number, t: number, o: { x: number; y: number; z: number; yaw: number; s: number; side: number; sw: number }) {
    const u = uAt(l, i, t);
    pathAt(l, u, pp);
    const s = pp.s, wx = l.dx * pp.tx + l.latX * pp.tl, wz = l.dz * pp.tx + l.latZ * pp.tl;
    liftXZ(l, s, pp.lat, xz);
    o.x = xz.x; o.z = xz.z; o.y = cableAt(l, clamp(s, -6, l.L + 6));
    o.yaw = Math.atan2(wx, wz); o.s = s; o.side = pp.side;
    o.sw = clamp((speedAt(l, u) - l.vSlow) / (l.vLine - l.vSlow), 0, 1);
  }
  private cf = { x: 0, y: 0, z: 0, yaw: 0, s: 0, side: 0, sw: 0 };

  private carrierMatrix(l: Lift, i: number, t: number, out: THREE.Matrix4) {
    const c = this.cf;
    this.carrier(l, i, t, c);
    const a = c.sw * 0.045;
    dummy.position.set(c.x, c.y, c.z);
    dummy.rotation.set(Math.sin(t * 0.8 + i * 1.7) * a, c.yaw, Math.sin(t * 0.63 + i * 2.3) * a * 1.4, "YXZ");
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    out.copy(dummy.matrix);
  }

  /** world position of a seat top and chair yaw */
  seatWorld(l: Lift, i: number, t: number, seat: number, out: { x: number; y: number; z: number; yaw: number }) {
    this.carrierMatrix(l, i, t, mA);
    const sl = seatLocal(l, seat);
    vA.set(sl.x, -HANG + (l.kind === "gondola" ? 0.15 : 0.05), sl.z).applyMatrix4(mA);
    out.x = vA.x; out.y = vA.y; out.z = vA.z; out.yaw = this.cf.yaw + sl.yaw;
  }

  update(t: number, dt: number, cam: THREE.Vector3) {
    this.events.length = 0;
    const c = this.cf;
    for (const d of this.dyn) {
      const l = d.l;
      if (l.kind === "carpet") { this.belt.offset.y -= (l.vLine * dt) / 0.64 / this.dyn.filter((x) => x.l.kind === "carpet").length; continue; }
      const dx = (l.ax + l.bx) / 2 - cam.x, dz = (l.az + l.bz) / 2 - cam.z;
      const near = Math.hypot(dx, dz) < l.L * 0.5 + 1800;
      d.chair!.visible = d.riders!.visible = near;
      if (d.bar) d.bar.visible = near;
      if (d.glass) d.glass.visible = near;
      if (!near) continue;
      const ride = this.ride && this.ride.lift === l ? this.ride : null;
      for (let i = 0; i < l.n; i++) {
        this.carrierMatrix(l, i, t, mA);
        d.chair!.setMatrixAt(i, mA);
        if (d.glass) d.glass.setMatrixAt(i, mA);
        if (d.bar) {
          const s = c.s, down = c.side === 0 ? smoothstep(l.sLoad + 2, l.sLoad + 7, s) * (1 - smoothstep(l.sUnload - 6, l.sUnload, s)) : 0;
          mB.makeRotationX(-1.45 + 1.45 * down).setPosition(0, -2.6, -0.3);
          mC.copy(mA).multiply(mB);
          d.bar.setMatrixAt(i, mC);
        }
        const lap = Math.floor((t - (i * l.period) / l.n) / l.period);
        const vis = c.side === 0 ? smoothstep(l.sLoad - 0.5, l.sLoad + 2.5, c.s) * (1 - smoothstep(l.sUnload - 1, l.sUnload + 3, c.s)) : 0;
        for (let k = 0; k < l.seats; k++) {
          const idx = i * l.seats + k;
          let sc = hash2(i * 977 + lap, k, l.id) < 0.5 ? vis : 0;
          if (ride && ride.carrier === i && ride.lap === lap && ride.seat === k && ride.phase !== "walk" && ride.phase !== "wait") sc = 0;
          if (sc < 0.02) { mB.makeScale(0, 0, 0); d.riders!.setMatrixAt(idx, mB); continue; }
          const sl = seatLocal(l, k);
          mB.makeRotationY(sl.yaw).setPosition(sl.x, -HANG + (l.kind === "gondola" ? 0.15 : 0.05), sl.z);
          mC.copy(mA).multiply(mB).scale(vA.set(sc, sc, sc));
          d.riders!.setMatrixAt(idx, mC);
        }
      }
      for (const m of [d.chair!, d.bar, d.glass, d.riders]) if (m) m.instanceMatrix.needsUpdate = true;
      // tower clacks near the camera
      if (Math.hypot(dx, dz) < l.L * 0.5 + 220) {
        const dt2 = l.period / l.n;
        l.towers.forEach((tw, k) => {
          if (Math.hypot(tw.x - cam.x, tw.z - cam.z) > 140) return;
          const tUp = tTab(l, tw.s + 6);
          const n = Math.floor((t - tUp) / dt2);
          if (n !== d.lastTower[k]) { if (d.lastTower[k] !== 0) this.events.push({ name: "clack", x: tw.x, y: tw.cy, z: tw.z }); d.lastTower[k] = n; }
        });
      }
    }
  }

  // --------------------------------------------------------------- player interaction
  prompt(px: number, pz: number): { lift: Lift; text: string } | null {
    if (this.ride) return null;
    let best: Lift | null = null, bd = 1e9;
    for (const l of this.w.lifts) {
      if (l.kind === "carpet") liftXZ(l, 0, 0, xz); else liftXZ(l, l.sLoad - 1, l.off + 0.6, xz);
      const d = Math.hypot(xz.x - px, xz.z - pz);
      if (d < (l.kind === "carpet" ? 15 : 26) && d < bd) { bd = d; best = l; }
    }
    if (!best) return null;
    return { lift: best, text: `Press E to ride ${best.name}` };
  }

  begin(l: Lift) {
    this.ride = { lift: l, phase: "walk", carrier: -1, seat: l.kind === "gondola" ? 1 : Math.floor(l.seats / 2), lap: 0, timer: 0, sx: 0, sz: 0, sy: 0 };
  }

  cancel() { this.ride = null; }

  private seatPos = { x: 0, y: 0, z: 0, yaw: 0 };

  updateRide(dt: number, t: number, p: { x: number; y: number; z: number }, hipH: number, skis: boolean): RideOut | null {
    const r = this.ride;
    if (!r) return null;
    const l = r.lift, o = this.out, w = this.w;
    o.exit = undefined;
    r.timer += dt;
    const yawLine = Math.atan2(l.dx, l.dz);
    const moveTo = (tx: number, tz: number, sp: number) => {
      const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
      const st = Math.min(d, sp * dt);
      o.x = p.x + (dx / (d || 1)) * st; o.z = p.z + (dz / (d || 1)) * st; o.y = w.h(o.x, o.z);
      o.yaw = d > 0.3 ? Math.atan2(dx, dz) : yawLine;
      o.speed = st / dt;
      return d;
    };
    if (l.kind === "carpet") {
      if (r.phase === "walk") {
        liftXZ(l, 0.9, 0, xz);
        const d = moveTo(xz.x, xz.z, 3);
        o.mode = skis ? "ski" : "walk";
        if (d < 0.25) { r.phase = "carpet"; r.sx = 0.9; }
      } else {
        r.sx += l.vLine * dt;
        liftXZ(l, r.sx, 0, xz);
        o.x = xz.x; o.z = xz.z; o.y = cableAt(l, r.sx) + 0.1; o.yaw = yawLine; o.mode = "carpet"; o.speed = 0;
        if (r.sx >= l.L - 0.6) {
          o.exit = { vx: l.dx * 2.4, vz: l.dz * 2.4, yaw: yawLine };
          this.ride = null;
        }
      }
      return o;
    }
    o.exit = undefined;
    if (r.phase === "walk") {
      liftXZ(l, l.sLoad - 0.3, l.off, xz);
      const d = moveTo(xz.x, xz.z, 3.2);
      o.mode = skis ? "ski" : "walk";
      if (d < 0.3) { r.phase = "wait"; r.carrier = -1; r.timer = 0; }
    } else if (r.phase === "wait") {
      o.x = p.x; o.z = p.z; o.y = p.y; o.yaw = yawLine; o.mode = "stand"; o.speed = 0;
      if (r.carrier < 0) {
        let bi = -1, bs = -1e9;
        for (let i = 0; i < l.n; i++) {
          this.carrier(l, i, t, this.cf);
          if (this.cf.side === 0 && this.cf.s < l.sLoad - 2.2 && this.cf.s > l.sLoad - 10 && this.cf.s > bs) { bs = this.cf.s; bi = i; }
        }
        r.carrier = bi;
      } else {
        this.carrier(l, r.carrier, t, this.cf);
        if (this.cf.side === 0 && this.cf.s >= l.sLoad - 1.1) {
          r.phase = "mount"; r.timer = 0; r.lap = Math.floor((t - (r.carrier * l.period) / l.n) / l.period);
          r.sx = p.x; r.sz = p.z; r.sy = p.y;
          this.events.push({ name: "thud", x: p.x, y: p.y, z: p.z });
        } else if (this.cf.side !== 0 || this.cf.s > l.sLoad + 6) r.carrier = -1;
      }
    } else if (r.phase === "mount") {
      const dur = 1.35, k = clamp(r.timer / dur, 0, 1), e = k * k * (3 - 2 * k);
      this.seatWorld(l, r.carrier, t, r.seat, this.seatPos);
      const sp = this.seatPos;
      const adv = 1.2 * r.timer;
      const qx = r.sx + l.dx * adv, qz = r.sz + l.dz * adv;
      o.x = lerp(qx, sp.x, e); o.z = lerp(qz, sp.z, e);
      o.y = lerp(r.sy, sp.y + 0.1 - hipH, e * e) + Math.sin(k * Math.PI) * 0.22;
      o.yaw = sp.yaw; o.mode = "sit"; o.speed = 0;
      if (k >= 1) { r.phase = "ride"; this.events.push({ name: "bar", x: sp.x, y: sp.y, z: sp.z }); }
    } else if (r.phase === "ride") {
      this.seatWorld(l, r.carrier, t, r.seat, this.seatPos);
      const sp = this.seatPos;
      o.x = sp.x; o.z = sp.z; o.y = sp.y + 0.1 - hipH; o.yaw = sp.yaw; o.mode = "sit"; o.speed = 0;
      this.carrier(l, r.carrier, t, this.cf);
      if (this.cf.side === 0 && this.cf.s >= l.sUnload) { r.phase = "unload"; r.timer = 0; r.sx = sp.x; r.sy = sp.y; this.events.push({ name: "bar", x: sp.x, y: sp.y, z: sp.z }); }
    } else {
      const dur = 1.2, k = clamp(r.timer / dur, 0, 1), e = k * k * (3 - 2 * k);
      this.seatWorld(l, r.carrier, t, r.seat, this.seatPos);
      const sp = this.seatPos;
      const gx = sp.x + l.dx * 0.6 * r.timer, gz = sp.z + l.dz * 0.6 * r.timer, gy = w.h(gx, gz);
      o.x = lerp(sp.x, gx, e); o.z = lerp(sp.z, gz, e);
      o.y = lerp(sp.y + 0.1 - hipH, gy, e * e);
      o.yaw = sp.yaw; o.mode = k < 0.35 ? "sit" : "stand"; o.speed = 0;
      if (k >= 1) {
        const a = yawLine - 0.55;
        o.exit = { vx: Math.sin(a) * 2.6, vz: Math.cos(a) * 2.6, yaw: a };
        this.ride = null;
      }
    }
    return o;
  }

  /** nearest station for audio */
  nearestStation(px: number, pz: number): { x: number; y: number; z: number; d: number; carpet: boolean } | null {
    let best: { x: number; y: number; z: number; d: number; carpet: boolean } | null = null;
    for (const l of this.w.lifts) {
      for (const top of [false, true]) {
        const s = top ? l.L : 0;
        liftXZ(l, s, 0, xz);
        const d = Math.hypot(xz.x - px, xz.z - pz);
        if (!best || d < best.d) best = { x: xz.x, y: top ? l.ty : l.by, z: xz.z, d, carpet: l.kind === "carpet" };
      }
    }
    return best;
  }
}

function tTab(l: Lift, u: number) {
  const T = l.tTab, f = (u / l.loopLen) * (T.length - 1), i = Math.min(T.length - 2, Math.floor(f));
  return T[i] + (T[i + 1] - T[i]) * (f - i);
}
