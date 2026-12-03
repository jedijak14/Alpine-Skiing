import { useState } from "react";
import type { Game } from "../game/Game";
import type { Weather } from "../game/env";
import { ControlsList } from "./Menu";

export interface Prefs { master: number; music: number; sfx: number; fov: number; sens: number; timeScale: number }

function Slider({ label, value, min, max, step, onChange, fmt }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <div className="mb-4">
      <div className="flex justify-between text-sm mb-1"><span className="text-slate-300">{label}</span><span className="tabular-nums text-slate-400">{fmt ? fmt(value) : value}</span></div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
    </div>
  );
}

export default function PauseMenu({ game, prefs, setPrefs, onResume, onExit, onWardrobe, onMap }: { game: Game; prefs: Prefs; setPrefs: (p: Prefs) => void; onResume: () => void; onExit: () => void; onWardrobe: () => void; onMap: () => void }) {
  const [tab, setTab] = useState<"game" | "audio" | "controls">("game");
  const [time, setTime] = useState(game.env.time);
  const [weather, setWeather] = useState<Weather>(game.env.weather);
  const p = (x: Partial<Prefs>) => {
    const n = { ...prefs, ...x };
    setPrefs(n);
    game.setVolumes(n.master, n.music, n.sfx); game.setFov(n.fov); game.setSens(n.sens); game.setTimeScale(n.timeScale);
  };
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center fade-in" style={{ background: "rgba(5,9,18,.62)", backdropFilter: "blur(6px)" }}>
      <div className="glass-strong rounded-2xl w-[620px] max-w-[94vw] max-h-[92vh] flex flex-col overflow-hidden">
        <div className="p-6 pb-4 flex items-center justify-between">
          <div><div className="label">Paused</div><div className="text-3xl font-semibold mt-1">{game.world.def.name}</div></div>
          <button className="btn btn-primary" onClick={onResume}>Resume</button>
        </div>
        <div className="px-6 flex gap-1.5 border-b border-white/10 pb-4">
          {([["game", "Game"], ["audio", "Audio and view"], ["controls", "Controls"]] as const).map(([k, n]) => <button key={k} className={`chip ${tab === k ? "chip-on" : ""}`} onClick={() => setTab(k)}>{n}</button>)}
        </div>
        <div className="p-6 overflow-y-auto scroll flex-1">
          {tab === "game" && (<>
            <div className="label mb-2">Time of day</div>
            <Slider label={`Clock ${game.env.timeLabel}`} value={time} min={0} max={24} step={0.05} onChange={(v) => { setTime(v); game.setTime(v); }} fmt={(v) => `${String(Math.floor(v)).padStart(2, "0")}:${String(Math.floor((v % 1) * 60)).padStart(2, "0")}`} />
            <div className="flex flex-wrap gap-1.5 mb-5">
              {[["Sunrise", 6.15], ["Morning", 9], ["Midday", 12.5], ["Afternoon", 15.5], ["Sunset", 17.85], ["Dusk", 18.45], ["Night", 22]].map(([n, t]) => <button key={n as string} className="chip" onClick={() => { setTime(t as number); game.setTime(t as number); }}>{n}</button>)}
            </div>
            <Slider label="Day passes at" value={prefs.timeScale} min={0} max={600} step={30} onChange={(v) => p({ timeScale: v })} fmt={(v) => (v === 0 ? "Paused" : `${v / 60} game minutes per second`)} />
            <div className="label mb-2 mt-5">Weather</div>
            <div className="flex gap-1.5 mb-6">{([["clear", "Clear"], ["cloudy", "Cloudy"], ["snow", "Snowfall"], ["storm", "Blizzard"]] as [Weather, string][]).map(([w, n]) => <button key={w} className={`chip ${weather === w ? "chip-on" : ""}`} onClick={() => { setWeather(w); game.setWeather(w); }}>{n}</button>)}</div>
            <div className="grid grid-cols-2 gap-3">
              <button className="btn btn-ghost" onClick={onMap}>Open trail map</button>
              <button className="btn btn-ghost" onClick={onWardrobe}>Change outfit</button>
            </div>
          </>)}
          {tab === "audio" && (<>
            <Slider label="Master volume" value={prefs.master} min={0} max={1} step={0.05} onChange={(v) => p({ master: v })} fmt={(v) => `${Math.round(v * 100)}%`} />
            <Slider label="Music" value={prefs.music} min={0} max={1} step={0.05} onChange={(v) => p({ music: v })} fmt={(v) => `${Math.round(v * 100)}%`} />
            <Slider label="Effects" value={prefs.sfx} min={0} max={1.5} step={0.05} onChange={(v) => p({ sfx: v })} fmt={(v) => `${Math.round(v * 100)}%`} />
            <Slider label="Field of view" value={prefs.fov} min={50} max={105} step={1} onChange={(v) => p({ fov: v })} fmt={(v) => `${v} deg`} />
            <Slider label="Mouse sensitivity" value={prefs.sens} min={0.3} max={2.5} step={0.05} onChange={(v) => p({ sens: v })} fmt={(v) => `${v.toFixed(2)}x`} />
            <div className="label mb-2 mt-5">Render resolution</div>
            <div className="flex gap-1.5">{["Performance", "Balanced", "Quality"].map((n, i) => <button key={n} className="chip" onClick={() => game.setPixelRatio(i as 0 | 1 | 2)}>{n}</button>)}</div>
          </>)}
          {tab === "controls" && <ControlsList />}
        </div>
        <div className="p-4 border-t border-white/10 flex justify-between items-center">
          <span className="text-xs text-slate-500">Esc toggles this menu</span>
          <button className="btn btn-ghost" onClick={onExit}>Quit to main menu</button>
        </div>
      </div>
    </div>
  );
}
