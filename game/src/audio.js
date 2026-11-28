// Every sound in Wickdeep is synthesised at run time: a low lantern drone, a hiss for
// the Gloam, and short pitched answers for mining, placing, embers and the gate. That
// keeps the whole game inside game/ with no audio files and no network.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.drone = null;
    this.noiseBuffer = null;
    this.lastTick = 0;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(this.ctx.destination);
    this.master.gain.linearRampToValueAtTime(0.55, this.ctx.currentTime + 1.4);

    const length = Math.floor(this.ctx.sampleRate * 1.6);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    this.noiseBuffer = buffer;
    this.startDrone();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.linearRampToValueAtTime(muted ? 0 : 0.55, this.ctx.currentTime + 0.25);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  startDrone() {
    if (!this.ctx || this.drone) return;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0.16;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.6;
    out.connect(filter).connect(this.master);

    const a = ctx.createOscillator();
    a.type = 'sine';
    a.frequency.value = 55;
    const b = ctx.createOscillator();
    b.type = 'triangle';
    b.frequency.value = 82.4;
    b.detune.value = 6;
    const c = ctx.createOscillator();
    c.type = 'sine';
    c.frequency.value = 110;
    const cb = ctx.createGain();
    cb.gain.value = 0.22;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.09;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 120;
    lfo.connect(lfoGain).connect(filter.frequency);

    a.connect(out);
    b.connect(cb).connect(out);
    c.connect(cb);
    a.start();
    b.start();
    c.start();
    lfo.start();

    // A thin bed of wind, so silence never feels like a stopped game.
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 700;
    nf.Q.value = 0.4;
    const ng = ctx.createGain();
    ng.gain.value = 0.05;
    noise.connect(nf).connect(ng).connect(this.master);
    noise.start();

    this.drone = { out, a, b, c, lfo, noise };
  }

  setThreat(amount) {
    if (!this.drone || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.drone.out.gain.setTargetAtTime(0.16 + amount * 0.22, t, 0.5);
  }

  tone(freq, duration, { type = 'sine', gain = 0.12, slide = 0, attack = 0.004 } = {}) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slide), now + duration);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  noise(duration, { freq = 900, gain = 0.1, type = 'bandpass' } = {}) {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter).connect(g).connect(this.master);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  mineTick(progress) {
    const now = performance.now();
    if (now - this.lastTick < 170) return;
    this.lastTick = now;
    this.noise(0.05, { freq: 1300 + progress * 900, gain: 0.055, type: 'bandpass' });
  }

  breakBlock(id) {
    this.noise(0.16, { freq: 420, gain: 0.16, type: 'lowpass' });
    this.tone(120 + (id % 5) * 24, 0.12, { type: 'triangle', gain: 0.08, slide: 68 });
  }

  place() {
    this.tone(330, 0.09, { type: 'triangle', gain: 0.075, slide: 415 });
    this.noise(0.05, { freq: 2200, gain: 0.04 });
  }

  lamp() {
    this.tone(523.25, 0.5, { type: 'sine', gain: 0.1 });
    this.tone(784, 0.65, { type: 'sine', gain: 0.055 });
    this.tone(1046.5, 0.9, { type: 'sine', gain: 0.028 });
  }

  ember() {
    const notes = [392, 493.88, 587.33, 783.99];
    notes.forEach((f, i) => setTimeout(() => this.tone(f, 0.34, { type: 'triangle', gain: 0.075 }), i * 65));
  }

  bank() {
    const notes = [261.63, 329.63, 392, 523.25, 659.25];
    notes.forEach((f, i) => setTimeout(() => this.tone(f, 0.75, { type: 'sine', gain: 0.08 }), i * 90));
  }

  rot() {
    this.tone(88, 1.2, { type: 'sawtooth', gain: 0.025, slide: 62 });
    this.noise(0.5, { freq: 240, gain: 0.04, type: 'lowpass' });
  }

  hurt() {
    this.tone(196, 0.3, { type: 'triangle', gain: 0.08, slide: 120 });
  }

  snuff() {
    this.tone(120, 2.4, { type: 'sine', gain: 0.14, slide: 34 });
    this.noise(1.6, { freq: 300, gain: 0.12, type: 'lowpass' });
  }

  win() {
    const notes = [392, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => setTimeout(() => this.tone(f, 1.1, { type: 'sine', gain: 0.1 }), i * 120));
  }
}
