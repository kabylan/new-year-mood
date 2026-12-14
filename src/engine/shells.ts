import { End, type Particles, type RGB, Spark } from './particles';
import { pick, range, rnd } from './rng';

/** Цвета звёзд: линейные, с примесью соседних каналов — на пике ядро белеет. */
export const COLORS = {
  red: [1.0, 0.055, 0.03],
  orange: [1.0, 0.35, 0.05],
  gold: [1.0, 0.62, 0.22],
  yellow: [1.0, 0.85, 0.25],
  green: [0.15, 1.0, 0.25],
  cyan: [0.1, 0.8, 1.0],
  blue: [0.1, 0.22, 1.0],
  purple: [0.6, 0.15, 1.0],
  pink: [1.0, 0.15, 0.55],
  silver: [0.9, 0.93, 1.0],
  white: [1.0, 0.9, 0.75],
} as const satisfies Record<string, RGB>;

export interface BurstContext {
  ps: Particles;
  x: number;
  y: number;
  /** Скорость, унаследованная от ракеты. */
  vx: number;
  vy: number;
  /** Множитель размера заряда. */
  scale: number;
  haze(x: number, y: number, radius: number, amount: number, life: number): void;
  /** Точки надписи (пары x, y относительно центра), высота в единицах мира. */
  textPoints(text: string, height: number): Float32Array;
}

export type ShellFn = (c: BurstContext) => void;

// ---------- направления разлёта ----------

/** Случайный поворот (кватернион Шумейка), чтобы «полюса» сферы не смотрели в одну сторону. */
function randomQuat(): [number, number, number, number] {
  const u1 = rnd();
  const u2 = rnd() * Math.PI * 2;
  const u3 = rnd() * Math.PI * 2;
  const a = Math.sqrt(1 - u1);
  const b = Math.sqrt(u1);
  return [a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3)];
}

function rotate(q: [number, number, number, number], x: number, y: number, z: number): [number, number, number] {
  const [qx, qy, qz, qw] = q;
  // t = 2 * cross(q.xyz, v)
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [
    x + qw * tx + (qy * tz - qz * ty),
    y + qw * ty + (qz * tx - qx * tz),
    z + qw * tz + (qx * ty - qy * tx),
  ];
}

/** Равномерная сфера (спираль Фибоначчи) с небольшим дрожанием, xyz подряд. */
function sphere(n: number): Float32Array {
  const out = new Float32Array(n * 3);
  const q = randomQuat();
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n + range(-0.5, 0.5) / n;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * golden + range(-0.15, 0.15);
    const v = rotate(q, Math.cos(phi) * r, y, Math.sin(phi) * r);
    out[i * 3] = v[0];
    out[i * 3 + 1] = v[1];
    out[i * 3 + 2] = v[2];
  }
  return out;
}

/** Наклонённое кольцо. */
function ring(n: number): Float32Array {
  const out = new Float32Array(n * 3);
  const tilt = range(0.85, 1.25);
  const spin = rnd() * Math.PI * 2;
  const ct = Math.cos(tilt), st = Math.sin(tilt), cs = Math.cos(spin), ss = Math.sin(spin);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.cos(a);
    const y1 = Math.sin(a) * ct;
    const z1 = Math.sin(a) * st;
    out[i * 3] = x * cs - y1 * ss;
    out[i * 3 + 1] = x * ss + y1 * cs;
    out[i * 3 + 2] = z1;
  }
  return out;
}

// ---------- общий разлёт звёзд ----------

interface BurstOpts {
  speed: number;
  jitter?: number;
  life: [number, number];
  size: number;
  bright: number;
  drag: number;
  grav: number;
  color: RGB | (() => RGB);
  color2?: RGB;
  chg?: number;
  glow?: number;
  trail?: number;
  rate?: number;
  end?: number;
  endChance?: number;
  strobe?: [number, number];
}

function burst(c: BurstContext, dirs: Float32Array, o: BurstOpts): void {
  const n = dirs.length / 3;
  const jitter = o.jitter ?? 0.1;
  for (let i = 0; i < n; i++) {
    const dx = dirs[i * 3];
    const dy = dirs[i * 3 + 1];
    const dz = dirs[i * 3 + 2];
    const s = o.speed * c.scale * (1 + range(-jitter, jitter));
    const depth = 1 + 0.2 * dz; // ближние звёзды чуть ярче
    c.ps.star({
      x: c.x,
      y: c.y,
      vx: dx * s + c.vx,
      vy: dy * s + c.vy,
      life: range(o.life[0], o.life[1]),
      size: o.size,
      bright: o.bright * depth,
      drag: o.drag,
      grav: o.grav,
      color: typeof o.color === 'function' ? o.color() : o.color,
      color2: o.color2,
      chg: o.chg,
      glow: o.glow,
      trail: o.trail,
      rate: o.rate,
      end: o.end && rnd() < (o.endChance ?? 1) ? o.end : End.None,
      strobe: o.strobe ? range(o.strobe[0], o.strobe[1]) : 0,
    });
  }
}

/** Вспышка в момент разрыва и «ночная дымка» на время жизни заряда. */
function boom(c: BurstContext, speed: number, drag: number, life: number, flash = 1): void {
  const radius = (speed * c.scale) / drag;
  c.ps.flash(c.x, c.y, 6 * c.scale * flash, 9 * flash, 0.09, [1.0, 0.88, 0.7]);
  c.haze(c.x, c.y, radius * 1.7, 0.6, life + 0.8);
}

// ---------- заряды ----------

/** Синий пион с медными хвостами и белой парчой (как на первом фото). */
const blueCopper: ShellFn = (c) => {
  burst(c, sphere(120), {
    speed: 390, life: [1.6, 2.1], size: 1.25, bright: 12, drag: 1.5, grav: 85,
    color: COLORS.blue, glow: 1, trail: Spark.Copper, rate: 38,
  });
  burst(c, sphere(26), {
    speed: 360, life: [1.1, 1.5], size: 0.85, bright: 6, drag: 1.55, grav: 85,
    color: COLORS.white, glow: 0.4, trail: Spark.White, rate: 130,
  });
  boom(c, 390, 1.5, 2.1);
};

/** Красный пион с золотой парчой и треском «драконьих яиц» (как на втором фото). */
const redCrackle: ShellFn = (c) => {
  burst(c, sphere(125), {
    speed: 400, life: [1.6, 2.1], size: 1.3, bright: 13, drag: 1.5, grav: 85,
    color: COLORS.red, glow: 1.2, trail: Spark.Gold, rate: 26,
    end: End.Crackle, endChance: 0.25,
  });
  // «драконьи яйца»: золотые кометы, которые лопаются с треском ещё в полёте
  burst(c, sphere(34), {
    speed: 360, jitter: 0.25, life: [0.75, 1.35], size: 0.75, bright: 6, drag: 1.5, grav: 85,
    color: [1.0, 0.8, 0.5], glow: 0.4, trail: Spark.Gold, rate: 30, end: End.Crackle,
  });
  burst(c, sphere(38), {
    speed: 300, life: [1.0, 1.4], size: 0.8, bright: 5, drag: 1.55, grav: 85,
    color: COLORS.white, glow: 0.3, trail: Spark.White, rate: 80,
  });
  boom(c, 400, 1.5, 2.1);
};

/** Золотая ива: долгие свисающие нити. */
const goldWillow: ShellFn = (c) => {
  burst(c, sphere(80), {
    speed: 360, life: [3.0, 3.8], size: 0.9, bright: 4, drag: 1.7, grav: 80,
    color: [1.0, 0.6, 0.25], glow: 0.4, trail: Spark.Willow, rate: 70,
  });
  boom(c, 360, 1.7, 3.8, 0.8);
};

/** Хризантема со сменой цвета и пестиком другого цвета в центре. */
const chrysanthemum: ShellFn = (c) => {
  const [a, b] = pick<readonly [RGB, RGB]>([
    [COLORS.green, COLORS.red],
    [COLORS.purple, COLORS.gold],
    [COLORS.cyan, COLORS.pink],
    [COLORS.gold, COLORS.blue],
  ]);
  burst(c, sphere(150), {
    speed: 385, life: [1.8, 2.3], size: 1.15, bright: 10, drag: 1.55, grav: 95,
    color: a, color2: b, chg: range(0.45, 0.55), glow: 0.9, trail: Spark.White, rate: 20,
  });
  burst(c, sphere(50), {
    speed: 170, life: [1.1, 1.4], size: 1.0, bright: 8, drag: 1.6, grav: 90,
    color: COLORS.gold, glow: 0.8,
  });
  boom(c, 385, 1.55, 2.3);
};

/** Наклонённое кольцо с золотым пестиком. */
const ringShell: ShellFn = (c) => {
  const color = pick<RGB>([COLORS.cyan, COLORS.pink, COLORS.green, COLORS.purple]);
  burst(c, ring(64), {
    speed: 350, jitter: 0.02, life: [1.5, 1.8], size: 1.3, bright: 12, drag: 1.5, grav: 85,
    color, glow: 1, trail: Spark.Copper, rate: 10,
  });
  burst(c, sphere(40), {
    speed: 130, life: [1.0, 1.3], size: 1.0, bright: 8, drag: 1.6, grav: 80,
    color: COLORS.gold, glow: 0.8,
  });
  boom(c, 350, 1.5, 1.8);
};

/** Пальма: несколько тяжёлых золотых комет. */
const palm: ShellFn = (c) => {
  const n = 7 + ((rnd() * 3) | 0);
  const dirs = new Float32Array(n * 3);
  const a0 = rnd() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * Math.PI * 2 + range(-0.15, 0.15);
    const z = range(-0.4, 0.4);
    const r = Math.sqrt(1 - z * z);
    dirs[i * 3] = Math.cos(a) * r;
    dirs[i * 3 + 1] = Math.sin(a) * r;
    dirs[i * 3 + 2] = z;
  }
  burst(c, dirs, {
    speed: 440, jitter: 0.08, life: [1.6, 2.1], size: 1.5, bright: 7, drag: 1.1, grav: 85,
    color: COLORS.gold, glow: 0.8, trail: Spark.Gold, rate: 280,
  });
  burst(c, sphere(30), {
    speed: 130, life: [0.8, 1.1], size: 0.8, bright: 6, drag: 1.8, grav: 70,
    color: COLORS.white, glow: 0.5, trail: Spark.White, rate: 30,
  });
  boom(c, 440, 1.1, 2.1);
};

/** Стробы: облако мигающих серебряных звёзд. */
const strobe: ShellFn = (c) => {
  burst(c, sphere(40), {
    speed: 360, life: [0.8, 1.0], size: 1.0, bright: 8, drag: 1.6, grav: 90,
    color: COLORS.gold, glow: 0.6, trail: Spark.Gold, rate: 18,
  });
  burst(c, sphere(100), {
    speed: 300, life: [2.4, 3.3], size: 1.05, bright: 13, drag: 1.7, grav: 50,
    color: COLORS.silver, glow: 0.7, strobe: [10, 15],
  });
  boom(c, 300, 1.7, 3.3);
};

/** Кроссетт: кометы, которые делятся крестом. */
const crossette: ShellFn = (c) => {
  const color = pick<RGB>([COLORS.gold, COLORS.red, COLORS.green, COLORS.purple]);
  burst(c, sphere(22), {
    speed: 420, life: [0.55, 0.75], size: 1.2, bright: 10, drag: 1.5, grav: 80,
    color, glow: 0.8, trail: Spark.Gold, rate: 70, end: End.Crossette,
  });
  boom(c, 420, 1.5, 1.6);
};

/** Год, который вот-вот наступит (в ноябре–декабре — следующий). */
export function comingYear(now = new Date()): string {
  return String(now.getMonth() >= 10 ? now.getFullYear() + 1 : now.getFullYear());
}

export interface TextOptions {
  /** Высота букв в единицах мира. */
  height?: number;
  /** Не шире этого (надпись ужмётся). */
  maxWidth?: number;
  palette?: readonly RGB[];
  /** Сколько живут звёзды надписи. */
  life?: [number, number];
  /** Чем больше, тем быстрее звёзды встают на место. */
  drag?: number;
  /** Через сколько секунд надпись начинает осыпаться. */
  gdelay?: number;
  bright?: number;
  /** Хвосты у звёзд надписи. */
  trail?: boolean;
}

/** Звёзды собираются в надпись, висят и осыпаются. */
export function textShell(text: string, o: TextOptions = {}): ShellFn {
  const palette = o.palette ?? [COLORS.gold, COLORS.white];
  const drag = o.drag ?? 2.4;
  const life = o.life ?? [2.9, 3.5];
  return (c) => {
    const pts = c.textPoints(text, (o.height ?? 190) * c.scale);
    const n = pts.length / 2;
    let half = 0;
    for (let i = 0; i < n; i++) half = Math.max(half, Math.abs(pts[i * 2]));
    const fit = o.maxWidth && half * 2 > o.maxWidth ? o.maxWidth / (half * 2) : 1;
    for (let i = 0; i < n; i++) {
      const ox = pts[i * 2] * fit;
      const oy = pts[i * 2 + 1] * fit;
      const k = drag * (1 + range(-0.02, 0.02));
      c.ps.star({
        x: c.x,
        y: c.y,
        vx: ox * k,
        vy: oy * k,
        life: range(life[0], life[1]),
        size: 0.95 * Math.max(0.7, fit),
        bright: o.bright ?? 5,
        drag,
        grav: 45,
        gdelay: o.gdelay ?? 1.9,
        color: rnd() < 0.75 ? palette[0] : palette[palette.length - 1],
        glow: 0.8,
        trail: o.trail === false ? Spark.None : Spark.Gold,
        rate: 5,
      });
    }
    boom(c, 280, 1.4, life[1]);
  };
}

const text2027: ShellFn = (c) => textShell(comingYear())(c);

export const SHELLS = {
  'blue-copper': { title: 'Синий пион с медными хвостами', fn: blueCopper },
  'red-crackle': { title: 'Красный пион с треском', fn: redCrackle },
  'gold-willow': { title: 'Золотая ива', fn: goldWillow },
  chrysanthemum: { title: 'Хризантема со сменой цвета', fn: chrysanthemum },
  ring: { title: 'Кольцо', fn: ringShell },
  palm: { title: 'Пальма', fn: palm },
  strobe: { title: 'Стробы', fn: strobe },
  crossette: { title: 'Кроссетт', fn: crossette },
  'text-2027': { title: `«${comingYear()}»`, fn: text2027 },
} as const satisfies Record<string, { title: string; fn: ShellFn }>;

export type ShellId = keyof typeof SHELLS;
export const SHELL_IDS = Object.keys(SHELLS) as ShellId[];
