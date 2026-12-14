import { FLOATS_PER_PARTICLE } from './renderer';
import { randDir2, range, rnd } from './rng';

export type RGB = readonly [number, number, number];

/** Что это за частица. */
export const Kind = { Star: 0, Spark: 1, Rocket: 2, Flash: 3, Crackle: 4 } as const;

/** Вид искр, которые сыплются за звездой (и вид самой искры). */
export const Spark = { None: 0, Copper: 1, Gold: 2, Willow: 3, White: 4, Rocket: 5 } as const;

/** Чем звезда заканчивает жизнь. */
export const End = { None: 0, Crackle: 1, Crossette: 2 } as const;

interface SparkStyle {
  life: [number, number];
  size: number;
  bright: number;
  drag: number;
  grav: number;
  inherit: [number, number];
  jitter: [number, number];
  /** Вероятность яркой вспышки в кадре — «мерцание» парчи. 0 — ровное горение. */
  twinkle: number;
  /** Как быстро гаснет: показатель степени (меньше — дольше горит ярко). */
  fade: number;
  hot: RGB;
  cold: RGB;
}

// Цвета — линейные, с примесью соседних каналов: на большой яркости
// все каналы переполняются и ядро становится белым, как на фото.
const SPARKS: Record<number, SparkStyle> = {
  [Spark.Copper]: {
    life: [0.5, 1.25], size: 0.42, bright: 2.4, drag: 3.0, grav: 55,
    inherit: [0.04, 0.16], jitter: [2, 8], twinkle: 0, fade: 1.4,
    hot: [1.0, 0.62, 0.28], cold: [0.85, 0.16, 0.03],
  },
  [Spark.Gold]: {
    life: [0.5, 1.2], size: 0.44, bright: 2.2, drag: 3.0, grav: 55,
    inherit: [0.05, 0.2], jitter: [3, 12], twinkle: 0.3, fade: 1.4,
    hot: [1.0, 0.88, 0.62], cold: [1.0, 0.55, 0.2],
  },
  [Spark.Willow]: {
    life: [1.6, 2.8], size: 0.42, bright: 1.9, drag: 2.2, grav: 48,
    inherit: [0.05, 0.2], jitter: [2, 7], twinkle: 0, fade: 0.75,
    hot: [1.0, 0.7, 0.35], cold: [0.9, 0.3, 0.06],
  },
  [Spark.White]: {
    life: [0.35, 0.8], size: 0.42, bright: 3.0, drag: 4.0, grav: 45,
    inherit: [0.1, 0.3], jitter: [4, 16], twinkle: 0.35, fade: 1.4,
    hot: [1.0, 0.95, 0.86], cold: [1.0, 0.7, 0.4],
  },
  [Spark.Rocket]: {
    life: [0.25, 0.6], size: 0.45, bright: 2.2, drag: 2.2, grav: 110,
    inherit: [0.0, 0.15], jitter: [6, 22], twinkle: 0.2, fade: 1.4,
    hot: [1.0, 0.8, 0.5], cold: [0.9, 0.35, 0.08],
  },
};

const STREAK = [0.05, 0.035, 0.04, 0, 0.06]; // по Kind: длина смаза = скорость × время

export interface StarInit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  size: number;
  bright: number;
  drag: number;
  grav: number;
  color: RGB;
  color2?: RGB;
  /** Доля жизни, на которой цвет меняется на color2. */
  chg?: number;
  glow?: number;
  trail?: number;
  rate?: number;
  end?: number;
  /** Частота мигания, Гц (стробы). */
  strobe?: number;
  /** Сколько секунд звезда «висит» без гравитации (нужно для надписей). */
  gdelay?: number;
}

export interface ParticleEvents {
  /** Ракета долетела — пора взрывать заряд. */
  payload?(id: number, x: number, y: number, vx: number, vy: number): void;
  /** Звезда лопнула с треском (для звука). */
  crackle?(x: number, y: number): void;
}

/**
 * Все частицы в плоских типизированных массивах (structure of arrays):
 * быстро считается на JS и сразу упаковывается для видеокарты.
 * Живые частицы лежат в [0, count); мёртвая заменяется последней.
 */
export class Particles {
  count = 0;
  events: ParticleEvents = {};

  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly age: Float32Array;
  readonly life: Float32Array;
  readonly size: Float32Array;
  readonly r: Float32Array;
  readonly g: Float32Array;
  readonly b: Float32Array;
  readonly r2: Float32Array;
  readonly g2: Float32Array;
  readonly b2: Float32Array;
  readonly chg: Float32Array;
  readonly bright: Float32Array;
  readonly drag: Float32Array;
  readonly grav: Float32Array;
  readonly gdelay: Float32Array;
  readonly glow: Float32Array;
  readonly rate: Float32Array;
  readonly acc: Float32Array;
  readonly seed: Float32Array;
  readonly strobe: Float32Array;
  readonly payload: Int32Array;
  readonly kind: Uint8Array;
  readonly style: Uint8Array;
  readonly trail: Uint8Array;
  readonly end: Uint8Array;

  private readonly columns: (Float32Array | Int32Array | Uint8Array)[];

  constructor(readonly capacity: number) {
    const f = () => new Float32Array(capacity);
    this.x = f(); this.y = f(); this.vx = f(); this.vy = f();
    this.age = f(); this.life = f(); this.size = f();
    this.r = f(); this.g = f(); this.b = f();
    this.r2 = f(); this.g2 = f(); this.b2 = f(); this.chg = f();
    this.bright = f(); this.drag = f(); this.grav = f(); this.gdelay = f();
    this.glow = f(); this.rate = f(); this.acc = f(); this.seed = f(); this.strobe = f();
    this.payload = new Int32Array(capacity);
    this.kind = new Uint8Array(capacity);
    this.style = new Uint8Array(capacity);
    this.trail = new Uint8Array(capacity);
    this.end = new Uint8Array(capacity);
    this.columns = [
      this.x, this.y, this.vx, this.vy, this.age, this.life, this.size,
      this.r, this.g, this.b, this.r2, this.g2, this.b2, this.chg,
      this.bright, this.drag, this.grav, this.gdelay, this.glow, this.rate, this.acc,
      this.seed, this.strobe, this.payload, this.kind, this.style, this.trail, this.end,
    ];
  }

  clear(): void {
    this.count = 0;
  }

  /** Новая частица со сброшенными полями; -1, если места нет. */
  spawn(kind: number): number {
    if (this.count >= this.capacity) return -1;
    const i = this.count++;
    this.kind[i] = kind;
    this.age[i] = 0;
    this.chg[i] = 0;
    this.gdelay[i] = 0;
    this.glow[i] = 0;
    this.rate[i] = 0;
    this.acc[i] = 0;
    this.strobe[i] = 0;
    this.payload[i] = -1;
    this.style[i] = 0;
    this.trail[i] = 0;
    this.end[i] = 0;
    this.seed[i] = rnd();
    return i;
  }

  star(o: StarInit, kind: number = Kind.Star): number {
    const i = this.spawn(kind);
    if (i < 0) return i;
    this.x[i] = o.x; this.y[i] = o.y; this.vx[i] = o.vx; this.vy[i] = o.vy;
    this.life[i] = o.life; this.size[i] = o.size; this.bright[i] = o.bright;
    this.drag[i] = o.drag; this.grav[i] = o.grav;
    this.r[i] = o.color[0]; this.g[i] = o.color[1]; this.b[i] = o.color[2];
    if (o.color2 && o.chg) {
      this.r2[i] = o.color2[0]; this.g2[i] = o.color2[1]; this.b2[i] = o.color2[2];
      this.chg[i] = o.chg;
    }
    this.glow[i] = o.glow ?? 0;
    this.trail[i] = o.trail ?? 0;
    this.rate[i] = o.rate ?? 0;
    this.end[i] = o.end ?? 0;
    this.strobe[i] = o.strobe ?? 0;
    this.gdelay[i] = o.gdelay ?? 0;
    return i;
  }

  flash(x: number, y: number, size: number, bright: number, life: number, color: RGB): void {
    this.star({ x, y, vx: 0, vy: 0, life, size, bright, drag: 0, grav: 0, color, glow: 1 }, Kind.Flash);
  }

  private emitSpark(parent: number, style: number, dt: number): void {
    const st = SPARKS[style];
    const j = this.spawn(Kind.Spark);
    if (j < 0) return;
    const back = rnd() * dt;
    this.x[j] = this.x[parent] - this.vx[parent] * back;
    this.y[j] = this.y[parent] - this.vy[parent] * back;
    const inherit = range(st.inherit[0], st.inherit[1]);
    const [jx, jy] = randDir2(range(st.jitter[0], st.jitter[1]));
    this.vx[j] = this.vx[parent] * inherit + jx;
    this.vy[j] = this.vy[parent] * inherit + jy;
    this.style[j] = style;
    this.life[j] = range(st.life[0], st.life[1]);
    this.size[j] = st.size;
    this.bright[j] = st.bright * range(0.7, 1.25);
    this.drag[j] = st.drag;
    this.grav[j] = st.grav;
  }

  private die(i: number): void {
    const kind = this.kind[i];
    if (kind === Kind.Rocket && this.payload[i] >= 0) {
      this.events.payload?.(this.payload[i], this.x[i], this.y[i], this.vx[i], this.vy[i]);
      return;
    }
    const end = this.end[i];
    if (end === End.Crackle) {
      const x = this.x[i];
      const y = this.y[i];
      const n = 10 + ((rnd() * 8) | 0);
      for (let k = 0; k < n; k++) {
        const a = rnd() * Math.PI * 2;
        const z = range(-1, 1);
        const s = Math.sqrt(1 - z * z) * range(110, 210);
        this.star(
          {
            x, y,
            vx: Math.cos(a) * s + this.vx[i] * 0.2,
            vy: Math.sin(a) * s + this.vy[i] * 0.2,
            life: range(0.16, 0.38), size: 0.4, bright: 4.2, drag: 6, grav: 30,
            color: [1.0, 0.82, 0.5],
          },
          Kind.Crackle,
        );
      }
      this.flash(x, y, 1.2, 4, 0.06, [1.0, 0.85, 0.6]);
      this.events.crackle?.(x, y);
    } else if (end === End.Crossette) {
      const a0 = rnd() * Math.PI * 2;
      const color: RGB = [this.r[i], this.g[i], this.b[i]];
      for (let k = 0; k < 4; k++) {
        const a = a0 + (k * Math.PI) / 2;
        this.star({
          x: this.x[i], y: this.y[i],
          vx: Math.cos(a) * 85 + this.vx[i] * 0.3,
          vy: Math.sin(a) * 85 + this.vy[i] * 0.3,
          life: range(0.5, 0.75), size: this.size[i] * 0.9, bright: this.bright[i] * 0.9,
          drag: 1.6, grav: this.grav[i], color, glow: this.glow[i],
          trail: this.trail[i], rate: this.rate[i] * 0.7,
        });
      }
    }
  }

  private kill(i: number): void {
    const last = --this.count;
    if (i === last) return;
    for (const col of this.columns) col[i] = col[last];
  }

  /**
   * Шаг физики и одновременно упаковка видимых частиц для видеокарты.
   * @returns сколько частиц записано в out
   */
  update(dt: number, out: Float32Array): number {
    let n = 0;
    let i = 0;
    const maxOut = Math.floor(out.length / FLOATS_PER_PARTICLE);
    while (i < this.count) {
      const age = this.age[i] + dt;
      const life = this.life[i];
      if (age >= life) {
        this.die(i);
        this.kill(i);
        continue;
      }
      this.age[i] = age;

      // физика: сопротивление воздуха (экспонента не зависит от частоты кадров) и гравитация
      const f = Math.exp(-this.drag[i] * dt);
      let vx = this.vx[i] * f;
      let vy = this.vy[i] * f;
      if (age > this.gdelay[i]) vy += this.grav[i] * dt;
      const x = this.x[i] + vx * dt;
      const y = this.y[i] + vy * dt;
      this.vx[i] = vx; this.vy[i] = vy; this.x[i] = x; this.y[i] = y;

      // яркость и цвет
      const kind = this.kind[i];
      const t = age / life;
      let I: number;
      let cr = this.r[i];
      let cg = this.g[i];
      let cb = this.b[i];
      let burn = 1; // насколько звезда ещё «горит» — влияет на выброс искр

      if (kind === Kind.Star) {
        const fadeIn = Math.min(1, age / 0.035);
        burn = t < 0.72 ? 1 : Math.pow(1 - (t - 0.72) / 0.28, 1.6);
        const flick = t > 0.55 ? 0.7 + 0.3 * rnd() : 1;
        I = this.bright[i] * fadeIn * burn * flick;
        const strobe = this.strobe[i];
        if (strobe > 0) {
          if (age > 0.25) {
            const ph = (age * strobe + this.seed[i]) % 1;
            I *= ph < 0.3 ? 1.6 : 0;
          } else {
            I *= 0.6;
          }
        }
        const chg = this.chg[i];
        if (chg > 0 && t > chg) {
          const k = Math.min(1, (t - chg) / 0.06);
          cr += (this.r2[i] - cr) * k;
          cg += (this.g2[i] - cg) * k;
          cb += (this.b2[i] - cb) * k;
        }
      } else if (kind === Kind.Spark) {
        const st = SPARKS[this.style[i]];
        I = this.bright[i] * Math.pow(1 - t, st.fade);
        if (st.twinkle > 0) I *= rnd() < st.twinkle ? 2.4 : 0.3;
        const k = Math.pow(t, 0.7);
        cr = st.hot[0] + (st.cold[0] - st.hot[0]) * k;
        cg = st.hot[1] + (st.cold[1] - st.hot[1]) * k;
        cb = st.hot[2] + (st.cold[2] - st.hot[2]) * k;
      } else if (kind === Kind.Rocket) {
        I = this.bright[i] * (0.75 + 0.25 * rnd());
      } else if (kind === Kind.Flash) {
        I = this.bright[i] * Math.pow(1 - t, 3);
      } else {
        I = this.bright[i] * Math.pow(1 - t, 1.5) * (0.7 + 0.3 * rnd());
      }

      // хвост из искр
      const trail = this.trail[i];
      if (trail !== 0) {
        let acc = this.acc[i] + this.rate[i] * dt * burn;
        while (acc >= 1) {
          acc -= 1;
          this.emitSpark(i, trail, dt);
        }
        this.acc[i] = acc;
      }

      if (I > 0.002 && n < maxOut) {
        const o = n * FLOATS_PER_PARTICLE;
        const streak = STREAK[kind];
        out[o] = x;
        out[o + 1] = y;
        out[o + 2] = x - vx * streak;
        out[o + 3] = y - vy * streak;
        out[o + 4] = cr * I;
        out[o + 5] = cg * I;
        out[o + 6] = cb * I;
        out[o + 7] = this.size[i];
        out[o + 8] = this.glow[i];
        n++;
      }
      i++;
    }
    return n;
  }
}
