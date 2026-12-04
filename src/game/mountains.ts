import { Noise, smoothstep, lerp } from "./noise";
import hero1 from "../assets/m1.jpg";
import hero2 from "../assets/m2.jpg";
import hero3 from "../assets/m3.jpg";

export interface PeakDef { x: number; z: number; h: number; r: number; sharp: number }
export interface BaseDef { name: string; x: number; z: number }
export interface MountainDef {
  id: string; name: string; tagline: string; description: string; seed: number; image: string;
  peaks: PeakDef[]; bases: BaseDef[]; baseElev: number; treeline: number; crag: number;
  rock: [number, number, number]; lifts: number; defaultTime: number;
  /** How many runs / groomed trails to generate on this mountain. */
  runTarget: number; groomedTarget: number;
}

export const WORLD_SIZE = 6144;
export const EDGE_Y = 8;
export const BASE_Y = 22;

/**
 * Each mountain has a deliberately different layout so the trail maps
 * (and the skiing) feel like different resorts, not reskins:
 *  - Aurora: one broad volcano cone, bases south + west.
 *  - Kestrel: an east-west ridgeline of four peaks, bases at both ends.
 *  - Silverhorn: two sharp horns on a diagonal, bases north-west + south-east.
 */
export const MOUNTAINS: MountainDef[] = [
  {
    id: "aurora", name: "Aurora Peak", seed: 2027, image: hero1, baseElev: 1180, treeline: 540, crag: 300, lifts: 24, defaultTime: 7.2,
    runTarget: 860, groomedTarget: 175,
    tagline: "One colossal volcano, wide open bowls",
    description: "A single dominant cone with smooth, sweeping faces. Long groomed cruisers wrap the front, quiet glades hide on the west shoulder, and the summit bowl stays open all season.",
    peaks: [
      { x: 300, z: -100, h: 1550, r: 2600, sharp: 1.35 },
      { x: -1400, z: 500, h: 850, r: 1300, sharp: 1.2 },
      { x: 1500, z: 600, h: 800, r: 1250, sharp: 1.2 },
    ],
    bases: [{ name: "Aurora Village", x: 200, z: 2100 }, { name: "Westgate Base", x: -2100, z: 900 }],
    rock: [0.36, 0.32, 0.28],
  },
  {
    id: "kestrel", name: "Kestrel Ridge", seed: 5555, image: hero2, baseElev: 1420, treeline: 620, crag: 460, lifts: 30, defaultTime: 17.2,
    runTarget: 1160, groomedTarget: 230,
    tagline: "A four-peak ridgeline from end to end",
    description: "A broken east-west ridgeline with four distinct summits linked by traverses. Huge vertical, dense forests, and a remote valley at each end of the ridge.",
    peaks: [
      { x: -1900, z: -100, h: 1050, r: 1500, sharp: 1.3 },
      { x: -650, z: -350, h: 1280, r: 1650, sharp: 1.3 },
      { x: 650, z: -300, h: 1350, r: 1700, sharp: 1.3 },
      { x: 1900, z: -150, h: 1080, r: 1500, sharp: 1.3 },
    ],
    bases: [{ name: "Kestrel Lodge", x: -2300, z: 1400 }, { name: "Eastgate Base", x: 2300, z: 1300 }],
    rock: [0.38, 0.33, 0.26],
  },
  {
    id: "silverhorn", name: "Silverhorn", seed: 31337, image: hero3, baseElev: 1650, treeline: 500, crag: 640, lifts: 28, defaultTime: 12.3,
    runTarget: 990, groomedTarget: 200,
    tagline: "Twin horns and high alpine terrain",
    description: "Two jagged horns on a diagonal with serious vertical and exposed alpine lines. Wind-scoured ridges, tight chutes, and a high treeline for experts.",
    peaks: [
      { x: -900, z: -900, h: 1500, r: 1500, sharp: 1.0 },
      { x: 900, z: 300, h: 1420, r: 1450, sharp: 1.0 },
      { x: 200, z: -1600, h: 950, r: 1200, sharp: 1.1 },
    ],
    bases: [{ name: "Horn Hollow", x: -1900, z: -1900 }, { name: "Silver Creek", x: 1700, z: 1900 }],
    rock: [0.3, 0.32, 0.37],
  },
];

/** Look up a mountain by id, falling back to the first one for stale saves. */
export function getMountain(id: string): MountainDef {
  return MOUNTAINS.find((m) => m.id === id) ?? MOUNTAINS[0];
}

export function makeHeightFn(def: MountainDef) {
  const nz = new Noise(def.seed);
  const half = WORLD_SIZE / 2;
  return (x: number, z: number): number => {
    const wx = x + 420 * nz.n2(x / 2100 + 3.1, z / 2100);
    const wz = z + 420 * nz.n2(x / 2100, z / 2100 + 7.7);
    let acc = 0;
    for (const p of def.peaks) {
      const dx = wx - p.x, dz = wz - p.z;
      const d = Math.sqrt(dx * dx + dz * dz) / p.r;
      if (d >= 1) continue;
      const pr = Math.pow(1 - d, p.sharp) * p.h;
      acc += pr * pr * pr;
    }
    const m = Math.cbrt(acc) * 0.78;
    const hn = m / 1150;
    const fb = nz.fbm(wx / 600, wz / 600, 4);
    const rid = nz.ridged(wx / 800, wz / 800, 5);
    let h = m * (0.84 + 0.22 * fb) + hn * hn * rid * def.crag + nz.fbm(x / 140, z / 140, 3) * 7 * (0.3 + hn) + nz.n2(x / 36, z / 36) * 1.1;
    const em = 1 - smoothstep(0.4 * WORLD_SIZE, half, Math.max(Math.abs(x), Math.abs(z)));
    h = EDGE_Y + Math.max(0, h) * em;
    for (const b of def.bases) {
      const d = Math.hypot(x - b.x, z - b.z);
      const w = 1 - smoothstep(300, 900, d);
      if (w > 0) h = lerp(h, BASE_Y + nz.fbm(x / 90, z / 90, 2) * 1.6, w);
    }
    return h;
  };
}

/** Cheap shaded thumbnail of the terrain for menu cards. */
export function renderThumb(def: MountainDef, w = 220, h = 220): string {
  const f = makeHeightFn(def);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  const sx = WORLD_SIZE / w, sz = WORLD_SIZE / h;
  const hs = new Float32Array((w + 1) * (h + 1));
  for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) hs[j * (w + 1) + i] = f(-WORLD_SIZE / 2 + i * sx, -WORLD_SIZE / 2 + j * sz);
  const rk = def.rock;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * (w + 1) + i;
    const h0 = hs[k];
    const dx = hs[k + 1] - h0, dz = hs[k + w + 1] - h0;
    const slope = Math.hypot(dx, dz) / sx;
    const shade = Math.max(0.3, Math.min(1.25, 0.82 + (-dx * 0.7 - dz * 0.7) / 55));
    // snow -> rock with altitude and steepness, forest below the treeline
    let r = 236, g = 242, b = 250;
    const rf = smoothstep(0.55, 1.0, slope) * 0.85 + smoothstep(def.treeline + 260, def.treeline + 700, h0) * 0.35;
    r = lerp(r, rk[0] * 520, Math.min(1, rf)); g = lerp(g, rk[1] * 520, Math.min(1, rf)); b = lerp(b, rk[2] * 520, Math.min(1, rf));
    if (h0 < def.treeline - 40 && slope < 0.85) {
      const ff = smoothstep(def.treeline - 40, def.treeline - 220, h0) * 0.8;
      r = lerp(r, 70, ff); g = lerp(g, 108, ff); b = lerp(b, 92, ff);
    }
    const o = (j * w + i) * 4;
    img.data[o] = Math.min(255, r * shade); img.data[o + 1] = Math.min(255, g * shade); img.data[o + 2] = Math.min(255, b * shade); img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // mark the bases so each mountain's layout reads at a glance
  ctx.fillStyle = "#ff8a3d";
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  for (const b of def.bases) {
    const px = ((b.x + WORLD_SIZE / 2) / WORLD_SIZE) * w, py = ((b.z + WORLD_SIZE / 2) / WORLD_SIZE) * h;
    ctx.beginPath(); ctx.arc(px, py, 5, 0, 7); ctx.fill(); ctx.stroke();
  }
  return c.toDataURL("image/png");
}
