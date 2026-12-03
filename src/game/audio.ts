import { clamp } from "./noise";

export interface AudioParams {
  speed: number; onGround: boolean; carve: number; wind: number; inside: boolean; fire: number; liftGain: number;
  liftPos: { x: number; y: number; z: number } | null; riding: boolean; night: number;
  cam: { x: number; y: number; z: number }; fwd: { x: number; y: number; z: number }; snow: number;
}

type BufName = "clack" | "bar" | "thud" | "land" | "crash" | "crunch0" | "crunch1" | "crunch2" | "crunch3" | "wood0" | "wood1" | "pole";

export class AudioEngine {
  ctx!: AudioContext;
  private master!: GainNode; private sfx!: GainNode; private musicBus!: GainNode; private lp!: BiquadFilterNode;
  private reverb!: ConvolverNode; private reverbSend!: GainNode;
  private bufs = new Map<BufName, AudioBuffer>();
  private g: Record<string, GainNode> = {};
  private f: Record<string, BiquadFilterNode> = {};
  private liftPanner!: PannerNode;
  private fireBus!: GainNode;
  private musicTimer = 0;
  private nextNote = 0;
  private chordIdx = 0;
  private nextChord = 0;
  private notes: AudioBuffer[] = [];
  volume = 0.8;
  musicVolume = 0.45;
  sfxVolume = 1;
  started = false;

  start() {
    if (this.started) { this.ctx.resume(); return; }
    this.started = true;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = (this.ctx = new AC());
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.3;
    this.master = ctx.createGain(); this.master.gain.value = this.volume;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.lp = ctx.createBiquadFilter(); this.lp.type = "lowpass"; this.lp.frequency.value = 20000; this.lp.Q.value = 0.3;
    this.sfx = ctx.createGain(); this.sfx.connect(this.lp); this.lp.connect(this.master);
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = this.musicVolume; this.musicBus.connect(this.master);
    this.reverb = ctx.createConvolver(); this.reverb.buffer = this.makeIR(3.2);
    this.reverbSend = ctx.createGain(); this.reverbSend.gain.value = 0.55;
    this.reverbSend.connect(this.reverb); this.reverb.connect(this.musicBus);
    this.buildBuffers();
    this.buildLoops();
    this.buildNotes();
    this.nextNote = ctx.currentTime + 1; this.nextChord = ctx.currentTime + 0.5;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 200);
  }

  setVolumes(master: number, music: number, sfx: number) {
    this.volume = master; this.musicVolume = music; this.sfxVolume = sfx;
    if (!this.started) return;
    this.master.gain.setTargetAtTime(master, this.ctx.currentTime, 0.1);
    this.musicBus.gain.setTargetAtTime(music, this.ctx.currentTime, 0.2);
    this.sfx.gain.setTargetAtTime(sfx, this.ctx.currentTime, 0.1);
  }
  suspend() { if (this.started) this.ctx.suspend(); }
  resume() { if (this.started) this.ctx.resume(); }
  dispose() { clearInterval(this.musicTimer); if (this.started) this.ctx.close(); this.started = false; }

  // ---------------------------------------------------------------- synthesis helpers
  private noise(kind: "white" | "pink" | "brown", dur: number, stereo = true) {
    const sr = this.ctx.sampleRate, n = Math.floor(sr * dur);
    const b = this.ctx.createBuffer(stereo ? 2 : 1, n, sr);
    for (let c = 0; c < b.numberOfChannels; c++) {
      const d = b.getChannelData(c);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
      for (let i = 0; i < n; i++) {
        const w = Math.random() * 2 - 1;
        if (kind === "white") d[i] = w;
        else if (kind === "pink") {
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
          b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
        } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      }
      // soften the loop seam (short fade at both ends)
      const f = Math.floor(sr * 0.02);
      for (let i = 0; i < f; i++) { const a = i / f; d[i] *= a; d[n - 1 - i] *= a; }
    }
    return b;
  }
  private makeIR(sec: number) {
    const sr = this.ctx.sampleRate, n = Math.floor(sr * sec), b = this.ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n, k = 0.35 + 0.6 * (1 - t) * (1 - t);
        lp += ((Math.random() * 2 - 1) - lp) * k;
        d[i] = lp * Math.pow(1 - t, 3.2) * (i < 800 ? i / 800 : 1);
      }
    }
    return b;
  }
  private mono(dur: number, fn: (t: number, i: number) => number) {
    const sr = this.ctx.sampleRate, n = Math.floor(sr * dur), b = this.ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = fn(i / sr, i);
    return b;
  }
  private buildBuffers() {
    const sr = this.ctx.sampleRate;
    const lpNoise = (cut: number) => { let y = 0; const a = 1 - Math.exp((-2 * Math.PI * cut) / sr); return () => (y += ((Math.random() * 2 - 1) - y) * a); };
    for (let v = 0; v < 4; v++) {
      const clicks = Array.from({ length: 16 }, () => ({ t: Math.random() * 0.16, a: 0.3 + Math.random() * 0.7, f: 0.4 + Math.random() }));
      const bed = lpNoise(1400 + v * 250), hi = lpNoise(5500);
      this.bufs.set(`crunch${v}` as BufName, this.mono(0.26, (t) => {
        let s = bed() * Math.exp(-t * 22) * 0.9 * (t < 0.002 ? t / 0.002 : 1);
        for (const c of clicks) { const dt = t - c.t; if (dt > 0 && dt < 0.012) s += (Math.random() * 2 - 1) * c.a * Math.exp(-dt * 380) * 0.35 * c.f; }
        return (s + hi() * Math.exp(-t * 30) * 0.25) * 0.8;
      }));
    }
    for (let v = 0; v < 2; v++) {
      const n = lpNoise(900);
      this.bufs.set(`wood${v}` as BufName, this.mono(0.2, (t) => (Math.sin(2 * Math.PI * (120 + v * 25) * t) * Math.exp(-t * 38) * 0.7 + n() * Math.exp(-t * 60) * 0.7) * (t < 0.001 ? t / 0.001 : 1)));
    }
    const n1 = lpNoise(7000), n2 = lpNoise(2200);
    this.bufs.set("clack", this.mono(0.55, (t) => {
      const hit = (dt: number, a: number) => dt < 0 ? 0 : (n1() * Math.exp(-dt * 140) * 0.7 + n2() * Math.exp(-dt * 60) * 0.5 + Math.sin(2 * Math.PI * 78 * dt) * Math.exp(-dt * 26) * 0.9 +
        (Math.sin(2 * Math.PI * 690 * dt) * 0.12 + Math.sin(2 * Math.PI * 1180 * dt) * 0.08 + Math.sin(2 * Math.PI * 2010 * dt) * 0.05) * Math.exp(-dt * 24)) * a;
      return (hit(t, 1) + hit(t - 0.085, 0.65) + hit(t - 0.26, 0.4)) * 0.55;
    }));
    const n3 = lpNoise(1800);
    this.bufs.set("bar", this.mono(0.5, (t) => (Math.sin(2 * Math.PI * 95 * t) * Math.exp(-t * 18) * 0.8 + n3() * Math.exp(-t * 40) * 0.8 + (Math.sin(2 * Math.PI * 840 * t) * 0.1 + Math.sin(2 * Math.PI * 1430 * t) * 0.07) * Math.exp(-t * 12)) * 0.8));
    const n4 = lpNoise(600);
    this.bufs.set("thud", this.mono(0.3, (t) => (Math.sin(2 * Math.PI * 70 * t) * Math.exp(-t * 20) + n4() * Math.exp(-t * 28) * 0.8) * 0.8));
    const n5 = lpNoise(500), n6 = lpNoise(2500);
    this.bufs.set("land", this.mono(0.55, (t) => (Math.sin(2 * Math.PI * 55 * t) * Math.exp(-t * 11) * 0.9 + n5() * Math.exp(-t * 10) * 1.1 + n6() * Math.exp(-t * 18) * 0.3) * 0.8));
    const n7 = lpNoise(900), n8 = lpNoise(3500);
    this.bufs.set("crash", this.mono(1.4, (t) => (Math.sin(2 * Math.PI * 48 * t) * Math.exp(-t * 7) * 1.0 + n7() * Math.exp(-t * 4.5) * 1.1 + n8() * Math.exp(-t * 6) * 0.35 * (0.5 + 0.5 * Math.sin(t * 40))) * 0.9));
    const n9 = lpNoise(4000);
    this.bufs.set("pole", this.mono(0.12, (t) => (n9() * Math.exp(-t * 90) * 0.6 + Math.sin(2 * Math.PI * 1500 * t) * Math.exp(-t * 60) * 0.15)));
  }

  private loop(buf: AudioBuffer, chain: AudioNode[], gain = 0) {
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    src.start(0, Math.random() * (buf.duration - 0.5));
    let prev: AudioNode = src;
    for (const n of chain) { prev.connect(n); prev = n; }
    const g = this.ctx.createGain(); g.gain.value = gain;
    prev.connect(g);
    return g;
  }
  private filt(type: BiquadFilterType, f: number, q = 0.7) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }

  private buildLoops() {
    const ctx = this.ctx;
    const pink = this.noise("pink", 8), brown = this.noise("brown", 8);
    // wind layers
    this.f.windLow = this.filt("lowpass", 380, 0.4);
    this.g.windLow = this.loop(brown, [this.f.windLow]); this.g.windLow.connect(this.sfx);
    this.f.windHigh = this.filt("bandpass", 800, 0.45);
    this.g.windHigh = this.loop(pink, [this.f.windHigh]); this.g.windHigh.connect(this.sfx);
    // ski on snow: filtered pink + soft low scrape
    this.f.hiss = this.filt("bandpass", 2600, 0.6);
    this.g.hiss = this.loop(pink, [this.filt("highpass", 1400, 0.5), this.f.hiss]); this.g.hiss.connect(this.sfx);
    this.f.scrape = this.filt("bandpass", 380, 0.9);
    this.g.scrape = this.loop(brown, [this.f.scrape]); this.g.scrape.connect(this.sfx);
    // machinery: rhythmic rolling of sheaves (brown noise amplitude-pulsed)
    const sr = ctx.sampleRate, dur = 4, n = Math.floor(sr * dur), mb = ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = mb.getChannelData(c); let y = 0, y2 = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, w = Math.random() * 2 - 1;
        y += (w - y) * 0.015; y2 += (w - y2) * 0.12;
        const pulse = 0.55 + 0.45 * Math.pow(Math.max(0, Math.sin(2 * Math.PI * 3.5 * t + c * 0.4)), 3);
        d[i] = (y * 5 * 0.7 + y2 * 0.6 * pulse) * 0.7 + Math.sin(2 * Math.PI * 46 * t) * 0.05;
      }
    }
    this.liftPanner = ctx.createPanner();
    this.liftPanner.panningModel = "HRTF"; this.liftPanner.distanceModel = "inverse"; this.liftPanner.refDistance = 25; this.liftPanner.rolloffFactor = 0.8; this.liftPanner.maxDistance = 900;
    this.g.lift = this.loop(mb, [this.filt("lowpass", 900, 0.4)]);
    this.g.lift.connect(this.liftPanner); this.liftPanner.connect(this.sfx);
    // fire + murmur
    const fb = ctx.createBuffer(2, sr * 6, sr);
    for (let c = 0; c < 2; c++) {
      const d = fb.getChannelData(c); let y = 0;
      for (let i = 0; i < d.length; i++) {
        y += ((Math.random() * 2 - 1) - y) * 0.01;
        d[i] = y * 2.0;
      }
      for (let k = 0; k < 70; k++) {
        const p = Math.floor(Math.random() * (d.length - 4000)), a = 0.2 + Math.random() * 0.8, len = 80 + Math.random() * 600;
        for (let i = 0; i < 2500; i++) d[p + i] += (Math.random() * 2 - 1) * a * Math.exp(-i / len) * 0.6;
      }
    }
    this.fireBus = this.loop(fb, [this.filt("lowpass", 3800, 0.3)]);
    this.g.fire = this.fireBus; this.g.fire.connect(this.sfx);
    const mm = ctx.createBuffer(2, sr * 8, sr);
    for (let c = 0; c < 2; c++) {
      const d = mm.getChannelData(c); let env = 0.5, tg = 0.5;
      for (let i = 0; i < d.length; i++) { if (i % 3000 === 0) tg = 0.2 + Math.random() * 0.8; env += (tg - env) * 0.0008; d[i] = (Math.random() * 2 - 1) * env; }
    }
    this.g.murmur = this.loop(mm, [this.filt("bandpass", 520, 0.5), this.filt("lowpass", 1500, 0.4)]);
    this.g.murmur.connect(this.sfx);
  }

  // ---------------------------------------------------------------- music
  private buildNotes() {
    const freqs = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99];
    const sr = this.ctx.sampleRate;
    this.notes = freqs.map((f) => {
      const N = Math.round(sr / f), len = Math.floor(sr * 3.2), b = this.ctx.createBuffer(1, len, sr), d = b.getChannelData(0);
      const line = new Float32Array(N);
      let lp = 0;
      for (let i = 0; i < N; i++) { lp += ((Math.random() * 2 - 1) - lp) * 0.5; line[i] = lp; }
      let k = 0;
      for (let i = 0; i < len; i++) {
        const nx = line[(k + 1) % N];
        const v = (line[k] + nx) * 0.5 * 0.9965;
        line[k] = v; k = (k + 1) % N;
        const t = i / sr;
        d[i] = v * (t < 0.003 ? t / 0.003 : 1) * Math.min(1, (len - i) / (sr * 0.4));
      }
      return b;
    });
  }
  private scheduleMusic() {
    const ctx = this.ctx, now = ctx.currentTime;
    if (this.musicBus.gain.value < 0.01) return;
    const chords = [[110, 164.8, 220, 261.6], [87.3, 130.8, 174.6, 220], [130.8, 196, 261.6, 329.6], [98, 146.8, 196, 246.9]];
    while (this.nextChord < now + 1) {
      const c = chords[this.chordIdx++ % chords.length], t0 = this.nextChord;
      for (const f of c) {
        for (const det of [0.998, 1.002]) {
          const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = f * det;
          const g = ctx.createGain(), lp = this.filt("lowpass", 700, 0.3);
          g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.022, t0 + 3); g.gain.linearRampToValueAtTime(0.0, t0 + 9);
          o.connect(lp); lp.connect(g); g.connect(this.musicBus); g.connect(this.reverbSend);
          o.start(t0); o.stop(t0 + 9.5);
        }
      }
      this.nextChord += 8;
    }
    while (this.nextNote < now + 1) {
      if (Math.random() < 0.72) {
        const idx = Math.floor(Math.random() * this.notes.length);
        const s = ctx.createBufferSource(); s.buffer = this.notes[idx];
        const g = ctx.createGain(); g.gain.value = 0.16 + Math.random() * 0.12;
        const pan = ctx.createStereoPanner(); pan.pan.value = (Math.random() - 0.5) * 0.7;
        s.connect(g); g.connect(pan); pan.connect(this.musicBus); pan.connect(this.reverbSend);
        s.start(this.nextNote);
      }
      this.nextNote += [0.5, 0.75, 1, 1.5][Math.floor(Math.random() * 4)];
    }
  }

  // ---------------------------------------------------------------- runtime
  play(name: BufName, pos?: { x: number; y: number; z: number }, vol = 1, rate = 1) {
    if (!this.started) return;
    const buf = this.bufs.get(name);
    if (!buf) return;
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = this.ctx.createGain(); g.gain.value = vol;
    s.connect(g);
    if (pos) {
      const p = this.ctx.createPanner();
      p.panningModel = "HRTF"; p.distanceModel = "inverse"; p.refDistance = 10; p.rolloffFactor = 1.4; p.maxDistance = 600;
      p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z;
      g.connect(p); p.connect(this.sfx);
    } else g.connect(this.sfx);
    s.start();
  }
  step(inside: boolean, vol: number) { this.play(inside ? (`wood${Math.floor(Math.random() * 2)}` as BufName) : (`crunch${Math.floor(Math.random() * 4)}` as BufName), undefined, vol); }

  update(p: AudioParams) {
    if (!this.started) return;
    const t = this.ctx.currentTime, set = (n: GainNode, v: number, tc = 0.12) => n.gain.setTargetAtTime(v, t, tc);
    const L = this.ctx.listener;
    if (L.positionX) {
      L.positionX.value = p.cam.x; L.positionY.value = p.cam.y; L.positionZ.value = p.cam.z;
      L.forwardX.value = p.fwd.x; L.forwardY.value = p.fwd.y; L.forwardZ.value = p.fwd.z; L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    }
    const inD = p.inside ? 0.1 : 1;
    const sp = clamp(p.speed / 28, 0, 1);
    set(this.g.windLow, (0.06 + p.wind * 0.012 + sp * 0.22) * inD * 0.9, 0.3);
    set(this.g.windHigh, (0.004 + p.wind * 0.004 + sp * sp * 0.2 + p.snow * 0.02) * inD, 0.25);
    this.f.windHigh.frequency.setTargetAtTime(500 + p.wind * 55 + p.speed * 38, t, 0.2);
    const gnd = p.onGround ? 1 : 0;
    set(this.g.hiss, gnd * Math.pow(sp, 0.8) * (0.2 + 0.45 * p.carve) * 0.85, 0.08);
    this.f.hiss.frequency.setTargetAtTime(1900 + p.speed * 85 + p.carve * 700, t, 0.1);
    set(this.g.scrape, gnd * sp * (0.1 + p.carve * 0.5) * 0.6, 0.1);
    this.f.scrape.frequency.setTargetAtTime(260 + p.speed * 12, t, 0.1);
    if (p.liftPos) { this.liftPanner.positionX.value = p.liftPos.x; this.liftPanner.positionY.value = p.liftPos.y + 4; this.liftPanner.positionZ.value = p.liftPos.z; }
    set(this.g.lift, p.liftGain * (p.inside ? 0.25 : 1), 0.3);
    set(this.g.fire, p.fire * 0.5, 0.4);
    set(this.g.murmur, p.fire * 0.22, 0.5);
    this.lp.frequency.setTargetAtTime(p.inside ? 1400 : 20000, t, 0.25);
    this.musicBus.gain.setTargetAtTime(this.musicVolume * (p.inside ? 1.0 : 0.85), t, 0.4);
  }
}
