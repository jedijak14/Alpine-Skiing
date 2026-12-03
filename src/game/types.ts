export interface Tower { s: number; x: number; z: number; gy: number; cy: number }

export interface Lift {
  id: number; name: string; kind: "carpet" | "chair" | "gondola";
  ax: number; az: number; bx: number; bz: number;
  dx: number; dz: number; latX: number; latZ: number;
  L: number; by: number; ty: number;
  towers: Tower[];
  cable: Float32Array; // cable (or belt) y along centre line at s = -6 + i
  off: number; seats: number; vLine: number; vSlow: number; spacing: number;
  loopLen: number; tTab: Float32Array; period: number; n: number;
  uBottom: number; uTop: number; sLoad: number; sUnload: number;
  width: number; hut?: boolean;
}

export type RunKind = "groomed" | "glade" | "bowl";
export interface Run {
  id: number; name: string; kind: RunKind; diff: 0 | 1 | 2 | 3;
  pts: Float32Array; length: number; drop: number; avgSlope: number; maxSlope: number;
}

export interface Building {
  id: number; name: string; kind: "lodge" | "hut";
  x: number; z: number; yaw: number; y: number; w: number; d: number;
  walls: number[][]; // local boxes x0,z0,x1,z1
  solid?: boolean; // non-enterable chalet
}

export type Stamp =
  | { t: "disc"; x: number; z: number; r0: number; r1: number; y: number }
  | { t: "strip"; x0: number; z0: number; y0: number; x1: number; z1: number; y1: number; hw: number; fw: number };

export const DIFF_NAMES = ["Green", "Blue", "Black", "Double Black"];
export const DIFF_COLORS = ["#3fbf6a", "#3b8ff0", "#2b2f3a", "#e0483f"];
export const DIFF_MAP_COLORS = ["#27c15b", "#2f86ff", "#14161d", "#ff3b30"];
