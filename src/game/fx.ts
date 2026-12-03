import * as THREE from "three";
import { GB, lambertVC } from "./geom";
import type { World } from "./world";
import { DIFF_COLORS } from "./types";

const VS = `attribute float aAlpha; attribute float aSize; uniform float uScale; varying float vA;
void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = aSize*uScale/max(0.5,-mv.z); vA = aAlpha; }`;
const FS = `uniform vec3 uTint; varying float vA; void main(){ vec2 d=gl_PointCoord-0.5; float a=smoothstep(0.5,0.05,length(d))*vA; if(a<0.01) discard; gl_FragColor=vec4(uTint,a); }`;

export class Spray {
  mesh: THREE.Points;
  private N = 420;
  private p = new Float32Array(this.N * 3);
  private v = new Float32Array(this.N * 3);
  private life = new Float32Array(this.N);
  private max = new Float32Array(this.N);
  private a = new Float32Array(this.N);
  private s = new Float32Array(this.N);
  private head = 0;
  private u = { uScale: { value: 600 }, uTint: { value: new THREE.Color(0.95, 0.97, 1) } };
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.p, 3));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(this.a, 1));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.s, 1));
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false }));
    this.mesh.frustumCulled = false;
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, n: number, spread = 1.5) {
    for (let k = 0; k < n; k++) {
      const i = this.head++ % this.N;
      this.p[i * 3] = x + (Math.random() - 0.5) * 0.4; this.p[i * 3 + 1] = y + 0.1; this.p[i * 3 + 2] = z + (Math.random() - 0.5) * 0.4;
      this.v[i * 3] = vx + (Math.random() - 0.5) * spread; this.v[i * 3 + 1] = vy + Math.random() * spread * 0.9; this.v[i * 3 + 2] = vz + (Math.random() - 0.5) * spread;
      this.max[i] = this.life[i] = 0.5 + Math.random() * 0.8;
      this.s[i] = 0.35 + Math.random() * 0.5;
    }
  }
  update(dt: number, tint: THREE.Color, scale: number) {
    this.u.uTint.value.copy(tint); this.u.uScale.value = scale;
    for (let i = 0; i < this.N; i++) {
      if (this.life[i] <= 0) { this.a[i] = 0; continue; }
      this.life[i] -= dt;
      this.v[i * 3 + 1] -= 4.5 * dt;
      const d = Math.exp(-2.2 * dt);
      this.v[i * 3] *= d; this.v[i * 3 + 2] *= d;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      const f = Math.max(0, this.life[i] / this.max[i]);
      this.a[i] = f * 0.55; this.s[i] += dt * 0.6;
    }
    const g = this.mesh.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** Ski tracks left in the snow: ring buffer of ribbon quads. */
export class Tracks {
  mesh: THREE.Mesh;
  private CAP = 900;
  private pos: Float32Array;
  private head = 0;
  private prev: { x: number; y: number; z: number; sx: number; sz: number }[] = [];
  constructor() {
    this.pos = new Float32Array(this.CAP * 2 * 4 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    const idx: number[] = [];
    for (let q = 0; q < this.CAP * 2; q++) idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4 + 1, q * 4 + 3, q * 4 + 2);
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ flatShading: true, color: "#8d9db5", transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
  }
  break() { this.prev = []; }
  add(ski: number, x: number, y: number, z: number, hx: number, hz: number, h: (x: number, z: number) => number) {
    const sx = -hz, sz = hx, p = this.prev[ski];
    if (p && Math.hypot(x - p.x, z - p.z) > 0.7) {
      if (Math.hypot(x - p.x, z - p.z) < 4) {
        const q = (this.head++ % (this.CAP * 2)) * 4, w = 0.045;
        const c = [p.x - p.sx * w, p.z - p.sz * w, p.x + p.sx * w, p.z + p.sz * w, x - sx * w, z - sz * w, x + sx * w, z + sz * w];
        for (let k = 0; k < 4; k++) {
          const cx = c[k * 2], cz = c[k * 2 + 1];
          this.pos[(q + k) * 3] = cx; this.pos[(q + k) * 3 + 1] = h(cx, cz) + 0.04; this.pos[(q + k) * 3 + 2] = cz;
        }
        (this.mesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      }
      this.prev[ski] = { x, y, z, sx, sz };
    } else if (!p) this.prev[ski] = { x, y, z, sx, sz };
  }
}

/** Trail head signs at the top of every groomed run. */
export class TrailSigns {
  mesh: THREE.Mesh;
  constructor(w: World) {
    const g = new GB();
    for (const r of w.runs) {
      if (r.kind !== "groomed") continue;
      const x0 = r.pts[0], z0 = r.pts[1], dx = r.pts[6] - x0, dz = r.pts[7] - z0, l = Math.hypot(dx, dz) || 1;
      const x = x0 - (dz / l) * 12, z = z0 + (dx / l) * 12, y = w.h(x, z), yaw = Math.atan2(dx, dz) + Math.PI;
      g.cyl(x, y, z, x, y + 3.2, z, 0.08, 0.08, 6, "#3a3f47");
      g.box(x, y + 2.7, z, 1.3, 1.3, 0.08, "#f4f7fb", yaw, 0, Math.PI / 4);
      g.box(x, y + 2.7, z, 1.0, 1.0, 0.1, DIFF_COLORS[r.diff], yaw, 0, Math.PI / 4);
      if (r.diff === 3) g.box(x, y + 2.7, z, 0.5, 0.5, 0.12, "#111", yaw, 0, Math.PI / 4);
    }
    this.mesh = new THREE.Mesh(g.build(), lambertVC({ roughness: 0.6 }));
    this.mesh.castShadow = true;
  }
}
