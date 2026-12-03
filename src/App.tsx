import { useCallback, useEffect, useRef, useState } from "react";
import { Game, HudState } from "./game/Game";
import { getMountain } from "./game/mountains";
import { DEFAULT_OUTFIT, Outfit } from "./game/avatar";
import Menu, { Settings } from "./ui/Menu";
import Wardrobe from "./ui/Wardrobe";
import HUD from "./ui/HUD";
import MapView from "./ui/MapView";
import PauseMenu, { Prefs } from "./ui/PauseMenu";

function load<T>(k: string, d: T): T {
  try { const v = localStorage.getItem(k); return v ? { ...d, ...JSON.parse(v) } : d; } catch { return d; }
}

function GameView({ settings, outfit, prefs, setPrefs, onExit }: { settings: Settings; outfit: Outfit; prefs: Prefs; setPrefs: (p: Prefs) => void; onExit: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [prog, setProg] = useState({ p: 0, label: "Starting" });
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(true);
  const [map, setMap] = useState(false);
  const [wardrobe, setWardrobe] = useState(false);
  const [hud, setHud] = useState<HudState | null>(null);
  const [help, setHelp] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [curOutfit, setCurOutfit] = useState(outfit);
  const startedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const m = getMountain(settings.mountain);
    const g = new Game(canvas.current!, { mountain: m, time: settings.time, weather: settings.weather, spawnId: settings.spawn, outfit, quality: settings.quality, timeScale: settings.timeScale, music: settings.music }, {
      onProgress: (p, label) => { if (!cancelled) setProg({ p, label }); },
      onHud: (h) => { if (!cancelled) setHud(h); },
      onPause: () => { if (startedRef.current) { g.pause(); setPaused(true); } },
      onMap: () => { g.pause(); setMap(true); setPaused(true); },
    });
    gameRef.current = g;
    g.init().then(() => { if (cancelled) { g.dispose(); return; } setGame(g); setReady(true); }).catch((e) => { console.error(e); setError(String(e?.message ?? e)); });
    return () => { cancelled = true; g.dispose(); gameRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (started) { const id = setTimeout(() => setHelp(false), 25000); return () => clearTimeout(id); } }, [started]);

  const begin = () => {
    const g = gameRef.current!;
    g.startAudio(settings.music);
    g.setVolumes(prefs.master, settings.music ? prefs.music : 0, prefs.sfx);
    g.setFov(prefs.fov); g.setSens(prefs.sens);
    g.resume();
    startedRef.current = true;
    setStarted(true); setPaused(false);
  };
  const resume = useCallback(() => { setMap(false); setWardrobe(false); gameRef.current?.resume(); setPaused(false); }, []);

  // Escape while paused (not in sub screens) resumes
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.code === "Escape" && started && paused && !map && !wardrobe) resume(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [started, paused, map, wardrobe, resume]);

  return (
    <div className="absolute inset-0 bg-black">
      <canvas ref={canvas} className="absolute inset-0 w-full h-full" />
      {ready && started && hud && game && !paused && <HUD h={hud} game={game} showHelp={help} />}
      {ready && game && paused && started && !map && !wardrobe && (
        <PauseMenu game={game} prefs={prefs} setPrefs={setPrefs} onResume={resume} onExit={onExit} onWardrobe={() => setWardrobe(true)} onMap={() => setMap(true)} />
      )}
      {map && game && <MapView game={game} onClose={resume} />}
      {wardrobe && game && <Wardrobe inGame outfit={curOutfit} onChange={(o) => { setCurOutfit(o); game.setOutfit(o); localStorage.setItem("ad-outfit", JSON.stringify(o)); }} onClose={() => setWardrobe(false)} />}
      {!started && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center" style={{ background: "#0b1220" }}>
          <img src={getMountain(settings.mountain).image} alt="" className="absolute inset-0 w-full h-full object-cover opacity-30" />
          <div className="relative w-[520px] max-w-[90vw] text-center">
            <div className="label mb-3">{getMountain(settings.mountain).name}</div>
            {error ? (
              <div className="glass-strong rounded-xl p-5 text-left text-sm"><div className="font-semibold mb-1">Could not start the simulation</div><div className="text-slate-300 break-words">{error}</div><button className="btn btn-ghost mt-4" onClick={onExit}>Back</button></div>
            ) : !ready ? (
              <>
                <div className="text-3xl font-semibold mb-6">Preparing the mountain</div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-full rounded-full transition-all duration-300" style={{ width: `${Math.round(prog.p * 100)}%`, background: "linear-gradient(90deg,#ff8a3d,#ffd24a)" }} /></div>
                <div className="mt-3 text-sm text-slate-400 flex justify-between"><span>{prog.label}</span><span>{Math.round(prog.p * 100)}%</span></div>
              </>
            ) : (
              <>
                <div className="text-4xl font-semibold mb-3">Ready</div>
                <p className="text-slate-300 mb-7">Click to capture the mouse and start skiing. Press Esc any time to pause.</p>
                <button className="btn btn-primary text-lg px-10 py-4" onClick={begin}>Start skiing</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [screen, setScreen] = useState<"menu" | "wardrobe" | "game">("menu");
  const [settings, setSettings] = useState<Settings>(() => load<Settings>("ad-settings", { mountain: "aurora", time: 7.2, weather: "clear", spawn: "main", quality: 1, timeScale: 0, music: true }));
  const [outfit, setOutfit] = useState<Outfit>(() => load<Outfit>("ad-outfit", DEFAULT_OUTFIT));
  const [prefs, setPrefs] = useState<Prefs>({ master: 0.8, music: 0.45, sfx: 1, fov: 72, sens: 1, timeScale: 0 });
  const [runKey, setRunKey] = useState(0);

  useEffect(() => { localStorage.setItem("ad-settings", JSON.stringify(settings)); }, [settings]);
  useEffect(() => { localStorage.setItem("ad-outfit", JSON.stringify(outfit)); }, [outfit]);

  return (
    <div className="absolute inset-0">
      {screen !== "game" && <Menu s={settings} setS={setSettings} onPlay={() => { setPrefs((p) => ({ ...p, timeScale: settings.timeScale })); setRunKey((k) => k + 1); setScreen("game"); }} onWardrobe={() => setScreen("wardrobe")} />}
      {screen === "wardrobe" && <Wardrobe outfit={outfit} onChange={setOutfit} onClose={() => setScreen("menu")} />}
      {screen === "game" && <GameView key={runKey} settings={settings} outfit={outfit} prefs={prefs} setPrefs={setPrefs} onExit={() => setScreen("menu")} />}
    </div>
  );
}
