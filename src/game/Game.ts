import * as THREE from "three";
import type { MountainDef } from "./mountains";
import { World } from "./world";
import { TerrainView } from "./terrainView";
import { BuildingSet } from "./buildings";
import { LiftSystem } from "./liftView";
import { NPCSystem } from "./npc";
import { Environment, Weather } from "./env";
import { AudioEngine } from "./audio";
import { Player, InputState, Ctx } from "./player";
import { Spray, Tracks, TrailSigns } from "./fx";
import type { Outfit } from "./avatar";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { liftXZ } from "./lifts";
import { clamp } from "./noise";

export interface GameConfig {
  mountain: MountainDef; time: number; weather: Weather; spawnId: string; outfit: Outfit; quality: 0 | 1 | 2; timeScale: number;
  music: boolean;
}
export interface HudState {
  speed: number; alt: number; heading: number; run: { name: string; diff: number; kind: string } | null; prompt: string | null; toast: string | null;
  time: string; mode: string; fps: number; inside: string | null; x: number; z: number; yaw: number; skis: boolean; fp: boolean; free: boolean;
  locked: boolean; weather: string; vertical: number; distance: number; hud: boolean; ride: string | null;
}
export interface GameCallbacks {
  onProgress: (p: number, label: string) => void; onHud: (h: HudState) => void; onPause: () => void; onMap: () => void;
}

export class Game {
  renderer!: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(70, 1, 0.2, 45000);
  world!: World;
  terrain!: TerrainView;
  buildings!: BuildingSet;
  lifts!: LiftSystem;
  npcs!: NPCSystem;
  env!: Environment;
  audio = new AudioEngine();
  player!: Player;
  spray = new Spray();
  tracks = new Tracks();
  paused = true;
  hudOn = true;
  private t = 0;
  private liftT = 0;
  private raf = 0;
  private last = 0;
  private fps = 60;
  private hudTimer = 0;
  private runTimer = 0;
  private runInfo: HudState["run"] = null;
  private toastText: string | null = null;
  private toastT = 0;
  private keys = new Set<string>();
  private dx = 0; private dy = 0; private wheel = 0;
  private mouseDown = false;
  private edge = new Set<string>();
  private dropped = new THREE.Group();
  private lamp = new THREE.SpotLight("#fff1d6", 0, 140, 0.55, 0.7, 1.3);
  private ctx!: Ctx;
  private vertical = 0;
  private distance = 0;
  private lastPos = new THREE.Vector3();
  private sprayTint = new THREE.Color();
  private disposed = false;
  private fwd = new THREE.Vector3();
  private quality: 0 | 1 | 2 = 1;

  constructor(private canvas: HTMLCanvasElement, private cfg: GameConfig, private cb: GameCallbacks) {}

  async init() {
    const cfg = this.cfg;
    this.quality = cfg.quality;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: cfg.quality > 0, powerPreference: "high-performance" }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, [1, 1.5, 2][cfg.quality]));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    const shadows = cfg.quality > 0;
    r.shadowMap.enabled = shadows;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.resize();
    this.world = new World(cfg.mountain);
    await this.world.build((p, l) => this.cb.onProgress(p * 0.8, l));
    const tick = () => new Promise<void>((res) => setTimeout(res, 0));
    this.cb.onProgress(0.82, "Planting forest"); await tick();
    this.env = new Environment(this.scene, r, shadows);
    this.env.setTime(cfg.time); this.env.setWeather(cfg.weather); this.env.timeScale = cfg.timeScale;
    for (let i = 0; i < 40; i++) this.env.update(0.1, this.camera.position, this.camera.position);
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.terrain = new TerrainView(this.world, cfg.quality, shadows);
    this.scene.add(this.terrain.group);
    this.cb.onProgress(0.86, "Raising buildings"); await tick();
    this.buildings = new BuildingSet(this.world.buildings);
    this.scene.add(this.buildings.group);
    this.cb.onProgress(0.9, "Stringing lifts"); await tick();
    this.lifts = new LiftSystem(this.world, shadows);
    this.scene.add(this.lifts.group, new TrailSigns(this.world).mesh);
    this.cb.onProgress(0.93, "Inviting skiers"); await tick();
    this.npcs = new NPCSystem(this.world, [14, 28, 44][cfg.quality], false);
    this.scene.add(this.npcs.group, this.spray.mesh, this.tracks.mesh, this.dropped, this.lamp, this.lamp.target);
    this.player = new Player(this.camera, cfg.outfit);
    this.scene.add(this.player.avatar.group);
    this.player.avatar.root.traverse((o) => { o.castShadow = shadows; });
    // dropped skis
    const sk = new THREE.MeshStandardMaterial({ color: "#2a62d6", roughness: 0.4 });
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 1.5), sk);
      m.rotation.set(-1.25, s * 0.18, 0); m.position.set(s * 0.12, 0.55, 0);
      this.dropped.add(m);
    }
    this.dropped.visible = false;
    this.ctx = {
      world: this.world, terrain: this.terrain, buildings: this.buildings, lifts: this.lifts, audio: this.audio, t: 0, wind: this.env.wind,
      toast: (s) => this.toast(s),
      dropSkis: (x, y, z, yaw) => { this.dropped.position.set(x, y - 0.05, z); this.dropped.rotation.y = yaw; this.dropped.visible = true; },
      pickSkis: () => { this.dropped.visible = false; },
    };
    const sps = this.world.spawns;
    const sp = cfg.spawnId === "summit" ? sps[sps.length - 1] : cfg.spawnId === "back" ? sps[1] ?? sps[0] : sps[0];
    this.player.place(sp.x, sp.z, sp.yaw, cfg.spawnId === "summit", this.ctx);
    this.lastPos.copy(this.player.pos);
    this.cb.onProgress(0.95, "Building terrain"); await tick();
    const cp = new THREE.Vector3(sp.x, 0, sp.z);
    this.terrain.warm(cp);
    this.cb.onProgress(0.98, "Building terrain"); await tick();
    this.terrain.warmTrees(cp, 36);
    this.attach();
    this.player.update(0.016, this.zeroInput(), this.ctx);
    this.npcs.update(0.016, sp.x, sp.z);
    this.renderer.render(this.scene, this.camera);
    this.toast(sp.id === "summit" ? "Press M for the trail map. Hold Shift to tuck for speed." : "Press X to put on your skis, then walk to a lift and press E. M opens the map.");
    this.toastT = 7;
    this.cb.onProgress(1, "Ready");
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  // ---------------------------------------------------------------- input
  private onKey = (e: KeyboardEvent) => {
    if (this.disposed) return;
    const down = e.type === "keydown";
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(e.code)) e.preventDefault();
    if (down) {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.edge.add(e.code);
      if (e.code === "Escape" && !this.paused && document.pointerLockElement == null) this.cb.onPause();
      if (e.code === "KeyM" && !this.paused) this.cb.onMap();
    } else this.keys.delete(e.code);
  };
  private onMouse = (e: MouseEvent) => {
    if (this.paused) return;
    if (document.pointerLockElement === this.canvas || this.mouseDown) { this.dx += e.movementX; this.dy += e.movementY; }
  };
  private isTouchDevice() { return (navigator.maxTouchPoints ?? 0) > 0 || window.matchMedia?.("(pointer: coarse)").matches === true; }
  private onDown = () => {
    if (this.paused) return;
    this.mouseDown = true;
    if (!this.isTouchDevice() && document.pointerLockElement !== this.canvas) this.canvas.requestPointerLock?.();
  };
  private onUp = () => { this.mouseDown = false; };
  private onWheel = (e: WheelEvent) => { if (!this.paused) this.wheel += e.deltaY; };
  private onLock = () => {
    if (!this.isTouchDevice() && !document.pointerLockElement && !this.paused && !this.disposed) this.cb.onPause();
  };
  private onResize = () => this.resize();
  private onBlur = () => { this.keys.clear(); };

  /** Virtual keyboard input for touch controls; uses the same simulation path as physical keys. */
  setTouchControl(code: string, down: boolean) {
    if (down) {
      if (this.keys.has(code)) return;
      this.keys.add(code);
      this.edge.add(code);
      if (code === "Escape" && !this.paused) this.cb.onPause();
      if (code === "KeyM" && !this.paused) this.cb.onMap();
    } else {
      this.keys.delete(code);
    }
  }

  addTouchLook(dx: number, dy: number) {
    if (!this.paused) { this.dx += dx; this.dy += dy; }
  }

  private attach() {
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
    window.addEventListener("mousemove", this.onMouse);
    this.canvas.addEventListener("mousedown", this.onDown);
    window.addEventListener("mouseup", this.onUp);
    window.addEventListener("wheel", this.onWheel, { passive: true });
    document.addEventListener("pointerlockchange", this.onLock);
    window.addEventListener("resize", this.onResize);
    window.addEventListener("blur", this.onBlur);
  }

  private zeroInput(): InputState { return { turn: 0, fwd: 0, side: 0, push: false, tuck: false, brake: false, jump: false, dx: 0, dy: 0, wheel: 0 }; }

  private resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- public API
  toast(s: string) { this.toastText = s; this.toastT = 2.6; }
  pause() { this.paused = true; if (document.pointerLockElement) document.exitPointerLock(); this.keys.clear(); }
  resume() { this.paused = false; this.last = performance.now(); this.audio.resume(); if (!this.isTouchDevice()) this.canvas.requestPointerLock?.(); }
  startAudio(music: boolean) { this.audio.start(); this.audio.setVolumes(this.audio.volume, music ? this.audio.musicVolume : 0, this.audio.sfxVolume); }
  setVolumes(m: number, mu: number, s: number) { this.audio.setVolumes(m, mu, s); }
  setTime(t: number) { this.env.setTime(t); }
  setWeather(w: Weather) { this.env.setWeather(w); }
  setTimeScale(s: number) { this.env.timeScale = s; }
  setFov(f: number) { this.player.fov = f; }
  setSens(s: number) { this.player.sens = s; }
  setOutfit(o: Outfit) { this.player.avatar.setOutfit(o); this.player.avatar.setSkis(this.player.skisOn); this.player.avatar.root.traverse((x) => { x.castShadow = this.quality > 0; }); }
  setPixelRatio(q: 0 | 1 | 2) { this.quality = q; this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, [1, 1.5, 2][q])); this.resize(); }
  teleport(x: number, z: number, yaw?: number, skis = true) {
    const w = this.world;
    this.player.place(clamp(x, -w.half + 60, w.half - 60), clamp(z, -w.half + 60, w.half - 60), yaw ?? this.player.yaw, skis, this.ctx);
    this.tracks.break();
    this.toast("Teleported");
  }
  goToRun(id: number) {
    const r = this.world.runs[id];
    if (!r) return;
    const dx = r.pts[6] - r.pts[0], dz = r.pts[7] - r.pts[1];
    this.teleport(r.pts[0], r.pts[1], Math.atan2(dx, dz), true);
    this.toast(`Start of ${r.name}`);
  }
  goToLift(id: number) {
    const l = this.world.lifts[id];
    if (!l) return;
    const o = { x: 0, z: 0 };
    liftXZ(l, l.kind === "carpet" ? -10 : l.sLoad - 14, l.kind === "carpet" ? 0 : l.off + 7, o);
    this.teleport(o.x, o.z, Math.atan2(l.dx, l.dz), true);
    this.toast(l.name);
  }
  goToSpawn(id: string) {
    const s = this.world.spawns.find((x) => x.id === id);
    if (s) this.teleport(s.x, s.z, s.yaw, id === "summit");
  }

  // ---------------------------------------------------------------- loop
  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.fps += (1 / Math.max(dt, 1e-4) - this.fps) * 0.05;
    if (!this.paused) this.step(dt);
    else { this.env.update(0, this.camera.position, this.camera.position); }
    this.terrain.setBackdropTint(this.env.backdropTint);
    this.scene.environmentIntensity = 0.03 + 0.14 * this.env.dayF * (1 - 0.5 * this.env.overcast);
    this.renderer.render(this.scene, this.camera);
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) { this.hudTimer = 0.1; this.emitHud(); }
  };

  private step(dt: number) {
    this.t += dt;
    const k = this.keys, pl = this.player, ctx = this.ctx;
    const fast = pl.mode === "lift" && this.lifts.ride?.phase === "ride" && (k.has("ShiftLeft") || k.has("ShiftRight"));
    this.liftT += dt * (fast ? 4 : 1);
    ctx.t = this.liftT;
    const I: InputState = {
      turn: (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0) - (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0),
      fwd: (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0),
      side: (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0) - (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0),
      push: k.has("KeyW") || k.has("ArrowUp"),
      tuck: k.has("ShiftLeft") || k.has("ShiftRight"),
      brake: pl.free ? k.has("ControlLeft") : k.has("KeyS") || k.has("ArrowDown"),
      jump: k.has("Space"),
      dx: this.dx, dy: this.dy, wheel: this.wheel,
    };
    this.dx = this.dy = this.wheel = 0;
    // one-shot actions
    for (const c of this.edge) {
      if (c === "KeyE") pl.interact(ctx);
      else if (c === "KeyX") pl.toggleSkis(ctx);
      else if (c === "KeyV") { pl.fp = !pl.fp; this.toast(pl.fp ? "First person" : "Third person"); }
      else if (c === "KeyR") pl.recover(ctx);
      else if (c === "KeyH") this.hudOn = !this.hudOn;
      else if (c === "KeyF") {
        pl.free = !pl.free;
        if (pl.free) { pl.freePos.copy(this.camera.position); this.toast("Free camera - WASD to fly, Space/Ctrl up/down, Shift fast"); }
        else this.toast("Camera attached");
      }
    }
    this.edge.clear();
    pl.update(dt, I, ctx);
    if (pl.tracksBreak) { this.tracks.break(); pl.tracksBreak = false; }
    this.lifts.update(this.liftT, dt, pl.free ? this.camera.position : pl.pos);
    for (const e of this.lifts.events) this.audio.play(e.name === "clack" ? "clack" : e.name === "bar" ? "bar" : "thud", { x: e.x, y: e.y, z: e.z }, e.name === "clack" ? 0.9 : 0.8);
    this.npcs.update(dt, pl.pos.x, pl.pos.z);
    this.env.update(dt, this.camera.position, pl.free ? this.camera.position : pl.pos);
    this.terrain.update(this.camera.position, dt, this.quality === 0 ? 1 : 2);
    this.buildings.update(this.env.night, this.t, pl.pos.x, pl.pos.z);
    // fx: spray + tracks
    const gnd = pl.mode === "ski" && pl.grounded;
    if (gnd && pl.speed > 3.5) {
      const f = Math.sin(pl.yaw), g = Math.cos(pl.yaw), lx = g, lz = -f;
      for (const s of [-1, 1]) this.tracks.add(s > 0 ? 0 : 1, pl.pos.x + lx * 0.13 * s, pl.pos.y, pl.pos.z + lz * 0.13 * s, Math.sin(pl.yaw), Math.cos(pl.yaw), (x, z) => this.world.h(x, z));
      const amt = (pl.carve * 0.8 + pl.brake * 1.2) * Math.min(1, pl.speed / 16);
      if (amt > 0.12 && Math.random() < amt * dt * 60 * 0.6) {
        const side = Math.sign(pl.turn || 1);
        this.spray.emit(pl.pos.x, pl.pos.y, pl.pos.z, -pl.vel.x * 0.12 + lx * -side * 2.2, 0.8 + pl.speed * 0.03, -pl.vel.z * 0.12 + lz * -side * 2.2, 1 + Math.floor(amt * 3));
      }
    } else if (pl.mode === "walk") this.tracks.break();
    this.sprayTint.setRGB(0.55 + 0.4 * this.env.dayF, 0.6 + 0.37 * this.env.dayF, 0.7 + 0.3 * this.env.dayF);
    this.spray.update(dt, this.sprayTint, this.renderer.domElement.height * 0.9);
    // headlamp
    const night = this.env.night;
    this.lamp.intensity = night > 0.05 ? 260 * night : 0;
    this.camera.getWorldDirection(this.fwd);
    this.lamp.position.copy(this.camera.position);
    this.lamp.target.position.copy(this.camera.position).addScaledVector(this.fwd, 30);
    // audio
    const st = this.lifts.nearestStation(pl.pos.x, pl.pos.z);
    const lg = st ? Math.pow(clamp(1 - st.d / 300, 0, 1), 1.6) * (st.carpet ? 0.3 : 0.9) : 0;
    const nb = this.buildings.nearest;
    const bd = nb ? Math.hypot(nb.x - pl.pos.x, nb.z - pl.pos.z) : 999;
    this.audio.update({
      speed: pl.speed, onGround: gnd, carve: clamp(pl.carve, 0, 1), wind: this.env.wp.wind, inside: !!pl.insideName,
      fire: pl.insideName ? 1 : clamp(1 - (bd - 10) / 24, 0, 0.3), liftGain: pl.mode === "lift" ? 0.45 : lg,
      liftPos: st ? { x: st.x, y: st.y, z: st.z } : null, riding: pl.mode === "lift", night: this.env.night,
      cam: this.camera.position, fwd: this.fwd, snow: this.env.wp.snow,
    });
    // stats
    const dY = pl.pos.y - this.lastPos.y;
    if (dY < -0.01 && pl.mode === "ski" && dY > -50) this.vertical -= dY;
    if (pl.mode !== "lift") { const dd = Math.hypot(pl.pos.x - this.lastPos.x, pl.pos.z - this.lastPos.z); if (dd < 40) this.distance += dd; }
    this.lastPos.copy(pl.pos);
    this.runTimer -= dt;
    if (this.runTimer <= 0) {
      this.runTimer = 0.3;
      const n = this.world.runIndex.nearest(pl.pos.x, pl.pos.z);
      this.runInfo = n && pl.mode !== "lift" ? { name: n.run.name, diff: n.run.diff, kind: n.run.kind } : null;
    }
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.toastText = null; }
  }

  private emitHud() {
    if (!this.player) return;
    const p = this.player;
    this.cb.onHud({
      speed: p.speed * 3.6, alt: p.pos.y + this.world.def.baseElev, heading: ((Math.atan2(Math.sin(p.camYaw), Math.cos(p.camYaw)) * 180) / Math.PI + 360) % 360,
      run: this.runInfo, prompt: this.paused ? null : p.prompt(this.ctx), toast: this.toastText, time: this.env.timeLabel,
      mode: p.mode, fps: Math.round(this.fps), inside: p.insideName, x: p.pos.x, z: p.pos.z, yaw: p.camYaw, skis: p.skisOn, fp: p.fp, free: p.free,
      locked: document.pointerLockElement === this.canvas, weather: this.env.weather, vertical: this.vertical, distance: this.distance, hud: this.hudOn, ride: this.lifts.ride?.phase ?? null,
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
    window.removeEventListener("mousemove", this.onMouse);
    this.canvas.removeEventListener("mousedown", this.onDown);
    window.removeEventListener("mouseup", this.onUp);
    window.removeEventListener("wheel", this.onWheel);
    document.removeEventListener("pointerlockchange", this.onLock);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("blur", this.onBlur);
    if (document.pointerLockElement) document.exitPointerLock();
    this.audio.dispose();
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }
}
