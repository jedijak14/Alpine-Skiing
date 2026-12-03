import * as THREE from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { Noise, lerp, smoothstep, clamp } from "./noise";

export type Weather = "clear" | "cloudy" | "snow" | "storm";
const W_PARAMS: Record<Weather, { overcast: number; fog: number; snow: number; wind: number; clouds: number }> = {
  clear: { overcast: 0, fog: 0.00014, snow: 0, wind: 1.5, clouds: 12 },
  cloudy: { overcast: 0.65, fog: 0.00026, snow: 0, wind: 3, clouds: 36 },
  snow: { overcast: 0.8, fog: 0.00055, snow: 0.7, wind: 4.5, clouds: 36 },
  storm: { overcast: 1, fog: 0.0016, snow: 1, wind: 13, clouds: 36 },
};

function glowTexture(inner: string, outer: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, inner); gr.addColorStop(0.25, outer); gr.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function cloudTexture(seed: number) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 128;
  const g = c.getContext("2d")!;
  const n = new Noise(seed);
  for (let i = 0; i < 46; i++) {
    const x = 30 + (n.n2(i * 3.1, 0.5) * 0.5 + 0.5) * 196, y = 40 + (n.n2(0.3, i * 2.7) * 0.5 + 0.5) * 50;
    const r = 18 + (n.n2(i * 1.7, 4.2) * 0.5 + 0.5) * 30 * (1 - Math.abs(x - 128) / 190);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, "rgba(255,255,255,0.32)"); gr.addColorStop(0.6, "rgba(255,255,255,0.12)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function moonTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, "rgba(220,230,255,0.5)"); gr.addColorStop(0.5, "rgba(190,205,255,0.12)"); gr.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  g.fillStyle = "#eef2ff"; g.beginPath(); g.arc(64, 64, 20, 0, 7); g.fill();
  g.fillStyle = "rgba(150,160,190,0.35)";
  for (const [x, y, r] of [[56, 58, 6], [70, 68, 5], [62, 74, 3], [72, 55, 3]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const SNOW_VERT = `
uniform vec3 uCam; uniform float uTime; uniform vec3 uBox; uniform vec3 uVel; uniform float uScale; uniform float uDensity;
attribute vec4 aSeed; varying float vA;
void main(){
  vec3 p = aSeed.xyz*uBox + uVel*uTime*(0.7+0.6*aSeed.w) + vec3(sin(uTime*0.7+aSeed.x*40.0)*0.8,0.0,cos(uTime*0.6+aSeed.z*40.0)*0.8);
  p = mod(p - uCam, uBox) + uCam - uBox*0.5;
  vec4 mv = viewMatrix*vec4(p,1.0);
  gl_Position = projectionMatrix*mv;
  gl_PointSize = uScale*(0.6+aSeed.w*0.9)/max(0.5,-mv.z);
  vA = step(aSeed.w, uDensity) * smoothstep(60.0, 20.0, -mv.z);
}`;
const SNOW_FRAG = `varying float vA; void main(){ vec2 d=gl_PointCoord-0.5; float a=smoothstep(0.5,0.1,length(d))*vA; if(a<0.01) discard; gl_FragColor=vec4(vec3(0.95,0.97,1.0),a*0.85); }`;

export class Environment {
  sky = new Sky();
  sun: THREE.DirectionalLight;
  hemi = new THREE.HemisphereLight("#ffffff", "#ffffff", 1);
  fog = new THREE.FogExp2("#b8c8dc", 0.00015);
  time = 8;
  timeScale = 0;
  weather: Weather = "clear";
  wp = { ...W_PARAMS.clear };
  sunDir = new THREE.Vector3(0, 1, 0);
  sinE = 1; night = 0; dayF = 1; overcast = 0;
  wind = new THREE.Vector3();
  backdropTint = new THREE.Color();
  sunColor = new THREE.Color();
  private stars: THREE.Points;
  private sunGlow: THREE.Sprite; private sunCore: THREE.Sprite; private moon: THREE.Sprite;
  private celestial = new THREE.Group();
  private clouds: { s: THREE.Sprite; v: number }[] = [];
  private snow: THREE.Points;
  private snowU: Record<string, { value: unknown }>;
  private gust = new Noise(31);
  private t = 0;
  private tmpC = new THREE.Color();
  private shadowsOn: boolean;

  constructor(public scene: THREE.Scene, private renderer: THREE.WebGLRenderer, shadows: boolean) {
    this.shadowsOn = shadows;
    scene.fog = this.fog;
    this.sky.scale.setScalar(50000);
    scene.add(this.sky);
    this.sun = new THREE.DirectionalLight("#fff", 3);
    this.sun.castShadow = shadows;
    if (shadows) {
      this.sun.shadow.mapSize.set(2048, 2048);
      const c = this.sun.shadow.camera;
      c.left = -110; c.right = 110; c.top = 110; c.bottom = -110; c.near = 1; c.far = 700;
      this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.6;
    }
    scene.add(this.sun, this.sun.target, this.hemi);
    // stars
    const sp = new Float32Array(3000 * 3), ss = new Float32Array(3000 * 3);
    for (let i = 0; i < 3000; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = Math.sqrt(1 - u * u);
      sp[i * 3] = Math.cos(a) * r * 24000; sp[i * 3 + 1] = u * 24000; sp[i * 3 + 2] = Math.sin(a) * r * 24000;
      const b = 0.5 + Math.random() * 0.5; ss[i * 3] = b; ss[i * 3 + 1] = b * (0.85 + Math.random() * 0.15); ss[i * 3 + 2] = b;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    sg.setAttribute("color", new THREE.BufferAttribute(ss, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.stars.frustumCulled = false;
    this.celestial.add(this.stars);
    const mkSprite = (tex: THREE.Texture, scale: number, blend: THREE.Blending) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, blending: blend }));
      s.scale.set(scale, scale, 1);
      this.celestial.add(s);
      return s;
    };
    this.sunGlow = mkSprite(glowTexture("rgba(255,230,190,0.9)", "rgba(255,170,90,0.28)"), 14000, THREE.AdditiveBlending);
    this.sunCore = mkSprite(glowTexture("rgba(255,255,255,1)", "rgba(255,240,210,0.9)"), 1800, THREE.AdditiveBlending);
    this.moon = mkSprite(moonTexture(), 2400, THREE.NormalBlending);
    scene.add(this.celestial);
    // clouds
    const textures = [cloudTexture(1), cloudTexture(2), cloudTexture(3)];
    for (let i = 0; i < 36; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: textures[i % 3], transparent: true, depthWrite: false, fog: false, opacity: 0.9 }));
      const a = Math.random() * 6.283, r = 1500 + Math.random() * 9000;
      s.position.set(Math.cos(a) * r, 2100 + Math.random() * 1100, Math.sin(a) * r);
      const sc = 3000 + Math.random() * 4200;
      s.scale.set(sc, sc * 0.5, 1);
      s.material.rotation = (Math.random() - 0.5) * 0.15;
      this.clouds.push({ s, v: 3 + Math.random() * 5 });
      scene.add(s);
    }
    // snowfall
    const N = 6000, seeds = new Float32Array(N * 4);
    for (let i = 0; i < N * 4; i++) seeds[i] = Math.random();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    this.snowU = {
      uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uBox: { value: new THREE.Vector3(90, 50, 90) }, uVel: { value: new THREE.Vector3(2, -4.5, 1) },
      uScale: { value: 160 }, uDensity: { value: 0 },
    };
    this.snow = new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms: this.snowU as never, vertexShader: SNOW_VERT, fragmentShader: SNOW_FRAG, transparent: true, depthWrite: false }));
    this.snow.frustumCulled = false;
    scene.add(this.snow);
    this.apply(0);
  }

  setTime(t: number) { this.time = ((t % 24) + 24) % 24; this.apply(0); }
  setWeather(w: Weather) { this.weather = w; }

  private apply(dt: number) {
    const t = this.time;
    const phi = ((t - 6) / 12) * Math.PI;
    this.sunDir.set(Math.cos(phi), Math.sin(phi) * 0.93 + 0.02, 0.4).normalize();
    const sinE = (this.sinE = this.sunDir.y);
    const k = dt > 0 ? 1 - Math.exp(-dt * 0.8) : 1;
    const tw = W_PARAMS[this.weather];
    this.wp.overcast += (tw.overcast - this.wp.overcast) * k;
    this.wp.fog += (tw.fog - this.wp.fog) * k;
    this.wp.snow += (tw.snow - this.wp.snow) * k;
    this.wp.wind += (tw.wind - this.wp.wind) * k;
    this.wp.clouds += (tw.clouds - this.wp.clouds) * k;
    const oc = (this.overcast = this.wp.overcast);
    const dayF = (this.dayF = smoothstep(-0.12, 0.28, sinE));
    this.night = 1 - smoothstep(-0.25, 0.02, sinE);
    const twF = smoothstep(-0.22, 0.0, sinE) * (1 - smoothstep(0.02, 0.32, sinE));
    const gold = 1 - smoothstep(0.02, 0.38, sinE);
    // sky
    const u = this.sky.material.uniforms;
    u.turbidity.value = lerp(lerp(3, 9, gold), 20, oc);
    u.rayleigh.value = lerp(lerp(1.2, 3.4, gold), 0.5, oc);
    u.mieCoefficient.value = lerp(lerp(0.003, 0.012, gold), 0.035, oc);
    u.mieDirectionalG.value = 0.82;
    u.sunPosition.value.copy(this.sunDir);
    this.renderer.toneMappingExposure = lerp(0.42, 0.52, dayF) * (1 - 0.1 * oc);
    // lights
    const sc = this.sunColor.setRGB(1, lerp(0.5, 0.97, smoothstep(0.0, 0.35, sinE)), lerp(0.25, 0.92, smoothstep(0.0, 0.4, sinE)));
    this.sun.color.copy(sc);
    const sunI = 10 * smoothstep(-0.03, 0.22, sinE) * (1 - 0.72 * oc);
    const moonI = 1.7 * this.night * (1 - 0.6 * oc);
    if (sinE > -0.1) { this.sun.position.copy(this.sunDir); this.sun.intensity = sunI; }
    else { this.sun.position.set(-this.sunDir.x, Math.abs(this.sunDir.y) * 0.8 + 0.3, -this.sunDir.z).normalize(); this.sun.color.set("#8aa4ff"); this.sun.intensity = moonI; }
    this.hemi.intensity = lerp(1.0, 3.1, dayF) * (1 + 0.2 * oc);
    this.hemi.color.setRGB(lerp(0.12, 0.62, dayF), lerp(0.16, 0.76, dayF), lerp(0.32, 0.98, dayF));
    this.hemi.color.lerp(this.tmpC.setRGB(1, 0.58, 0.5), twF * 0.45);
    this.hemi.groundColor.setRGB(lerp(0.1, 0.8, dayF), lerp(0.12, 0.86, dayF), lerp(0.2, 0.96, dayF)).lerp(this.tmpC.setRGB(0.9, 0.55, 0.45), twF * 0.35);
    // fog
    const fc = this.fog.color.setRGB(lerp(0.02, 0.73, dayF), lerp(0.03, 0.82, dayF), lerp(0.07, 0.94, dayF));
    fc.lerp(this.tmpC.setRGB(0.98, 0.6, 0.45), twF * 0.75);
    fc.lerp(this.tmpC.setRGB(0.7, 0.73, 0.78).multiplyScalar(lerp(0.06, 1, dayF)), oc * 0.8);
    this.fog.density = this.wp.fog;
    this.backdropTint.copy(fc).lerp(this.sunColor, 0.15 * dayF).multiplyScalar(lerp(0.5, 1.0, dayF));
    // celestial
    const cd = this.sunDir;
    this.sunGlow.position.copy(cd).multiplyScalar(20000);
    this.sunCore.position.copy(cd).multiplyScalar(20000);
    (this.sunGlow.material as THREE.SpriteMaterial).opacity = smoothstep(-0.08, 0.05, sinE) * (1 - 0.85 * oc) * (0.6 + 0.4 * gold);
    (this.sunCore.material as THREE.SpriteMaterial).opacity = smoothstep(-0.03, 0.03, sinE) * (1 - oc);
    this.moon.position.set(-cd.x, -cd.y, -cd.z).multiplyScalar(20000);
    (this.moon.material as THREE.SpriteMaterial).opacity = this.night * (1 - oc * 0.9);
    (this.stars.material as THREE.PointsMaterial).opacity = this.night * (1 - oc);
    this.stars.rotation.z = (t / 24) * Math.PI * 2;
    // clouds colour
    const cc = this.tmpC.setRGB(lerp(0.08, 1, dayF), lerp(0.1, 1, dayF), lerp(0.16, 1, dayF));
    cc.lerp(new THREE.Color(1, 0.62, 0.48), twF * 0.7);
    cc.lerp(new THREE.Color(0.55, 0.58, 0.64).multiplyScalar(lerp(0.2, 1, dayF)), oc * 0.7);
    const count = Math.round(this.wp.clouds);
    this.clouds.forEach((c, i) => {
      const m = c.s.material as THREE.SpriteMaterial;
      m.color.copy(cc);
      m.opacity = (i < count ? 1 : 0) * (0.55 + 0.4 * oc);
      c.s.visible = m.opacity > 0.02;
    });
    this.snowU.uDensity.value = this.wp.snow;
    this.sky.visible = true;
  }

  get timeLabel() {
    const h = Math.floor(this.time), m = Math.floor((this.time - h) * 60);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  update(dt: number, cam: THREE.Vector3, follow: THREE.Vector3) {
    this.t += dt;
    if (this.timeScale > 0) this.time = (this.time + (dt * this.timeScale) / 3600) % 24;
    this.apply(dt);
    // gusty wind vector (west to east)
    const g = 0.6 + 0.8 * (this.gust.n2(this.t * 0.15, 3.3) * 0.5 + 0.5);
    this.wind.set(this.wp.wind * g, 0, this.wp.wind * 0.3 * Math.sin(this.t * 0.3));
    this.celestial.position.copy(cam);
    this.sky.position.copy(cam);
    for (const c of this.clouds) { c.s.position.x += (this.wp.wind * 0.6 + c.v) * dt; if (c.s.position.x - cam.x > 11000) c.s.position.x -= 22000; }
    // shadow follows the player (texel snapped)
    if (this.shadowsOn) {
      const d = 220, q = 220 / 1024;
      const fx = Math.round(follow.x / q) * q, fz = Math.round(follow.z / q) * q;
      this.sun.target.position.set(fx, follow.y, fz);
      this.sun.position.set(fx + this.sun.position.x * 0 + (this.sunDirForLight().x) * d * 2, follow.y + this.sunDirForLight().y * d * 2, fz + this.sunDirForLight().z * d * 2);
      this.sun.castShadow = this.sun.intensity > 0.08;
    } else {
      const l = this.sunDirForLight();
      this.sun.target.position.set(follow.x, follow.y, follow.z);
      this.sun.position.set(follow.x + l.x * 300, follow.y + l.y * 300, follow.z + l.z * 300);
    }
    this.sun.target.updateMatrixWorld();
    // snow
    this.snowU.uCam.value = cam; (this.snowU.uTime as { value: number }).value = this.t;
    (this.snowU.uVel.value as THREE.Vector3).set(this.wind.x * 0.5, -4.2 - this.wp.snow, this.wind.z * 0.5);
    this.snow.visible = this.wp.snow > 0.03;
    this.snowU.uScale.value = clamp(180 * (this.renderer.domElement.height / 900), 80, 400);
  }
  private sunDirForLight() {
    return this.sinE > -0.1 ? this.sunDir : this.tmpV.set(-this.sunDir.x, Math.abs(this.sunDir.y) * 0.8 + 0.3, -this.sunDir.z).normalize();
  }
  private tmpV = new THREE.Vector3();
  dispose() { this.scene.remove(this.sky); }
}
