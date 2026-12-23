/// <reference types="vite/client" />
// Салют звучит настоящими записями (см. sounds/README.md): взрывы, взлёт, свист, треск.
// Каждый раз берётся другой клип, другая скорость и своё место в стерео, поэтому
// взрывы не повторяются. Эхо, зимний ветер и бубенцы считаются на лету.

const FILES = import.meta.glob<string>('./sounds/*.wav', { eager: true, query: '?url', import: 'default' });

type Kind = 'boom' | 'launch' | 'crackle' | 'whistle';
const rand = (a: number, b: number) => a + (b - a) * Math.random();
/** Больше взрывов одновременно не различить, а звук превращается в кашу. */
const MAX_BOOMS = 12;

export class Sound {
  /** Звуки салюта. */
  enabled = false;
  /** Зимний фон: ветер и бубенцы. */
  ambient = false;
  /**
   * Главное ли это окно. При нескольких мониторах салют слышно с каждого,
   * а фон, отсчёт и хлопушки — только с главного, чтобы не двоились.
   */
  lead = true;

  private volume = 0.6;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private bus!: DynamicsCompressorNode;
  private reverb!: ConvolverNode;
  private noise!: AudioBuffer;
  private readonly clips: Record<Kind, AudioBuffer[]> = { boom: [], launch: [], crackle: [], whistle: [] };
  private readonly last: Partial<Record<Kind, AudioBuffer>> = {};
  private booms = 0;
  private crackles = 0;
  private wind: { level: GainNode; body: GainNode; howl: GainNode; hiss: GainNode; f1: BiquadFilterNode; f2: BiquadFilterNode } | null = null;
  private windTimer = 0;
  private nextBells = 25;
  private clock = 0;
  /** Записи загружены (для проверок). */
  loaded: Promise<void> = Promise.resolve();

  private ensure(): AudioContext | null {
    if (!this.enabled && !this.ambient) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext({ latencyHint: 'playback' });
      } catch {
        return null;
      }
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(ctx.destination);
      // страховка от перегруза, когда взрывы накладываются
      this.bus = ctx.createDynamicsCompressor();
      this.bus.threshold.value = -9;
      this.bus.knee.value = 8;
      this.bus.ratio.value = 7;
      this.bus.attack.value = 0.004;
      this.bus.release.value = 0.22;
      this.bus.connect(this.master);

      this.reverb = ctx.createConvolver();
      this.reverb.buffer = this.echo(ctx);
      this.reverb.connect(this.bus);
      this.noise = this.pinkNoise(ctx, 9);
      this.loaded = this.load(ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private async load(ctx: AudioContext): Promise<void> {
    await Promise.all(
      Object.entries(FILES).map(async ([name, url]) => {
        const kind = /\/(\w+)-\d+\.wav$/.exec(name)?.[1] as Kind | undefined;
        if (!kind) return;
        try {
          const data = await (await fetch(url)).arrayBuffer();
          this.clips[kind].push(await ctx.decodeAudioData(data));
        } catch (e) {
          console.error('Звук не загрузился:', name, e);
        }
      }),
    );
  }

  /** Эхо открытого места: отражения от домов и долгий, всё более глухой раскат. */
  private echo(ctx: AudioContext): AudioBuffer {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * 3.4);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / rate;
        // чем позже, тем меньше верхов: воздух их съедает
        const k = 0.03 + 0.4 * Math.exp(-t * 3.2);
        lp += k * (Math.random() * 2 - 1 - lp);
        const rise = Math.min(1, Math.max(0, (t - 0.03) / 0.12));
        d[i] = (lp / Math.sqrt(k)) * rise * (0.75 * Math.exp(-t * 3.4) + 0.25 * Math.exp(-t * 1.5)) * 0.055;
      }
      // отдельные отражения
      for (const [time, gain] of [[0.085, 0.3], [0.17, 0.22], [0.31, 0.2], [0.52, 0.12], [0.83, 0.07]] as const) {
        const at = Math.floor(rate * time * (ch ? 1.07 : 1));
        const width = Math.floor(rate * (0.002 + time * 0.012));
        for (let i = 0; i < width; i++) d[at + i] += (gain / Math.sqrt(width)) * (Math.random() * 2 - 1) * (1 - i / width);
      }
    }
    return buf;
  }

  /** Розовый шум без щелчка на стыке: конец плавно перетекает в начало. */
  private pinkNoise(ctx: AudioContext, seconds: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const cross = Math.floor(rate * 0.5);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const raw = new Float32Array(len + cross);
      let a = 0, b = 0, c = 0;
      for (let i = 0; i < raw.length; i++) {
        const w = Math.random() * 2 - 1;
        a = 0.99765 * a + w * 0.099046;
        b = 0.963 * b + w * 0.2965164;
        c = 0.57 * c + w * 1.0526913;
        raw[i] = (a + b + c + w * 0.1848) * 0.16;
      }
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        if (i < cross) {
          const k = i / cross;
          d[i] = raw[i] * Math.sqrt(k) + raw[len + i] * Math.sqrt(1 - k);
        } else d[i] = raw[i];
      }
    }
    return buf;
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  configure(o: { enabled: boolean; ambient: boolean }): void {
    this.enabled = o.enabled;
    this.ambient = o.ambient;
    if (!o.enabled && !o.ambient) void this.ctx?.suspend();
    else this.ensure();
  }

  /** После клика пользователя (в обычном браузере звук без жеста запрещён). */
  unlock(): void {
    this.ensure();
  }

  private out(ctx: AudioContext, xNorm: number, dry: number, send: number): AudioNode {
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, (xNorm * 2 - 1) * 0.75));
    const g = ctx.createGain();
    g.gain.value = dry;
    pan.connect(g).connect(this.bus);
    if (send > 0) {
      const s = ctx.createGain();
      s.gain.value = send;
      pan.connect(s).connect(this.reverb);
    }
    return pan;
  }

  /** Случайная запись, не та же, что в прошлый раз. */
  private pick(kind: Kind): AudioBuffer | null {
    const all = this.clips[kind];
    if (!all.length) return null;
    const pool = all.length > 1 ? all.filter((b) => b !== this.last[kind]) : all;
    return (this.last[kind] = pool[(Math.random() * pool.length) | 0]);
  }

  private play(ctx: AudioContext, buf: AudioBuffer, rate: number, dest: AudioNode, at: number): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    src.connect(dest);
    src.start(at);
    return src;
  }

  launch(xNorm: number, flight: number): void {
    if (!this.enabled) return;
    const ctx = this.ensure();
    const buf = ctx && this.pick('launch');
    if (!ctx || !buf) return;
    const t0 = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.value = rand(0.12, 0.2);
    g.connect(this.out(ctx, xNorm, 1, 0.25));
    this.play(ctx, buf, rand(0.7, 0.95), g, t0);

    const whistle = Math.random() < 0.22 ? this.pick('whistle') : null;
    if (whistle) {
      const w = ctx.createGain();
      w.gain.setValueAtTime(0.0001, t0);
      w.gain.exponentialRampToValueAtTime(rand(0.04, 0.08), t0 + 0.15);
      w.gain.setValueAtTime(0.05, t0 + flight * 0.8);
      w.gain.exponentialRampToValueAtTime(0.0001, t0 + flight);
      w.connect(this.out(ctx, xNorm, 1, 0.5));
      this.play(ctx, whistle, rand(0.75, 1), w, t0).stop(t0 + flight);
    }
  }

  boom(xNorm: number, scale: number): void {
    if (!this.enabled) return;
    const ctx = this.ensure();
    const buf = ctx && this.pick('boom');
    if (!ctx || !buf || this.booms >= MAX_BOOMS) return;
    this.booms++;
    // звук летит медленнее света: сначала вспышка, потом удар
    const t0 = ctx.currentTime + rand(0.1, 0.4);
    const s = Math.min(1.4, Math.max(0.6, scale));
    const dest = this.out(ctx, xNorm, 0.85, 0.9);

    // удар: чем больше заряд, тем ниже
    const rate = rand(0.62, 0.9) / Math.sqrt(s);
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = rand(3500, 9000);
    const g = ctx.createGain();
    g.gain.value = 0.62 * s * rand(0.75, 1);
    air.connect(g).connect(dest);
    const src = this.play(ctx, buf, rate, air, t0);
    src.onended = () => {
      this.booms--;
    };

    // тот же удар вдвое ниже — низ, который чувствуешь животом
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 160;
    const lg = ctx.createGain();
    lg.gain.value = 0.9 * s;
    low.connect(lg).connect(dest);
    this.play(ctx, buf, rate * 0.5, low, t0);
  }

  crackle(xNorm: number): void {
    // трещат десятки звёзд сразу: пары записей хватает на всех
    if (!this.enabled || this.crackles >= 3) return;
    const ctx = this.ensure();
    const buf = ctx && this.pick('crackle');
    if (!ctx || !buf) return;
    this.crackles++;
    const t0 = ctx.currentTime + rand(0.1, 0.35);
    const long = rand(0.35, 0.8);
    const from = Math.random() * Math.max(0, buf.duration - long);
    const g = ctx.createGain();
    g.gain.setValueAtTime(rand(0.18, 0.32), t0);
    g.gain.setValueAtTime(0.2, t0 + long * 0.6);
    g.gain.linearRampToValueAtTime(0, t0 + long);
    g.connect(this.out(ctx, xNorm, 1, 0.35));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rand(0.85, 1.2);
    src.connect(g);
    src.start(t0, from);
    src.stop(t0 + long);
    src.onended = () => {
      this.crackles--;
    };
  }

  /** Хлопушка конфетти: короткий сухой хлопок. */
  pop(xNorm: number): void {
    if (!this.enabled || !this.lead) return;
    const ctx = this.ensure();
    const buf = ctx && this.pick('boom');
    if (!ctx || !buf) return;
    const t0 = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.75, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
    g.connect(this.out(ctx, xNorm, 1, 0.25));
    this.play(ctx, buf, rand(1.5, 1.9), g, t0).stop(t0 + 0.17);
  }

  /** Мягкий колокольчик для отсчёта. */
  tick(high = false): void {
    if (!this.enabled || !this.lead) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const dest = this.out(ctx, 0.5, 1, 0.4);
    for (const [f, a] of [[high ? 1320 : 880, 0.16], [high ? 2640 : 1760, 0.05]] as const) this.partial(ctx, f, a, 0.9, t0, dest);
  }

  private partial(ctx: AudioContext, freq: number, gain: number, decay: number, at: number, dest: AudioNode): void {
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    osc.connect(g).connect(dest);
    osc.start(at);
    osc.stop(at + decay + 0.02);
  }

  /**
   * Бубенцы на рысях: seconds секунд, громкость нарастает и стихает,
   * звук едет из from в to (0…1 по ширине экрана).
   */
  bells(seconds: number, loud: number, from: number, to: number): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.05;
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime((from * 2 - 1) * 0.8, t0);
    pan.pan.linearRampToValueAtTime((to * 2 - 1) * 0.8, t0 + seconds);
    const dry = ctx.createGain();
    dry.gain.value = 0.5;
    const wet = ctx.createGain();
    wet.gain.value = 0.8;
    pan.connect(dry).connect(this.master);
    pan.connect(wet).connect(this.reverb);
    const step = 0.21;
    for (let i = 0; i * step < seconds; i++) {
      const t = i * step;
      const envelope = Math.sin((Math.PI * (t + step / 2)) / (seconds + step)) ** 1.5;
      const accent = i % 2 ? 0.6 : 1;
      // связка мелких бубенчиков: каждый звякает чуть по-своему
      for (let k = 0; k < 5; k++) {
        const f = [2750, 3420, 4180, 5230, 6510][k] * rand(0.985, 1.015);
        this.partial(ctx, f, loud * envelope * accent * rand(0.035, 0.085), rand(0.07, 0.2), t0 + t + rand(0, 0.03), pan);
      }
    }
  }

  private startWind(ctx: AudioContext): NonNullable<Sound['wind']> {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const level = ctx.createGain();
    level.gain.value = 0;
    level.connect(this.master);
    const filter = (type: BiquadFilterType, freq: number, q: number, gain: number) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(f).connect(g).connect(level);
      return { f, g };
    };
    filter('lowpass', 170, 0.5, 0.13); // далёкий гул
    const body = filter('bandpass', 430, 0.6, 0.1); // сам ветер
    const h1 = filter('bandpass', 560, 16, 0); // завывание
    const h2 = filter('bandpass', 830, 20, 0);
    h2.g.disconnect();
    h2.f.disconnect();
    h2.f.connect(h1.g);
    const hiss = filter('highpass', 3800, 0.5, 0.004); // снежная крупа
    src.start();
    return { level, body: body.g, howl: h1.g, hiss: hiss.g, f1: h1.f, f2: h2.f };
  }

  /** Каждый кадр; gust 0…1 — сила ветра, та же, что несёт снег. */
  update(dt: number, gust: number): void {
    this.clock += dt;
    this.windTimer -= dt;
    if (this.windTimer > 0) return;
    this.windTimer = 0.2;
    const on = this.ambient && this.lead;
    if (!on && !this.wind) return;
    const ctx = on ? this.ensure() : this.ctx;
    if (!ctx) return;
    this.wind ??= this.startWind(ctx);
    const w = this.wind;
    const t = ctx.currentTime;
    const c = this.clock;
    const breath = 0.5 + 0.3 * Math.sin(c * 0.37) + 0.2 * Math.sin(c * 0.83 + 2);
    const g = Math.min(1, gust * 0.65 + breath * 0.45);
    w.level.gain.setTargetAtTime(on ? 0.5 : 0, t, on ? 2 : 0.4);
    w.body.gain.setTargetAtTime(0.05 + 0.22 * g * g, t, 0.7);
    w.howl.gain.setTargetAtTime(0.5 * Math.max(0, g - 0.35) ** 1.5, t, 0.9);
    w.hiss.gain.setTargetAtTime(0.002 + 0.012 * g, t, 0.5);
    w.f1.frequency.setTargetAtTime(430 + 260 * g + 40 * Math.sin(c * 0.9), t, 0.8);
    w.f2.frequency.setTargetAtTime(640 + 420 * g + 60 * Math.sin(c * 0.61 + 1), t, 0.8);

    if (on && c >= this.nextBells) {
      // далёкая тройка: проезжает и стихает
      const right = Math.random() < 0.5;
      this.bells(rand(5, 9), 0.35, right ? 0 : 1, right ? 1 : 0);
      this.nextBells = c + rand(70, 170);
    }
  }
}
