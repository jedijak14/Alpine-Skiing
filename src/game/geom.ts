import * as THREE from "three";

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const cylCache = new Map<number, THREE.CylinderGeometry>();
function unitCyl(seg: number) {
  let g = cylCache.get(seg);
  if (!g) {
    g = new THREE.CylinderGeometry(1, 1, 1, seg, 1);
    cylCache.set(seg, g);
  }
  return g;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Matrix3();

/** Vertex-colored geometry accumulator used for towers, buildings, chairs, trees... */
export class GB {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  private c = new THREE.Color();

  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.ColorRepresentation, shade = 0) {
    const p = g.attributes.position, n = g.attributes.normal;
    const base = this.pos.length / 3;
    this.c.set(color);
    _n.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.pos.push(_v.x, _v.y, _v.z);
      _v.fromBufferAttribute(n, i).applyMatrix3(_n).normalize();
      this.nor.push(_v.x, _v.y, _v.z);
      const k = 1 + shade * (Math.random() - 0.5);
      this.col.push(this.c.r * k, this.c.g * k, this.c.b * k);
    }
    const ix = g.index!;
    for (let i = 0; i < ix.count; i++) this.idx.push(base + ix.getX(i));
  }
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: THREE.ColorRepresentation, yaw = 0, pitch = 0, roll = 0) {
    _e.set(pitch, yaw, roll, "YXZ");
    _q.setFromEuler(_e);
    _m.compose(_v.set(cx, cy, cz), _q, _s.set(sx, sy, sz));
    this.add(unitBox, _m, color);
  }
  cyl(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1: number, seg: number, color: THREE.ColorRepresentation) {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz) || 1e-4;
    _q.setFromUnitVectors(_up, new THREE.Vector3(dx / len, dy / len, dz / len));
    // scale radius varies: approximate by average and use matrix non-uniform scale on cone via separate geometry
    const g = r0 === r1 ? unitCyl(seg) : cone(seg, r0 / r1);
    _m.compose(_v.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), _q, _s.set(r1, len, r1));
    this.add(g, _m, color);
  }
  tube(pts: number[][], r: number, seg: number, color: THREE.ColorRepresentation) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      this.cyl(a[0], a[1], a[2], b[0], b[1], b[2], r, r, seg, color);
    }
  }
  tri(a: number[], b: number[], c: number[], color: THREE.ColorRepresentation) {
    const base = this.pos.length / 3;
    this.c.set(color);
    const ab = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const ac = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const nn = ab.cross(ac).normalize();
    for (const s of [1, -1]) {
      for (const p of [a, b, c]) {
        this.pos.push(p[0], p[1], p[2]);
        this.nor.push(nn.x * s, nn.y * s, nn.z * s);
        this.col.push(this.c.r, this.c.g, this.c.b);
      }
    }
    this.idx.push(base, base + 1, base + 2, base + 3, base + 5, base + 4);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

const coneCache = new Map<string, THREE.CylinderGeometry>();
function cone(seg: number, ratio: number) {
  const key = seg + ":" + ratio.toFixed(3);
  let g = coneCache.get(key);
  if (!g) {
    // top (+y end, toward x1) radius 1 -> r1; bottom (start) radius ratio -> r0
    g = new THREE.CylinderGeometry(1, ratio, 1, seg, 1);
    coneCache.set(key, g);
  }
  return g;
}

export function lambertVC(opts: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, ...opts });
}
