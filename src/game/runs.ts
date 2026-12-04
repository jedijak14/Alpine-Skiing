import type { World } from "./world";
import type { Run, Lift, Building } from "./types";
import { BASE_Y } from "./mountains";

const ADJ = ["Alpine", "Silver", "Hidden", "Lone", "Wild", "Crystal", "Frozen", "Eagle's", "Raven", "Cedar", "Granite", "Amber", "Velvet", "Thunder", "Whisper", "Copper", "Bluebird", "Golden", "Shadow", "Misty", "Northern", "Quiet", "Rolling", "Steep", "Sunny", "Winter", "Juniper", "Wolf", "Fox", "Bear", "Lynx", "Elk", "Marmot", "Falcon", "Ptarmigan", "Cinder", "Ember", "Aspen", "Birch", "Spruce"];
const NOUN = ["Ridge", "Chute", "Bowl", "Glade", "Gully", "Traverse", "Run", "Drop", "Line", "Pass", "Shoulder", "Face", "Couloir", "Meadow", "Trail", "Spur", "Slide", "Cornice", "Basin", "Hollow", "Rib", "Flats", "Roll", "Cruise", "Ramble", "Alley", "Express", "Plunge", "Fall", "Bluff", "Notch", "Saddle", "Gap", "Cut", "Lane", "Descent", "Parade", "Drift", "Rush", "Skyline"];

export const RUN_TARGET = 930;
const STEP = 10;

export function generateRuns(w: World, rng: () => number, lifts: Lift[]): Run[] {
  const hf = (x: number, z: number) => w.h(x, z);
  const lim = w.half - 140;
  const names: string[] = [];
  for (const a of ADJ) for (const n of NOUN) names.push(`${a} ${n}`);
  names.sort(() => rng() - 0.5);
  const runs: Run[] = [];
  const p80s: number[] = [];

  function trace(x0: number, z0: number, ease: number, side0: number, flip: number): number[] | null {
    let x = x0, z = z0, side = side0;
    const pts = [x, z];
    let dx = 0, dz = 0, since = 0, nextFlip = flip * (0.5 + rng());
    const ph = rng() * 6.28, wa = 0.1 + rng() * 0.25;
    const e = 8;
    for (let i = 0; i < 700; i++) {
      const gx = (hf(x + e, z) - hf(x - e, z)) / (2 * e), gz = (hf(x, z + e) - hf(x, z - e)) / (2 * e);
      const gl = Math.hypot(gx, gz);
      if (gl < 0.002 && i > 3) break;
      const fx = -gx / (gl || 1), fz = -gz / (gl || 1);
      const a = side * ease * 1.15 + Math.sin(i * 0.09 + ph) * wa;
      const c = Math.cos(a), s = Math.sin(a);
      const tx = fx * c - fz * s, tz = fx * s + fz * c;
      if (i === 0) { dx = tx; dz = tz; } else { dx = dx * 0.82 + tx * 0.18; dz = dz * 0.82 + tz * 0.18; }
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl; dz /= dl;
      let nx = x + dx * STEP, nz = z + dz * STEP;
      if (hf(nx, nz) > hf(x, z) + 1.2) { // climbing: swap side and follow the fall line
        side = -side; dx = fx; dz = fz; nx = x + dx * STEP; nz = z + dz * STEP;
        if (hf(nx, nz) > hf(x, z) + 4.5) break;
      }
      if (Math.abs(nx) > lim || Math.abs(nz) > lim) break;
      x = nx; z = nz;
      pts.push(x, z);
      since += STEP;
      if (since > nextFlip) { side = -side; since = 0; nextFlip = flip * (0.6 + 0.8 * rng()); }
      if (hf(x, z) < BASE_Y + 9) break;
      const n = pts.length / 2;
      if (n > 40 && hf(pts[(n - 40) * 2], pts[(n - 40) * 2 + 1]) - hf(x, z) < 1.5) break;
    }
    return pts.length / 2 >= 100 ? pts : null;
  }

  function finish(pts: number[], kind: Run["kind"]): Run {
    const n = pts.length / 2;
    const f = new Float32Array(pts);
    const sl: number[] = [];
    for (let i = 3; i < n; i++) {
      const dh = hf(pts[(i - 3) * 2], pts[(i - 3) * 2 + 1]) - hf(pts[i * 2], pts[i * 2 + 1]);
      sl.push((Math.atan2(Math.max(0, dh), STEP * 3) * 180) / Math.PI);
    }
    const sorted = [...sl].sort((a, b) => a - b);
    const p80 = sorted[Math.floor(sorted.length * 0.8)] || 0;
    const avg = sl.reduce((a, b) => a + b, 0) / Math.max(1, sl.length);
    p80s.push(p80);
    const diff = 0;
    return {
      id: runs.length, name: names[runs.length % names.length] + (runs.length >= names.length ? " II" : ""), kind, diff,
      pts: f, length: (n - 1) * STEP, drop: hf(pts[0], pts[1]) - hf(pts[(n - 1) * 2], pts[(n - 1) * 2 + 1]), avgSlope: avg, maxSlope: sorted[sorted.length - 1] || 0,
    };
  }

  // groomed trails from lift tops
  const tops = lifts.filter((l) => l.kind !== "carpet");
  const groomedTarget = w.def.groomedTarget ?? 170;
  const runTarget = w.def.runTarget ?? RUN_TARGET;
  let guard = 0;
  while (runs.length < groomedTarget && guard++ < 6000) {
    const l = tops[guard % tops.length];
    const sx = l.bx + l.dx * (14 + rng() * 26) + l.latX * (rng() - 0.5) * 50;
    const sz = l.bz + l.dz * (14 + rng() * 26) + l.latZ * (rng() - 0.5) * 50;
    const p = trace(sx, sz, 0.1 + rng() * 0.85, rng() < 0.5 ? 1 : -1, 220 + rng() * 220);
    if (p && p.length / 2 >= 140) runs.push(finish(p, "groomed"));
  }
  // glades, bowls and chutes everywhere else (front and back sides)
  guard = 0;
  while (runs.length < runTarget && guard++ < 40000) {
    let bx = 0, bz = 0, bh = -1;
    for (let k = 0; k < 2; k++) {
      const x = (rng() - 0.5) * lim * 1.9, z = (rng() - 0.5) * lim * 1.9, h = hf(x, z);
      const s = Math.abs(hf(x + 12, z) - h) / 12 + Math.abs(hf(x, z + 12) - h) / 12;
      if (h > 150 && s > 0.12 && s < 0.9 && h > bh) { bh = h; bx = x; bz = z; }
    }
    if (bh < 0) continue;
    const p = trace(bx, bz, rng() * rng() * 0.95, rng() < 0.5 ? 1 : -1, 150 + rng() * 260);
    if (p && p.length / 2 >= 110) runs.push(finish(p, bh > w.def.treeline ? "bowl" : "glade"));
  }
  // difficulty by rank so every mountain offers the full range
  const order = runs.map((_, i) => i).sort((a, b) => p80s[a] - p80s[b]);
  order.forEach((ri, rank) => { const q = rank / order.length; runs[ri].diff = q < 0.13 ? 0 : q < 0.42 ? 1 : q < 0.78 ? 2 : 3; });
  return runs;
}

/** Spatial hash for nearest-run lookup. */
export class RunIndex {
  cells = new Map<number, number[]>();
  constructor(public runs: Run[]) {
    for (const r of runs) {
      for (let i = 0; i < r.pts.length / 2; i++) {
        const k = this.key(r.pts[i * 2], r.pts[i * 2 + 1]);
        let a = this.cells.get(k);
        if (!a) this.cells.set(k, (a = []));
        a.push(r.id * 1024 + i);
      }
    }
  }
  key(x: number, z: number) { return (Math.floor(x / 48) + 128) * 512 + Math.floor(z / 48) + 128; }
  nearest(x: number, z: number): { run: Run; d: number } | null {
    let best: Run | null = null, bd = 1e9;
    const cx = Math.floor(x / 48), cz = Math.floor(z / 48);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = this.cells.get((cx + i + 128) * 512 + cz + j + 128);
      if (!a) continue;
      for (const v of a) {
        const r = this.runs[(v / 1024) | 0], idx = v & 1023;
        const d = Math.hypot(r.pts[idx * 2] - x, r.pts[idx * 2 + 1] - z) - (r.kind === "groomed" ? 12 : 0);
        if (d < bd && d < 6) { bd = d; best = r; }
      }
    }
    return best ? { run: best, d: bd } : null;
  }
  /** runs with a point near (x,z): returns packed ids (runId*1024+idx) */
  near(x: number, z: number, cellRadius: number): number[] {
    const out: number[] = [];
    const cx = Math.floor(x / 48), cz = Math.floor(z / 48);
    for (let i = -cellRadius; i <= cellRadius; i++) for (let j = -cellRadius; j <= cellRadius; j++) {
      const a = this.cells.get((cx + i + 128) * 512 + cz + j + 128);
      if (a) for (const v of a) out.push(v);
    }
    return out;
  }
}

export function paintMask(w: World, runs: Run[], lifts: Lift[], buildings: Building[], M: number) {
  const mk = () => { const c = document.createElement("canvas"); c.width = c.height = M; const x = c.getContext("2d")!; x.fillStyle = "#000"; x.fillRect(0, 0, M, M); x.lineCap = "round"; x.lineJoin = "round"; return x; };
  const cc = mk(), gc = mk();
  const k = M / (w.half * 2);
  const P = (x: number) => (x + w.half) * k;
  cc.strokeStyle = gc.strokeStyle = "#fff";
  gc.lineWidth = Math.max(1.5, 8 * k);
  cc.lineWidth = 28 * k;
  for (const r of runs) {
    const ctx = r.kind === "groomed" ? cc : gc;
    ctx.beginPath();
    for (let i = 0; i < r.pts.length / 2; i++) ctx[i ? "lineTo" : "moveTo"](P(r.pts[i * 2]), P(r.pts[i * 2 + 1]));
    ctx.stroke();
  }
  cc.lineWidth = 30 * k;
  for (const l of lifts) {
    cc.lineWidth = (l.kind === "carpet" ? 26 : 34) * k;
    cc.beginPath(); cc.moveTo(P(l.ax - l.dx * 14), P(l.az - l.dz * 14)); cc.lineTo(P(l.bx + l.dx * 16), P(l.bz + l.dz * 16)); cc.stroke();
    cc.beginPath(); cc.arc(P(l.ax + l.dx * 8), P(l.az + l.dz * 8), 30 * k, 0, 7); cc.fillStyle = "#fff"; cc.fill();
    cc.beginPath(); cc.arc(P(l.bx - l.dx * 8), P(l.bz - l.dz * 8), 30 * k, 0, 7); cc.fill();
  }
  cc.fillStyle = "#fff";
  for (const b of buildings) { cc.beginPath(); cc.arc(P(b.x), P(b.z), (b.kind === "lodge" ? 52 : 26) * k, 0, 7); cc.fill(); }
  for (const bs of w.def.bases) { cc.beginPath(); cc.arc(P(bs.x), P(bs.z), 90 * k, 0, 7); cc.fill(); }
  const rd = (ctx: CanvasRenderingContext2D) => {
    const d = ctx.getImageData(0, 0, M, M).data, o = new Uint8Array(M * M);
    for (let i = 0; i < M * M; i++) o[i] = d[i * 4];
    return o;
  };
  return { clear: rd(cc), glade: rd(gc) };
}
