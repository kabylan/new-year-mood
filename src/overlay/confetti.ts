import type { Drift } from './drift';
import { Shape, putShape } from './matte';

// Бумажные цвета и «фольга» (золото, серебро) — у фольги блик при повороте.
const PALETTE: { c: [number, number, number]; metal: boolean }[] = [
  { c: [1.0, 0.78, 0.3], metal: true },
  { c: [0.86, 0.88, 0.94], metal: true },
  { c: [0.94, 0.24, 0.4], metal: false },
  { c: [0.05, 0.78, 0.58], metal: false },
  { c: [0.12, 0.52, 0.92], metal: false },
  { c: [0.6, 0.34, 0.92], metal: false },
  { c: [0.98, 0.42, 0.72], metal: false },
  { c: [1.0, 0.58, 0.16], metal: false },
];

const rand = (a: number, b: number) => a + (b - a) * Math.random();
const GRAVITY = 300;
const LIE_TIME = 5; // сколько секунд конфетти лежит на сугробе, прежде чем растаять

export class Confetti {
  private n = 0;
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly rot: Float32Array;
  private readonly vrot: Float32Array;
  private readonly flip: Float32Array;
  private readonly vflip: Float32Array;
  private readonly w: Float32Array;
  private readonly h: Float32Array;
  private readonly lie: Float32Array; // -1 — ещё летит, иначе сколько лежит
  private readonly seed: Float32Array;
  private readonly color: Uint8Array;

  constructor(private readonly capacity = 2400) {
    const f = () => new Float32Array(capacity);
    this.x = f(); this.y = f(); this.vx = f(); this.vy = f();
    this.rot = f(); this.vrot = f(); this.flip = f(); this.vflip = f();
    this.w = f(); this.h = f(); this.lie = f(); this.seed = f();
    this.color = new Uint8Array(capacity);
  }

  get count(): number {
    return this.n;
  }

  private spawn(x: number, y: number, vx: number, vy: number): void {
    if (this.n >= this.capacity) return;
    const i = this.n++;
    this.x[i] = x; this.y[i] = y; this.vx[i] = vx; this.vy[i] = vy;
    this.rot[i] = Math.random() * Math.PI * 2;
    this.vrot[i] = rand(-6, 6);
    this.flip[i] = Math.random() * Math.PI * 2;
    this.vflip[i] = rand(6, 15) * (Math.random() < 0.5 ? -1 : 1);
    this.w[i] = rand(5, 9);
    this.h[i] = rand(2.6, 4.4);
    this.lie[i] = -1;
    this.seed[i] = Math.random() * 10;
    this.color[i] = (Math.random() * PALETTE.length) | 0;
  }

  /** Залп хлопушки: из точки под углом angle (радианы, 0 — вправо, -π/2 — вверх). */
  cannon(x: number, y: number, angle: number, count: number, spread = 0.26): void {
    for (let k = 0; k < count; k++) {
      const a = angle + rand(-spread, spread);
      const s = rand(700, 1300);
      this.spawn(x, y, Math.cos(a) * s, Math.sin(a) * s);
    }
  }

  /** Дождь конфетти с верхнего края. */
  rain(worldW: number, count: number): void {
    for (let k = 0; k < count; k++) this.spawn(Math.random() * worldW, rand(-220, -10), rand(-40, 40), rand(40, 120));
  }

  update(dt: number, worldW: number, drift: Drift): void {
    let i = 0;
    while (i < this.n) {
      if (this.lie[i] >= 0) {
        this.lie[i] += dt;
        if (this.lie[i] > LIE_TIME + 2) {
          this.remove(i);
          continue;
        }
        i++;
        continue;
      }
      this.flip[i] += this.vflip[i] * dt;
      this.rot[i] += this.vrot[i] * dt;
      // плашмя бумажка тормозит сильнее, ребром — слабее
      const drag = 1.6 + 1.4 * Math.abs(Math.sin(this.flip[i]));
      const f = Math.exp(-drag * dt);
      this.vx[i] = this.vx[i] * f + Math.sin(this.flip[i] * 0.5 + this.seed[i]) * 40 * dt;
      this.vy[i] = this.vy[i] * f + GRAVITY * dt;
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;

      if (this.x[i] < -40 || this.x[i] > worldW + 40) {
        this.remove(i);
        continue;
      }
      const ground = drift.surface(this.x[i]);
      if (this.vy[i] > 0 && this.y[i] >= ground) {
        // легла: замирает и лежит, потом тает
        this.y[i] = ground - 0.6;
        this.lie[i] = 0;
        this.flip[i] = Math.random() < 0.5 ? 0.15 : Math.PI - 0.15;
        this.rot[i] = rand(-0.5, 0.5) + (Math.random() < 0.5 ? 0 : Math.PI / 2) * 0.2;
      }
      i++;
    }
  }

  private remove(i: number): void {
    const last = --this.n;
    if (i === last) return;
    this.x[i] = this.x[last]; this.y[i] = this.y[last]; this.vx[i] = this.vx[last]; this.vy[i] = this.vy[last];
    this.rot[i] = this.rot[last]; this.vrot[i] = this.vrot[last]; this.flip[i] = this.flip[last];
    this.vflip[i] = this.vflip[last]; this.w[i] = this.w[last]; this.h[i] = this.h[last];
    this.lie[i] = this.lie[last]; this.seed[i] = this.seed[last]; this.color[i] = this.color[last];
  }

  write(out: Float32Array, n: number): number {
    for (let i = 0; i < this.n; i++) {
      const p = PALETTE[this.color[i]];
      const cf = Math.cos(this.flip[i]);
      const face = Math.abs(cf);
      // обратная сторона чуть темнее; у фольги — блик, когда она смотрит на нас
      const shade = (0.55 + 0.45 * face) * (cf < 0 ? 0.86 : 1);
      const spec = p.metal ? Math.pow(face, 18) * 0.9 : 0;
      const lie = this.lie[i];
      const alpha = lie < 0 ? 1 : 1 - Math.min(1, Math.max(0, (lie - LIE_TIME) / 2));
      n = putShape(
        out, n, Shape.Rect,
        this.x[i], this.y[i], this.w[i] * 0.5, this.h[i] * 0.5 * Math.max(0.1, face),
        this.rot[i], shade, spec,
        p.c[0], p.c[1], p.c[2], alpha,
      );
    }
    return n;
  }
}
