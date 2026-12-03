import * as THREE from "three";
import type { World } from "./world";
import { GB, lambertVC } from "./geom";
import { Noise, hash2, smoothstep, lerp, clamp, mulberry32 } from "./noise";

const CH_CELLS = 80;
const SEGS = [80, 40, 20, 10];
const TC = 192;

function snowTexture() {
  const S = 256, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const img = g.createImageData(S, S);
  const n = new Noise(5);
  const r = mulberry32(9);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const v = 0.86 + 0.07 * n.fbm(i / 18, j / 18, 3) + 0.04 * n.n2(i / 4, j / 4) + (r() > 0.992 ? 0.1 : 0) + (r() - 0.5) * 0.04;
    // tile seamlessly by blending noise coordinates is skipped; low contrast hides seams
    const o = (j * S + i) * 4, b = Math.min(255, v * 255);
    img.data[o] = b; img.data[o + 1] = b; img.data[o + 2] = Math.min(255, b + 4); img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function coniferGeo(detail: boolean) {
  const g = new GB();
  const seg = detail ? 7 : 5;
  g.cyl(0, 0, 0, 0, 2.4, 0, 0.3, 0.22, 5, "#4a3524");
  const tiers = detail ? 4 : 2;
  for (let t = 0; t < tiers; t++) {
    const y0 = 1.5 + t * (detail ? 2.1 : 3.6), r = (3.1 - t * (detail ? 0.7 : 1.0)) * (detail ? 1 : 1.12), H = (detail ? 3.7 : 5.6) - t * 0.2;
    g.cyl(0, y0, 0, 0, y0 + H, 0, r, 0.03, seg, "#1f4a30");
    g.cyl(0, y0 + H * 0.42, 0, 0, y0 + H + 0.05, 0, r * 0.58 + 0.12, 0.03, seg, "#eef3f8");
  }
  return g.build();
}

function rockGeo() {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  const n = new Noise(77);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.35 * n.n2(x * 2.1 + 5, y * 2.1 + z * 2.1);
    p.setXYZ(i, x * k * 1.2, y * k * 0.75, z * k);
  }
  g.computeVertexNormals();
  const nr = g.attributes.normal, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const snow = smoothstep(0.25, 0.6, nr.getY(i));
    col[i * 3] = lerp(0.36, 0.95, snow); col[i * 3 + 1] = lerp(0.34, 0.97, snow); col[i * 3 + 2] = lerp(0.34, 1, snow);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

interface ChunkRec { mesh: THREE.Mesh; lod: number; cx: number; cz: number; x: number; z: number }
interface TreeChunk { near: THREE.InstancedMesh; far: THREE.InstancedMesh; rocks: THREE.InstancedMesh | null; trees: Float32Array; cx: number; cz: number }

export class TerrainView {
  group = new THREE.Group();
  private chunks: ChunkRec[] = [];
  private mat: THREE.MeshStandardMaterial;
  private treeChunks = new Map<number, TreeChunk>();
  private nearGeo = coniferGeo(true);
  private farGeo = coniferGeo(false);
  private rockG = rockGeo();
  private treeMat = lambertVC({ roughness: 0.9 });
  private noise: Noise;
  private chunkSize: number;
  private lodTimer = 0;
  private queue: number[] = [];
  private tmp = { x: 0, y: 0, z: 0 };
  backdrop: THREE.Mesh;
  ground: THREE.Mesh;
  treeRadius = 1100;

  constructor(private w: World, quality: number, shadows: boolean) {
    this.noise = new Noise(w.def.seed + 99);
    this.chunkSize = CH_CELLS * w.cell;
    this.treeRadius = [650, 950, 1350][quality];
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: snowTexture(), roughness: 0.93, metalness: 0, side: THREE.DoubleSide });
    const n = w.N / CH_CELLS;
    for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
      m.position.set(-w.half + cx * this.chunkSize, 0, -w.half + cz * this.chunkSize);
      m.receiveShadow = shadows;
      m.frustumCulled = true;
      this.group.add(m);
      this.chunks.push({ mesh: m, lod: -1, cx, cz, x: m.position.x + this.chunkSize / 2, z: m.position.z + this.chunkSize / 2 });
    }
    const gm = new THREE.Mesh(new THREE.PlaneGeometry(90000, 90000), new THREE.MeshStandardMaterial({ color: "#dfe7f0", roughness: 1 }));
    gm.rotation.x = -Math.PI / 2; gm.position.y = 7.2;
    this.ground = gm; this.group.add(gm);
    this.backdrop = this.makeBackdrop();
    this.group.add(this.backdrop);
  }

  private makeBackdrop() {
    const nz = new Noise(this.w.def.seed + 5), segs = 720;
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const layers = [[11500, 800, 0], [15000, 1250, 1], [19500, 1650, 2]];
    for (const [R, amp, li] of layers) {
      const base = pos.length / 3;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const ridge = amp * (0.28 + 0.72 * nz.ridged(c * 3 + li * 11, s * 3 + li * 7, 5)) * (0.7 + 0.3 * nz.fbm(c * 6, s * 6, 2));
        for (const [y, cr, cg, cb] of [[-120, 1, 1, 1], [ridge * 0.5, 0.72, 0.76, 0.84], [ridge, 0.97, 0.98, 1]] as number[][]) {
          pos.push(c * R, y, s * R);
          col.push(cr, cg, cb);
        }
      }
      for (let i = 0; i < segs; i++) {
        const a = base + i * 3, b = a + 3;
        idx.push(a, b, a + 1, b, b + 1, a + 1, a + 1, b + 1, a + 2, b + 1, b + 2, a + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
    m.frustumCulled = false;
    return m;
  }

  setBackdropTint(c: THREE.Color) { (this.backdrop.material as THREE.MeshBasicMaterial).color.copy(c); }

  private colorAt(x: number, z: number, h: number, ny: number, out: number[]) {
    const w = this.w, def = w.def;
    const sl = (Math.acos(clamp(ny, 0, 1)) * 180) / Math.PI;
    const n = this.noise.n2(x / 23, z / 23) * 0.5 + this.noise.n2(x / 7, z / 7) * 0.3;
    let r = 0.94 + n * 0.03, g = 0.96 + n * 0.03, b = 1.0 + n * 0.02;
    const rock = clamp(smoothstep(41, 55, sl) + smoothstep(0.55, 0.95, h / w.maxH) * smoothstep(32, 46, sl) * 0.7, 0, 1);
    const rk = 0.85 + n * 0.5;
    r = lerp(r, def.rock[0] * rk, rock * 0.95); g = lerp(g, def.rock[1] * rk, rock * 0.95); b = lerp(b, def.rock[2] * rk, rock * 0.95);
    // concavity darkening
    const e = 7;
    const lap = (w.h(x + e, z) + w.h(x - e, z) + w.h(x, z + e) + w.h(x, z - e) - 4 * h) / (e * e);
    const ao = clamp(1 - lap * 4.5, 0.7, 1.08);
    const clear = w.clearAt(x, z) / 255;
    const forest = h < def.treeline - 60 && sl < 38 ? 1 - clear : 0;
    const f = 1 - 0.1 * forest;
    r *= ao * f; g *= ao * f; b *= (ao * 0.5 + 0.5) * (1 - 0.05 * forest);
    if (clear > 0.4) { r = lerp(r, 1.0, 0.5); g = lerp(g, 1.0, 0.5); b = lerp(b, 1.03, 0.5); }
    out[0] = r; out[1] = g; out[2] = b;
  }

  private buildChunkGeo(cx: number, cz: number, lod: number) {
    const w = this.w, segs = SEGS[lod], step = this.chunkSize / segs;
    const ox = -w.half + cx * this.chunkSize, oz = -w.half + cz * this.chunkSize;
    const V = (segs + 1) * (segs + 1), SK = (segs + 1) * 4;
    const pos = new Float32Array((V + SK) * 3), nor = new Float32Array((V + SK) * 3), col = new Float32Array((V + SK) * 3), uv = new Float32Array((V + SK) * 2);
    const c = [0, 0, 0], n = this.tmp;
    for (let j = 0; j <= segs; j++) for (let i = 0; i <= segs; i++) {
      const k = j * (segs + 1) + i, x = ox + i * step, z = oz + j * step, h = w.h(x, z);
      w.normal(x, z, n, Math.max(w.cell * 0.6, step * 0.5));
      this.colorAt(x, z, h, n.y, c);
      pos[k * 3] = i * step; pos[k * 3 + 1] = h; pos[k * 3 + 2] = j * step;
      nor[k * 3] = n.x; nor[k * 3 + 1] = n.y; nor[k * 3 + 2] = n.z;
      col[k * 3] = c[0]; col[k * 3 + 1] = c[1]; col[k * 3 + 2] = c[2];
      uv[k * 2] = x / 6; uv[k * 2 + 1] = z / 6;
    }
    const edge: number[] = [];
    for (let i = 0; i <= segs; i++) edge.push(i);
    for (let j = 1; j <= segs; j++) edge.push(j * (segs + 1) + segs);
    for (let i = segs - 1; i >= 0; i--) edge.push(segs * (segs + 1) + i);
    for (let j = segs - 1; j >= 1; j--) edge.push(j * (segs + 1));
    const idx: number[] = [];
    for (let j = 0; j < segs; j++) for (let i = 0; i < segs; i++) {
      const a = j * (segs + 1) + i, b = a + 1, cc = a + segs + 1, d = cc + 1;
      idx.push(a, cc, b, b, cc, d);
    }
    // skirts hide cracks between LODs
    const ring = edge.length;
    for (let e = 0; e < ring; e++) {
      const s = V + e, src = edge[e];
      pos[s * 3] = pos[src * 3]; pos[s * 3 + 1] = pos[src * 3 + 1] - 45; pos[s * 3 + 2] = pos[src * 3 + 2];
      nor[s * 3] = nor[src * 3]; nor[s * 3 + 1] = nor[src * 3 + 1]; nor[s * 3 + 2] = nor[src * 3 + 2];
      col[s * 3] = col[src * 3]; col[s * 3 + 1] = col[src * 3 + 1]; col[s * 3 + 2] = col[src * 3 + 2];
      uv[s * 2] = uv[src * 2]; uv[s * 2 + 1] = uv[src * 2 + 1];
    }
    for (let e = 0; e < ring; e++) {
      const a = edge[e], b = edge[(e + 1) % ring], sa = V + e, sb = V + ((e + 1) % ring);
      idx.push(a, b, sa, b, sb, sa);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }

  private buildTrees(cx: number, cz: number): TreeChunk {
    const w = this.w, def = w.def, ox = -w.half + cx * TC, oz = -w.half + cz * TC;
    const cell = 8, n = TC / cell;
    const dummy = new THREE.Object3D();
    const mats: THREE.Matrix4[] = [], tints: number[] = [], tp: number[] = [];
    const nr = this.tmp;
    for (let gz = 0; gz < n; gz++) for (let gx = 0; gx < n; gx++) {
      const sx = cx * n + gx, sz = cz * n + gz;
      const r1 = hash2(sx, sz, 11), r2 = hash2(sx, sz, 23), r3 = hash2(sx, sz, 37), r4 = hash2(sx, sz, 41);
      const x = ox + (gx + r1) * cell, z = oz + (gz + r2) * cell;
      if (Math.abs(x) > w.half - 40 || Math.abs(z) > w.half - 40) continue;
      const h = w.h(x, z);
      const tl = def.treeline * (0.88 + 0.24 * this.noise.n2(x / 700, z / 700));
      const dens = 1 - smoothstep(tl - 170, tl, h);
      if (dens <= 0.02 || h < 12) continue;
      if (w.clearAt(x, z) > 20 || w.gladeAt(x, z) > 20) continue;
      w.normal(x, z, nr, 5);
      if (nr.y < 0.78) continue;
      const f = 0.3 + 0.7 * smoothstep(-0.25, 0.45, this.noise.fbm(x / 240, z / 240, 3));
      if (r3 > dens * f * 0.78) continue;
      const s = (0.75 + r4 * 0.95) * (1 - 0.4 * smoothstep(tl - 220, tl, h));
      dummy.position.set(x, h - 0.3, z);
      dummy.rotation.set(0, r1 * 6.28, 0);
      dummy.scale.set(s * (0.9 + r2 * 0.25), s, s * (0.9 + r2 * 0.25));
      dummy.updateMatrix();
      mats.push(dummy.matrix.clone());
      tints.push(0.82 + r3 * 0.3, 0.9 + r4 * 0.15, 0.85 + r1 * 0.2);
      tp.push(x, z, 0.2 * s + 0.15);
    }
    const mk = (geo: THREE.BufferGeometry, count: number, cast: boolean) => {
      const m = new THREE.InstancedMesh(geo, this.treeMat, Math.max(1, count));
      m.count = count;
      m.castShadow = cast;
      m.frustumCulled = true;
      return m;
    };
    const near = mk(this.nearGeo, mats.length, true), far = mk(this.farGeo, mats.length, false);
    const col = new THREE.Color();
    mats.forEach((m, i) => {
      near.setMatrixAt(i, m); far.setMatrixAt(i, m);
      col.setRGB(tints[i * 3], tints[i * 3 + 1], tints[i * 3 + 2]);
      near.setColorAt(i, col); far.setColorAt(i, col);
    });
    near.instanceMatrix.needsUpdate = far.instanceMatrix.needsUpdate = true;
    if (near.instanceColor) near.instanceColor.needsUpdate = far.instanceColor!.needsUpdate = true;
    if (mats.length) { near.computeBoundingSphere(); far.computeBoundingSphere(); }
    // rocks
    const rm: THREE.Matrix4[] = [];
    for (let gz = 0; gz < TC / 16; gz++) for (let gx = 0; gx < TC / 16; gx++) {
      const sx = cx * (TC / 16) + gx, sz = cz * (TC / 16) + gz;
      const x = ox + (gx + hash2(sx, sz, 5)) * 16, z = oz + (gz + hash2(sx, sz, 6)) * 16;
      if (Math.abs(x) > w.half - 40 || Math.abs(z) > w.half - 40) continue;
      const h = w.h(x, z);
      if (w.clearAt(x, z) > 20) continue;
      const sl = w.slopeDeg(x, z);
      const p = (sl > 34 ? 0.5 : 0.04) * (0.3 + 0.7 * smoothstep(def.treeline - 250, def.treeline + 100, h));
      if (hash2(sx, sz, 7) > p) continue;
      const s = 0.8 + hash2(sx, sz, 8) * 3.8;
      dummy.position.set(x, h - s * 0.2, z);
      dummy.rotation.set(hash2(sx, sz, 9) * 0.5, hash2(sx, sz, 10) * 6.28, hash2(sx, sz, 12) * 0.5);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      rm.push(dummy.matrix.clone());
    }
    let rocks: THREE.InstancedMesh | null = null;
    if (rm.length) {
      rocks = new THREE.InstancedMesh(this.rockG, this.treeMat, rm.length);
      rm.forEach((m, i) => rocks!.setMatrixAt(i, m));
      rocks.instanceMatrix.needsUpdate = true;
      rocks.computeBoundingSphere();
      rocks.castShadow = true;
    }
    this.group.add(near, far);
    if (rocks) this.group.add(rocks);
    return { near, far, rocks, trees: new Float32Array(tp), cx, cz };
  }

  private disposeTrees(t: TreeChunk) {
    this.group.remove(t.near, t.far);
    t.near.dispose(); t.far.dispose();
    if (t.rocks) { this.group.remove(t.rocks); t.rocks.dispose(); }
  }

  /** callback for every tree trunk within radius r of (x,z) */
  treesNear(x: number, z: number, r: number, cb: (tx: number, tz: number, tr: number) => void) {
    const cx = Math.floor((x + this.w.half) / TC), cz = Math.floor((z + this.w.half) / TC);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const t = this.treeChunks.get((cx + i) * 1000 + cz + j);
      if (!t) continue;
      const a = t.trees;
      for (let k = 0; k < a.length; k += 3) {
        const dx = a[k] - x, dz = a[k + 1] - z;
        if (dx * dx + dz * dz < (r + a[k + 2]) * (r + a[k + 2])) cb(a[k], a[k + 1], a[k + 2]);
      }
    }
  }

  update(cam: THREE.Vector3, dt: number, budget = 2) {
    this.lodTimer -= dt;
    let built = 0;
    if (this.lodTimer <= 0) {
      this.lodTimer = 0.4;
      const want: { c: ChunkRec; lod: number; d: number }[] = [];
      for (const c of this.chunks) {
        const d = Math.hypot(c.x - cam.x, c.z - cam.z) - this.chunkSize * 0.5;
        const lod = d < 800 ? 0 : d < 1700 ? 1 : d < 3300 ? 2 : 3;
        if (lod !== c.lod) want.push({ c, lod, d });
      }
      want.sort((a, b) => a.d - b.d);
      this.pending = want;
      // trees
      const n = this.w.size / TC, ccx = Math.floor((cam.x + this.w.half) / TC), ccz = Math.floor((cam.z + this.w.half) / TC);
      const rad = Math.ceil(this.treeRadius / TC) + 1;
      const need: { k: number; d: number }[] = [];
      for (let i = -rad; i <= rad; i++) for (let j = -rad; j <= rad; j++) {
        const cx = ccx + i, cz = ccz + j;
        if (cx < 0 || cz < 0 || cx >= n || cz >= n) continue;
        const d = Math.hypot((cx + 0.5) * TC - this.w.half - cam.x, (cz + 0.5) * TC - this.w.half - cam.z);
        if (d < this.treeRadius + TC && !this.treeChunks.has(cx * 1000 + cz)) need.push({ k: cx * 1000 + cz, d });
      }
      need.sort((a, b) => a.d - b.d);
      this.queue = need.map((v) => v.k);
      for (const [k, t] of this.treeChunks) {
        const d = Math.hypot((t.cx + 0.5) * TC - this.w.half - cam.x, (t.cz + 0.5) * TC - this.w.half - cam.z);
        if (d > this.treeRadius + TC * 2) { this.disposeTrees(t); this.treeChunks.delete(k); }
        else {
          t.near.visible = d < Math.min(420, this.treeRadius * 0.55);
          t.far.visible = !t.near.visible;
        }
      }
    }
    while (this.pending.length && built < budget) {
      const p = this.pending.shift()!;
      p.c.mesh.geometry.dispose();
      p.c.mesh.geometry = this.buildChunkGeo(p.c.cx, p.c.cz, p.lod);
      p.c.lod = p.lod;
      built++;
    }
    let tb = 0;
    while (this.queue.length && tb < Math.max(1, budget - 1)) {
      const k = this.queue.shift()!;
      if (this.treeChunks.has(k)) continue;
      const cx = Math.floor(k / 1000), cz = k % 1000;
      const t = this.buildTrees(cx, cz);
      const d = Math.hypot((cx + 0.5) * TC - this.w.half - cam.x, (cz + 0.5) * TC - this.w.half - cam.z);
      t.near.visible = d < Math.min(420, this.treeRadius * 0.55); t.far.visible = !t.near.visible;
      this.treeChunks.set(k, t);
      tb++;
    }
  }
  private pending: { c: ChunkRec; lod: number; d: number }[] = [];
  /** force-build everything around a point (used while loading) */
  warm(cam: THREE.Vector3) {
    this.lodTimer = 0;
    this.update(cam, 0.01, 0);
    for (const p of this.pending) {
      p.c.mesh.geometry.dispose();
      p.c.mesh.geometry = this.buildChunkGeo(p.c.cx, p.c.cz, p.lod);
      p.c.lod = p.lod;
    }
    this.pending = [];
  }
  warmTrees(cam: THREE.Vector3, count: number) {
    this.lodTimer = 0;
    this.update(cam, 0.01, 0);
    let i = 0;
    while (this.queue.length && i++ < count) {
      const k = this.queue.shift()!;
      if (this.treeChunks.has(k)) continue;
      this.treeChunks.set(k, this.buildTrees(Math.floor(k / 1000), k % 1000));
    }
  }
}
