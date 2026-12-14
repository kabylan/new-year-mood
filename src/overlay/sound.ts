// Звук синтезируется на лету через Web Audio: никаких чужих файлов.
// Свист ракеты, хлопок с эхом (звук приходит чуть позже вспышки, как вживую),
// треск, хлопушки конфетти, тиканье отсчёта.

const rand = (a: number, b: number) => a + (b - a) * Math.random();

export class Sound {
  enabled = true;
  private volume = 0.6;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private bus!: DynamicsCompressorNode;
  private reverb!: ConvolverNode;
  private noise!: AudioBuffer;
  private crackleBudget = 0;
  private lastCrackleT = 0;

  private ensure(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext({ latencyHint: 'playback' });
      } catch {
        return null;
      }
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      this.bus = ctx.createDynamicsCompressor();
      this.bus.threshold.value = -16;
      this.bus.knee.value = 10;
      this.bus.ratio.value = 4;
      this.bus.attack.value = 0.003;
      this.bus.release.value = 0.25;
      this.bus.connect(this.master).connect(ctx.destination);

      this.reverb = ctx.createConvolver();
      this.reverb.buffer = this.impulse(ctx, 2.8);
      const wet = ctx.createGain();
      wet.gain.value = 0.45;
      this.reverb.connect(wet).connect(this.bus);

      const len = ctx.sampleRate * 2;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  /** Эхо «над городом»: затухающий стерео-шум. */
  private impulse(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / ctx.sampleRate;
        d[i] = (Math.random() * 2 - 1) * Math.exp(-t * 2.6) * (t < 0.02 ? t / 0.02 : 1);
      }
    }
    return buf;
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on && this.ctx) void this.ctx.suspend();
    if (on) this.ensure();
  }

  /** После клика пользователя (в обычном браузере звук без жеста запрещён). */
  unlock(): void {
    this.ensure();
  }

  private out(ctx: AudioContext, xNorm: number, send: number): AudioNode {
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, (xNorm * 2 - 1) * 0.8));
    pan.connect(this.bus);
    if (send > 0) {
      const s = ctx.createGain();
      s.gain.value = send;
      pan.connect(s).connect(this.reverb);
    }
    return pan;
  }

  private noiseSource(ctx: AudioContext): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.loopStart = 0;
    src.loopEnd = this.noise.duration;
    return src;
  }

  launch(xNorm: number, flight: number): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const dest = this.out(ctx, xNorm, 0.2);
    // шипящий подъём
    const src = this.noiseSource(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(450, t0);
    bp.frequency.exponentialRampToValueAtTime(2200, t0 + flight * 0.75);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.12);
    g.gain.exponentialRampToValueAtTime(0.03, t0 + flight * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + flight * 0.85);
    src.connect(bp).connect(g).connect(dest);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + flight);
    // иногда — свист
    if (Math.random() < 0.3) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(rand(1000, 1300), t0);
      osc.frequency.exponentialRampToValueAtTime(rand(2200, 2800), t0 + flight * 0.9);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 17;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 35;
      lfo.connect(lfoGain).connect(osc.frequency);
      const wg = ctx.createGain();
      wg.gain.setValueAtTime(0.0001, t0);
      wg.gain.exponentialRampToValueAtTime(0.035, t0 + 0.2);
      wg.gain.exponentialRampToValueAtTime(0.0001, t0 + flight * 0.95);
      osc.connect(wg).connect(dest);
      osc.start(t0);
      lfo.start(t0);
      osc.stop(t0 + flight);
      lfo.stop(t0 + flight);
    }
  }

  boom(xNorm: number, scale: number): void {
    const ctx = this.ensure();
    if (!ctx) return;
    // звук летит медленнее света: небольшая задержка, как будто салют вдалеке
    const t0 = ctx.currentTime + rand(0.08, 0.32);
    const dest = this.out(ctx, xNorm, 0.55);
    const s = Math.min(1.3, scale);

    // глухой удар
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(rand(75, 100), t0);
    osc.frequency.exponentialRampToValueAtTime(36, t0 + 0.3);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.exponentialRampToValueAtTime(0.7 * s, t0 + 0.006);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.8);
    osc.connect(og).connect(dest);
    osc.start(t0);
    osc.stop(t0 + 0.85);

    // раскат
    const src = this.noiseSource(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2400 * s, t0);
    lp.frequency.exponentialRampToValueAtTime(320, t0 + 1.3);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t0);
    ng.gain.exponentialRampToValueAtTime(0.55 * s, t0 + 0.004);
    ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.7);
    src.connect(lp).connect(ng).connect(dest);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + 1.75);

    // резкий щелчок в начале
    const c = this.noiseSource(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.25 * s, t0);
    cg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.05);
    c.connect(hp).connect(cg).connect(dest);
    c.start(t0, Math.random());
    c.stop(t0 + 0.06);
  }

  crackle(xNorm: number): void {
    const ctx = this.ensure();
    if (!ctx) return;
    // звёзды трещат десятками одновременно — ограничиваем, чтобы не было каши
    const now = ctx.currentTime;
    this.crackleBudget = Math.min(8, this.crackleBudget + (now - this.lastCrackleT) * 20);
    this.lastCrackleT = now;
    if (this.crackleBudget < 1) return;
    this.crackleBudget -= 1;

    const t0 = now + rand(0.08, 0.3);
    const dest = this.out(ctx, xNorm, 0.25);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    hp.connect(dest);
    const clicks = 6 + ((Math.random() * 8) | 0);
    for (let k = 0; k < clicks; k++) {
      const t = t0 + Math.random() * 0.35;
      const src = this.noiseSource(ctx);
      const g = ctx.createGain();
      g.gain.setValueAtTime(rand(0.06, 0.2), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + rand(0.004, 0.012));
      src.connect(g).connect(hp);
      src.start(t, Math.random() * 1.5);
      src.stop(t + 0.015);
    }
  }

  /** Хлопушка конфетти. */
  pop(xNorm: number): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const dest = this.out(ctx, xNorm, 0.3);
    const src = this.noiseSource(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
    src.connect(bp).connect(g).connect(dest);
    src.start(t0, Math.random());
    src.stop(t0 + 0.13);
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(160, t0);
    osc.frequency.exponentialRampToValueAtTime(60, t0 + 0.12);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.4, t0);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.15);
    osc.connect(og).connect(dest);
    osc.start(t0);
    osc.stop(t0 + 0.16);
  }

  /** Мягкий колокольчик для отсчёта. */
  tick(high = false): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const dest = this.out(ctx, 0.5, 0.4);
    for (const [f, a] of [[high ? 1320 : 880, 0.16], [high ? 2640 : 1760, 0.05]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(a, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.9);
      osc.connect(g).connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.95);
    }
  }
}
