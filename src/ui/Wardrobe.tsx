import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Avatar, Outfit, animate, DEFAULT_OUTFIT } from "../game/avatar";

const PALETTE = ["#d6382f", "#ff7a1a", "#f2b632", "#2fa86a", "#17b6c9", "#2f6fdb", "#1d4ed8", "#8b3fd1", "#c2185b", "#f4f4f2", "#9aa3ae", "#4a4f57", "#23272f", "#101216", "#5b3a2a", "#1b3a2c"];
const LENS = ["#3aa0ff", "#ff9d2e", "#e24a6d", "#9be15d", "#c9d2dc", "#7b5cff", "#101216", "#ffd24a"];

const PRESETS: { name: string; o: Outfit }[] = [
  { name: "Alpine Red", o: DEFAULT_OUTFIT },
  { name: "Midnight", o: { ...DEFAULT_OUTFIT, jacket: "#1f2937", accent: "#3aa0ff", pattern: 2, pants: "#0f1115", helmet: "#3aa0ff", goggle: "#3aa0ff", neck: "#3aa0ff", skis: "#101216", skiAccent: "#3aa0ff", headwear: "helmet" } },
  { name: "Glacier", o: { ...DEFAULT_OUTFIT, jacket: "#f4f4f2", accent: "#17b6c9", pattern: 1, pants: "#2f6fdb", helmet: "#f4f4f2", goggle: "#17b6c9", neck: "#17b6c9", skis: "#f4f4f2", skiAccent: "#2f6fdb", headwear: "visor" } },
  { name: "Sunset", o: { ...DEFAULT_OUTFIT, jacket: "#ff7a1a", accent: "#2a1d3a", pattern: 2, pants: "#2a1d3a", helmet: "#2a1d3a", goggle: "#ff9d2e", neck: "#c2185b", skis: "#c2185b", skiAccent: "#ff7a1a", headwear: "beanie", neckStyle: "gaiter" } },
  { name: "Forest", o: { ...DEFAULT_OUTFIT, jacket: "#2d5a3d", accent: "#c9a227", pattern: 3, pants: "#1b3a2c", helmet: "#1b3a2c", goggle: "#9be15d", neck: "#c9a227", skis: "#1b3a2c", skiAccent: "#c9a227", backpack: true, pack: "#5b3a2a" } },
  { name: "Monochrome", o: { ...DEFAULT_OUTFIT, jacket: "#101216", accent: "#9aa3ae", pattern: 4, pants: "#101216", helmet: "#101216", goggle: "#c9d2dc", neck: "#9aa3ae", skis: "#9aa3ae", skiAccent: "#101216", headwear: "beanie", neckStyle: "gaiter", gloves: "#4a4f57" } },
];

type Pose = "stand" | "carve" | "tuck" | "walk" | "lift";

function Swatches({ value, onChange, colors = PALETTE }: { value: string; onChange: (c: string) => void; colors?: string[] }) {
  return (
    <div className="flex flex-wrap gap-2 items-center">
      {colors.map((c) => (
        <button key={c} onClick={() => onChange(c)} aria-label={c} className="w-7 h-7 rounded-full transition-transform hover:scale-110" style={{ background: c, boxShadow: value.toLowerCase() === c ? "0 0 0 2px #0b1220, 0 0 0 4px #ff8a3d" : "inset 0 0 0 1px rgba(255,255,255,.25)" }} />
      ))}
      <label className="w-7 h-7 rounded-full overflow-hidden cursor-pointer relative" style={{ background: "conic-gradient(#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)" }} title="Custom colour">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="opacity-0 absolute inset-0 cursor-pointer" />
      </label>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-5">
      <div className="label mb-2">{label}</div>
      {children}
    </div>
  );
}

const TABS = ["Presets", "Jacket", "Pants", "Headwear", "Goggles", "Gloves", "Neck", "Boots", "Skis", "Pack"] as const;

export default function Wardrobe({ outfit, onChange, onClose, inGame }: { outfit: Outfit; onChange: (o: Outfit) => void; onClose: () => void; inGame?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Presets");
  const [pose, setPose] = useState<Pose>("stand");
  const [motion, setMotion] = useState(true);
  const avRef = useRef<Avatar | null>(null);
  const poseRef = useRef<Pose>("stand");
  const motionRef = useRef(true);
  poseRef.current = pose; motionRef.current = motion;
  const set = (p: Partial<Outfit>) => onChange({ ...outfit, ...p });

  useEffect(() => {
    const canvas = ref.current!;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.85;
    renderer.shadowMap.enabled = true;
    const scene = new THREE.Scene();
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.5;
    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    scene.add(new THREE.HemisphereLight("#cfe3ff", "#8aa0b8", 2.4));
    const sun = new THREE.DirectionalLight("#fff1dc", 7);
    sun.position.set(3, 5, 4); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -2; sun.shadow.camera.right = 2; sun.shadow.camera.top = 2; sun.shadow.camera.bottom = -2;
    scene.add(sun);
    const rim = new THREE.DirectionalLight("#7fb4ff", 3); rim.position.set(-4, 3, -3); scene.add(rim);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(2.6, 64), new THREE.MeshStandardMaterial({ color: "#e8eef6", roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
    const av = new Avatar(outfit);
    av.root.traverse((o) => { o.castShadow = true; });
    avRef.current = av;
    scene.add(av.group);
    let az = 0.5, el = 0.12, dist = 5.2, drag = false, lx = 0, ly = 0;
    const down = (e: PointerEvent) => { drag = true; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => { if (!drag) return; az -= (e.clientX - lx) * 0.008; el = Math.max(-0.1, Math.min(1.2, el + (e.clientY - ly) * 0.005)); lx = e.clientX; ly = e.clientY; };
    const up = () => { drag = false; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); dist = Math.max(2.2, Math.min(8, dist * (1 + e.deltaY * 0.001))); };
    canvas.addEventListener("pointerdown", down); canvas.addEventListener("pointermove", move); canvas.addEventListener("pointerup", up); canvas.addEventListener("wheel", wheel, { passive: false });
    let raf = 0, last = performance.now(), t = 0;
    const wind = new THREE.Vector3();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
      const p = poseRef.current, a = avRef.current!;
      a.setSkis(p !== "walk");
      let sy = 0;
      if (motionRef.current && p !== "lift") {
        const px = Math.sin(t * 1.1) * 0.5, pz = Math.cos(t * 1.1) * 0.5 * 0.6;
        a.root.position.set(px, 0, pz);
        sy = Math.atan2(Math.cos(t * 1.1) * 0.5, -Math.sin(t * 1.1) * 0.3);
      } else a.root.position.set(0, 0, 0);
      if (p === "lift") a.root.position.y = 0.65;
      a.root.rotation.y += ((motionRef.current && p !== "lift" ? sy : 0) - a.root.rotation.y) * Math.min(1, dt * 4);
      wind.set(Math.sin(t * 0.7) * 2, 0, Math.cos(t * 0.5) * 2);
      animate(a, { mode: p === "stand" ? "stand" : p === "walk" ? "walk" : p === "lift" ? "sit" : "ski", speed: p === "carve" ? 14 : p === "tuck" ? 26 : p === "walk" ? 2.5 : 0, turn: p === "carve" ? Math.sin(t * 1.3) : 0, tuck: p === "tuck" ? 1 : 0, brake: 0, pole: 0, air: false, t, dt });
      a.update(dt, wind);
      if (p === "lift") a.root.position.y = 0.65 + 0.0;
      cam.position.set(Math.sin(az) * Math.cos(el) * dist, 1.0 + Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist);
      cam.lookAt(0, 0.92, 0);
      renderer.render(scene, cam);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerup", up); canvas.removeEventListener("wheel", wheel);
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { avRef.current?.setOutfit(outfit); avRef.current?.root.traverse((o) => { o.castShadow = true; }); }, [outfit]);

  return (
    <div className="absolute inset-0 z-40 flex fade-in" style={{ background: inGame ? "rgba(6,10,20,.82)" : "linear-gradient(120deg,#0b1424,#16263d 55%,#2a2f4a)" }}>
      <div className="flex-1 relative">
        <canvas ref={ref} className="absolute inset-0 w-full h-full touch-none cursor-grab" />
        <div className="absolute top-6 left-8">
          <div className="label">Wardrobe</div>
          <div className="text-3xl font-semibold mt-1">Choose your kit</div>
          <div className="text-sm text-slate-400 mt-1">Drag to rotate. Scroll to zoom. Cloth reacts to motion and wind.</div>
        </div>
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 glass rounded-full p-1.5 flex gap-1">
          {(["stand", "carve", "tuck", "walk", "lift"] as Pose[]).map((p) => (
            <button key={p} onClick={() => setPose(p)} className={`px-4 py-2 rounded-full text-sm font-medium capitalize ${pose === p ? "bg-white text-slate-900" : "text-slate-300 hover:bg-white/10"}`}>{p === "lift" ? "Chairlift" : p}</button>
          ))}
          <button onClick={() => setMotion(!motion)} className={`px-4 py-2 rounded-full text-sm font-medium ${motion ? "bg-orange-500 text-white" : "text-slate-300 hover:bg-white/10"}`}>Motion {motion ? "on" : "off"}</button>
        </div>
      </div>
      <div className="w-[430px] glass-strong h-full flex flex-col">
        <div className="flex flex-wrap gap-1.5 p-4 border-b border-white/10">
          {TABS.map((t) => (<button key={t} onClick={() => setTab(t)} className={`chip ${tab === t ? "chip-on" : ""}`}>{t}</button>))}
        </div>
        <div className="flex-1 overflow-y-auto scroll p-6">
          {tab === "Presets" && (
            <div className="grid grid-cols-2 gap-3">
              {PRESETS.map((p) => (
                <button key={p.name} onClick={() => onChange(p.o)} className="rounded-xl p-3 text-left border border-white/10 hover:border-orange-400/70 bg-white/5 transition-colors">
                  <div className="flex gap-1 mb-2">{[p.o.jacket, p.o.accent, p.o.pants, p.o.helmet, p.o.skis].map((c, i) => <span key={i} className="w-5 h-5 rounded-full" style={{ background: c, boxShadow: "inset 0 0 0 1px rgba(255,255,255,.2)" }} />)}</div>
                  <div className="text-sm font-medium">{p.name}</div>
                </button>
              ))}
            </div>
          )}
          {tab === "Jacket" && (<>
            <Row label="Main colour"><Swatches value={outfit.jacket} onChange={(c) => set({ jacket: c })} /></Row>
            <Row label="Accent colour"><Swatches value={outfit.accent} onChange={(c) => set({ accent: c })} /></Row>
            <Row label="Pattern">
              <div className="flex gap-2 flex-wrap">{["Solid", "Chest band", "Colour block", "Camo", "Stripes"].map((n, i) => <button key={n} onClick={() => set({ pattern: i })} className={`chip ${outfit.pattern === i ? "chip-on" : ""}`}>{n}</button>)}</div>
            </Row>
          </>)}
          {tab === "Pants" && <Row label="Pants colour"><Swatches value={outfit.pants} onChange={(c) => set({ pants: c })} /></Row>}
          {tab === "Headwear" && (<>
            <Row label="Style"><div className="flex gap-2">{(["helmet", "visor", "beanie"] as const).map((n) => <button key={n} onClick={() => set({ headwear: n })} className={`chip capitalize ${outfit.headwear === n ? "chip-on" : ""}`}>{n === "visor" ? "Helmet with visor" : n}</button>)}</div></Row>
            <Row label="Colour"><Swatches value={outfit.helmet} onChange={(c) => set({ helmet: c })} /></Row>
            <Row label="Face covering (balaclava)"><Swatches value={outfit.mask} onChange={(c) => set({ mask: c })} colors={["#17191e", "#4a4f57", "#f4f4f2", "#1b3a2c", "#2f6fdb", "#d6382f"]} /></Row>
          </>)}
          {tab === "Goggles" && <Row label="Lens colour"><Swatches value={outfit.goggle} onChange={(c) => set({ goggle: c })} colors={LENS} /></Row>}
          {tab === "Gloves" && <Row label="Glove colour"><Swatches value={outfit.gloves} onChange={(c) => set({ gloves: c })} /></Row>}
          {tab === "Neck" && (<>
            <Row label="Style"><div className="flex gap-2">{(["scarf", "gaiter"] as const).map((n) => <button key={n} onClick={() => set({ neckStyle: n })} className={`chip capitalize ${outfit.neckStyle === n ? "chip-on" : ""}`}>{n === "scarf" ? "Scarf with tails" : "Neck gaiter"}</button>)}</div></Row>
            <Row label="Colour"><Swatches value={outfit.neck} onChange={(c) => set({ neck: c })} /></Row>
          </>)}
          {tab === "Boots" && <Row label="Boot colour"><Swatches value={outfit.boots} onChange={(c) => set({ boots: c })} /></Row>}
          {tab === "Skis" && (<>
            <Row label="Ski colour"><Swatches value={outfit.skis} onChange={(c) => set({ skis: c })} /></Row>
            <Row label="Stripe colour"><Swatches value={outfit.skiAccent} onChange={(c) => set({ skiAccent: c })} /></Row>
          </>)}
          {tab === "Pack" && (<>
            <Row label="Backpack"><div className="flex gap-2"><button onClick={() => set({ backpack: false })} className={`chip ${!outfit.backpack ? "chip-on" : ""}`}>None</button><button onClick={() => set({ backpack: true })} className={`chip ${outfit.backpack ? "chip-on" : ""}`}>Touring pack</button></div></Row>
            {outfit.backpack && <Row label="Pack colour"><Swatches value={outfit.pack} onChange={(c) => set({ pack: c })} /></Row>}
          </>)}
        </div>
        <div className="p-4 border-t border-white/10 flex gap-3">
          <button className="btn btn-ghost flex-1" onClick={() => onChange(DEFAULT_OUTFIT)}>Reset</button>
          <button className="btn btn-primary flex-1" onClick={onClose}>{inGame ? "Back to game" : "Done"}</button>
        </div>
      </div>
    </div>
  );
}
