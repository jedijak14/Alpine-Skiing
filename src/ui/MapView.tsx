import { useEffect, useMemo, useRef, useState } from "react";
import type { Game } from "../game/Game";
import { DIFF_NAMES, DIFF_MAP_COLORS } from "../game/types";
import type { Run, Lift } from "../game/types";
import { DiffIcon } from "./HUD";

type Sel = { type: "run"; id: number } | { type: "lift"; id: number } | { type: "point"; x: number; z: number } | null;
const KINDS: Record<string, string> = { groomed: "Groomed", glade: "Tree run", bowl: "Open bowl" };
const liftKind = (l: Lift) => (l.kind === "carpet" ? "Magic carpet" : l.kind === "gondola" ? "Gondola" : `${l.seats}-seat chairlift`);

export default function MapView({ game, onClose }: { game: Game; onClose: () => void }) {
  const world = game.world;
  const ref = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const view = useRef({ cx: game.player.pos.x, cz: game.player.pos.z, s: 0.19 });
  const selRef = useRef<Sel>(null);
  const [sel, setSel] = useState<Sel>(null);
  const [tab, setTab] = useState<"runs" | "lifts" | "places">("runs");
  const [q, setQ] = useState("");
  const [diffs, setDiffs] = useState<boolean[]>([true, true, true, true]);
  const [kind, setKind] = useState<string>("all");
  const [sort, setSort] = useState<"long" | "steep" | "drop" | "name">("long");
  const [limit, setLimit] = useState(60);
  selRef.current = sel;

  const runs = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const a = world.runs.filter((r) => diffs[r.diff] && (kind === "all" || r.kind === kind) && (!ql || r.name.toLowerCase().includes(ql)));
    a.sort(sort === "long" ? (x, y) => y.length - x.length : sort === "steep" ? (x, y) => y.avgSlope - x.avgSlope : sort === "drop" ? (x, y) => y.drop - x.drop : (x, y) => x.name.localeCompare(y.name));
    return a;
  }, [world, q, diffs, kind, sort]);

  useEffect(() => { setLimit(60); }, [q, diffs, kind, sort]);

  const focus = (x: number, z: number, s?: number) => { view.current.cx = x; view.current.cz = z; if (s) view.current.s = Math.max(view.current.s, s); };

  const select = (s: Sel) => {
    setSel(s);
    if (s?.type === "run") { const r = world.runs[s.id]; const m = r.pts.length / 4 | 0; focus(r.pts[m * 2], r.pts[m * 2 + 1]); view.current.s = Math.min(view.current.s, 0.35); }
    if (s?.type === "lift") { const l = world.lifts[s.id]; focus((l.ax + l.bx) / 2, (l.az + l.bz) / 2); }
  };

  // drawing loop
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current, box = wrap.current;
      if (!c || !box) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = box.clientWidth, H = box.clientHeight;
      if (c.width !== Math.floor(W * dpr) || c.height !== Math.floor(H * dpr)) { c.width = Math.floor(W * dpr); c.height = Math.floor(H * dpr); }
      const ctx = c.getContext("2d")!;
      const v = view.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#0e1a2c"; ctx.fillRect(0, 0, W, H);
      const sx = (x: number) => (x - v.cx) * v.s + W / 2, sz = (z: number) => (z - v.cz) * v.s + H / 2;
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      ctx.drawImage(world.mapCanvas, sx(-world.half), sz(-world.half), world.size * v.s, world.size * v.s);
      // frame
      ctx.strokeStyle = "rgba(255,255,255,.25)"; ctx.lineWidth = 1;
      ctx.strokeRect(sx(-world.half), sz(-world.half), world.size * v.s, world.size * v.s);
      const s = selRef.current;
      if (s?.type === "run") {
        const r = world.runs[s.id];
        ctx.lineJoin = "round"; ctx.lineCap = "round";
        for (const [w, col] of [[7, "#fff"], [4, DIFF_MAP_COLORS[r.diff] === "#14161d" ? "#6b7280" : DIFF_MAP_COLORS[r.diff]]] as [number, string][]) {
          ctx.lineWidth = w; ctx.strokeStyle = col; ctx.beginPath();
          for (let i = 0; i < r.pts.length / 2; i++) ctx[i ? "lineTo" : "moveTo"](sx(r.pts[i * 2]), sz(r.pts[i * 2 + 1]));
          ctx.stroke();
        }
        ctx.fillStyle = "#22c55e"; ctx.beginPath(); ctx.arc(sx(r.pts[0]), sz(r.pts[1]), 6, 0, 7); ctx.fill();
        ctx.fillStyle = "#ef4444"; const n = r.pts.length / 2 - 1; ctx.beginPath(); ctx.arc(sx(r.pts[n * 2]), sz(r.pts[n * 2 + 1]), 6, 0, 7); ctx.fill();
      }
      if (s?.type === "lift") {
        const l = world.lifts[s.id];
        ctx.strokeStyle = "#ffd24a"; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(sx(l.ax), sz(l.az)); ctx.lineTo(sx(l.bx), sz(l.bz)); ctx.stroke();
      }
      // labels
      ctx.font = "600 11px Inter, system-ui, sans-serif"; ctx.textBaseline = "middle";
      if (v.s > 0.1) for (const l of world.lifts) {
        if (l.kind === "carpet" && v.s < 0.4) continue;
        const x = sx((l.ax + l.bx) / 2), z = sz((l.az + l.bz) / 2);
        if (x < -80 || z < -20 || x > W + 80 || z > H + 20) continue;
        const t = l.name, tw = ctx.measureText(t).width + 10;
        ctx.fillStyle = "rgba(10,16,28,.82)"; ctx.fillRect(x - tw / 2, z - 9, tw, 18);
        ctx.fillStyle = l.kind === "gondola" ? "#ffb15c" : l.kind === "carpet" ? "#ff7ad0" : "#fff"; ctx.textAlign = "center"; ctx.fillText(t, x, z);
      }
      if (v.s > 0.14) for (const b of world.buildings) {
        if (b.solid) continue;
        const x = sx(b.x), z = sz(b.z) + 16;
        ctx.fillStyle = "rgba(122,74,40,.9)"; const tw = ctx.measureText(b.name).width + 10; ctx.fillRect(x - tw / 2, z - 9, tw, 18);
        ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.fillText(b.name, x, z);
      }
      if (s?.type === "point") {
        ctx.strokeStyle = "#fff"; ctx.fillStyle = "#ff6a1f"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(sx(s.x), sz(s.z), 8, 0, 7); ctx.fill(); ctx.stroke();
      }
      // player
      const p = game.player;
      ctx.save(); ctx.translate(sx(p.pos.x), sz(p.pos.z)); ctx.rotate(Math.PI - p.camYaw);
      ctx.fillStyle = "#ff6a1f"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(9, 10); ctx.lineTo(0, 5); ctx.lineTo(-9, 10); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
      // scale bar
      const m = v.s > 0.5 ? 100 : v.s > 0.15 ? 500 : 1000;
      ctx.fillStyle = "#fff"; ctx.fillRect(W - 40 - m * v.s, H - 28, m * v.s, 3); ctx.textAlign = "right"; ctx.fillText(m >= 1000 ? `${m / 1000} km` : `${m} m`, W - 40, H - 40);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [game, world]);

  // pointer interaction
  useEffect(() => {
    const c = ref.current!;
    let down = false, moved = 0, lx = 0, ly = 0;
    const toWorld = (e: PointerEvent | WheelEvent) => { const r = c.getBoundingClientRect(), v = view.current; return { x: (e.clientX - r.left - r.width / 2) / v.s + v.cx, z: (e.clientY - r.top - r.height / 2) / v.s + v.cz }; };
    const pd = (e: PointerEvent) => { down = true; moved = 0; lx = e.clientX; ly = e.clientY; c.setPointerCapture(e.pointerId); };
    const pm = (e: PointerEvent) => { if (!down) return; const v = view.current; v.cx -= (e.clientX - lx) / v.s; v.cz -= (e.clientY - ly) / v.s; moved += Math.abs(e.clientX - lx) + Math.abs(e.clientY - ly); lx = e.clientX; ly = e.clientY; };
    const pu = (e: PointerEvent) => {
      if (!down) return; down = false;
      if (moved > 5) return;
      const { x, z } = toWorld(e), tol = 12 / view.current.s;
      let bestLift = -1, bd = tol;
      for (const l of world.lifts) {
        for (const [px, pz] of [[l.ax, l.az], [l.bx, l.bz]]) { const d = Math.hypot(px - x, pz - z); if (d < bd) { bd = d; bestLift = l.id; } }
        // along the line
        const dx = l.bx - l.ax, dz = l.bz - l.az, t = Math.max(0, Math.min(1, ((x - l.ax) * dx + (z - l.az) * dz) / (dx * dx + dz * dz)));
        const d = Math.hypot(l.ax + dx * t - x, l.az + dz * t - z);
        if (d < bd * 0.6) { bd = d / 0.6; bestLift = l.id; }
      }
      if (bestLift >= 0) { setSel({ type: "lift", id: bestLift }); return; }
      let bestRun = -1; bd = tol;
      for (const v of world.runIndex.near(x, z, Math.ceil(tol / 48))) {
        const r = world.runs[(v / 1024) | 0], i = v & 1023;
        const d = Math.hypot(r.pts[i * 2] - x, r.pts[i * 2 + 1] - z);
        if (d < bd) { bd = d; bestRun = r.id; }
      }
      if (bestRun >= 0) { setSel({ type: "run", id: bestRun }); return; }
      setSel({ type: "point", x, z });
    };
    const wh = (e: WheelEvent) => {
      e.preventDefault();
      const v = view.current, before = toWorld(e);
      v.s = Math.max(0.07, Math.min(3.5, v.s * Math.exp(-e.deltaY * 0.0014)));
      const after = toWorld(e);
      v.cx += before.x - after.x; v.cz += before.z - after.z;
    };
    c.addEventListener("pointerdown", pd); c.addEventListener("pointermove", pm); c.addEventListener("pointerup", pu); c.addEventListener("wheel", wh, { passive: false });
    const key = (e: KeyboardEvent) => { if ((e.target as HTMLElement)?.tagName === "INPUT") { if (e.code === "Escape") (e.target as HTMLElement).blur(); return; } if (e.code === "Escape" || e.code === "KeyM") onClose(); };
    window.addEventListener("keydown", key);
    return () => { c.removeEventListener("pointerdown", pd); c.removeEventListener("pointermove", pm); c.removeEventListener("pointerup", pu); c.removeEventListener("wheel", wh); window.removeEventListener("keydown", key); };
  }, [world, onClose]);

  const go = (fn: () => void) => { fn(); onClose(); };
  const run: Run | null = sel?.type === "run" ? world.runs[sel.id] : null;
  const lift: Lift | null = sel?.type === "lift" ? world.lifts[sel.id] : null;

  return (
    <div className="absolute inset-0 z-30 flex fade-in" style={{ background: "#0b1220" }}>
      <div className="w-[390px] glass-strong h-full flex flex-col shrink-0">
        <div className="p-5 pb-3 flex items-start justify-between">
          <div><div className="label">Trail map</div><div className="text-2xl font-semibold mt-1">{world.def.name}</div></div>
          <button className="btn btn-ghost py-2 px-4" onClick={onClose}>Close</button>
        </div>
        <div className="px-5 flex gap-1.5">
          {([["runs", `Runs (${world.runs.length})`], ["lifts", `Lifts (${world.lifts.length})`], ["places", "Places"]] as const).map(([k, n]) => <button key={k} className={`chip ${tab === k ? "chip-on" : ""}`} onClick={() => setTab(k)}>{n}</button>)}
        </div>
        {tab === "runs" && (
          <div className="px-5 pt-3">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search runs" className="w-full rounded-lg bg-white/8 border border-white/15 px-3 py-2 text-sm outline-none focus:border-orange-400" style={{ background: "rgba(255,255,255,.07)" }} />
            <div className="flex gap-1.5 mt-3 flex-wrap items-center">
              {DIFF_NAMES.map((n, i) => (
                <button key={n} onClick={() => setDiffs(diffs.map((d, j) => (j === i ? !d : d)))} className={`chip flex items-center gap-1.5 ${diffs[i] ? "" : "opacity-40"}`}><DiffIcon d={i} size={13} />{n === "Double Black" ? "Double" : n}</button>
              ))}
            </div>
            <div className="flex gap-1.5 mt-2 flex-wrap">
              {[["all", "All types"], ["groomed", "Groomed"], ["glade", "Tree runs"], ["bowl", "Bowls"]].map(([k, n]) => <button key={k} onClick={() => setKind(k)} className={`chip ${kind === k ? "chip-on" : ""}`}>{n}</button>)}
            </div>
            <div className="flex items-center justify-between mt-3 text-xs text-slate-400">
              <span>{runs.length} runs match</span>
              <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="bg-transparent border border-white/15 rounded-md px-2 py-1 text-slate-200">
                <option value="long" className="text-black">Longest</option><option value="drop" className="text-black">Most vertical</option><option value="steep" className="text-black">Steepest</option><option value="name" className="text-black">Name</option>
              </select>
            </div>
          </div>
        )}
        <div className="flex-1 overflow-y-auto scroll px-3 py-3 mt-1">
          {tab === "runs" && (<>
            {runs.slice(0, limit).map((r) => (
              <button key={r.id} onClick={() => select({ type: "run", id: r.id })} className={`w-full text-left flex items-center gap-3 px-3 py-2 rounded-lg ${sel?.type === "run" && sel.id === r.id ? "bg-orange-500/25" : "hover:bg-white/8"}`}>
                <DiffIcon d={r.diff} size={18} />
                <div className="flex-1 min-w-0"><div className="text-sm font-medium truncate">{r.name}</div><div className="text-[11px] text-slate-400">{KINDS[r.kind]} - {DIFF_NAMES[r.diff]}</div></div>
                <div className="text-right text-xs text-slate-300 tabular-nums"><div>{(r.length / 1000).toFixed(1)} km</div><div className="text-slate-500">{Math.round(r.drop)} m</div></div>
              </button>
            ))}
            {runs.length > limit && <button className="btn btn-ghost w-full mt-2 py-2" onClick={() => setLimit(limit + 120)}>Show more</button>}
          </>)}
          {tab === "lifts" && world.lifts.map((l) => (
            <button key={l.id} onClick={() => select({ type: "lift", id: l.id })} className={`w-full text-left px-3 py-2.5 rounded-lg ${sel?.type === "lift" && sel.id === l.id ? "bg-orange-500/25" : "hover:bg-white/8"}`}>
              <div className="text-sm font-medium">{l.name}</div>
              <div className="text-[11px] text-slate-400">{liftKind(l)} - {Math.round(l.L)} m - {Math.round(l.ty - l.by)} m vertical</div>
            </button>
          ))}
          {tab === "places" && (<>
            {world.spawns.map((s) => (
              <button key={s.id} onClick={() => go(() => game.goToSpawn(s.id))} className="w-full text-left px-3 py-3 rounded-lg hover:bg-white/8 flex justify-between items-center">
                <span className="text-sm font-medium">{s.name}</span><span className="text-xs text-orange-300">Teleport</span>
              </button>
            ))}
            <div className="label px-3 pt-4 pb-2">Lodges and huts</div>
            {world.buildings.filter((b) => !b.solid).map((b) => (
              <button key={b.id} onClick={() => select({ type: "point", x: b.x + Math.sin(b.yaw) * (b.d / 2 + 10), z: b.z + Math.cos(b.yaw) * (b.d / 2 + 10) })} className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/8 text-sm">{b.name}</button>
            ))}
          </>)}
        </div>
        <div className="p-4 border-t border-white/10 text-[11px] text-slate-400 leading-5">Click a lift or run on the map to select it. Drag to pan, scroll to zoom. Selecting a point lets you teleport there.</div>
      </div>

      <div ref={wrap} className="flex-1 relative">
        <canvas ref={ref} className="absolute inset-0 w-full h-full cursor-crosshair touch-none" />
        <div className="absolute top-5 right-5 glass rounded-xl px-4 py-3 text-xs flex flex-col gap-1.5">
          <div className="label">Legend</div>
          {DIFF_NAMES.map((n, i) => <div key={n} className="flex items-center gap-2"><DiffIcon d={i} size={13} />{n}</div>)}
          <div className="flex items-center gap-2"><span className="w-3 h-[3px] bg-black border-y border-white" />Chairlift</div>
          <div className="flex items-center gap-2"><span className="w-3 h-[3px]" style={{ background: "#e8890c" }} />Gondola</div>
          <div className="flex items-center gap-2"><span className="w-3 h-[3px]" style={{ background: "#d4249a" }} />Magic carpet</div>
        </div>
        {sel && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 glass-strong rounded-2xl px-6 py-4 flex items-center gap-6 fade-in min-w-[460px]">
            <div className="flex-1">
              {run && (<><div className="flex items-center gap-2"><DiffIcon d={run.diff} size={20} /><span className="text-lg font-semibold">{run.name}</span></div>
                <div className="text-xs text-slate-400 mt-1">{KINDS[run.kind]} - {DIFF_NAMES[run.diff]} - {(run.length / 1000).toFixed(2)} km - {Math.round(run.drop)} m vertical - avg {run.avgSlope.toFixed(0)} deg</div></>)}
              {lift && (<><div className="text-lg font-semibold">{lift.name}</div><div className="text-xs text-slate-400 mt-1">{liftKind(lift)} - {Math.round(lift.L)} m long - {Math.round(lift.ty - lift.by)} m vertical - {Math.round(lift.by + world.def.baseElev)} to {Math.round(lift.ty + world.def.baseElev)} m</div></>)}
              {sel.type === "point" && (<><div className="text-lg font-semibold">Map point</div><div className="text-xs text-slate-400 mt-1">Elevation {Math.round(world.h(sel.x, sel.z) + world.def.baseElev)} m</div></>)}
            </div>
            {run && <button className="btn btn-primary" onClick={() => go(() => game.goToRun(run.id))}>Go to start</button>}
            {lift && <button className="btn btn-primary" onClick={() => go(() => game.goToLift(lift.id))}>Go to lift</button>}
            {sel.type === "point" && <button className="btn btn-primary" onClick={() => go(() => game.teleport(sel.x, sel.z))}>Teleport here</button>}
            <button className="btn btn-ghost py-2" onClick={() => setSel(null)}>Clear</button>
          </div>
        )}
      </div>
    </div>
  );
}
