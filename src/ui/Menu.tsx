import { useEffect, useMemo, useState } from "react";
import { MOUNTAINS, getMountain, renderThumb } from "../game/mountains";
import type { Weather } from "../game/env";

export interface Settings {
  mountain: string; time: number; weather: Weather; spawn: "main" | "back" | "summit"; quality: 0 | 1 | 2; timeScale: number; music: boolean;
}

const TIMES: { name: string; t: number }[] = [
  { name: "Sunrise", t: 6.15 }, { name: "Morning", t: 9 }, { name: "Midday", t: 12.5 }, { name: "Afternoon", t: 15.5 },
  { name: "Sunset", t: 17.85 }, { name: "Dusk", t: 18.45 }, { name: "Night", t: 22 },
];
const WEATHER: { name: string; w: Weather }[] = [{ name: "Clear", w: "clear" }, { name: "Cloudy", w: "cloudy" }, { name: "Snowfall", w: "snow" }, { name: "Blizzard", w: "storm" }];

export const KEYS: [string, string][] = [
  ["A / D", "Steer left and right (skiing) - strafe (walking)"], ["W", "Pole push to gain speed (skiing) - walk forward"], ["S", "Snowplow brake (skiing) - walk back"],
  ["Shift", "Tuck for speed (skiing) - run (walking)"], ["Space", "Jump"], ["E", "Ride lifts and carpets"], ["X", "Take skis off or put them on"],
  ["V", "First person / third person"], ["F", "Free camera"], ["M", "Open trail map"], ["R", "Recover if you get stuck"], ["Mouse", "Look around (click to capture)"],
  ["Scroll", "Camera distance"], ["H", "Hide interface"], ["Esc", "Pause and settings"],
];

export function ControlsList() {
  return (
    <div className="grid grid-cols-1 gap-1.5">
      {KEYS.map(([k, d]) => (
        <div key={k} className="flex items-center gap-3 text-sm">
          <span className="min-w-[84px] text-center px-2 py-1 rounded-md bg-white/10 border border-white/15 font-mono text-xs">{k}</span>
          <span className="text-slate-300">{d}</span>
        </div>
      ))}
    </div>
  );
}

const fmtClock = (t: number) => `${String(Math.floor(t)).padStart(2, "0")}:${String(Math.floor((t % 1) * 60)).padStart(2, "0")}`;

export default function Menu({ s, setS, onPlay, onWardrobe }: { s: Settings; setS: (s: Settings) => void; onPlay: () => void; onWardrobe: () => void }) {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [help, setHelp] = useState(false);
  // Generate terrain thumbnails one at a time so the menu stays responsive.
  useEffect(() => {
    let cancelled = false;
    let i = 0;
    const step = () => {
      if (cancelled || i >= MOUNTAINS.length) return;
      const m = MOUNTAINS[i++];
      const url = renderThumb(m, 160, 160);
      setThumbs((t) => (cancelled ? t : { ...t, [m.id]: url }));
      setTimeout(step, 30);
    };
    const id = setTimeout(step, 60);
    return () => { cancelled = true; clearTimeout(id); };
  }, []);
  const m = useMemo(() => getMountain(s.mountain), [s.mountain]);
  const set = (p: Partial<Settings>) => setS({ ...s, ...p });
  const apex = Math.max(...m.peaks.map((p) => p.h)) + m.baseElev;
  const vertical = apex - m.baseElev;
  const base0 = m.bases[0]?.name ?? "Main base";
  const base1 = m.bases[1]?.name ?? "Back base";

  return (
    <div className="absolute inset-0 overflow-y-auto scroll" style={{ background: "#0b1220" }}>
      {/* Background follows the selected mountain */}
      <div className="fixed inset-0 pointer-events-none" aria-hidden="true">
        <img key={m.id} src={m.image} alt="" className="w-full h-full object-cover fade-in" style={{ filter: "saturate(1.05)" }} />
        <div className="absolute inset-0" style={{ background: "linear-gradient(90deg, rgba(7,12,24,.92) 0%, rgba(7,12,24,.7) 45%, rgba(7,12,24,.25) 100%), linear-gradient(0deg, rgba(7,12,24,.9), transparent 45%)" }} />
      </div>
      <div className="relative min-h-full flex flex-col px-6 md:px-14 py-8 max-w-[1500px] mx-auto">
        <header className="flex items-center justify-between fade-in">
          <div className="flex items-center gap-3">
            <svg width="34" height="34" viewBox="0 0 34 34" fill="none"><path d="M2 28 13 8l6 10 4-6 9 16H2Z" fill="#ff8a3d" /><path d="M13 8l3.6 6.2-3.6 2.6-3.2-5.4L13 8Z" fill="#fff" opacity=".9" /></svg>
            <div>
              <div className="text-xl font-semibold tracking-wide leading-none">ALPINE DESCENT</div>
              <div className="label mt-1">Ski simulator</div>
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => setHelp(true)}>Controls</button>
            <button type="button" className="btn btn-ghost" onClick={onWardrobe}>Wardrobe</button>
          </div>
        </header>

        <div className="flex-1 grid lg:grid-cols-[1.05fr_1fr] gap-10 items-end mt-10">
          <div className="fade-in">
            <div className="label mb-3">Selected mountain</div>
            <h1 className="text-5xl md:text-7xl font-semibold tracking-tight leading-[1.02]">{m.name}</h1>
            <p className="text-lg text-slate-300 mt-3 max-w-xl">{m.description}</p>
            <div className="flex flex-wrap gap-8 mt-7">
              {[[`${m.runTarget}+`, "Runs"], [`${m.lifts}`, "Lifts"], [`${Math.round(vertical).toLocaleString()} m`, "Vertical"], [`${Math.round(apex).toLocaleString()} m`, "Summit"], [`${m.peaks.length}`, "Peaks"]].map(([v, l]) => (
                <div key={l}><div className="text-2xl font-semibold">{v}</div><div className="label mt-1">{l}</div></div>
              ))}
            </div>
            <div className="mt-8 flex gap-3 flex-wrap">
              <button type="button" className="btn btn-primary text-lg px-9 py-4" onClick={onPlay}>Enter the mountain</button>
              <button type="button" className="btn btn-ghost px-6" onClick={onWardrobe}>Customize outfit</button>
            </div>
          </div>

          <div className="glass-strong rounded-2xl p-5 fade-in">
            <div className="label mb-3">Mountain</div>
            <div className="grid grid-cols-3 gap-3">
              {MOUNTAINS.map((mm) => {
                const selected = s.mountain === mm.id;
                const mmApex = Math.max(...mm.peaks.map((p) => p.h)) + mm.baseElev;
                return (
                  <button key={mm.id} type="button" aria-pressed={selected} onClick={() => set({ mountain: mm.id, time: mm.defaultTime })} className={`relative rounded-xl overflow-hidden text-left h-44 border-2 transition-all ${selected ? "border-orange-400 scale-[1.02]" : "border-transparent opacity-80 hover:opacity-100"}`}>
                    <img src={mm.image} alt="" className="absolute inset-0 w-full h-full object-cover" />
                    <div className="absolute inset-0" style={{ background: "linear-gradient(0deg, rgba(5,10,20,.94), rgba(5,10,20,.05) 70%)" }} />
                    {thumbs[mm.id] && (
                      <div className="absolute top-2 right-2 flex flex-col items-center gap-1">
                        <img src={thumbs[mm.id]} alt={`${mm.name} terrain map`} className="w-16 h-16 sm:w-20 sm:h-20 rounded-md border border-white/40 shadow-lg" />
                        <span className="text-[9px] uppercase tracking-wider text-white/80 bg-black/50 rounded px-1">Terrain</span>
                      </div>
                    )}
                    {selected && <span className="absolute top-2 left-2 text-[10px] font-semibold uppercase tracking-wider bg-orange-500 text-white rounded-full px-2 py-0.5">Selected</span>}
                    <div className="absolute bottom-2 left-3 right-2">
                      <div className="font-semibold leading-tight">{mm.name}</div>
                      <div className="text-[11px] text-slate-300 leading-tight mt-0.5">{mm.tagline}</div>
                      <div className="text-[11px] text-slate-400 leading-tight mt-1">{mm.runTarget}+ runs · {mm.lifts} lifts · {Math.round(mmApex - mm.baseElev).toLocaleString()} m vertical</div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="grid sm:grid-cols-2 gap-5 mt-5">
              <div>
                <div className="label mb-2">Time of day · {fmtClock(s.time)}</div>
                <div className="flex flex-wrap gap-1.5">{TIMES.map((t) => <button key={t.name} type="button" className={`chip ${Math.abs(s.time - t.t) < 0.01 ? "chip-on" : ""}`} onClick={() => set({ time: t.t })}>{t.name}</button>)}</div>
                <input className="mt-3" type="range" min={0} max={24} step={0.05} value={s.time} onChange={(e) => set({ time: +e.target.value })} aria-label="Time of day" />
                <label className="flex items-center gap-2 text-sm text-slate-300 mt-2 cursor-pointer"><input type="checkbox" checked={s.timeScale > 0} onChange={(e) => set({ timeScale: e.target.checked ? 120 : 0 })} /> Let the day pass (2 minutes per hour)</label>
              </div>
              <div>
                <div className="label mb-2">Weather</div>
                <div className="flex flex-wrap gap-1.5">{WEATHER.map((w) => <button key={w.w} type="button" className={`chip ${s.weather === w.w ? "chip-on" : ""}`} onClick={() => set({ weather: w.w })}>{w.name}</button>)}</div>
                <div className="label mt-4 mb-2">Start location</div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className={`chip ${s.spawn === "main" ? "chip-on" : ""}`} onClick={() => set({ spawn: "main" })}>{base0}</button>
                  <button type="button" className={`chip ${s.spawn === "back" ? "chip-on" : ""}`} onClick={() => set({ spawn: "back" })}>{base1}</button>
                  <button type="button" className={`chip ${s.spawn === "summit" ? "chip-on" : ""}`} onClick={() => set({ spawn: "summit" })}>Summit station</button>
                </div>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-5 mt-5">
              <div>
                <div className="label mb-2">Graphics</div>
                <div className="flex gap-1.5">{["Performance", "Balanced", "Quality"].map((n, i) => <button key={n} type="button" className={`chip ${s.quality === i ? "chip-on" : ""}`} onClick={() => set({ quality: i as 0 | 1 | 2 })}>{n}</button>)}</div>
              </div>
              <div>
                <div className="label mb-2">Music</div>
                <div className="flex gap-1.5"><button type="button" className={`chip ${s.music ? "chip-on" : ""}`} onClick={() => set({ music: true })}>On</button><button type="button" className={`chip ${!s.music ? "chip-on" : ""}`} onClick={() => set({ music: false })}>Off</button></div>
              </div>
            </div>
          </div>
        </div>
        <footer className="mt-10 text-xs text-slate-500">Procedurally generated mountains. Every run, lift and tree is simulated in your browser.</footer>
      </div>

      {help && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 fade-in" onClick={() => setHelp(false)}>
          <div className="glass-strong rounded-2xl p-7 w-[560px] max-w-[92vw] max-h-[90vh] overflow-y-auto scroll" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-5"><div className="text-2xl font-semibold">Controls</div><button type="button" className="btn btn-ghost py-2" onClick={() => setHelp(false)}>Close</button></div>
            <ControlsList />
          </div>
        </div>
      )}
    </div>
  );
}
