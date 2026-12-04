import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { clamp } from "./noise";

export interface Outfit {
  jacket: string; accent: string; pattern: number; pants: string;
  headwear: "helmet" | "beanie" | "visor"; helmet: string; goggle: string; gloves: string;
  neck: string; neckStyle: "gaiter" | "scarf"; boots: string; skis: string; skiAccent: string;
  backpack: boolean; pack: string; mask: string;
}
export const DEFAULT_OUTFIT: Outfit = {
  jacket: "#d6382f", accent: "#f4f4f2", pattern: 1, pants: "#23272f", headwear: "helmet", helmet: "#1c2230", goggle: "#3aa0ff",
  gloves: "#15171c", neck: "#f2b632", neckStyle: "scarf", boots: "#1b1d22", skis: "#1d4ed8", skiAccent: "#ffffff", backpack: false, pack: "#2a3a55", mask: "#17191e",
};

export interface Pose {
  thL: number; kL: number; thR: number; kR: number; splay: number; wedge: number;
  tp: number; tr: number; ty: number; hp: number; sL: number; eL: number; aL: number; sR: number; eR: number; aR: number; pt: number; hx: number;
}
export const newPose = (): Pose => ({ thL: 0.1, kL: 0.2, thR: 0.1, kR: 0.2, splay: 0, wedge: 0, tp: 0.1, tr: 0, ty: 0, hp: 0, sL: 0.1, eL: 0.4, aL: 0.2, sR: 0.1, eR: 0.4, aR: 0.2, pt: 0.15, hx: 0 });

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string, rough = 0.75, metal = 0.0) {
  const key = color + rough + metal;
  let m = matCache.get(key);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }); matCache.set(key, m); }
  return m;
}
const limb = (r: number, L: number) => new THREE.CapsuleGeometry(r, Math.max(0.001, L - 2 * r), 4, 12);
const roundBox = (w: number, h: number, d: number, r = 0.025) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) * 0.45));

function jacketTexture(base: string, accent: string, pattern: number) {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = base; g.fillRect(0, 0, 128, 128);
  g.fillStyle = accent;
  if (pattern === 1) { g.fillRect(0, 50, 128, 18); }
  else if (pattern === 2) { g.fillRect(0, 70, 128, 58); g.fillStyle = base; g.fillRect(0, 62, 128, 8); }
  else if (pattern === 3) {
    let s = 7;
    for (let i = 0; i < 160; i++) { s = (s * 16807) % 2147483647; const x = s % 128; s = (s * 16807) % 2147483647; const y = s % 128; g.globalAlpha = 0.55; g.beginPath(); g.arc(x, y, 3 + (s % 5), 0, 7); g.fill(); }
    g.globalAlpha = 1;
  } else if (pattern === 4) { for (let i = 0; i < 128; i += 32) g.fillRect(i, 0, 12, 128); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Verlet rope chains used for cloth (scarf tails, jacket hem). */
class Rope {
  p: THREE.Vector3[] = []; q: THREE.Vector3[] = [];
  constructor(public n: number, public seg: number, public drag = 2.2, public grav = 5) {
    for (let i = 0; i < n; i++) { this.p.push(new THREE.Vector3()); this.q.push(new THREE.Vector3()); }
  }
  reset(a: THREE.Vector3) { for (let i = 0; i < this.n; i++) { this.p[i].copy(a); this.q[i].copy(a); } }
  step(dt: number, anchor: THREE.Vector3, wind: THREE.Vector3, collide: (v: THREE.Vector3) => void) {
    this.p[0].copy(anchor); this.q[0].copy(anchor);
    const dt2 = dt * dt;
    for (let i = 1; i < this.n; i++) {
      const p = this.p[i], q = this.q[i];
      const vx = (p.x - q.x), vy = (p.y - q.y), vz = (p.z - q.z);
      q.copy(p);
      const rx = wind.x - vx / dt, ry = wind.y - vy / dt, rz = wind.z - vz / dt;
      p.x += vx * 0.985 + rx * this.drag * dt2;
      p.y += vy * 0.985 + ry * this.drag * dt2 - this.grav * dt2;
      p.z += vz * 0.985 + rz * this.drag * dt2;
    }
    for (let it = 0; it < 4; it++) {
      for (let i = 1; i < this.n; i++) {
        const a = this.p[i - 1], b = this.p[i];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1e-5, k = (d - this.seg) / d;
        if (i === 1) { b.x -= dx * k; b.y -= dy * k; b.z -= dz * k; }
        else { a.x += dx * k * 0.5; a.y += dy * k * 0.5; a.z += dz * k * 0.5; b.x -= dx * k * 0.5; b.y -= dy * k * 0.5; b.z -= dz * k * 0.5; }
      }
      this.p[0].copy(anchor);
      for (let i = 1; i < this.n; i++) collide(this.p[i]);
    }
  }
}

export class Avatar {
  group = new THREE.Group();
  root = new THREE.Group();
  clothGroup = new THREE.Group();
  hips!: THREE.Group; torso!: THREE.Group; head!: THREE.Group;
  legs: { hip: THREE.Group; knee: THREE.Group; ankle: THREE.Group; ski: THREE.Group; boot: THREE.Mesh }[] = [];
  arms: { sh: THREE.Group; el: THREE.Group; pole: THREE.Group }[] = [];
  pompom: THREE.Mesh | null = null;
  cur = newPose();
  target = newPose();
  rate = 9;
  skisOn = true;
  hipH = 0.95;
  phase = 0;
  private scarf: Rope[] = [];
  private scarfMesh: THREE.Mesh[] = [];
  private hem: Rope[] = [];
  private hemMesh: THREE.Mesh | null = null;
  private lastAnchor = new THREE.Vector3();
  private firstFrame = true;
  private hatVel = new THREE.Vector3();
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private mTorsoInv = new THREE.Matrix4();
  outfit: Outfit;

  constructor(outfit: Outfit) {
    this.outfit = outfit;
    this.group.add(this.root, this.clothGroup);
    this.build();
  }

  setOutfit(o: Outfit) { this.outfit = o; this.build(); }
  setSkis(on: boolean) { this.skisOn = on; for (const l of this.legs) l.ski.visible = on; }

  private clear() {
    for (const grp of [this.root, this.clothGroup]) {
      grp.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry) m.geometry.dispose(); });
      grp.clear();
    }
    this.legs = []; this.arms = []; this.scarf = []; this.scarfMesh = []; this.hem = []; this.hemMesh = null; this.pompom = null;
  }

  private build() {
    this.clear();
    const o = this.outfit;
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z); mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const jacketMat = new THREE.MeshStandardMaterial({ map: jacketTexture(o.jacket, o.accent, o.pattern), roughness: 0.62, metalness: 0 });
    const plainJacket = mat(o.jacket, 0.62);
    const pants = mat(o.pants, 0.7), boots = mat(o.boots, 0.5, 0.1), gloves = mat(o.gloves, 0.55), maskM = mat(o.mask, 0.9), neckM = mat(o.neck, 0.9);
    this.hips = new THREE.Group();
    this.root.add(this.hips);
    add(this.hips, new THREE.SphereGeometry(0.17, 16, 12), pants, 0, 0.0, 0).scale.set(1.12, 0.78, 0.86);
    // legs
    for (const sx of [1, -1]) {
      const hip = new THREE.Group(); hip.position.set(sx * 0.1, 0, 0);
      this.hips.add(hip);
      add(hip, limb(0.088, 0.46), pants, 0, -0.22, 0);
      const knee = new THREE.Group(); knee.position.y = -0.44; hip.add(knee);
      add(knee, limb(0.072, 0.46), pants, 0, -0.22, 0);
      const ankle = new THREE.Group(); ankle.position.y = -0.44; knee.add(ankle);
      const boot = add(ankle, roundBox(0.115, 0.17, 0.3), boots, 0, -0.03, 0.06);
      add(ankle, roundBox(0.12, 0.05, 0.12), mat(o.boots === "#ffffff" ? "#ddd" : "#555", 0.4), 0, 0.07, -0.01);
      const ski = new THREE.Group(); ski.position.y = -0.135; ankle.add(ski);
      const skiM = mat(o.skis, 0.35, 0.15), accM = mat(o.skiAccent, 0.4);
      add(ski, roundBox(0.095, 0.018, 1.45), skiM, 0, 0, 0.12);
      add(ski, roundBox(0.03, 0.004, 1.4), accM, 0, 0.011, 0.12);
      const tip = add(ski, roundBox(0.095, 0.018, 0.22), skiM, 0, 0.05, 0.9); tip.rotation.x = -0.35;
      const tail = add(ski, roundBox(0.095, 0.018, 0.12), skiM, 0, 0.025, -0.62); tail.rotation.x = 0.3;
      add(ski, roundBox(0.1, 0.045, 0.27), mat("#2b2e35", 0.5), 0, 0.03, 0.06);
      ski.visible = this.skisOn;
      this.legs.push({ hip, knee, ankle, ski, boot });
    }
    // torso
    this.torso = new THREE.Group(); this.torso.position.y = 0.04; this.hips.add(this.torso);
    add(this.torso, new THREE.CapsuleGeometry(0.17, 0.3, 6, 16), jacketMat, 0, 0.26, 0).scale.set(1.2, 1, 0.8);
    add(this.torso, new THREE.CylinderGeometry(0.075, 0.09, 0.09, 12), plainJacket, 0, 0.55, 0);
    const neck = add(this.torso, new THREE.TorusGeometry(0.085, 0.034, 8, 16), neckM, 0, o.neckStyle === "gaiter" ? 0.6 : 0.56, 0.0);
    neck.rotation.x = Math.PI / 2;
    if (o.neckStyle === "gaiter") add(this.torso, new THREE.CylinderGeometry(0.082, 0.092, 0.12, 14, 1, true), new THREE.MeshStandardMaterial({ color: o.neck, roughness: 0.9, side: THREE.DoubleSide }), 0, 0.62, 0);
    if (o.backpack) {
      add(this.torso, roundBox(0.3, 0.4, 0.16), mat(o.pack, 0.8), 0, 0.3, -0.2);
      add(this.torso, roundBox(0.22, 0.14, 0.05), mat(o.accent, 0.8), 0, 0.2, -0.29);
      for (const sx of [1, -1]) add(this.torso, roundBox(0.04, 0.4, 0.2), mat("#1b1b1f", 0.9), sx * 0.1, 0.36, -0.05).rotation.x = 0.12;
    }
    // head
    this.head = new THREE.Group(); this.head.position.y = 0.67; this.torso.add(this.head);
    add(this.head, new THREE.SphereGeometry(0.108, 20, 16), maskM, 0, 0, 0).scale.set(0.95, 1.05, 1.0);
    const lens = new THREE.MeshStandardMaterial({ color: o.goggle, roughness: 0.08, metalness: 0.9, envMapIntensity: 1.5 });
    const gog = add(this.head, new THREE.CapsuleGeometry(0.036, 0.1, 4, 10), lens, 0, 0.012, 0.088);
    gog.rotation.z = Math.PI / 2; gog.scale.set(1, 1, 0.6);
    const strap = add(this.head, new THREE.TorusGeometry(0.11, 0.013, 6, 24), mat("#101216", 0.6), 0, 0.012, 0);
    strap.rotation.x = Math.PI / 2;
    if (o.headwear === "beanie") {
      const cap = add(this.head, new THREE.SphereGeometry(0.122, 18, 12, 0, Math.PI * 2, 0, 1.62), mat(o.helmet, 0.95), 0, 0.012, -0.005);
      cap.scale.set(1, 1.18, 1.04);
      const cuff = add(this.head, new THREE.TorusGeometry(0.118, 0.024, 8, 20), mat(o.accent, 0.95), 0, 0.058, -0.005); cuff.rotation.x = Math.PI / 2; cuff.scale.set(1, 1.05, 1);
      this.pompom = add(this.head, new THREE.SphereGeometry(0.042, 10, 8), mat(o.accent, 1), 0, 0.165, 0);
    } else {
      const sh = add(this.head, new THREE.SphereGeometry(0.125, 22, 14, 0, Math.PI * 2, 0, 1.72), mat(o.helmet, 0.35, 0.12), 0, 0.02, -0.008);
      sh.scale.set(1, 1.02, 1.08);
      for (const sx of [1, -1]) add(this.head, new THREE.SphereGeometry(0.04, 8, 8), mat(o.helmet, 0.5), sx * 0.112, -0.015, -0.005).scale.set(0.5, 1, 1);
      if (o.headwear === "visor") add(this.head, roundBox(0.2, 0.01, 0.075), mat(o.helmet, 0.4), 0, 0.068, 0.125).rotation.x = -0.1;
      else add(this.head, roundBox(0.03, 0.012, 0.18), mat(o.accent, 0.5), 0, 0.147, -0.006);
    }
    // arms and poles
    for (const sx of [1, -1]) {
      const sh = new THREE.Group(); sh.position.set(sx * 0.225, 0.5, 0); this.torso.add(sh);
      add(sh, new THREE.SphereGeometry(0.064, 10, 8), plainJacket);
      add(sh, limb(0.058, 0.32), plainJacket, 0, -0.15, 0);
      const el = new THREE.Group(); el.position.y = -0.3; sh.add(el);
      add(el, limb(0.05, 0.3), plainJacket, 0, -0.13, 0);
      add(el, new THREE.CylinderGeometry(0.056, 0.056, 0.05, 10), mat(o.accent, 0.7), 0, -0.24, 0);
      add(el, new THREE.SphereGeometry(0.058, 10, 8), gloves, 0, -0.31, 0.01).scale.set(1, 1.15, 1.1);
      const pole = new THREE.Group(); pole.position.set(0, -0.3, 0.02); el.add(pole);
      add(pole, new THREE.CylinderGeometry(0.014, 0.014, 0.2, 6), mat("#222", 0.8), 0, 0.03, 0);
      add(pole, new THREE.CylinderGeometry(0.0075, 0.0075, 1.2, 6), mat("#7d838c", 0.3, 0.8), 0, -0.6, 0);
      const bk = add(pole, new THREE.TorusGeometry(0.04, 0.005, 5, 10), mat("#111", 0.8), 0, -1.12, 0); bk.rotation.x = Math.PI / 2;
      this.arms.push({ sh, el, pole });
    }
    // cloth: scarf tails
    this.scarf = []; this.hem = [];
    if (o.neckStyle === "scarf") {
      for (let i = 0; i < 2; i++) {
        const r = new Rope(8, 0.075, 2.6, 4.5);
        this.scarf.push(r);
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(16 * 3), 3));
        const idx: number[] = [];
        for (let k = 0; k < 7; k++) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        g.setIndex(idx);
        const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: o.neck, roughness: 0.9, side: THREE.DoubleSide }));
        m.frustumCulled = false; m.castShadow = true;
        this.scarfMesh.push(m); this.clothGroup.add(m);
      }
    }
    const HN = 12;
    for (let i = 0; i < HN; i++) this.hem.push(new Rope(3, 0.085, 1.8, 6));
    const hg = new THREE.BufferGeometry();
    hg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(HN * 3 * 3), 3));
    const hi: number[] = [];
    for (let i = 0; i < HN; i++) {
      const j = (i + 1) % HN;
      for (let k = 0; k < 2; k++) { const a = i * 3 + k, b = j * 3 + k; hi.push(a, b, a + 1, b, b + 1, a + 1); }
    }
    hg.setIndex(hi);
    this.hemMesh = new THREE.Mesh(hg, new THREE.MeshStandardMaterial({ color: o.jacket, roughness: 0.62, side: THREE.DoubleSide }));
    this.hemMesh.frustumCulled = false; this.hemMesh.castShadow = true;
    this.clothGroup.add(this.hemMesh);
    this.firstFrame = true;
  }

  private collideTorso = (v: THREE.Vector3) => {
    const l = this.v2.copy(v).applyMatrix4(this.mTorsoInv);
    if (l.y > -0.2 && l.y < 0.6) {
      const ax = 0.215, az = 0.165;
      const d = (l.x / ax) ** 2 + (l.z / az) ** 2;
      if (d < 1) {
        const k = 1 / Math.sqrt(Math.max(d, 1e-4));
        l.x *= k; l.z *= k;
        v.copy(l).applyMatrix4(this.torso.matrixWorld);
      }
    }
    // thighs / pelvis
    const hl = this.v2.copy(v).applyMatrix4(this.hipInv);
    if (hl.y < 0.02 && hl.y > -0.5) {
      const d = (hl.x / 0.2) ** 2 + (hl.z / 0.17) ** 2;
      if (d < 1) { const k = 1 / Math.sqrt(Math.max(d, 1e-4)); hl.x *= k; hl.z *= k; v.copy(hl).applyMatrix4(this.hips.matrixWorld); }
    }
  };
  private hipInv = new THREE.Matrix4();

  update(dt: number, wind: THREE.Vector3) {
    dt = Math.min(dt, 1 / 20);
    const c = this.cur, t = this.target, k = 1 - Math.exp(-this.rate * dt);
    for (const key of Object.keys(c) as (keyof Pose)[]) c[key] += (t[key] - c[key]) * k;
    const ank = this.skisOn ? 0.15 : 0.1;
    const ext = (th: number, kn: number) => 0.44 * Math.cos(th) + 0.44 * Math.cos(th - kn);
    this.hipH = Math.max(ext(c.thL, c.kL), ext(c.thR, c.kR)) + ank + 0.02;
    this.hips.position.set(c.hx, this.hipH, 0);
    this.legs.forEach((l, i) => {
      const th = i === 0 ? c.thL : c.thR, kn = i === 0 ? c.kL : c.kR, sg = i === 0 ? 1 : -1;
      l.hip.rotation.set(-th, 0, sg * c.splay);
      l.knee.rotation.x = kn;
      l.ankle.rotation.set(th - kn, 0, -sg * c.splay);
      l.ski.position.y = -(ank - 0.012);
      l.boot.position.y = -0.03 + (this.skisOn ? 0 : 0.0);
      l.ski.rotation.y = -sg * c.wedge;
    });
    this.torso.rotation.set(c.tp, c.ty, c.tr, "YXZ");
    this.head.rotation.x = c.hp;
    this.arms.forEach((a, i) => {
      const s = i === 0 ? c.sL : c.sR, e = i === 0 ? c.eL : c.eR, ab = i === 0 ? c.aL : c.aR, sg = i === 0 ? 1 : -1;
      a.sh.rotation.set(-s, 0, sg * ab);
      a.el.rotation.x = -e;
      a.pole.rotation.x = c.pt + s + e;
    });
    // ---- cloth (world space)
    this.root.updateMatrixWorld(true);
    this.mTorsoInv.copy(this.torso.matrixWorld).invert();
    this.hipInv.copy(this.hips.matrixWorld).invert();
    const a = this.v1.set(0, 0.3, 0).applyMatrix4(this.torso.matrixWorld);
    if (this.firstFrame || a.distanceTo(this.lastAnchor) > 4) {
      this.firstFrame = false;
      for (const r of [...this.scarf, ...this.hem]) r.reset(a);
    }
    this.lastAnchor.copy(a);
    const anc = new THREE.Vector3();
    this.scarf.forEach((r, i) => {
      anc.set(i ? -0.06 : 0.07, 0.54, -0.1).applyMatrix4(this.torso.matrixWorld);
      r.step(dt, anc, wind, this.collideTorso);
      const mesh = this.scarfMesh[i], pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const side = this.v2.set(1, 0, 0).transformDirection(this.torso.matrixWorld).multiplyScalar(0.04);
      for (let j = 0; j < r.n; j++) {
        const p = r.p[j], w = 0.5 + j * 0.03;
        pos.setXYZ(j * 2, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w);
        pos.setXYZ(j * 2 + 1, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w);
      }
      pos.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    });
    if (this.hemMesh) {
      const pos = this.hemMesh.geometry.attributes.position as THREE.BufferAttribute;
      this.hem.forEach((r, i) => {
        const ang = (i / this.hem.length) * Math.PI * 2;
        anc.set(Math.sin(ang) * 0.205, 0.0, Math.cos(ang) * 0.15).applyMatrix4(this.torso.matrixWorld);
        r.step(dt, anc, wind, this.collideTorso);
        for (let j = 0; j < 3; j++) pos.setXYZ(i * 3 + j, r.p[j].x, r.p[j].y, r.p[j].z);
      });
      pos.needsUpdate = true;
      this.hemMesh.geometry.computeVertexNormals();
    }
    if (this.pompom) {
      this.hatVel.multiplyScalar(0.9);
      this.pompom.position.set(0, 0.165 + Math.sin(this.phase * 0.5) * 0.002, 0);
    }
  }
}

export interface AnimState {
  mode: "ski" | "walk" | "sit" | "stand" | "carpet" | "crash";
  speed: number; turn: number; tuck: number; brake: number; pole: number; air: boolean; t: number; dt: number; lookPitch?: number;
}

export function animate(av: Avatar, s: AnimState) {
  const T = av.target;
  const sp = clamp(s.speed / 25, 0, 1);
  av.rate = 9;
  T.splay = 0; T.wedge = 0; T.ty = 0; T.tr = 0; T.hx = 0;
  if (s.mode === "ski" || s.mode === "carpet" || s.mode === "stand") {
    const still = s.mode !== "ski" || s.speed < 0.6;
    const tk = s.tuck;
    let th = (still ? 0.12 : 0.5 + sp * 0.12) + tk * 0.5 + s.brake * 0.1;
    let kn = (still ? 0.25 : 0.9 + sp * 0.2) + tk * 0.85 + s.brake * 0.15;
    if (s.air) { th += 0.25; kn += 0.55; }
    T.thL = T.thR = th; T.kL = T.kR = kn;
    T.thL += s.turn * 0.1; T.thR -= s.turn * 0.1;
    T.splay = s.brake * 0.22 + (still ? 0.04 : 0.02); T.wedge = s.brake * 0.42;
    T.tp = (still ? 0.06 : 0.3 + sp * 0.12) + tk * 0.8 - s.brake * 0.08;
    T.hp = -T.tp * 0.75;
    T.tr = -s.turn * 0.1; T.ty = s.turn * 0.28; T.hx = s.turn * 0.04;
    const swing = Math.sin(s.t * 5.5);
    if (s.pole > 0.05) {
      T.sL = 0.45 + 0.65 * swing * s.pole; T.sR = 0.45 - 0.65 * swing * s.pole;
      T.eL = 0.7; T.eR = 0.7; T.aL = T.aR = 0.2; T.pt = 0.9; T.tp += 0.12 * s.pole;
    } else if (tk > 0.4) {
      T.sL = T.sR = 1.0; T.eL = T.eR = 1.5; T.aL = T.aR = 0.12; T.pt = 1.3;
    } else if (still) {
      T.sL = T.sR = 0.12; T.eL = T.eR = 0.45; T.aL = T.aR = 0.22; T.pt = 0.12;
    } else {
      T.sL = T.sR = 0.5 + s.turn * 0.15; T.eL = T.eR = 0.75; T.aL = 0.38 + Math.max(0, s.turn) * 0.2; T.aR = 0.38 + Math.max(0, -s.turn) * 0.2; T.pt = 0.95;
      T.sL += s.brake * 0.2; T.sR += s.brake * 0.2; T.aL += s.brake * 0.2; T.aR += s.brake * 0.2;
    }
  } else if (s.mode === "walk") {
    const amp = clamp(s.speed / 3, 0, 1.4);
    av.phase += s.dt * (2.2 + s.speed * 1.5) * (amp > 0.05 ? 1 : 0);
    const ph = av.phase;
    const leg = (p: number) => ({ th: 0.55 * Math.sin(p) * amp + 0.04, k: 0.12 + 0.95 * Math.max(0, Math.cos(p)) * amp });
    const a = leg(ph), b = leg(ph + Math.PI);
    T.thL = a.th; T.kL = a.k; T.thR = b.th; T.kR = b.k;
    T.tp = 0.08 + amp * 0.12; T.hp = -0.05;
    T.sL = -0.5 * Math.sin(ph) * amp + 0.05; T.sR = 0.5 * Math.sin(ph) * amp + 0.05;
    T.eL = T.eR = 0.35 + amp * 0.3; T.aL = T.aR = 0.12; T.pt = 0.3;
    T.ty = 0.12 * Math.sin(ph) * amp;
    av.rate = 14;
  } else if (s.mode === "sit") {
    const t = s.t;
    T.thL = T.thR = 1.5; T.kL = 1.5 + 0.28 * Math.sin(t * 1.3); T.kR = 1.5 + 0.28 * Math.sin(t * 1.3 + 1.7);
    T.tp = -0.04; T.hp = 0.02 + (s.lookPitch ?? 0) * 0.3;
    T.sL = 0.35; T.sR = 0.35; T.eL = 1.0; T.eR = 1.0; T.aL = T.aR = 0.18; T.pt = 1.4;
    T.splay = 0.04;
    av.rate = 6;
  } else if (s.mode === "crash") {
    T.thL = 0.8; T.thR = 0.5; T.kL = 1.2; T.kR = 0.4; T.tp = 0.5; T.sL = 1.4; T.sR = 0.7; T.eL = 0.3; T.eR = 0.6; T.aL = T.aR = 0.9; T.pt = 0.2; T.hp = 0;
    av.rate = 14;
  }
}
