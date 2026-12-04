import { useEffect, useRef } from "react";
import type { PointerEvent } from "react";
import type { Game, HudState } from "../game/Game";
import { DIFF_NAMES, DIFF_COLORS } from "../game/types";

export function DiffIcon({ d, size = 16 }: { d: number; size?: number }) {
  const c = DIFF_COLORS[d];
  const stroke = d === 2 || d === 3 ? "#fff" : "none";
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-label={DIFF_NAMES[d]}>
      {d === 0 && <circle cx="8" cy="8" r="6.5" fill={c} />}
      {d === 1 && <rect x="2" y="2" width="12" height="12" rx="1.5" fill={c} />}
      {d === 2 && <path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill={c} stroke={stroke} strokeWidth="1" />}
      {d === 3 && (<><path d="M5 2 9 8 5 14 1 8Z" fill={c} stroke={stroke} strokeWidth="1" /><path d="M11 2 15 8 11 14 7 8Z" fill={c} stroke={stroke} strokeWidth="1" /></>)}
    </svg>
  );
}

function Minimap({ game }: { game: Game }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0, last = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 60) return;
      last = now;
      const c = ref.current, w = game.world;
      if (!c || !w || !game.player) return;
      const ctx = c.getContext("2d")!, S = c.width, R = S / 2;
      const p = game.player, k = w.mapCanvas.width / w.size, span = 760;
      ctx.save();
      ctx.clearRect(0, 0, S, S);
      ctx.beginPath(); ctx.arc(R, R, R - 2, 0, 7); ctx.clip();
      ctx.fillStyle = "#dce6ed"; ctx.fillRect(0, 0, S, S);
      ctx.translate(R, R);
      ctx.rotate(p.camYaw + Math.PI);
      const sc = S / span;
      ctx.scale(sc / k, sc / k);
      // world x grows right; map canvas y grows with z
      ctx.drawImage(w.mapCanvas, -(p.pos.x + w.half) * k, -(p.pos.z + w.half) * k);
      ctx.restore();
      ctx.save();
      ctx.translate(R, R);
      ctx.fillStyle = "#ff6a1f"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
      // North indicator follows the rotating map, rather than pretending that screen-up is north.
      const angle = p.camYaw + Math.PI, nr = R - 21, nx = R + Math.sin(angle) * nr, ny = R - Math.cos(angle) * nr;
      ctx.save(); ctx.translate(nx, ny); ctx.rotate(angle);
      ctx.fillStyle = "#13202b"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#fff"; ctx.font = "bold 9px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("N", 0, 0);
      ctx.restore();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [game]);
  return <div className="minimap-frame" aria-label="Rotating trail minimap"><canvas ref={ref} width={256} height={256} className="minimap-canvas"/><span className="minimap-scale">TRAILS · LIFTS</span></div>;
}

function TouchControls({ game }: { game: Game }) {
  const look = useRef<{ id: number; x: number; y: number } | null>(null);
  const attrs = (code: string) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); game.setTouchControl(code, true); },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => { e.preventDefault(); game.setTouchControl(code, false); },
    onPointerCancel: () => game.setTouchControl(code, false),
    onLostPointerCapture: () => game.setTouchControl(code, false),
  });
  const lookStart = (e: PointerEvent<HTMLDivElement>) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); look.current = { id: e.pointerId, x: e.clientX, y: e.clientY }; };
  const lookMove = (e: PointerEvent<HTMLDivElement>) => {
    const p = look.current;
    if (!p || p.id !== e.pointerId) return;
    game.addTouchLook(e.clientX - p.x, e.clientY - p.y);
    p.x = e.clientX; p.y = e.clientY;
  };
  const lookEnd = () => { look.current = null; };
  const buttons: [string, string, string][] = [["KeyA", "◀", "Turn left"], ["KeyD", "▶", "Turn right"], ["KeyW", "PUSH", "Push forward"], ["KeyS", "BRAKE", "Brake"], ["ShiftLeft", "TUCK", "Tuck for speed"], ["Space", "JUMP", "Jump"], ["KeyE", "LIFT", "Ride lift"], ["KeyX", "SKIS", "Toggle skis"], ["KeyM", "MAP", "Open trail map"], ["Escape", "Ⅱ", "Pause"], ["KeyV", "VIEW", "Change camera"], ["KeyR", "RESET", "Recover skier"]];
  return <div className="touch-controls" aria-label="Touch skiing controls">
    <div className="touch-look-pad" onPointerDown={lookStart} onPointerMove={lookMove} onPointerUp={lookEnd} onPointerCancel={lookEnd}><span>DRAG TO LOOK</span></div>
    <div className="touch-steering">{buttons.slice(0, 2).map(([code, label, title]) => <button key={code} type="button" aria-label={title} title={title} {...attrs(code)}>{label}</button>)}</div>
    <div className="touch-action-grid">{buttons.slice(2).map(([code, label, title]) => <button key={code} type="button" aria-label={title} title={title} className={code === "KeyS" ? "touch-brake" : code === "KeyW" ? "touch-push" : ""} {...attrs(code)}>{label}</button>)}</div>
  </div>;
}

const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export default function HUD({ h, game, showHelp }: { h: HudState; game: Game; showHelp: boolean }) {
  if (!h.hud) return null;
  const heading = (540 - h.heading) % 360;
  const dir = DIRS[Math.round(heading / 45) % 8];
  const modeLabel = h.mode === "lift" ? "On lift" : h.mode === "crash" ? "Wipeout" : h.skis ? "Skiing" : "On foot";
  return (
    <div className="absolute inset-0 pointer-events-none select-none">
      {/* top left: run */}
      <div className="absolute top-5 left-5 flex flex-col gap-2">
        {h.run && (
          <div className="glass rounded-xl px-4 py-2.5 flex items-center gap-3 fade-in">
            <DiffIcon d={h.run.diff} size={22} />
            <div>
              <div className="font-semibold leading-tight">{h.run.name}</div>
              <div className="text-xs text-slate-400">{DIFF_NAMES[h.run.diff]} - {h.run.kind === "groomed" ? "Groomed" : h.run.kind === "glade" ? "Tree run" : "Open bowl"}</div>
            </div>
          </div>
        )}
        {h.inside && <div className="glass rounded-xl px-4 py-2 text-sm fade-in">{h.inside}</div>}
        <div className="glass rounded-xl px-4 py-2 text-xs text-slate-300 flex gap-4">
          <span>{modeLabel}</span><span>Vertical {Math.round(h.vertical).toLocaleString()} m</span><span>{(h.distance / 1000).toFixed(1)} km</span>
        </div>
      </div>

      {/* top center: compass */}
      <div className="absolute top-5 left-1/2 -translate-x-1/2 glass rounded-full px-5 py-1.5 text-sm font-medium tracking-widest flex gap-3">
        <span className="text-orange-400">{dir}</span><span className="text-slate-300">{Math.round(heading)}</span>
      </div>

      {/* top right: map */}
      <div className="absolute top-5 right-5 flex flex-col items-end gap-2">
        <Minimap game={game} />
        <div className="glass rounded-xl px-4 py-2 text-right">
          <div className="text-lg font-semibold leading-none">{h.time}</div>
          <div className="text-xs text-slate-400 mt-1">{Math.round(h.alt).toLocaleString()} m elevation</div>
        </div>
        <div className="text-[11px] text-slate-300/80">M map - Esc menu</div>
      </div>

      {/* bottom center: speed */}
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 text-center">
        <div className="text-6xl font-semibold tabular-nums leading-none drop-shadow-[0_2px_12px_rgba(0,0,0,.55)]">{Math.round(h.speed)}</div>
        <div className="label mt-1 text-white/80">km/h</div>
      </div>

      {h.prompt && (
        <div className="absolute bottom-40 left-1/2 -translate-x-1/2 glass-strong rounded-xl px-6 py-3 text-lg font-medium fade-in">{h.prompt}</div>
      )}
      {h.ride === "ride" && <div className="absolute bottom-40 left-1/2 -translate-x-1/2 glass rounded-xl px-5 py-2 text-sm text-slate-200">Hold Shift to speed up the ride - V changes camera</div>}
      {h.toast && <div className="absolute top-24 left-1/2 -translate-x-1/2 glass rounded-xl px-5 py-2.5 text-sm fade-in">{h.toast}</div>}
      {h.fp && <div className="absolute left-1/2 top-1/2 w-1.5 h-1.5 -ml-[3px] -mt-[3px] rounded-full bg-white/60" />}
      {!h.locked && (
        <div className="absolute inset-x-0 bottom-28 text-center text-sm text-white/80 drop-shadow">Click the view to capture the mouse for looking around</div>
      )}
      {showHelp && (
        <div className="absolute bottom-6 left-5 glass rounded-xl p-4 text-xs text-slate-200 leading-6 fade-in">
          <div className="label mb-1">Quick controls</div>
          A/D steer - W push - S brake - Shift tuck<br />E lifts - X skis - V camera - F free cam - M map
        </div>
      )}
      <div className="absolute bottom-2 right-3 text-[10px] text-white/40 hud-fps">{h.fps} fps</div>
      <TouchControls game={game} />
    </div>
  );
}
