# Alpine Descent — Ski Simulator

A browser-based alpine skiing simulator with three distinct resorts: Aurora Peak,
Kestrel Ridge, and Silverhorn. Mountain terrain and trail networks are generated for
each resort; the skier crowd uses smoothly modeled, non-blocky rider geometry.

## Run locally

```bash
npm install
npm run dev
```

## Build / deploy

```bash
npm run build   # outputs a single self-contained dist/index.html
```

Deployed on Vercel (Vite preset, `dist` output — see `vercel.json`).

## Controls

| Key | Action |
| --- | --- |
| A / D | Steer / strafe |
| W | Pole push (skiing) / walk forward |
| S | Snowplow brake / walk back |
| Shift | Tuck for speed / run |
| Space | Jump |
| E | Ride lifts and carpets |
| X | Skis on/off |
| V | First / third person |
| F | Free camera |
| M | Trail map |
| R | Recover |
| H | Hide interface |
| Esc | Pause and settings |

On phones and tablets, use the on-screen steering, push, brake, tuck, jump, lift,
skis, map, camera, recovery, and pause controls. Drag the right side of the screen to look around.
