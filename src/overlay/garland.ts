import { FLOATS_PER_PARTICLE } from '../engine/renderer';
import { Shape, putShape } from './matte';

type RGB = [number, number, number];

const BULB_COLORS: RGB[] = [
  [1.0, 0.1, 0.08],
  [1.0, 0.66, 0.12],
  [0.12, 1.0, 0.3],
  [0.18, 0.42, 1.0],
  [0.85, 0.18, 1.0],
];

interface Bulb {
  x: number;
  y: number;
  color: RGB;
  freq: number;
  phase: number;
  /** Текущая яркость 0…1 (для стекла). */
  lit: number;
}

/** Узоры мигания, сменяются по кругу. */
const PATTERNS = ['twinkle', 'chase', 'wave', 'alternate'] as const;
const PATTERN_TIME = 16;
const BULBS_PER_SWAG = 7;

/**
 * Гирлянда вдоль верхнего края экрана: провод провисает дугами,
 * лампочки светятся по-настоящему (свет идёт в HDR-слой салюта),
 * а провод и стекло рисуются матовым слоем.
 */
export class Garland {
  enabled = true;
  level = 0;
  private bulbs: Bulb[] = [];
  private wire: number[] = [];
  private time = 0;
  private lightStart = -100;
  private worldW = 0;
  /** Гирлянда висит только до этого времени: иначе заслоняет кнопки вверху окон. */
  private visibleUntil = 0;

  layout(worldW: number): void {
    if (Math.abs(worldW - this.worldW) < 1) return;
    this.worldW = worldW;
    this.bulbs = [];
    this.wire = [];
    const swags = Math.max(3, Math.round(worldW / 300));
    const span = (worldW + 40) / swags;
    let colorIndex = 0;
    for (let s = 0; s < swags; s++) {
      const x0 = -20 + s * span;
      const sag = 34 + ((s * 7) % 5) * 3;
      const y0 = -5;
      const at = (t: number) => ({ x: x0 + span * t, y: y0 + sag * 4 * t * (1 - t) });
      const steps = 24;
      for (let k = 0; k <= steps; k++) {
        const p = at(k / steps);
        if (s > 0 && k === 0) continue;
        this.wire.push(p.x, p.y);
      }
      for (let j = 0; j < BULBS_PER_SWAG; j++) {
        const p = at((j + 0.5) / BULBS_PER_SWAG);
        this.bulbs.push({
          x: p.x,
          y: p.y,
          color: BULB_COLORS[colorIndex++ % BULB_COLORS.length],
          freq: 1.2 + Math.random() * 2.2,
          phase: Math.random() * Math.PI * 2,
          lit: 0,
        });
      }
    }
  }

  /** Показать на seconds секунд: загорается по очереди слева направо, потом гаснет и исчезает. */
  show(seconds: number): void {
    if (this.time >= this.visibleUntil) this.lightStart = this.time;
    this.visibleUntil = Math.max(this.visibleUntil, this.time + seconds);
  }

  private pattern(name: (typeof PATTERNS)[number], i: number, t: number, b: Bulb): number {
    switch (name) {
      case 'twinkle':
        return 0.55 + 0.45 * Math.sin(t * b.freq + b.phase);
      case 'chase':
        return ((i - t * 7) % 5 + 5) % 5 < 1.6 ? 1 : 0.25;
      case 'wave':
        return 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(i * 0.45 - t * 3));
      default:
        return (Math.floor(t / 0.7) + i) % 2 === 0 ? 1 : 0.3;
    }
  }

  update(dt: number): void {
    this.time += dt;
    const goal = this.enabled && this.time < this.visibleUntil ? 1 : 0;
    this.level += (goal - this.level) * Math.min(1, dt * 2);
    const t = this.time;
    const cycle = t / PATTERN_TIME;
    const pi = Math.floor(cycle) % PATTERNS.length;
    const next = (pi + 1) % PATTERNS.length;
    const blend = Math.min(1, Math.max(0, (cycle % 1 - 0.94) / 0.06)); // плавная смена узора
    for (let i = 0; i < this.bulbs.length; i++) {
      const b = this.bulbs[i];
      let v = this.pattern(PATTERNS[pi], i, t, b) * (1 - blend) + this.pattern(PATTERNS[next], i, t, b) * blend;
      // при включении лампочки загораются по очереди, с маленькой вспышкой
      const since = t - this.lightStart - i * 0.035;
      if (since < 0.25 && this.lightStart > -100) {
        v = since < 0 ? 0 : 1 + 1.2 * (1 - since / 0.25);
      }
      b.lit = v * this.level;
    }
  }

  /** Свет лампочек — в HDR-буфер салюта (рядом с искрами). */
  writeGlow(out: Float32Array, n: number): number {
    if (this.level < 0.01) return n;
    const max = Math.floor(out.length / FLOATS_PER_PARTICLE);
    for (const b of this.bulbs) {
      if (n + 2 > max) break;
      const I = b.lit;
      if (I < 0.01) continue;
      const cy = b.y + 8;
      // яркое ядро
      let o = n++ * FLOATS_PER_PARTICLE;
      out[o] = b.x; out[o + 1] = cy; out[o + 2] = b.x; out[o + 3] = cy;
      out[o + 4] = b.color[0] * I * 6; out[o + 5] = b.color[1] * I * 6; out[o + 6] = b.color[2] * I * 6;
      out[o + 7] = 1.6; out[o + 8] = 1;
      // мягкий свет вокруг
      o = n++ * FLOATS_PER_PARTICLE;
      out[o] = b.x; out[o + 1] = cy; out[o + 2] = b.x; out[o + 3] = cy;
      out[o + 4] = b.color[0] * I * 0.35; out[o + 5] = b.color[1] * I * 0.35; out[o + 6] = b.color[2] * I * 0.35;
      out[o + 7] = 7; out[o + 8] = 0;
    }
    return n;
  }

  /** Провод, патроны и стекло — матовым слоем. */
  writeMatte(out: Float32Array, n: number): number {
    const a = this.level;
    if (a < 0.01) return n;
    const w = this.wire;
    for (let k = 0; k + 3 < w.length; k += 2) {
      n = putShape(out, n, Shape.Segment, w[k], w[k + 1], w[k + 2], w[k + 3], 0, 0.85, 0, 0.07, 0.15, 0.09, 0.95 * a);
    }
    for (const b of this.bulbs) {
      n = putShape(out, n, Shape.Rect, b.x, b.y + 2.2, 2.2, 1.9, 0, 1, 0, 0.13, 0.15, 0.13, a);
      n = putShape(out, n, Shape.Bulb, b.x, b.y + 8, 3.6, 5.6, 0, Math.min(1, b.lit), 0, b.color[0], b.color[1], b.color[2], 0.92 * a);
    }
    return n;
  }
}
