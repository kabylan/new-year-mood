import type { Drift } from './drift';
import { Shape, putShape } from './matte';

interface Layer {
  share: number;
  r: [number, number];
  speed: [number, number];
  alpha: number;
  soft: number;
  sway: number;
  wind: number;
  /** Ложится ли в сугроб (дальние снежинки пролетают «за» ним). */
  lands: boolean;
}

// три слоя глубины: дальний мелкий, средний и ближний крупный (с кристаллами)
const LAYERS: Layer[] = [
  { share: 0.5, r: [0.7, 1.2], speed: [22, 38], alpha: 0.55, soft: 0.6, sway: 6, wind: 0.5, lands: false },
  { share: 0.36, r: [1.4, 2.4], speed: [40, 65], alpha: 0.85, soft: 0.45, sway: 10, wind: 0.8, lands: true },
  { share: 0.14, r: [2.8, 4.6], speed: [70, 105], alpha: 0.92, soft: 0.65, sway: 16, wind: 1.0, lands: true },
];

const rand = (a: number, b: number) => a + (b - a) * Math.random();

export class Snow {
  enabled = true;
  /** Множитель количества снежинок. */
  density = 1;
  /** Плавное появление/исчезновение 0…1. */
  level = 0;

  private n = 0;
  private time = 0;
  private wind = 0;
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly r: Float32Array;
  private readonly speed: Float32Array;
  private readonly phase: Float32Array;
  private readonly freq: Float32Array;
  private readonly rot: Float32Array;
  private readonly spin: Float32Array;
  private readonly layer: Uint8Array;
  private readonly crystal: Uint8Array;

  constructor(private readonly capacity = 1600) {
    const f = () => new Float32Array(capacity);
    this.x = f(); this.y = f(); this.r = f(); this.speed = f();
    this.phase = f(); this.freq = f(); this.rot = f(); this.spin = f();
    this.layer = new Uint8Array(capacity);
    this.crystal = new Uint8Array(capacity);
  }

  /** Сила ветра 0…1 — под неё же звучит вьюга. */
  get gust(): number {
    return Math.min(1, Math.abs(this.wind) / 27);
  }

  get active(): boolean {
    return this.n > 0 || this.enabled;
  }

  private target(worldW: number, worldH: number): number {
    const base = 360 * ((worldW * worldH) / (1777 * 1000));
    return Math.min(this.capacity, Math.round(base * this.density));
  }

  private spawn(i: number, worldW: number, worldH: number, anywhere: boolean): void {
    let roll = Math.random();
    let li = 0;
    while (li < LAYERS.length - 1 && roll > LAYERS[li].share) {
      roll -= LAYERS[li].share;
      li++;
    }
    const L = LAYERS[li];
    this.layer[i] = li;
    this.x[i] = Math.random() * worldW;
    this.y[i] = anywhere ? rand(-worldH, 0) : rand(-60, -8);
    const isCrystal = li === 2 && Math.random() < 0.3;
    this.crystal[i] = isCrystal ? 1 : 0;
    this.r[i] = rand(L.r[0], L.r[1]) * (isCrystal ? 1.8 : 1);
    this.speed[i] = rand(L.speed[0], L.speed[1]) * (isCrystal ? 0.8 : 1);
    this.phase[i] = Math.random() * Math.PI * 2;
    this.freq[i] = rand(0.4, 1.1);
    this.rot[i] = Math.random() * Math.PI;
    this.spin[i] = rand(-0.6, 0.6);
  }

  update(dt: number, worldW: number, worldH: number, drift: Drift): void {
    this.time += dt;
    const t = this.time;
    // ветер с порывами: сумма медленных синусов с несоизмеримыми частотами
    this.wind = 14 * Math.sin(t * 0.11) + 8 * Math.sin(t * 0.27 + 1.7) + 5 * Math.sin(t * 0.63 + 0.4);
    const goal = this.enabled ? 1 : 0;
    this.level += (goal - this.level) * Math.min(1, dt * 1.2);
    // погас совсем — дальше считать нечего
    if (!this.enabled && this.level < 0.01) this.n = 0;

    const want = this.enabled ? this.target(worldW, worldH) : 0;
    // добавляем постепенно, чтобы снег начинался сверху, а не появлялся разом
    let add = Math.min(want - this.n, Math.ceil(want * dt * 0.5));
    while (add-- > 0 && this.n < this.capacity) this.spawn(this.n++, worldW, worldH, false);

    let i = 0;
    while (i < this.n) {
      const L = LAYERS[this.layer[i]];
      this.y[i] += this.speed[i] * dt;
      this.x[i] += (this.wind * L.wind + Math.sin(t * this.freq[i] + this.phase[i]) * L.sway) * dt;
      this.rot[i] += this.spin[i] * dt;
      if (this.x[i] < -10) this.x[i] += worldW + 20;
      else if (this.x[i] > worldW + 10) this.x[i] -= worldW + 20;

      const landed = L.lands && this.y[i] >= drift.surface(this.x[i]);
      const gone = this.y[i] > worldH + 10;
      if (landed || gone) {
        if (landed) drift.add(this.x[i], this.r[i]);
        if (this.enabled && this.n <= want) {
          this.spawn(i, worldW, worldH, false);
        } else {
          this.remove(i);
          continue;
        }
      }
      i++;
    }
  }

  private remove(i: number): void {
    const last = --this.n;
    if (i === last) return;
    this.x[i] = this.x[last]; this.y[i] = this.y[last]; this.r[i] = this.r[last];
    this.speed[i] = this.speed[last]; this.phase[i] = this.phase[last]; this.freq[i] = this.freq[last];
    this.rot[i] = this.rot[last]; this.spin[i] = this.spin[last];
    this.layer[i] = this.layer[last]; this.crystal[i] = this.crystal[last];
  }

  write(out: Float32Array, n: number): number {
    const lv = this.level;
    if (lv < 0.01) return n;
    for (let i = 0; i < this.n; i++) {
      const L = LAYERS[this.layer[i]];
      const r = this.r[i];
      if (this.crystal[i]) {
        n = putShape(out, n, Shape.Crystal, this.x[i], this.y[i], r, r, this.rot[i], 0, 0, 1, 1, 1, L.alpha * lv);
      } else {
        n = putShape(out, n, Shape.Disc, this.x[i], this.y[i], r, r, 0, L.soft, 0, 1, 1, 1, L.alpha * lv);
      }
    }
    return n;
  }
}
