# Alpine Descent — Ski Simulator

A high-fidelity, fully procedural alpine skiing simulator that runs in the browser.
Three distinct mountains (Aurora Peak, Kestrel Ridge, Silverhorn), each with its own
terrain layout, lift network, and hundreds of generated runs.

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
