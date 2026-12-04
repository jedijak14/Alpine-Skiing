import { MountainDef, WORLD_SIZE, BASE_Y, makeHeightFn } from "./mountains";
import { mulberry32, smoothstep, lerp, clamp } from "./noise";
import { planLifts, finishLifts } from "./lifts";
import { generateRuns, RunIndex, paintMask } from "./runs";
import { planBuildings } from "./buildings";
import { DIFF_MAP_COLORS } from "./types";
import type { Lift, Run, Building, Stamp } from "./types";

export interface Spawn { id: string; name: string; x: number; z: number; yaw: number }

export class World {
  size = WORLD_SIZE;
  half = WORLD_SIZE / 2;
  N = 1280;
  cell = WORLD_SIZE / 1280;
  heights = new Float32Array(1281 * 1281);
  lifts: Lift[] = [];
  runs: Run[] = [];
  buildings: Building[] = [];
  runIndex!: RunIndex;
  M = 2048;
  maskClear = new Uint8Array(0);
  maskGlade = new Uint8Array(0);
  mapCanvas!: HTMLCanvasElement;
  spawns: Spawn[] = [];
  maxH = 0;

  constructor(public def: MountainDef) {}

  h(x: number, z: number): number {
    const N = this.N;
    let gx = (x + this.half) / this.cell, gz = (z + this.half) / this.cell;
    if (gx < 0) gx = 0; else if (gx > N - 0.0001) gx = N - 0.0001;
    if (gz < 0) gz = 0; else if (gz > N - 0.0001) gz = N - 0.0001;
    const i = gx | 0, j = gz | 0, fx = gx - i, fz = gz - j, W = N + 1, k = j * W + i, H = this.heights;
    const h00 = H[k], h10 = H[k + 1], h01 = H[k + W], h11 = H[k + W + 1];
    return fx + fz <= 1 ? h00 + fx * (h10 - h00) + fz * (h01 - h00) : h11 + (1 - fx) * (h01 - h11) + (1 - fz) * (h10 - h11);
  }
  normal(x: number, z: number, out: { x: number; y: number; z: number }, e = this.cell * 0.6) {
    const nx = this.h(x - e, z) - this.h(x + e, z), nz = this.h(x, z - e) - this.h(x, z + e), ny = 2 * e;
    const l = Math.hypot(nx, ny, nz);
    out.x = nx / l; out.y = ny / l; out.z = nz / l;
  }
  slopeDeg(x: number, z: number) {
    const e = 4;
    return (Math.atan(Math.hypot(this.h(x + e, z) - this.h(x - e, z), this.h(x, z + e) - this.h(x, z - e)) / (2 * e)) * 180) / Math.PI;
  }
  maskIdx(x: number, z: number) {
    const M = this.M, k = M / this.size;
    const i = clamp(Math.floor((x + this.half) * k), 0, M - 1), j = clamp(Math.floor((z + this.half) * k), 0, M - 1);
    return j * M + i;
  }
  clearAt(x: number, z: number) { return this.maskClear[this.maskIdx(x, z)]; }
  gladeAt(x: number, z: number) { return this.maskGlade[this.maskIdx(x, z)]; }

  applyStamps(stamps: Stamp[]) {
    const N = this.N, W = N + 1, c = this.cell, hf = this.half;
    for (const s of stamps) {
      let minX: number, maxX: number, minZ: number, maxZ: number;
      if (s.t === "disc") { minX = s.x - s.r1; maxX = s.x + s.r1; minZ = s.z - s.r1; maxZ = s.z + s.r1; }
      else { const r = s.hw + s.fw; minX = Math.min(s.x0, s.x1) - r; maxX = Math.max(s.x0, s.x1) + r; minZ = Math.min(s.z0, s.z1) - r; maxZ = Math.max(s.z0, s.z1) + r; }
      const i0 = clamp(Math.floor((minX + hf) / c), 0, N), i1 = clamp(Math.ceil((maxX + hf) / c), 0, N);
      const j0 = clamp(Math.floor((minZ + hf) / c), 0, N), j1 = clamp(Math.ceil((maxZ + hf) / c), 0, N);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = -hf + i * c, z = -hf + j * c, k = j * W + i;
        if (s.t === "disc") {
          const wgt = 1 - smoothstep(s.r0, s.r1, Math.hypot(x - s.x, z - s.z));
          if (wgt > 0) this.heights[k] = lerp(this.heights[k], s.y, wgt);
        } else {
          const dx = s.x1 - s.x0, dz = s.z1 - s.z0, l2 = dx * dx + dz * dz;
          const t = clamp(((x - s.x0) * dx + (z - s.z0) * dz) / l2, 0, 1);
          const d = Math.hypot(x - s.x0 - dx * t, z - s.z0 - dz * t);
          const wgt = 1 - smoothstep(s.hw, s.hw + s.fw, d);
          if (wgt > 0) this.heights[k] = lerp(this.heights[k], s.y0 + (s.y1 - s.y0) * t, wgt);
        }
      }
    }
  }

  async build(progress: (p: number, label: string) => void) {
    const tick = () => new Promise<void>((r) => setTimeout(r, 0));
    const raw = makeHeightFn(this.def);
    const { N, cell, half } = this;
    progress(0.02, "Shaping terrain");
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) this.heights[j * (N + 1) + i] = raw(-half + i * cell, -half + j * cell);
      if (j % 40 === 0) { progress(0.02 + 0.45 * (j / N), "Shaping terrain"); await tick(); }
    }
    const rng = mulberry32(this.def.seed * 7 + 3);
    progress(0.5, "Surveying lift lines");
    await tick();
    this.applyStamps(this.def.bases.map((b) => ({ t: "disc" as const, x: b.x, z: b.z, r0: 58, r1: 130, y: BASE_Y })));
    const plan = planLifts(this, rng);
    progress(0.6, "Grading platforms");
    await tick();
    this.lifts = plan.lifts;
    finishLifts(this, this.lifts);
    this.buildings = planBuildings(this, plan.huts);
    progress(0.68, "Cutting runs");
    await tick();
    this.runs = generateRuns(this, rng, this.lifts);
    this.runIndex = new RunIndex(this.runs);
    progress(0.8, "Clearing forest");
    await tick();
    const m = paintMask(this, this.runs, this.lifts, this.buildings, this.M);
    this.maskClear = m.clear; this.maskGlade = m.glade;
    for (let i = 0; i < this.heights.length; i += 7) if (this.heights[i] > this.maxH) this.maxH = this.heights[i];
    // spawns
    for (const b of this.buildings.filter((b) => b.kind === "lodge")) {
      const o = b.d / 2 + 11;
      this.spawns.push({ id: "base" + b.id, name: b.name, x: b.x + Math.sin(b.yaw) * o, z: b.z + Math.cos(b.yaw) * o, yaw: b.yaw });
    }
    const top = [...this.lifts].filter((l) => l.kind !== "carpet").sort((a, b) => b.ty - a.ty)[0];
    if (top) this.spawns.push({ id: "summit", name: `Summit - ${top.name}`, x: top.bx - top.dx * 16 + top.latX * 6, z: top.bz - top.dz * 16 + top.latZ * 6, yaw: Math.atan2(-top.dx, -top.dz) });
    progress(0.88, "Drawing trail map");
    await tick();
    this.renderMap(1536);
    progress(1, "Ready");
  }

  private renderMap(R: number) {
    const c = document.createElement("canvas");
    c.width = c.height = R;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(R, R);
    const k = this.size / R, tl = this.def.treeline;
    const rk = this.def.rock;
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
      const x = -this.half + (i + 0.5) * k, z = -this.half + (j + 0.5) * k;
      const h = this.h(x, z);
      const hx = this.h(x + k, z) - this.h(x - k, z), hz = this.h(x, z + k) - this.h(x, z - k);
      const sl = Math.hypot(hx, hz) / (2 * k);
      let sh = clamp(0.78 + (hx * 0.6 + hz * 0.8) * -0.5 / k * 1.4, 0.35, 1.2);
      let r = 236, g = 242, b = 250;
      const clear = this.maskClear[this.maskIdx(x, z)] > 100;
      if (h < tl - 40 && sl < 0.85 && !clear) { const f = smoothstep(tl - 40, tl - 220, h) * 0.8; r = lerp(r, 70, f); g = lerp(g, 108, f); b = lerp(b, 92, f); }
      const rf = smoothstep(0.75, 1.1, sl);
      r = lerp(r, rk[0] * 520, rf); g = lerp(g, rk[1] * 520, rf); b = lerp(b, rk[2] * 520, rf);
      if (Math.floor(h / 60) !== Math.floor((h + sl * k) / 60)) { r *= 0.8; g *= 0.84; b *= 0.9; }
      const o = (j * R + i) * 4;
      img.data[o] = Math.min(255, r * sh); img.data[o + 1] = Math.min(255, g * sh); img.data[o + 2] = Math.min(255, b * sh); img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    // Fine, quiet elevation contours keep the map legible when zoomed out and give
    // the local minimap a strong sense of ridges, bowls and fall lines.
    const samples = 64, pitch = R / samples, contourStep = 120;
    const terrain = new Float32Array((samples + 1) * (samples + 1));
    let minH = Infinity, maxH = -Infinity;
    for (let j = 0; j <= samples; j++) for (let i = 0; i <= samples; i++) {
      const h = this.h(-this.half + i * this.size / samples, -this.half + j * this.size / samples);
      terrain[j * (samples + 1) + i] = h; minH = Math.min(minH, h); maxH = Math.max(maxH, h);
    }
    ctx.save(); ctx.lineCap = "round"; ctx.lineWidth = 0.7;
    for (let level = Math.ceil(minH / contourStep) * contourStep; level < maxH; level += contourStep) {
      ctx.beginPath();
      ctx.strokeStyle = level % (contourStep * 2) === 0 ? "rgba(39,65,76,.27)" : "rgba(39,65,76,.15)";
      for (let j = 0; j < samples; j++) for (let i = 0; i < samples; i++) {
        const a = terrain[j * (samples + 1) + i], b = terrain[j * (samples + 1) + i + 1];
        const d = terrain[(j + 1) * (samples + 1) + i + 1], c0 = terrain[(j + 1) * (samples + 1) + i];
        const vals = [a, b, d, c0], corners: [number, number][] = [[i * pitch, j * pitch], [(i + 1) * pitch, j * pitch], [(i + 1) * pitch, (j + 1) * pitch], [i * pitch, (j + 1) * pitch]];
        const points: [number, number][] = [];
        for (let e = 0; e < 4; e++) {
          const n = (e + 1) & 3, h0 = vals[e], h1 = vals[n];
          if ((h0 < level) !== (h1 < level)) {
            const t = (level - h0) / (h1 - h0);
            points.push([corners[e][0] + (corners[n][0] - corners[e][0]) * t, corners[e][1] + (corners[n][1] - corners[e][1]) * t]);
          }
        }
        if (points.length >= 2) {
          ctx.moveTo(points[0][0], points[0][1]); ctx.lineTo(points[1][0], points[1][1]);
          if (points.length === 4) { ctx.moveTo(points[2][0], points[2][1]); ctx.lineTo(points[3][0], points[3][1]); }
        }
      }
      ctx.stroke();
    }
    ctx.restore();
    const P = (v: number) => (v + this.half) / k;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const pass of [0, 1]) for (const r of this.runs) {
      if ((r.kind === "groomed") !== (pass === 1)) continue;
      ctx.strokeStyle = DIFF_MAP_COLORS[r.diff];
      ctx.globalAlpha = pass ? 0.95 : 0.5;
      ctx.lineWidth = pass ? 3 : 1.1;
      ctx.beginPath();
      for (let i = 0; i < r.pts.length / 2; i += pass ? 1 : 2) ctx[i ? "lineTo" : "moveTo"](P(r.pts[i * 2]), P(r.pts[i * 2 + 1]));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const l of this.lifts) {
      ctx.strokeStyle = "#fff"; ctx.lineWidth = l.kind === "carpet" ? 5 : 6;
      ctx.beginPath(); ctx.moveTo(P(l.ax), P(l.az)); ctx.lineTo(P(l.bx), P(l.bz)); ctx.stroke();
      ctx.strokeStyle = l.kind === "carpet" ? "#d4249a" : l.kind === "gondola" ? "#e8890c" : "#111"; ctx.lineWidth = l.kind === "carpet" ? 2.5 : 3;
      ctx.stroke();
      ctx.fillStyle = "#111";
      for (const t of l.towers) ctx.fillRect(P(t.x) - 1, P(t.z) - 1, 2, 2);
      ctx.fillStyle = "#fff"; ctx.strokeStyle = "#111"; ctx.lineWidth = 2;
      for (const [x, z] of [[l.ax, l.az], [l.bx, l.bz]]) { ctx.beginPath(); ctx.arc(P(x), P(z), 4, 0, 7); ctx.fill(); ctx.stroke(); }
    }
    for (const b of this.buildings) {
      if (b.solid) continue;
      ctx.fillStyle = "#7a4a28"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
      const s = b.kind === "lodge" ? 12 : 8;
      ctx.fillRect(P(b.x) - s / 2, P(b.z) - s / 2, s, s); ctx.strokeRect(P(b.x) - s / 2, P(b.z) - s / 2, s, s);
    }
    this.mapCanvas = c;
  }
}
