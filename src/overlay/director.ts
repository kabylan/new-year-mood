import type { Intensity } from '../../electron/shared';
import type { Engine } from '../engine/engine';
import { comingYear, type ShellId, textShell } from '../engine/shells';
import type { Confetti } from './confetti';
import type { Drift } from './drift';
import type { Garland } from './garland';
import type { Sound } from './sound';

const rand = (a: number, b: number) => a + (b - a) * Math.random();

/** Как часто и какие заряды в обычном режиме. */
const PACE: Record<Intensity, { gap: [number, number]; double: number; salvo: [number, number]; scale: [number, number] }> = {
  calm: { gap: [7, 16], double: 0, salvo: [400, 700], scale: [0.75, 1.0] },
  festive: { gap: [2.2, 6], double: 0.2, salvo: [150, 300], scale: [0.8, 1.15] },
  crazy: { gap: [0.45, 1.6], double: 0.35, salvo: [25, 60], scale: [0.8, 1.25] },
};

const WEIGHTS: [ShellId, number][] = [
  ['blue-copper', 3],
  ['red-crackle', 3],
  ['chrysanthemum', 3],
  ['gold-willow', 2],
  ['ring', 1.5],
  ['palm', 1.5],
  ['strobe', 1],
  ['crossette', 1.5],
];
const TOTAL = WEIGHTS.reduce((s, [, w]) => s + w, 0);

function randomShell(): ShellId {
  let r = Math.random() * TOTAL;
  for (const [id, w] of WEIGHTS) {
    r -= w;
    if (r <= 0) return id;
  }
  return 'blue-copper';
}

interface Cue {
  at: number;
  run: () => void;
}

export interface Cast {
  engine: Engine;
  confetti: Confetti;
  garland: Garland;
  drift: Drift;
  sound: Sound;
}

/**
 * «Режиссёр» праздника: вступление, салюты сами по себе, залпы,
 * отсчёт и финал в полночь 31 декабря.
 */
export class Director {
  intensity: Intensity = 'festive';
  private time = 0;
  private cues: Cue[] = [];
  private nextShot = 6;
  private nextSalvo = 0;
  private lastX = 0.5;
  /** До какого времени идёт особая программа (вступление, финал) — обычные салюты молчат. */
  private busyUntil = 0;
  private midnightDone = '';
  private countdownDone = '';

  constructor(private readonly c: Cast) {
    this.nextSalvo = rand(...PACE[this.intensity].salvo);
  }

  private at(delay: number, run: () => void): void {
    this.cues.push({ at: this.time + delay, run });
  }

  private get W(): number {
    return this.c.engine.worldW;
  }

  private get H(): number {
    return this.c.engine.worldH;
  }

  /** Случайная точка разрыва в верхней части экрана, не там же, где прошлая. */
  private spot(): [number, number] {
    let x = rand(0.12, 0.88);
    if (Math.abs(x - this.lastX) < 0.18) x = x < 0.5 ? x + 0.3 : x - 0.3;
    this.lastX = x;
    return [x * this.W, rand(0.13, 0.42) * this.H];
  }

  private rocket(shell: ShellId | ReturnType<typeof textShell> = randomShell(), scale?: number, xNorm?: number, yNorm?: number): void {
    const [sx, sy] = this.spot();
    const x = xNorm !== undefined ? xNorm * this.W : sx;
    const y = yNorm !== undefined ? yNorm * this.H : sy;
    const p = PACE[this.intensity];
    this.c.engine.launch(shell, x, y, scale ?? rand(p.scale[0], p.scale[1]));
  }

  private cannons(count = 220): void {
    const g = this.c.drift.groundY;
    this.c.confetti.cannon(0, g, -1.05, count);
    this.c.confetti.cannon(this.W, g, -Math.PI + 1.05, count);
    this.c.sound.pop(0.02);
    this.c.sound.pop(0.98);
  }

  /** Вступление: гирлянда, хлопушки, первые ракеты и год в небе. */
  intro(): void {
    this.cues = [];
    this.busyUntil = this.time + 7;
    this.c.garland.lightUp();
    this.at(0.4, () => this.cannons());
    this.at(1.1, () => this.rocket('blue-copper', 1, 0.24, 0.3));
    this.at(1.35, () => this.rocket('red-crackle', 1, 0.76, 0.27));
    this.at(2.6, () => this.rocket(textShell(comingYear()), 1, 0.5, 0.32));
    this.at(4.6, () => this.rocket('chrysanthemum', 1.05, 0.3, 0.22));
    this.at(5.0, () => this.rocket('gold-willow', 1.1, 0.68, 0.2));
    this.nextShot = this.time + 7;
  }

  /** Залп: ракеты веером по всему экрану. */
  salvo(): void {
    const n = 6;
    for (let i = 0; i < n; i++) {
      const x = 0.1 + (0.8 * (i + 0.5)) / n;
      this.at(i * 0.12, () => this.rocket(randomShell(), rand(0.85, 1.1), x, rand(0.15, 0.35)));
    }
    for (let i = 0; i < 3; i++) this.at(1.4 + i * 0.25, () => this.rocket());
  }

  /** Отсчёт с from до 1, потом финал. */
  countdown(from = 10): void {
    this.cues = [];
    this.busyUntil = this.time + from + 50;
    const digit = (k: number) => () => {
      // цифра должна погаснуть до следующей — живёт меньше секунды
      const shell = textShell(String(k), {
        height: 200, palette: [[1.0, 0.86, 0.6], [1.0, 0.95, 0.9]],
        life: [0.8, 0.95], drag: 7, gdelay: 0.55, bright: 6, trail: false,
      });
      this.c.engine.burst(shell, this.W / 2, this.H * 0.36);
      this.c.sound.tick(k <= 3);
    };
    for (let k = from; k >= 1; k--) this.at(from - k, digit(k));
    this.at(from, () => this.finale());
  }

  /** Новогодний финал: год, поздравление, конфетти и густой салют. */
  finale(): void {
    this.busyUntil = this.time + 48;
    this.c.garland.lightUp();
    this.c.engine.burst(textShell(comingYear(), { height: 210, maxWidth: this.W * 0.8 }), this.W / 2, this.H * 0.3);
    this.at(0.3, () => this.cannons(300));
    this.at(0.6, () => this.c.confetti.rain(this.W, 500));
    this.at(1.6, () =>
      this.c.engine.burst(
        textShell('С Новым годом!', {
          height: 120, maxWidth: this.W * 0.86, palette: [[1.0, 0.16, 0.12], [1.0, 0.7, 0.3]],
          bright: 4, life: [4.2, 5], gdelay: 3.2,
        }),
        this.W / 2,
        this.H * 0.55,
      ),
    );
    // нарастающая канонада
    let t = 3;
    while (t < 40) {
      const k = (t - 3) / 37;
      this.at(t, () => this.rocket(randomShell(), rand(0.9, 1.3)));
      if (Math.random() < 0.4 + 0.4 * k) this.at(t + 0.1, () => this.rocket(randomShell(), rand(0.9, 1.2)));
      t += rand(0.25, 0.7) * (1 - 0.5 * k);
    }
    for (const s of [10, 20, 30]) this.at(s, () => this.salvo());
    // большой финальный букет
    for (let i = 0; i < 12; i++) {
      this.at(41 + i * 0.08, () => this.rocket(i % 3 === 0 ? 'strobe' : i % 3 === 1 ? 'gold-willow' : 'red-crackle', 1.25, 0.08 + (0.84 * i) / 11, rand(0.15, 0.3)));
    }
    this.at(44, () => this.cannons(300));
  }

  clear(): void {
    this.cues = [];
    this.busyUntil = 0;
  }

  /** Настоящая полночь: в 23:59:50 31 декабря — отсчёт, в 00:00 — финал. */
  private checkClock(): void {
    const now = new Date();
    const key = String(now.getFullYear());
    if (now.getMonth() === 11 && now.getDate() === 31 && now.getHours() === 23 && now.getMinutes() === 59) {
      const s = now.getSeconds();
      if (s >= 50 && this.countdownDone !== key) {
        this.countdownDone = key;
        this.countdown(60 - s);
      }
    }
    if (now.getMonth() === 0 && now.getDate() === 1 && now.getHours() === 0 && now.getMinutes() === 0) {
      const prev = String(now.getFullYear() - 1);
      if (this.countdownDone !== prev && this.midnightDone !== prev) {
        // программа запущена ровно в полночь — сразу финал
        this.midnightDone = prev;
        this.countdownDone = prev;
        this.finale();
      }
    }
  }

  private clockTimer = 0;

  update(dt: number): void {
    this.time += dt;
    this.clockTimer -= dt;
    if (this.clockTimer <= 0) {
      this.clockTimer = 0.5;
      this.checkClock();
    }

    if (this.cues.length) {
      const due = this.cues.filter((q) => q.at <= this.time);
      if (due.length) {
        this.cues = this.cues.filter((q) => q.at > this.time);
        for (const q of due) q.run();
      }
    }

    if (this.time < this.busyUntil) return;
    const p = PACE[this.intensity];
    if (this.time >= this.nextShot) {
      this.rocket();
      if (Math.random() < p.double) this.at(rand(0.1, 0.5), () => this.rocket());
      this.nextShot = this.time + rand(p.gap[0], p.gap[1]);
    }
    if (this.time >= this.nextSalvo) {
      this.salvo();
      this.nextSalvo = this.time + rand(p.salvo[0], p.salvo[1]);
    }
  }

  setIntensity(v: Intensity): void {
    if (v === this.intensity) return;
    this.intensity = v;
    const p = PACE[v];
    this.nextShot = Math.min(this.nextShot, this.time + rand(p.gap[0], p.gap[1]));
    this.nextSalvo = this.time + rand(p.salvo[0], p.salvo[1]);
  }
}
