import type { Intensity } from '../../electron/shared';
import type { Engine } from '../engine/engine';
import { GARLAND_LEAD } from '../../electron/schedule';
import { comingYear, type ShellId, textShell } from '../engine/shells';
import type { Confetti } from './confetti';
import type { Drift } from './drift';
import type { Garland } from './garland';
import type { Santa } from './santa';
import type { Sound } from './sound';

const rand = (a: number, b: number) => a + (b - a) * Math.random();

/** «Безумие»: ракеты без остановки. Остальные режимы стреляют по графику (electron/schedule.ts). */
const CRAZY_GAP: [number, number] = [0.45, 1.6];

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
  santa: Santa;
  drift: Drift;
  sound: Sound;
}

/**
 * «Режиссёр» праздника: показывает то, что велит график (одиночный салют,
 * залп, большое шоу, Дед Мороз), вступление, отсчёт и финал в полночь.
 */
export class Director {
  intensity: Intensity = 'festive';
  private time = 0;
  private cues: Cue[] = [];
  private nextShot = 6;
  /** До какого времени идёт большое шоу. */
  private showUntil = 0;
  private nextAct = 0;
  private lastAct = -1;
  private lastX = 0.5;
  /** До какого времени идёт особая программа (вступление, финал) — обычные салюты молчат. */
  private busyUntil = 0;
  /** До какого времени играет весёлая музыка. */
  private merryUntil = 0;
  private midnightDone = '';
  private countdownDone = '';

  constructor(private readonly c: Cast) {}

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
    this.c.engine.launch(shell, x, y, scale ?? rand(0.85, 1.2));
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
    this.c.garland.show(14);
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

  /** Раз в минуту: один салют. */
  shot(): void {
    // на разных мониторах чуть вразнобой — живее, и взрывы не сливаются
    if (!this.busy) this.at(rand(0, 1.5), () => this.rocket());
  }

  /** Раз в 10 минут: залп веером и пять секунд канонады. */
  volley(): void {
    if (this.busy) return;
    this.c.garland.show(12);
    this.salvo();
    let t = 1.2;
    while (t < 5) {
      this.at(t, () => this.rocket());
      t += rand(0.18, 0.45);
    }
  }

  private get busy(): boolean {
    return this.time < this.busyUntil || this.time < this.showUntil;
  }

  /** Гирлянда загорается заранее: сейчас будет салют. */
  garlandSoon(): void {
    this.c.garland.show(GARLAND_LEAD + 12);
  }

  santa(delay = 0): void {
    const go = () => {
      const { santa, sound } = this.c;
      santa.fly(1);
      sound.bells(santa.duration, 1, 0, 1);
    };
    if (delay > 0) this.at(delay, go);
    else go();
  }

  /** Большое шоу: seconds секунд сцен одна за другой, в конце — букет. */
  show(seconds: number): void {
    this.busyUntil = 0;
    this.showUntil = this.time + seconds;
    this.nextAct = this.time + 7;
    this.c.garland.show(25);
    this.cannons(260);
    this.salvo();
    this.at(2.2, () => this.rocket(textShell(comingYear(), { maxWidth: this.W * 0.8 }), 1, 0.5, 0.32));
  }

  endShow(): void {
    this.showUntil = 0;
    this.cues = [];
  }

  /** Идёт большой салют или полуночный финал — время весёлой музыки. */
  get merry(): boolean {
    return this.time < this.showUntil || this.time < this.merryUntil;
  }

  /** Одна сцена шоу; возвращает, сколько секунд она идёт. */
  private act(): number {
    const acts: (() => number)[] = [
      // волна слева направо и обратно
      () => {
        const n = 11;
        const shell = randomShell();
        for (let i = 0; i < n * 2 - 1; i++) {
          const k = i < n ? i : 2 * n - 2 - i;
          this.at(i * 0.24, () => this.rocket(i % 3 ? shell : randomShell(), 0.85, 0.07 + (0.86 * k) / (n - 1), 0.2 + 0.12 * Math.sin(k)));
        }
        return 7;
      },
      // зеркальные пары к центру
      () => {
        for (let i = 0; i < 7; i++) {
          const shell = randomShell();
          const y = rand(0.15, 0.38);
          const x = 0.08 + i * 0.055;
          this.at(i * 0.85, () => {
            this.rocket(shell, 1.05, x, y);
            this.rocket(shell, 1.05, 1 - x, y);
          });
        }
        return 8;
      },
      // канонада
      () => {
        let t = 0;
        while (t < 10) {
          this.at(t, () => this.rocket());
          t += rand(0.18, 0.6);
        }
        return 11.5;
      },
      // золотой занавес
      () => {
        for (let i = 0; i < 6; i++) this.at(i * 0.1, () => this.rocket('gold-willow', 1.25, 0.1 + i * 0.16, rand(0.14, 0.24)));
        this.at(3.4, () => this.rocket('palm', 1.2, 0.3, 0.25));
        this.at(3.6, () => this.rocket('palm', 1.2, 0.7, 0.25));
        return 7.5;
      },
      // треск и мерцание
      () => {
        for (let i = 0; i < 8; i++) this.at(i * 0.45, () => this.rocket(i % 3 === 2 ? 'strobe' : 'red-crackle', rand(0.95, 1.2)));
        return 6.5;
      },
      // залпы с хлопушками
      () => {
        this.cannons(200);
        for (let i = 0; i < 3; i++) this.at(i * 2.3, () => this.salvo());
        return 8.5;
      },
      // передышка: крупные одиночные
      () => {
        for (let i = 0; i < 4; i++) this.at(i * 1.6, () => this.rocket(i % 2 ? 'chrysanthemum' : 'blue-copper', 1.4));
        return 8;
      },
    ];
    let k = (Math.random() * acts.length) | 0;
    if (k === this.lastAct) k = (k + 1) % acts.length;
    this.lastAct = k;
    return acts[k]();
  }

  /** Финальный букет во весь экран. */
  private bouquet(): void {
    for (let i = 0; i < 12; i++) {
      this.at(i * 0.08, () => this.rocket(i % 3 === 0 ? 'strobe' : i % 3 === 1 ? 'gold-willow' : 'red-crackle', 1.25, 0.08 + (0.84 * i) / 11, rand(0.15, 0.3)));
    }
    this.at(2.5, () => this.cannons(300));
  }

  /** Отсчёт from секунд (можно дробное: цифры попадают ровно в секунды часов), потом финал. */
  countdown(from = 10): void {
    this.cues = [];
    this.busyUntil = this.time + from + 50;
    this.c.garland.show(from + 50);
    const digit = (k: number) => () => {
      // цифра должна погаснуть до следующей — живёт меньше секунды
      const shell = textShell(String(k), {
        height: 200, palette: [[1.0, 0.86, 0.6], [1.0, 0.95, 0.9]],
        life: [0.8, 0.95], drag: 7, gdelay: 0.55, bright: 6, trail: false,
      });
      this.c.engine.burst(shell, this.W / 2, this.H * 0.36);
      this.c.sound.tick(k <= 3);
    };
    for (let k = Math.floor(from); k >= 1; k--) this.at(from - k, digit(k));
    this.at(from, () => this.finale());
  }

  /** Новогодний финал: год, поздравление, конфетти и густой салют. */
  finale(): void {
    this.busyUntil = this.time + 48;
    this.merryUntil = this.time + 170; // песня доигрывает и после канонады
    this.c.garland.show(48);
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
    this.at(41, () => this.bouquet());
  }

  clear(): void {
    this.cues = [];
    this.busyUntil = 0;
    this.showUntil = 0;
    this.merryUntil = 0;
  }

  /** Настоящая полночь: в 23:59:50 31 декабря — отсчёт, в 00:00 — финал. */
  private checkClock(): void {
    const now = new Date();
    const key = String(now.getFullYear());
    if (now.getMonth() === 11 && now.getDate() === 31 && now.getHours() === 23 && now.getMinutes() === 59) {
      const s = now.getSeconds();
      if (s >= 50 && this.countdownDone !== key) {
        this.countdownDone = key;
        // с миллисекундами — тогда на всех мониторах цифры меняются одновременно
        this.countdown(60 - s - now.getMilliseconds() / 1000);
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
    if (this.time < this.showUntil) {
      const left = this.showUntil - this.time;
      if (this.time >= this.nextAct && left > 12) {
        this.nextAct = this.time + this.act() + rand(0.3, 1.5);
      } else if (left <= 12 && this.nextAct < Infinity) {
        this.nextAct = Infinity;
        for (let t = 0; t < 6; t += rand(0.15, 0.35)) this.at(t, () => this.rocket());
        this.at(6.5, () => this.bouquet());
      }
      return;
    }
    if (this.intensity === 'crazy' && this.time >= this.nextShot) {
      this.rocket();
      if (Math.random() < 0.35) this.at(rand(0.1, 0.5), () => this.rocket());
      this.nextShot = this.time + rand(CRAZY_GAP[0], CRAZY_GAP[1]);
    }
  }
}
