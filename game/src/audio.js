// Lantern Skyways — synthesised WebAudio: engine, wind, chimes, warnings.
// No audio files, no network. Everything is oscillators + filtered noise.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.windGain = null;
    this.warnTimer = 0;
  }

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.85;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 420; filter.Q.value = 2.2;
    this.engineFilter = filter;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 55;
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 27.5;
    const g2 = ctx.createGain(); g2.gain.value = 0.5;
    o1.connect(filter); o2.connect(g2); g2.connect(filter);
    filter.connect(this.engineGain); this.engineGain.connect(this.master);
    o1.start(); o2.start();
    this.engineOsc = o1; this.engineOsc2 = o2;

    // Wind: looping noise buffer through a bandpass, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; data[i] = last * 3.2; }
    const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    noise.connect(bp); bp.connect(this.windGain); this.windGain.connect(this.master);
    noise.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.85;
  }

  // Called every frame while flying.
  updateFlight(throttle, speed, running) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = running ? 42 + throttle * 88 : 0;
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engineOsc2.frequency.setTargetAtTime(rpm / 2, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + throttle * 900, t, 0.1);
    this.engineGain.gain.setTargetAtTime(running ? 0.05 + throttle * 0.075 : 0, t, 0.12);
    this.windGain.gain.setTargetAtTime(running ? Math.min(0.16, Math.max(0, (speed - 24) / 420)) : 0, t, 0.2);
  }

  tone(freq, dur, type = 'sine', vol = 0.16, when = 0, slideTo = null) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  chime(precision) { // ring delivery: brighter for a centred pass
    const base = 660 + precision * 440;
    this.tone(base, 0.5, 'sine', 0.18);
    this.tone(base * 1.5, 0.65, 'sine', 0.12, 0.07);
    this.tone(base * 2, 0.8, 'triangle', 0.08, 0.14);
  }
  click() { this.tone(880, 0.07, 'triangle', 0.08); }
  thud() { this.tone(72, 0.35, 'sine', 0.3, 0, 38); }
  splash() { this.tone(300, 0.5, 'sine', 0.14, 0, 70); }
  warn() { this.tone(1180, 0.11, 'square', 0.045); }
  service() { [523, 659, 784].forEach((f, i) => this.tone(f, 0.32, 'triangle', 0.12, i * 0.11)); }
  fanfare() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, 0.55, 'triangle', 0.15, i * 0.16)); }
  sadTrombone() { [392, 370, 349, 311].forEach((f, i) => this.tone(f, 0.5, 'sawtooth', 0.06, i * 0.24, f * 0.94)); }
}
