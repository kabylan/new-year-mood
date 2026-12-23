import { Kind, Particles, Spark } from './particles';
import { FLOATS_PER_HAZE, FLOATS_PER_PARTICLE, type RenderSettings, Renderer } from './renderer';
import { range } from './rng';
import { type BurstContext, SHELLS, type ShellFn, type ShellId } from './shells';

interface Haze {
  x: number;
  y: number;
  r: number;
  amount: number;
  age: number;
  life: number;
}

export interface EngineOptions {
  /** Максимальная плотность пикселей (2 — чётко на ретине, 1 — экономно). */
  maxDpr?: number;
  /** Сколько частиц может жить одновременно. */
  capacity?: number;
}

export interface EngineHooks {
  /** Ракета стартовала: x в долях ширины экрана (0…1), время полёта. */
  launch?(xNorm: number, flightTime: number): void;
  /** Разрыв заряда: x в долях ширины, размер заряда. */
  burst?(xNorm: number, scale: number): void;
  /** Треск. */
  crackle?(xNorm: number): void;
}

const MAX_HAZES = 64;
const IDLE_FRAMES_BEFORE_SLEEP = 45;

/**
 * Мир — 1000 единиц по высоте экрана, ширина по пропорциям.
 * Так салют выглядит одинаково на любом разрешении.
 */
export class Engine {
  readonly renderer: Renderer;
  readonly ps: Particles;
  settings: RenderSettings = { exposure: 1.0, bloom: 0.9, haze: 0.35, dim: 0, persistence: 0.03 };
  hooks: EngineHooks = {};
  /** Вызывается каждый кадр до физики — сюда подключается «режиссёр» шоу. */
  onFrame?: (dt: number) => void;
  /** Добавить свои светящиеся точки (огоньки гирлянды) в кадр; вернуть новое число частиц. */
  inject?: (out: Float32Array, n: number) => number;
  /** Нарисовать поверх готового кадра непрозрачные вещи: снег, конфетти, сугроб. */
  afterComposite?: (dt: number) => void;
  /** Есть ли что показывать помимо салюта (тогда не засыпаем). */
  keepAwake?: () => boolean;
  paused = false;
  timeScale = 1;
  /** На экране только медленное (снег): хватает 30 кадров в секунду. */
  isCalm?: () => boolean;
  /** Сколько получасекунд подряд не успеваем рисовать. */
  private slow = 0;

  worldW = 1777;
  readonly worldH = 1000;
  /** Физических пикселей в одной единице мира. */
  unit = 1;
  readonly stats = { fps: 0, particles: 0, drawn: 0 };

  private readonly out: Float32Array;
  private readonly hazes: Haze[] = [];
  private readonly hazeOut = new Float32Array(MAX_HAZES * FLOATS_PER_HAZE);
  private readonly payloads = new Map<number, (x: number, y: number, vx: number, vy: number) => void>();
  private readonly textCache = new Map<string, Float32Array>();
  private readonly maxDpr: number;
  private nextId = 0;
  private raf = 0;
  private last = 0;
  private fpsTime = 0;
  private fpsFrames = 0;
  private idleFrames = 0;

  constructor(readonly canvas: HTMLCanvasElement, opts: EngineOptions = {}) {
    this.renderer = new Renderer(canvas);
    this.ps = new Particles(opts.capacity ?? 160_000);
    this.out = new Float32Array(this.ps.capacity * FLOATS_PER_PARTICLE);
    this.maxDpr = opts.maxDpr ?? 2;
    this.ps.events.payload = (id, x, y, vx, vy) => {
      const fn = this.payloads.get(id);
      this.payloads.delete(id);
      fn?.(x, y, vx, vy);
    };
    this.ps.events.crackle = (x) => this.hooks.crackle?.(x / this.worldW);
    this.resize();
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    const w = Math.max(1, this.canvas.clientWidth) * dpr;
    const h = Math.max(1, this.canvas.clientHeight) * dpr;
    this.renderer.resize(w, h);
    this.unit = this.renderer.height / this.worldH;
    this.worldW = this.renderer.width / this.unit;
    this.idleFrames = 0;
  }

  start(): void {
    if (this.raf) return;
    this.last = 0;
    this.raf = requestAnimationFrame(this.tick);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Убрать всё с экрана. */
  clear(): void {
    this.ps.clear();
    this.hazes.length = 0;
    this.payloads.clear();
    this.renderer.clear();
    this.idleFrames = IDLE_FRAMES_BEFORE_SLEEP;
  }

  /** Взорвать заряд прямо в точке (без ракеты). */
  burst(shell: ShellId | ShellFn, x: number, y: number, vx = 0, vy = 0, scale = 1): void {
    const ctx: BurstContext = {
      ps: this.ps,
      x,
      y,
      vx,
      vy,
      scale,
      haze: (hx, hy, r, amount, life) => {
        if (this.hazes.length < MAX_HAZES) this.hazes.push({ x: hx, y: hy, r, amount, age: 0, life });
      },
      textPoints: (text, height) => this.textPoints(text, height),
    };
    const fn = typeof shell === 'function' ? shell : SHELLS[shell].fn;
    fn(ctx);
    this.idleFrames = 0;
    this.hooks.burst?.(x / this.worldW, scale);
  }

  /** Запустить ракету снизу экрана к точке (tx, ty); на вершине — разрыв заряда. */
  launch(id: ShellId | ShellFn, tx: number, ty: number, scale = 1): void {
    const sx = tx + range(-0.06, 0.06) * this.worldW;
    const sy = this.worldH + 20;
    const flight = range(1.15, 1.6);
    // подбираем гравитацию так, чтобы вершина траектории пришлась ровно на цель
    const g = (2 * (sy - ty)) / (flight * flight);
    const i = this.ps.star(
      {
        x: sx,
        y: sy,
        vx: (tx - sx) / flight,
        vy: -g * flight,
        life: flight,
        size: 0.75,
        bright: 5,
        drag: 0,
        grav: g,
        color: [1.0, 0.75, 0.45],
        glow: 0.5,
        trail: Spark.Rocket,
        rate: 90,
      },
      Kind.Rocket,
    );
    if (i < 0) return;
    const pid = ++this.nextId;
    this.ps.payload[i] = pid;
    this.payloads.set(pid, (x, y, vx, vy) => this.burst(id, x, y, vx * 0.15, vy * 0.15, scale));
    this.idleFrames = 0;
    this.hooks.launch?.(sx / this.worldW, flight);
  }

  /** Прогнать симуляцию на t секунд вперёд одним махом (для снимков). */
  simulate(seconds: number, dt = 1 / 60): void {
    const steps = Math.round(seconds / dt);
    for (let k = 0; k < steps; k++) {
      this.onFrame?.(dt);
      this.step(dt, k >= steps - 30); // 30 кадров — чтобы след прошлого снимка успел погаснуть
    }
  }

  private readonly tick = (now: number): void => {
    this.raf = requestAnimationFrame(this.tick);
    // монитор может обновляться 240 раз в секунду, а салюту хватает 60, снегу — 30
    const calm = this.idleFrames > IDLE_FRAMES_BEFORE_SLEEP && (this.isCalm?.() ?? false);
    if (this.last && now - this.last < (calm ? 1000 / 30 : 1000 / 60) - 4) return;
    const real = this.last ? (now - this.last) / 1000 : 1 / 60;
    this.last = now;
    this.fpsTime += real;
    this.fpsFrames++;
    if (this.fpsTime >= 0.5) {
      this.stats.fps = Math.round(this.fpsFrames / this.fpsTime);
      // слабая видеокарта не успевает — считаем свечение в меньшем разрешении
      this.slow = !calm && this.idleFrames === 0 && this.stats.fps < 45 ? this.slow + 1 : 0;
      if (this.slow >= 4) {
        this.slow = 0;
        this.renderer.lowerQuality();
      }
      this.fpsTime = 0;
      this.fpsFrames = 0;
    }
    if (this.paused) return;
    const dt = Math.min(real, 1 / 20) * this.timeScale;
    this.onFrame?.(dt);
    this.step(dt);
  };

  private step(dt: number, draw = true): void {
    let n = this.ps.update(dt, this.out);
    const nh = this.updateHazes(dt);
    this.stats.particles = this.ps.count;
    if (this.inject) n = this.inject(this.out, n);
    this.stats.drawn = n;
    if (!draw) return;
    // когда на экране пусто — не гоняем видеокарту
    if (n === 0 && nh === 0 && this.ps.count === 0) {
      if (this.idleFrames < IDLE_FRAMES_BEFORE_SLEEP) {
        this.idleFrames++; // догораем: след последних искр должен погаснуть
      } else {
        // светиться нечему — остаётся только снег, он почти бесплатный
        if (!this.keepAwake?.()) return;
        if (this.idleFrames === IDLE_FRAMES_BEFORE_SLEEP) {
          this.idleFrames++;
          this.renderer.clear();
        }
        this.renderer.clearScreen();
        this.afterComposite?.(dt);
        return;
      }
    } else {
      this.idleFrames = 0;
    }
    this.renderer.render(this.out, n, this.hazeOut, nh, this.unit, this.settings, dt);
    this.afterComposite?.(dt);
  }

  private updateHazes(dt: number): number {
    let n = 0;
    for (let i = this.hazes.length - 1; i >= 0; i--) {
      const h = this.hazes[i];
      h.age += dt;
      if (h.age >= h.life) {
        this.hazes.splice(i, 1);
        continue;
      }
      const t = h.age / h.life;
      const fadeIn = Math.min(1, h.age / 0.12);
      const fadeOut = t < 0.55 ? 1 : 1 - smooth((t - 0.55) / 0.45);
      const o = n * FLOATS_PER_HAZE;
      this.hazeOut[o] = h.x;
      this.hazeOut[o + 1] = h.y;
      this.hazeOut[o + 2] = h.r;
      this.hazeOut[o + 3] = h.amount * fadeIn * fadeOut;
      n++;
    }
    return n;
  }

  /** Точки надписи: рисуем текст на скрытом холсте и берём закрашенные пиксели. */
  private textPoints(text: string, height: number): Float32Array {
    let base = this.textCache.get(text);
    if (!base) {
      const fontPx = 200;
      const cv = document.createElement('canvas');
      const ctx = cv.getContext('2d', { willReadFrequently: true })!;
      const font = `900 ${fontPx}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
      ctx.font = font;
      const w = Math.ceil(ctx.measureText(text).width) + 20;
      cv.width = w;
      cv.height = Math.ceil(fontPx * 1.3);
      ctx.font = font;
      ctx.fillStyle = '#fff';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 10, cv.height / 2);
      const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
      const step = 7;
      const pts: number[] = [];
      for (let y = 0; y < cv.height; y += step) {
        for (let x = (y / step) % 2 ? step / 2 : 0; x < cv.width; x += step) {
          const px = Math.floor(x);
          if (data[(y * cv.width + px) * 4 + 3] > 140) pts.push(px - cv.width / 2, y - cv.height / 2);
        }
      }
      // нормируем на высоту цифр (~0.72 от кегля)
      base = new Float32Array(pts.map((v) => v / (fontPx * 0.72)));
      this.textCache.set(text, base);
    }
    const out = new Float32Array(base.length);
    for (let i = 0; i < base.length; i++) out[i] = base[i] * height;
    return out;
  }
}

function smooth(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}
