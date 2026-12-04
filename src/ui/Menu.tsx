import { useEffect, useMemo, useState } from "react";
import { MOUNTAINS, getMountain, renderThumb } from "../game/mountains";
import type { Weather } from "../game/env";

export interface Settings {
  mountain: string; time: number; weather: Weather; spawn: "main" | "back" | "summit"; quality: 0 | 1 | 2; timeScale: number; music: boolean;
}

const TIMES: { name: string; t: number }[] = [
  { name: "Dawn", t: 6.15 }, { name: "Morning", t: 9 }, { name: "Noon", t: 12.5 }, { name: "Afternoon", t: 15.5 },
  { name: "Sunset", t: 17.85 }, { name: "Dusk", t: 18.45 }, { name: "Night", t: 22 },
];
const WEATHER: { name: string; w: Weather }[] = [{ name: "Clear", w: "clear" }, { name: "Clouds", w: "cloudy" }, { name: "Snowfall", w: "snow" }, { name: "Blizzard", w: "storm" }];

export const KEYS: [string, string][] = [
  ["A / D", "Steer left and right (skiing) - strafe (walking)"], ["W", "Pole push to gain speed (skiing) - walk forward"], ["S", "Snowplow brake (skiing) - walk back"],
  ["Shift", "Tuck for speed (skiing) - run (walking)"], ["Space", "Jump"], ["E", "Ride lifts and carpets"], ["X", "Take skis off or put them on"],
  ["V", "First person / third person"], ["F", "Free camera"], ["M", "Open trail map"], ["R", "Recover if you get stuck"], ["Mouse", "Look around (click to capture)"],
  ["Scroll", "Camera distance"], ["H", "Hide interface"], ["Esc", "Pause and settings"],
];

export function ControlsList() {
  return <div className="grid grid-cols-1 gap-2">{KEYS.map(([k, d]) => <div key={k} className="flex items-center gap-3 text-sm"><span className="min-w-[84px] text-center px-2 py-1.5 rounded-lg bg-white/[.07] border border-white/10 font-mono text-xs text-white">{k}</span><span className="text-slate-300">{d}</span></div>)}</div>;
}

const fmtClock = (t: number) => `${String(Math.floor(t)).padStart(2, "0")}:${String(Math.floor((t % 1) * 60)).padStart(2, "0")}`;

export default function Menu({ s, setS, onPlay, onWardrobe }: { s: Settings; setS: (s: Settings) => void; onPlay: () => void; onWardrobe: () => void }) {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [help, setHelp] = useState(false);
  useEffect(() => {
    let cancelled = false, i = 0;
    const step = () => {
      if (cancelled || i >= MOUNTAINS.length) return;
      const m = MOUNTAINS[i++];
      const url = renderThumb(m, 192, 192);
      setThumbs((t) => cancelled ? t : { ...t, [m.id]: url });
      setTimeout(step, 24);
    };
    const id = setTimeout(step, 40);
    return () => { cancelled = true; clearTimeout(id); };
  }, []);
  const m = useMemo(() => getMountain(s.mountain), [s.mountain]);
  const set = (p: Partial<Settings>) => setS({ ...s, ...p });
  const apex = Math.max(...m.peaks.map((p) => p.h)) + m.baseElev;
  const vertical = apex - m.baseElev;
  const base0 = m.bases[0]?.name ?? "Main base";
  const base1 = m.bases[1]?.name ?? "Back base";

  return (
    <main className="alpine-menu absolute inset-0 overflow-y-auto scroll text-white">
      <div className="alpine-menu-bg" aria-hidden="true"><img key={m.id} src={m.image} alt="" /><div /></div>
      <div className="alpine-menu-content">
        <header className="alpine-topbar">
          <div className="brand-lockup">
            <svg width="38" height="38" viewBox="0 0 38 38" fill="none" aria-hidden="true"><path d="m2 31 12-23 7 12 4-7 11 18H2Z" fill="#f5a34d"/><path d="m14 8 4 7-4 3-3-6 3-4Z" fill="#fff"/></svg>
            <div><div className="brand-name">ALPINE DESCENT</div><div className="brand-sub">A mountain is waiting</div></div>
          </div>
          <div className="topbar-actions"><button className="menu-link" onClick={() => setHelp(true)}>Controls <span className="key-hint">?</span></button><button className="menu-link" onClick={onWardrobe}>Rider <span aria-hidden="true">↗</span></button></div>
        </header>

        <section className="menu-hero" aria-labelledby="mountain-title">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot"/> THE HIGH COUNTRY · {m.tagline.toUpperCase()}</div>
            <h1 id="mountain-title">{m.name}</h1>
            <p>{m.description}</p>
            <div className="hero-stats" aria-label="Resort stats">
              {[[`${m.runTarget}+`, "Lines"], [`${m.lifts}`, "Lift network"], [`${Math.round(vertical).toLocaleString()} m`, "Vertical"]].map(([v, l]) => <div className="hero-stat" key={l}><strong>{v}</strong><span>{l}</span></div>)}
            </div>
            <div className="hero-actions"><button type="button" className="launch-button" onClick={onPlay}><span>Drop in</span><span className="launch-arrow">↗</span></button><button type="button" className="outfit-button" onClick={onWardrobe}>Customize rider <span>→</span></button></div>
          </div>
          <div className="hero-aside"><span className="vertical-rule"/><span className="aside-caption">FIND YOUR<br/>OWN LINE</span><span className="aside-index">0{MOUNTAINS.findIndex((x) => x.id === m.id) + 1} <i>/ 0{MOUNTAINS.length}</i></span></div>
        </section>

        <section className="resort-section" aria-label="Choose a mountain">
          <div className="section-heading"><div><span className="section-kicker">CHOOSE YOUR TERRAIN</span><h2>Three worlds. Your line.</h2></div><span className="section-count">0{MOUNTAINS.length} DESTINATIONS</span></div>
          <div className="resort-grid">
            {MOUNTAINS.map((mm, i) => {
              const selected = m.id === mm.id;
              const mmApex = Math.max(...mm.peaks.map((p) => p.h)) + mm.baseElev;
              return <button key={mm.id} type="button" aria-pressed={selected} onClick={() => set({ mountain: mm.id, time: mm.defaultTime })} className={`resort-card ${selected ? "is-selected" : ""}`}>
                <div className="resort-art"><img src={mm.image} alt=""/><span className="resort-number">0{i + 1}</span>{thumbs[mm.id] && <img className="resort-map-thumb" src={thumbs[mm.id]} alt={`${mm.name} terrain preview`}/>}<span className="terrain-label">TRAIL MAP</span><span className="select-mark" aria-hidden="true">{selected ? "✓" : "+"}</span></div>
                <div className="resort-info"><div className="resort-title-row"><strong>{mm.name}</strong><span>{selected ? "SELECTED" : "EXPLORE"}</span></div><p>{mm.tagline}</p><div className="resort-facts">{mm.runTarget}+ lines <b>·</b> {mm.lifts} lifts <b>·</b> {Math.round(mmApex - mm.baseElev).toLocaleString()} m</div></div>
              </button>;
            })}
          </div>
        </section>

        <section className="conditions-section" aria-label="Mountain conditions and preferences">
          <div className="section-heading conditions-heading"><div><span className="section-kicker">SET THE SCENE</span><h2>Your mountain, your moment.</h2></div><span className="clock-display">{fmtClock(s.time)} <i>LOCAL TIME</i></span></div>
          <div className="conditions-grid">
            <div className="condition-card time-card"><div className="control-title">Time of day</div><div className="option-row">{TIMES.map((t) => <button key={t.name} type="button" className={`chip ${Math.abs(s.time - t.t) < 0.01 ? "chip-on" : ""}`} onClick={() => set({ time: t.t })}>{t.name}</button>)}</div><input type="range" min={0} max={24} step={0.05} value={s.time} onChange={(e) => set({ time: +e.target.value })} aria-label="Time of day"/><label className="check-row"><input type="checkbox" checked={s.timeScale > 0} onChange={(e) => set({ timeScale: e.target.checked ? 120 : 0 })}/> Let the day pass</label></div>
            <div className="condition-card"><div className="control-title">Weather</div><div className="option-row">{WEATHER.map((w) => <button key={w.w} type="button" className={`chip ${s.weather === w.w ? "chip-on" : ""}`} onClick={() => set({ weather: w.w })}>{w.name}</button>)}</div><div className="control-title second-title">Start point</div><div className="option-row">{[["main", base0], ["back", base1], ["summit", "Summit"]].map(([id, name]) => <button key={id} type="button" className={`chip ${s.spawn === id ? "chip-on" : ""}`} onClick={() => set({ spawn: id as Settings["spawn"] })}>{name}</button>)}</div></div>
            <div className="condition-card"><div className="control-title">Graphics</div><div className="option-row">{["Performance", "Balanced", "Quality"].map((n, i) => <button key={n} type="button" className={`chip ${s.quality === i ? "chip-on" : ""}`} onClick={() => set({ quality: i as 0 | 1 | 2 })}>{n}</button>)}</div><div className="control-title second-title">Soundtrack</div><div className="option-row"><button type="button" className={`chip ${s.music ? "chip-on" : ""}`} onClick={() => set({ music: true })}>On</button><button type="button" className={`chip ${!s.music ? "chip-on" : ""}`} onClick={() => set({ music: false })}>Off</button></div></div>
          </div>
        </section>
        <footer className="menu-footer"><span>ALPINE DESCENT <i>·</i> SKI THE LINE LESS TRAVELED</span><span>BUILT FOR THE MOUNTAIN</span></footer>
      </div>
      {help && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 fade-in" onClick={() => setHelp(false)}><div className="glass-strong rounded-2xl p-7 w-[560px] max-w-full max-h-[90vh] overflow-y-auto scroll" onClick={(e) => e.stopPropagation()}><div className="flex justify-between items-center mb-5"><div><div className="section-kicker">ON THE MOUNTAIN</div><div className="text-2xl font-semibold mt-1">Controls</div></div><button type="button" className="btn btn-ghost py-2" onClick={() => setHelp(false)}>Close</button></div><ControlsList/></div></div>}
    </main>
  );
}
