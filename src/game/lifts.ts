import type { World } from "./world";
import type { Lift, Stamp, Tower } from "./types";
import { BASE_Y } from "./mountains";
import { clamp, smoothstep } from "./noise";

export const STATION_Y = 3.95; // cable height above platform in terminals
export const HANG = 3.3; // grip to seat distance

export function cableAt(l: Lift, s: number) {
  const i = clamp(s + 6, 0, l.cable.length - 1.001);
  const k = Math.floor(i), f = i - k;
  return l.cable[k] * (1 - f) + l.cable[k + 1] * f;
}
export function liftXZ(l: Lift, s: number, lat: number, out: { x: number; z: number }) {
  out.x = l.ax + l.dx * s + l.latX * lat;
  out.z = l.az + l.dz * s + l.latZ * lat;
}

interface Geo { ax: number; az: number; dx: number; dz: number; L: number; by: number; ty: number }
const clearAt = (s: number, L: number) => 3.6 + 5.4 * smoothstep(26, 80, Math.min(s, L - s));

export function solveTowers(hf: (x: number, z: number) => number, g: Geo, maxH: number): { towers: Tower[]; cable: Float32Array } | null {
  const { ax, az, dx, dz, L, by, ty } = g;
  const lx = -dz, lz = dx;
  const sA = 26, sB = L - 26;
  const n = Math.max(1, Math.round((sB - sA) / 70));
  const S: number[] = [];
  for (let k = 0; k <= n; k++) S.push(sA + ((sB - sA) * k) / n);
  const gy = S.map((s) => hf(ax + dx * s, az + dz * s));
  const Y = S.map((_, k) => (k === 0 ? by + STATION_Y : k === n ? ty + STATION_Y : gy[k] + 11));
  const spans: { s: number; tm: number }[][] = [];
  for (let k = 0; k < n; k++) {
    const arr: { s: number; tm: number }[] = [];
    for (let s = S[k]; s <= S[k + 1] + 0.01; s += 4) {
      const x = ax + dx * s, z = az + dz * s;
      arr.push({ s, tm: Math.max(hf(x, z), hf(x + lx * 5, z + lz * 5), hf(x - lx * 5, z - lz * 5)) });
    }
    spans.push(arr);
  }
  for (let it = 0; it < 90; it++) {
    let moved = false;
    for (let k = 0; k < n; k++) {
      const len = S[k + 1] - S[k], sag = 0.012 * len;
      let worst = 0, wu = 0.5;
      for (const p of spans[k]) {
        const u = (p.s - S[k]) / len;
        const cy = Y[k] + (Y[k + 1] - Y[k]) * u - sag * 4 * u * (1 - u);
        const need = p.tm + clearAt(p.s, L) - cy;
        if (need > worst) { worst = need; wu = u; }
      }
      if (worst > 0.02) {
        const aM = k > 0, bM = k + 1 < n;
        if (aM && bM) { Y[k] += worst; Y[k + 1] += worst; }
        else if (aM) Y[k] += worst / Math.max(0.25, 1 - wu);
        else if (bM) Y[k + 1] += worst / Math.max(0.25, wu);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const towers: Tower[] = [];
  for (let k = 1; k < n; k++) {
    if (Y[k] - gy[k] > maxH) return null;
    towers.push({ s: S[k], x: ax + dx * S[k], z: az + dz * S[k], gy: gy[k], cy: Y[k] });
  }
  const cable = new Float32Array(Math.ceil(L) + 14);
  for (let i = 0; i < cable.length; i++) {
    const s = i - 6;
    if (s <= sA) cable[i] = by + STATION_Y;
    else if (s >= sB) cable[i] = ty + STATION_Y;
    else {
      let k = 0;
      while (k < n - 1 && s > S[k + 1]) k++;
      const len = S[k + 1] - S[k], u = (s - S[k]) / len;
      cable[i] = Y[k] + (Y[k + 1] - Y[k]) * u - 0.012 * len * 4 * u * (1 - u);
    }
  }
  return { towers, cable };
}

export function speedAt(l: Lift, u: number) {
  const d1 = Math.abs(u - l.uBottom), d2 = Math.abs(u - l.uTop);
  const d = Math.min(d1, l.loopLen - d1, d2, l.loopLen - d2);
  return l.vSlow + (l.vLine - l.vSlow) * smoothstep(26, 62, d);
}

export function buildLoop(l: Lift) {
  const LA = l.L + 12, arc = Math.PI * l.off;
  l.loopLen = 2 * LA + 2 * arc;
  l.uTop = LA + arc / 2;
  l.uBottom = 2 * LA + arc + arc / 2;
  const NS = Math.ceil(l.loopLen);
  l.tTab = new Float32Array(NS + 1);
  const ds = l.loopLen / NS;
  for (let i = 0; i < NS; i++) l.tTab[i + 1] = l.tTab[i] + ds / speedAt(l, (i + 0.5) * ds);
  l.period = l.tTab[NS];
  l.n = Math.max(2, Math.round((l.period * l.vLine) / l.spacing));
  l.sLoad = 8;
  l.sUnload = l.L - 12;
}

export function uAt(l: Lift, i: number, t: number) {
  let tau = (t - (i * l.period) / l.n) % l.period;
  if (tau < 0) tau += l.period;
  const T = l.tTab;
  let lo = 0, hi = T.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= tau) lo = m; else hi = m; }
  const f = (tau - T[lo]) / Math.max(1e-6, T[hi] - T[lo]);
  return ((lo + f) * l.loopLen) / (T.length - 1);
}

export interface PathPt { s: number; lat: number; tx: number; tl: number; side: number }
export function pathAt(l: Lift, u: number, o: PathPt) {
  const LA = l.L + 12, arc = Math.PI * l.off, off = l.off;
  if (u < LA) { o.s = u - 6; o.lat = off; o.tx = 1; o.tl = 0; o.side = 0; }
  else if (u < LA + arc) {
    const th = (u - LA) / off;
    o.s = l.L + 6 + off * Math.sin(th); o.lat = off * Math.cos(th); o.tx = Math.cos(th); o.tl = -Math.sin(th); o.side = 1;
  } else if (u < 2 * LA + arc) { o.s = l.L + 6 - (u - LA - arc); o.lat = -off; o.tx = -1; o.tl = 0; o.side = 2; }
  else {
    const th = (u - 2 * LA - arc) / off;
    o.s = -6 - off * Math.sin(th); o.lat = -off * Math.cos(th); o.tx = -Math.cos(th); o.tl = Math.sin(th); o.side = 3;
  }
}

// ---------------------------------------------------------------- planning
const NAME_A = ["Eagle", "Summit", "Sunrise", "Pine", "Crystal", "Meadow", "Glacier", "Aspen", "Moose", "Cirque", "Alpenglow", "Timber", "North Star", "Cascade", "Sapphire", "Larch", "Heron", "Bluebird", "Powder", "Granite", "Falcon", "Birch", "Ember", "Juniper", "Marmot", "Lynx", "Cedar", "Silver"];
const NAME_K: Record<string, string[]> = {
  chair: ["Express", "Chair", "Quad", "Six"],
  gondola: ["Gondola"],
};

function ptSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
function segInter(a: number[], b: number[]) {
  const o = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  return o(a[0], a[1], a[2], a[3], b[0], b[1]) !== o(a[0], a[1], a[2], a[3], b[2], b[3]) && o(b[0], b[1], b[2], b[3], a[0], a[1]) !== o(b[0], b[1], b[2], b[3], a[2], a[3]);
}
function segDist(a: number[], b: number[]) {
  if (segInter(a, b)) return 0;
  return Math.min(ptSeg(a[0], a[1], b[0], b[1], b[2], b[3]), ptSeg(a[2], a[3], b[0], b[1], b[2], b[3]), ptSeg(b[0], b[1], a[0], a[1], a[2], a[3]), ptSeg(b[2], b[3], a[0], a[1], a[2], a[3]));
}

interface Cand { ax: number; az: number; bx: number; bz: number; r: { by: number; ty: number; L: number; rise: number }; sc: number }

export function planLifts(w: World, rng: () => number) {
  const def = w.def;
  const hf = (x: number, z: number) => w.h(x, z);
  const lifts: Lift[] = [];
  const stamps: Stamp[] = [];
  const huts: { x: number; z: number; yaw: number }[] = [];
  const lim = w.half - 300;
  const inB = (x: number, z: number) => Math.abs(x) < lim && Math.abs(z) < lim;
  const slopeTan = (x: number, z: number, r: number) => {
    let m = 0;
    for (const [a, b] of [[r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, -r * 0.7]]) m = Math.max(m, Math.abs(hf(x + a, z + b) - hf(x, z)) / r);
    return m;
  };
  const platY = (x: number, z: number) => (hf(x, z) * 2 + hf(x + 8, z) + hf(x - 8, z) + hf(x, z + 8) + hf(x, z - 8)) / 6;
  const nameBag = [...NAME_A].sort(() => rng() - 0.5);
  let nameIdx = 0;
  const segs = () => lifts.map((l) => [l.ax, l.az, l.bx, l.bz]);

  function blank(kind: Lift["kind"], ax: number, az: number, bx: number, bz: number, by: number, ty: number): Lift {
    const L = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / L, dz = (bz - az) / L;
    const seats = kind === "gondola" ? 8 : rng() < 0.5 ? 4 : 6;
    return {
      id: lifts.length, name: "", kind, ax, az, bx, bz, dx, dz, latX: -dz, latZ: dx, L, by, ty, towers: [], cable: new Float32Array(0),
      off: kind === "carpet" ? 0 : kind === "gondola" ? 3.2 : seats === 6 ? 2.9 : 2.3, seats: kind === "carpet" ? 0 : seats,
      vLine: kind === "gondola" ? 9 : seats === 6 ? 8 : 7.5, vSlow: 1.2, spacing: kind === "gondola" ? 90 : seats === 6 ? 44 : 38,
      loopLen: 0, tTab: new Float32Array(0), period: 0, n: 0, uBottom: 0, uTop: 0, sLoad: 8, sUnload: L - 12, width: 1.7,
    };
  }

  function evalChair(ax: number, az: number, bx: number, bz: number, minL = 700): { by: number; ty: number; L: number; rise: number } | null {
    if (!inB(ax, az) || !inB(bx, bz)) return null;
    const L = Math.hypot(bx - ax, bz - az);
    if (L < minL || L > 2750) return null;
    const dx = (bx - ax) / L, dz = (bz - az) / L;
    const by = platY(ax + dx * 8, az + dz * 8), ty = platY(bx - dx * 8, bz - dz * 8);
    const rise = ty - by;
    if (rise < 140 || rise / L < 0.14 || rise / L > 0.52) return null;
    if (slopeTan(ax + dx * 8, az + dz * 8, 22) > 0.32) return null;
    const mine = [ax, az, bx, bz];
    for (const s of segs()) if (segDist(mine, s) < 70) return null;
    for (const b of def.bases) if (ptSeg(b.x, b.z, ax, az, bx, bz) < 95) return null;
    if (ty - hf(bx - dx * 110, bz - dz * 110) > 44) return null;
    if (slopeTan(bx - dx * 8, bz - dz * 8, 26) > 0.42) return null;
    const sol = solveTowers(hf, { ax, az, dx, dz, L, by, ty }, 52);
    if (!sol) return null;
    return { by, ty, L, rise };
  }

  function commit(kind: Lift["kind"], ax: number, az: number, bx: number, bz: number, by: number, ty: number, withHut: boolean): Lift | null {
    const l = blank(kind, ax, az, bx, bz, by, ty);
    const geo = { ax, az, dx: l.dx, dz: l.dz, L: l.L, by, ty };
    const sts: Stamp[] = [
      { t: "disc", x: ax + l.dx * 8, z: az + l.dz * 8, r0: 24, r1: 62, y: by },
      { t: "disc", x: bx - l.dx * 8, z: bz - l.dz * 8, r0: 26, r1: 72, y: ty },
    ];
    const snap = w.heights.slice();
    w.applyStamps(sts);
    if (!solveTowers(hf, geo, 46)) { w.heights.set(snap); return null; }
    const nm = nameBag[nameIdx++ % nameBag.length];
    l.name = `${nm} ${NAME_K[kind][Math.floor(rng() * NAME_K[kind].length)]}`;
    if (lifts.some((o) => o.name === l.name)) l.name += " II";
    lifts.push(l);
    if (withHut && huts.length < 8) {
      const sg = rng() < 0.5 ? 1 : -1;
      const hx = bx + l.latX * 46 * sg - l.dx * 6, hz = bz + l.latZ * 46 * sg - l.dz * 6;
      if (inB(hx, hz) && slopeTan(hx, hz, 16) < 0.5 && !segs().some((s) => ptSeg(hx, hz, s[0], s[1], s[2], s[3]) < 62 && s[0] !== ax)) {
        const snap2 = w.heights.slice();
        w.applyStamps([{ t: "disc", x: hx, z: hz, r0: 20, r1: 55, y: platY(hx, hz) }]);
        if (solveTowers(hf, geo, 46)) huts.push({ x: hx, z: hz, yaw: Math.atan2(bx - hx, bz - hz) });
        else w.heights.set(snap2);
      }
    }
    return l;
  }

  // ------- base lifts
  def.bases.forEach((b, bi) => {
    const nearest = [...def.peaks].sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z))[0];
    const dirP = Math.atan2(nearest.z - b.z, nearest.x - b.x);
    // bigger resorts get more base lifts, so each network differs
    const count = bi === 0 ? Math.max(5, Math.round(def.lifts * 0.52)) : Math.max(4, Math.round(def.lifts * 0.44));
    for (let n = 0; n < count; n++) {
      const cands: Cand[] = [];
      const gond = bi === 0 && n === 0;
      for (let at = 0; at < 48; at++) {
        const r = 125 + rng() * 150, a = dirP + (rng() - 0.5) * 2.4;
        const ax = b.x + Math.cos(a) * r, az = b.z + Math.sin(a) * r;
        for (let k = 0; k < 14; k++) {
          const ang = dirP + (rng() - 0.5) * 2.2, len = (gond ? 1550 : 900) + rng() * (gond ? 1200 : 1700);
          const bx = ax + Math.cos(ang) * len, bz = az + Math.sin(ang) * len;
          const r2 = evalChair(ax, az, bx, bz, gond ? 1500 : 800);
          if (!r2) continue;
          const sc = r2.rise * (0.6 + rng() * 0.8) + r2.L * 0.1;
          cands.push({ ax, az, bx, bz, r: r2, sc });
        }
      }
      cands.sort((a, b) => b.sc - a.sc);
      let ok = false;
      for (const c of cands.slice(0, 8)) if (commit(gond ? "gondola" : "chair", c.ax, c.az, c.bx, c.bz, c.r.by, c.r.ty, true)) { ok = true; break; }
      if (!ok && gond) for (const c of cands.slice(0, 8)) if (commit("chair", c.ax, c.az, c.bx, c.bz, c.r.by, c.r.ty, true)) break;
    }
  });

  // ------- upper mountain lifts
  const target = def.lifts;
  let tries = 0;
  while (lifts.length < target && tries < target * 16) {
    tries++;
    const pk = def.peaks[tries % def.peaks.length];
    let tx: number, tz: number;
    if (tries <= def.peaks.length) {
      tx = pk.x; tz = pk.z;
      let bh = -1, bxx = tx, bzz = tz;
      for (let i = 0; i < 160; i++) {
        const a = rng() * 6.283, r = Math.sqrt(rng()) * 300;
        const x = pk.x + Math.cos(a) * r, z = pk.z + Math.sin(a) * r, h = hf(x, z) - slopeTan(x, z, 30) * 40;
        if (h > bh) { bh = h; bxx = x; bzz = z; }
      }
      tx = bxx; tz = bzz;
    } else {
      const a = rng() * 6.283, r = Math.sqrt(rng()) * pk.r * 0.55;
      tx = pk.x + Math.cos(a) * r; tz = pk.z + Math.sin(a) * r;
      if (hf(tx, tz) < 240) continue;
    }
    const cands: Cand[] = [];
    for (let ai = 0; ai < 28; ai++) {
      const ang = (ai / 28) * 6.283 + rng() * 0.2;
      for (let li = 0; li < 8; li++) {
        const len = 800 + li * 270 + rng() * 120;
        const ax = tx - Math.cos(ang) * len * -1 * -1, az = tz - Math.sin(ang) * len * -1 * -1;
        const r2 = evalChair(ax, az, tx, tz);
        if (!r2) continue;
        let bonus = rng() * 120;
        for (const o of lifts) if (Math.hypot(o.bx - ax, o.bz - az) < 260) bonus += 450;
        for (const b of def.bases) if (Math.hypot(b.x - ax, b.z - az) < 400) bonus += 60;
        const sc = r2.rise * 0.4 + r2.L * 0.15 + bonus;
        cands.push({ ax, az, bx: tx, bz: tz, r: r2, sc });
      }
    }
    cands.sort((a, b) => b.sc - a.sc);
    for (const c of cands.slice(0, 8)) if (commit("chair", c.ax, c.az, c.bx, c.bz, c.r.by, c.r.ty, true)) break;
  }

  // ------- magic carpets
  function carpet(topX: number, topZ: number, ang: number, L: number, y1?: number, ignore = -1): boolean {
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const bx = topX - dx * L, bz = topZ - dz * L;
    if (!inB(bx, bz) || !inB(topX, topZ)) return false;
    const top = y1 ?? hf(topX, topZ);
    const slope = clamp((top - hf(bx, bz)) / L, 0.09, 0.2);
    const y0 = top - slope * L;
    const mine = [bx - dx * 10, bz - dz * 10, topX + dx * 10, topZ + dz * 10];
    for (const l of lifts) {
      if (l.id === ignore) continue;
      if (segDist(mine, [l.ax, l.az, l.bx, l.bz]) < (l.kind === "carpet" ? 14 : 30)) return false;
    }
    for (const b of def.bases) if (Math.hypot(b.x - topX, b.z - topZ) < 90 || ptSeg(b.x, b.z, bx, bz, topX, topZ) < 80) return false;
    const c = blank("carpet", bx, bz, topX, topZ, y0, top);
    c.vLine = 1.3; c.vSlow = 1.3; c.seats = 0;
    c.name = `${nameBag[nameIdx++ % nameBag.length]} Carpet`;
    lifts.push(c);
    w.applyStamps([
      { t: "strip", x0: bx - dx * 8, z0: bz - dz * 8, y0: y0 - slope * 8, x1: topX, z1: topZ, y1: top, hw: 3.2, fw: 13 },
      { t: "strip", x0: topX, z0: topZ, y0: top, x1: topX + dx * 16, z1: topZ + dz * 16, y1: top, hw: 4, fw: 12 },
    ]);
    return true;
  }
  def.bases.forEach((b, bi) => {
    const nearest = [...def.peaks].sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z))[0];
    const dirP = Math.atan2(nearest.z - b.z, nearest.x - b.x);
    let made = 0;
    for (let at = 0; at < 80 && made < (bi === 0 ? 3 : 2); at++) {
      const r = 330 + rng() * 170, a = dirP + (rng() - 0.5) * 1.8;
      const x = b.x + Math.cos(a) * r, z = b.z + Math.sin(a) * r;
      if (carpet(x, z, a + (rng() - 0.5) * 0.5, 75 + rng() * 55)) made++;
    }
  });
  const chairs = lifts.filter((l) => l.kind !== "carpet");
  let feeders = 0;
  for (const l of chairs) {
    if (feeders >= 7 || l.by < BASE_Y + 60) continue;
    const sg = rng() < 0.5 ? 1 : -1;
    const ang = Math.atan2(l.dz, l.dx);
    for (const side of [sg, -sg]) {
      const tx = l.ax + l.latX * 15 * side + l.dx * -2, tz = l.az + l.latZ * 15 * side + l.dz * -2;
      if (carpet(tx, tz, ang + (rng() - 0.5) * 0.1, 90, l.by, l.id)) { feeders++; break; }
    }
  }
  return { lifts, stamps, huts };
}

export function finishLifts(w: World, lifts: Lift[]) {
  const hf = (x: number, z: number) => w.h(x, z);
  for (const l of lifts) {
    if (l.kind === "carpet") {
      l.cable = new Float32Array(Math.ceil(l.L) + 14);
      for (let i = 0; i < l.cable.length; i++) l.cable[i] = l.by + (l.ty - l.by) * clamp((i - 6) / l.L, 0, 1);
      l.off = 0; l.period = 1; l.n = 0;
      continue;
    }
    const sol = solveTowers(hf, l, 1e9)!;
    l.towers = sol.towers;
    l.cable = sol.cable;
    buildLoop(l);
  }
}
