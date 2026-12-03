import * as THREE from "three";
import { Avatar, animate, Outfit } from "./avatar";
import type { World } from "./world";
import type { TerrainView } from "./terrainView";
import type { BuildingSet } from "./buildings";
import type { LiftSystem } from "./liftView";
import type { AudioEngine } from "./audio";
import { clamp, lerp, angleDiff } from "./noise";

export interface Ctx {
  world: World; terrain: TerrainView; buildings: BuildingSet; lifts: LiftSystem; audio: AudioEngine; t: number; wind: THREE.Vector3;
  toast: (s: string) => void; dropSkis: (x: number, y: number, z: number, yaw: number) => void; pickSkis: () => void;
}
export interface InputState {
  turn: number; fwd: number; side: number; push: boolean; tuck: boolean; brake: boolean; jump: boolean; dx: number; dy: number; wheel: number;
}

const G = 9.81;
const N = { x: 0, y: 1, z: 0 };
const _up = new THREE.Vector3(0, 1, 0);
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

export class Player {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0;
  mode: "ski" | "walk" | "lift" | "crash" = "walk";
  skisOn = false;
  grounded = true;
  avatar: Avatar;
  camYaw = 0; camPitch = 0.28; camDist = 5.2;
  fp = false;
  free = false;
  freePos = new THREE.Vector3();
  lookIdle = 0;
  turn = 0; tuck = 0; brake = 0; pole = 0;
  speed = 0; carve = 0;
  crashT = 0;
  insideName: string | null = null;
  private nS = new THREE.Vector3(0, 1, 0);
  private stepAcc = 0;
  private camPos = new THREE.Vector3();
  private camInit = false;
  private animT = 0;
  private rideMode: "walk" | "ski" | "sit" | "stand" | "carpet" = "stand";
  private jumpHeld = false;
  fov = 70;
  sens = 1;
  lastSpeedLand = 0;
  tmpRoll = 0;

  constructor(public camera: THREE.PerspectiveCamera, outfit: Outfit) {
    this.avatar = new Avatar(outfit);
  }

  place(x: number, z: number, yaw: number, skis: boolean, ctx: Ctx) {
    this.pos.set(x, ctx.world.h(x, z), z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw; this.camYaw = yaw;
    this.setSkis(skis, ctx, true);
    this.mode = skis ? "ski" : "walk";
    this.grounded = true; this.crashT = 0;
    ctx.lifts.cancel();
    this.avatar.setSkis(skis);
    this.camInit = false;
  }

  setSkis(on: boolean, ctx: Ctx, silent = false) {
    this.skisOn = on;
    this.avatar.setSkis(on);
    if (on) { ctx.pickSkis(); if (!silent) ctx.audio.play("bar", undefined, 0.6); }
    else if (!silent) { ctx.dropSkis(this.pos.x + Math.sin(this.yaw) * 0.8, this.pos.y, this.pos.z + Math.cos(this.yaw) * 0.8, this.yaw); ctx.audio.play("thud", undefined, 0.7); }
  }

  toggleSkis(ctx: Ctx) {
    if (this.mode === "lift" || this.mode === "crash") return;
    if (this.skisOn) {
      if (this.speed > 4) { ctx.toast("Slow down to take off your skis"); return; }
      this.setSkis(false, ctx);
      this.mode = "walk";
      this.vel.multiplyScalar(0.2);
      ctx.toast("Skis off");
    } else {
      this.setSkis(true, ctx);
      this.mode = "ski";
      ctx.toast("Skis on");
    }
  }

  interact(ctx: Ctx) {
    if (this.mode === "lift" || this.mode === "crash") return;
    const pr = ctx.lifts.prompt(this.pos.x, this.pos.z);
    if (pr) { ctx.lifts.begin(pr.lift); this.mode = "lift"; this.vel.set(0, 0, 0); this.rideMode = "stand"; return; }
    if (ctx.buildings.nearDoor(this.pos.x, this.pos.z) && this.skisOn) ctx.toast("Take off your skis (X) to enter the lodge");
  }

  recover(ctx: Ctx) {
    ctx.lifts.cancel();
    this.pos.y = ctx.world.h(this.pos.x, this.pos.z);
    this.vel.set(0, 0, 0); this.crashT = 0; this.grounded = true;
    this.mode = this.skisOn ? "ski" : "walk";
  }

  prompt(ctx: Ctx): string | null {
    if (this.mode === "lift") return ctx.lifts.ride && ctx.lifts.ride.phase === "wait" ? "Waiting for the next chair..." : null;
    if (this.mode === "crash") return null;
    const p = ctx.lifts.prompt(this.pos.x, this.pos.z);
    if (p) return p.text;
    if (this.skisOn && ctx.buildings.nearDoor(this.pos.x, this.pos.z)) return "Press X to take off your skis";
    return null;
  }

  private crash(ctx: Ctx, force = 1) {
    if (this.mode === "crash") return;
    this.mode = "crash"; this.crashT = 0;
    ctx.audio.play("crash", undefined, Math.min(1, 0.5 + force * 0.5));
    ctx.toast("Wipeout!");
  }

  update(dt: number, I: InputState, ctx: Ctx) {
    const w = ctx.world;
    this.animT += dt;
    // ------ look
    const sens = 0.0024 * this.sens;
    this.camYaw -= I.dx * sens; this.camPitch = clamp(this.camPitch + I.dy * sens, -1.35, 1.45);
    if (I.dx || I.dy) this.lookIdle = 0; else this.lookIdle += dt;
    this.camDist = clamp(this.camDist * (1 + I.wheel * 0.0012), 2.2, 16);
    if (this.free) { this.updateFree(dt, I); return; }

    let animMode: "ski" | "walk" | "sit" | "stand" | "carpet" | "crash" = "stand";
    const sp0 = Math.hypot(this.vel.x, this.vel.z);
    if (this.mode === "ski") {
      this.turn += (I.turn - this.turn) * (1 - Math.exp(-7 * dt));
      this.tuck += ((I.tuck ? 1 : 0) - this.tuck) * (1 - Math.exp(-5 * dt));
      this.brake += ((I.brake ? 1 : 0) - this.brake) * (1 - Math.exp(-8 * dt));
      this.pole += ((I.push && sp0 < 9 ? 1 : 0) - this.pole) * (1 - Math.exp(-6 * dt));
      const steps = Math.max(1, Math.ceil(dt / (1 / 100)));
      const sdt = dt / steps;
      for (let i = 0; i < steps; i++) this.skiStep(sdt, I, ctx);
      this.postMove(ctx);
      animMode = "ski";
    } else if (this.mode === "walk") {
      this.walk(dt, I, ctx);
      this.postMove(ctx);
      animMode = "walk";
    } else if (this.mode === "crash") {
      this.crashT += dt;
      const sp = Math.hypot(this.vel.x, this.vel.z);
      if (sp > 0.01) {
        const k = Math.max(0, sp - 5 * dt) / sp;
        this.vel.x *= k; this.vel.z *= k;
        this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
        this.vel.y = 0;
      }
      this.pos.y = w.h(this.pos.x, this.pos.z);
      this.speed = Math.hypot(this.vel.x, this.vel.z);
      if (this.crashT > 3.2) { this.mode = this.skisOn ? "ski" : "walk"; this.tuck = this.brake = 0; }
      animMode = "crash";
    } else {
      const out = ctx.lifts.updateRide(dt, ctx.t, this.pos, this.avatar.hipH, this.skisOn);
      if (out) {
        this.pos.set(out.x, out.y, out.z); this.yaw = out.yaw; this.rideMode = out.mode;
        this.speed = out.speed; this.vel.set(0, 0, 0);
        if (out.exit) {
          this.vel.set(out.exit.vx, 0, out.exit.vz); this.yaw = out.exit.yaw;
          this.mode = this.skisOn ? "ski" : "walk"; this.grounded = true;
          this.camInit = true;
        }
        if (out.mode === "sit" && this.lookIdle > 1.5) this.camYaw += angleDiff(this.camYaw, this.yaw) * (1 - Math.exp(-0.7 * dt));
      } else this.mode = this.skisOn ? "ski" : "walk";
      animMode = this.rideMode;
      if (animMode === "walk" || animMode === "ski") { this.tuck = 0; this.brake = 0; }
    }
    // ------ orientation of the avatar root
    const a = this.avatar;
    const rideMode = this.mode === "lift";
    w.normal(this.pos.x, this.pos.z, N, 3);
    const tn = this.mode === "ski" && this.grounded ? _v.set(N.x, N.y, N.z) : this.mode === "crash" ? _v.set(N.x, N.y, N.z) : this.mode === "walk" ? _v.set(N.x * 0.25, 1, N.z * 0.25).normalize() : _v.set(0, 1, 0);
    this.nS.lerp(tn, 1 - Math.exp(-9 * dt)).normalize();
    _q1.setFromUnitVectors(_up, this.nS);
    _q2.setFromAxisAngle(_up, this.yaw);
    const lean = this.mode === "ski" ? -this.turn * clamp(this.speed / 14, 0.15, 1) * 0.42 : 0;
    this.tmpRoll += (lean - this.tmpRoll) * (1 - Math.exp(-8 * dt));
    _q3.setFromAxisAngle(_v2.set(0, 0, 1), this.tmpRoll);
    a.root.quaternion.copy(_q1).multiply(_q2).multiply(_q3);
    if (this.mode === "crash") {
      const k = this.crashT < 1.1 ? 1 - Math.pow(1 - this.crashT / 1.1, 3) : 1;
      const getUp = clamp((this.crashT - 2.5) / 0.7, 0, 1);
      const ang = (Math.PI * 2 + 1.5) * k * (1 - getUp);
      a.root.quaternion.multiply(_q3.setFromAxisAngle(_v2.set(1, 0, 0), ang));
    }
    a.root.position.copy(this.pos);
    animate(a, {
      mode: animMode, speed: this.mode === "ski" ? this.speed : animMode === "walk" ? this.speed : 0,
      turn: this.turn, tuck: this.tuck, brake: this.brake, pole: this.pole, air: !this.grounded && this.mode === "ski",
      t: this.animT, dt, lookPitch: -this.camPitch,
    });
    const wind = _v2.copy(ctx.wind);
    a.update(dt, wind);
    a.head.visible = !this.fp;
    void rideMode;
    // footsteps
    if (this.mode === "walk" && this.grounded && this.speed > 0.5) {
      this.stepAcc += this.speed * dt;
      if (this.stepAcc > 1.25) { this.stepAcc = 0; ctx.audio.step(!!this.insideName, clamp(0.25 + this.speed * 0.08, 0.2, 0.7)); }
    }
    this.updateCamera(dt, ctx);
  }

  // ------------------------------------------------------------------ ski physics
  private skiStep(dt: number, I: InputState, ctx: Ctx) {
    const w = ctx.world, p = this.pos, v = this.vel;
    const oy = p.y, vyPrev = v.y;
    const speed0 = Math.hypot(v.x, v.y, v.z);
    if (this.grounded) {
      w.normal(p.x, p.z, N);
      const vn = v.x * N.x + v.y * N.y + v.z * N.z;
      v.x -= N.x * vn; v.y -= N.y * vn; v.z -= N.z * vn;
      v.x += G * N.y * N.x * dt; v.y += (-G + G * N.y * N.y) * dt; v.z += G * N.y * N.z * dt;
      let speed = Math.hypot(v.x, v.y, v.z);
      const clear = w.clearAt(p.x, p.z), glade = w.gladeAt(p.x, p.z);
      let mu = clear > 100 ? 0.026 : glade > 100 ? 0.05 : 0.07;
      mu += this.brake * 0.3;
      const cd = lerp(0.0085, 0.0052, this.tuck);
      const decel = mu * G * N.y + cd * speed * speed;
      if (speed > 1e-4) { const k = Math.min(speed, decel * dt) / speed; v.x -= v.x * k; v.y -= v.y * k; v.z -= v.z * k; }
      speed = Math.hypot(v.x, v.y, v.z);
      const rate = (speed < 1.2 ? 1.9 : 2.6 - 1.4 * clamp(speed / 28, 0, 1)) * (1 - this.tuck * 0.35) * (1 + this.brake * 0.25);
      this.yaw += I.turn * rate * dt;
      let fx = Math.sin(this.yaw), fy = 0, fz = Math.cos(this.yaw);
      const fn = fx * N.x + fy * N.y + fz * N.z;
      fx -= N.x * fn; fy -= N.y * fn; fz -= N.z * fn;
      const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
      const vf = v.x * fx + v.y * fy + v.z * fz;
      let lx = v.x - fx * vf, ly = v.y - fy * vf, lz = v.z - fz * vf;
      const latSpeed = Math.hypot(lx, ly, lz);
      const grip = this.brake > 0.5 ? 1.3 : speed < 2 ? 5 : 6.2;
      const lk = Math.exp(-grip * dt);
      lx *= lk; ly *= lk; lz *= lk;
      let nx = fx * vf + lx, ny = fy * vf + ly, nz = fz * vf + lz;
      const ns = Math.hypot(nx, ny, nz);
      if (ns > 1e-4) {
        const keep = this.brake > 0.5 ? 0 : 0.62;
        const sc = (ns + (speed - ns) * keep) / ns;
        nx *= sc; ny *= sc; nz *= sc;
      }
      v.set(nx, ny, nz);
      this.carve += ((clamp(latSpeed / 6, 0, 1) + this.brake * 0.8) - this.carve) * Math.min(1, dt * 6);
      if (I.push && speed < 9) { const a = 3.6 * (1 - speed / 9) * dt; v.x += fx * a; v.y += fy * a; v.z += fz * a; }
      if (I.jump && !this.jumpHeld) { v.x += N.x * 4.8; v.y += N.y * 4.8; v.z += N.z * 4.8; this.grounded = false; this.jumpHeld = true; }
    } else {
      v.y -= G * dt;
      const d = Math.exp(-0.05 * dt); v.x *= d; v.z *= d;
      this.yaw += I.turn * 1.2 * dt;
      this.carve *= 0.9;
    }
    if (!I.jump) this.jumpHeld = false;
    p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
    const lim = w.half - 30;
    if (Math.abs(p.x) > lim) { p.x = clamp(p.x, -lim, lim); v.x = 0; }
    if (Math.abs(p.z) > lim) { p.z = clamp(p.z, -lim, lim); v.z = 0; }
    const nh = w.h(p.x, p.z);
    if (this.grounded) {
      const ball = oy + vyPrev * dt - 0.5 * G * dt * dt;
      if (nh < ball - 0.004 && speed0 > 3) { this.grounded = false; p.y = Math.max(p.y, nh); this.tracksBreak = true; }
      else p.y = nh;
    } else if (p.y <= nh) {
      w.normal(p.x, p.z, N);
      const vn = v.x * N.x + v.y * N.y + v.z * N.z;
      v.x -= N.x * vn; v.y -= N.y * vn; v.z -= N.z * vn;
      p.y = nh; this.grounded = true;
      this.lastSpeedLand = -vn;
    }
  }
  tracksBreak = false;

  // ------------------------------------------------------------------ walking
  private walk(dt: number, I: InputState, ctx: Ctx) {
    const w = ctx.world, p = this.pos, v = this.vel;
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw), lx = fz, lz = -fx;
    let wx = fx * I.fwd + lx * I.side, wz = fz * I.fwd + lz * I.side;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }
    const run = I.tuck;
    const sl = w.slopeDeg(p.x, p.z);
    const deep = w.clearAt(p.x, p.z) < 100 ? 0.8 : 1;
    const target = (run ? 5.6 : 2.7) * deep * (1 - clamp((sl - 25) / 40, 0, 0.6));
    if (this.grounded) {
      const k = 1 - Math.exp(-10 * dt);
      v.x += (wx * target * (wl > 0 ? 1 : 0) - v.x) * k; v.z += (wz * target * (wl > 0 ? 1 : 0) - v.z) * k;
      if (I.jump && !this.jumpHeld) { v.y = 4.2; this.grounded = false; this.jumpHeld = true; }
      else v.y = 0;
      if (sl > 48) { w.normal(p.x, p.z, N); v.x += N.x * 6 * dt; v.z += N.z * 6 * dt; }
    } else {
      v.y -= G * dt;
      v.x += (wx * target - v.x) * Math.min(1, 1.5 * dt); v.z += (wz * target - v.z) * Math.min(1, 1.5 * dt);
    }
    if (!I.jump) this.jumpHeld = false;
    p.x += v.x * dt; p.z += v.z * dt; p.y += v.y * dt;
    const lim = w.half - 30;
    p.x = clamp(p.x, -lim, lim); p.z = clamp(p.z, -lim, lim);
    const gh = w.h(p.x, p.z);
    if (p.y <= gh + (this.grounded ? 0.5 : 0)) { if (!this.grounded && v.y < -3) ctx.audio.play("thud", undefined, 0.5); p.y = gh; this.grounded = true; v.y = 0; } else if (this.grounded && p.y > gh + 0.5) this.grounded = false;
    const sp = Math.hypot(v.x, v.z);
    this.speed = sp;
    if (sp > 0.3) this.yaw += angleDiff(this.yaw, Math.atan2(v.x, v.z)) * (1 - Math.exp(-10 * dt));
  }

  // ------------------------------------------------------------------ collisions, speed, camera
  private postMove(ctx: Ctx) {
    const w = ctx.world, p = this.pos, v = this.vel;
    const hs = Math.hypot(v.x, v.z);
    this.speed = this.mode === "ski" ? Math.hypot(v.x, v.y, v.z) : hs;
    if (this.mode === "ski" && !this.grounded) { /* airborne handled in skiStep */ }
    else if (this.mode === "ski" && this.lastSpeedLand > 0) {
      if (this.lastSpeedLand > 6) ctx.audio.play("land", undefined, clamp(this.lastSpeedLand / 14, 0.3, 1));
      if (this.lastSpeedLand > 18) this.crash(ctx, 1);
      this.lastSpeedLand = 0;
    }
    // buildings
    const pen = ctx.buildings.collide(p, this.skisOn ? 0.55 : 0.4, this.skisOn);
    if (pen > 0) {
      if (hs > 8 && this.mode === "ski") this.crash(ctx, 0.8);
      v.x *= 0.5; v.z *= 0.5;
    }
    this.insideName = ctx.buildings.inside(p.x, p.z)?.name ?? null;
    // trees
    let hit = false;
    ctx.terrain.treesNear(p.x, p.z, 0.45, (tx, tz, tr) => {
      const dx = p.x - tx, dz = p.z - tz, d = Math.hypot(dx, dz) || 1, min = tr + 0.3;
      if (d < min) { p.x = tx + (dx / d) * min; p.z = tz + (dz / d) * min; hit = true; }
    });
    // lift towers
    for (const l of w.lifts) for (const t of l.towers) {
      if (Math.abs(t.x - p.x) > 3 || Math.abs(t.z - p.z) > 3) continue;
      const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz) || 1;
      if (d < 0.95) { p.x = t.x + (dx / d) * 0.95; p.z = t.z + (dz / d) * 0.95; hit = true; }
    }
    if (hit) {
      if (this.mode === "ski" && hs > 7) this.crash(ctx, hs / 20);
      else { v.x *= 0.4; v.z *= 0.4; }
    }
    if (this.grounded) p.y = w.h(p.x, p.z);
  }

  private updateFree(dt: number, I: InputState) {
    const sp = (I.tuck ? 140 : 35) * dt;
    const fx = Math.sin(this.camYaw) * Math.cos(this.camPitch), fy = -Math.sin(this.camPitch), fz = Math.cos(this.camYaw) * Math.cos(this.camPitch);
    this.freePos.x += (fx * I.fwd + fz * I.side) * sp; this.freePos.z += (fz * I.fwd - fx * I.side) * sp; this.freePos.y += fy * I.fwd * sp;
    if (I.jump) this.freePos.y += sp; if (I.brake) this.freePos.y -= sp;
    this.camera.position.copy(this.freePos);
    this.camera.rotation.set(-0.0, 0, 0);
    this.camera.lookAt(this.freePos.x + fx, this.freePos.y + fy, this.freePos.z + fz);
  }

  headPos(out: THREE.Vector3) { return this.avatar.head.getWorldPosition(out); }

  private updateCamera(dt: number, ctx: Ctx) {
    const w = ctx.world, cam = this.camera;
    // auto-follow heading while skiing
    if (this.mode === "ski" && this.lookIdle > 1.2 && this.speed > 2.5) {
      const target = Math.atan2(this.vel.x, this.vel.z);
      this.camYaw += angleDiff(this.camYaw, target) * (1 - Math.exp(-1.8 * dt));
    }
    if (this.mode === "walk" && this.speed < 0.5 && this.lookIdle > 4) { /* free look while idle */ }
    cam.fov += ((this.fov + (this.mode === "ski" ? clamp(this.speed - 8, 0, 25) * 0.32 : 0)) - cam.fov) * (1 - Math.exp(-4 * dt));
    cam.updateProjectionMatrix();
    const cy = Math.cos(this.camYaw), sy = Math.sin(this.camYaw), cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    if (this.fp) {
      this.headPos(_v);
      _v.x += sy * 0.1; _v.z += cy * 0.1; _v.y += 0.02;
      this.camPos.copy(_v);
      cam.position.copy(_v);
      const sh = this.mode === "ski" ? clamp(this.speed - 10, 0, 20) * 0.0008 : 0;
      cam.position.y += Math.sin(this.animT * 40) * sh;
      cam.lookAt(_v.x + sy * cp, _v.y - sp, _v.z + cy * cp);
      return;
    }
    const sit = this.mode === "lift" && this.rideMode === "sit";
    const tx = this.pos.x, ty = this.pos.y + (sit ? 1.1 : 1.35), tz = this.pos.z;
    let dist = this.camDist;
    // keep camera out of the terrain by shortening the boom
    let dx = -sy * cp, dy = sp, dz = -cy * cp;
    for (let k = 0; k < 8; k++) {
      const d = dist * ((k + 1) / 8);
      const gy = w.h(tx + dx * d, tz + dz * d) + 0.6;
      if (ty + dy * d < gy) { dist = Math.max(1.2, d * 0.9); break; }
    }
    const wx = tx + dx * dist, wy = Math.max(ty + dy * dist, w.h(tx + dx * dist, tz + dz * dist) + 0.7), wz = tz + dz * dist;
    if (!this.camInit) { this.camPos.set(wx, wy, wz); this.camInit = true; }
    const k = 1 - Math.exp(-28 * dt);
    this.camPos.x += (wx - this.camPos.x) * k; this.camPos.y += (wy - this.camPos.y) * k; this.camPos.z += (wz - this.camPos.z) * k;
    cam.position.copy(this.camPos);
    cam.lookAt(tx, ty + 0.05, tz);
    void dx; void dy; void dz;
    dx = 0;
  }
}
