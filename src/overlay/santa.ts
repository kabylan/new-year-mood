import type { Engine } from '../engine/engine';

// Дед Мороз на санях с тремя оленями. Рисуется кодом на отдельном холсте,
// который существует только во время полёта; искры за санями — из движка салюта.

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

/** Размер упряжки в единицах мира (экран — 1000 по высоте). */
const TRAIN_W = 640;
const TRAIN_H = 270;
/** Где в упряжке что стоит (x по центру, нос смотрит вправо). */
const SLEIGH_X = 112;
const DEER_X = [300, 425, 550];
const BASE_Y = 178;
const SPEED = 215;

function limb(c: Ctx, x: number, y: number, a1: number, a2: number, l1: number, l2: number, w: number, color: string): void {
  const kx = x + Math.sin(a1) * l1;
  const ky = y + Math.cos(a1) * l1;
  const fx = kx + Math.sin(a2) * l2;
  const fy = ky + Math.cos(a2) * l2;
  // сужающаяся нога: бедро, голень, копыто
  const seg = (x1: number, y1: number, r1: number, x2: number, y2: number, r2: number) => {
    const a = Math.atan2(y2 - y1, x2 - x1);
    c.beginPath();
    c.arc(x1, y1, r1, a + Math.PI / 2, a - Math.PI / 2);
    c.arc(x2, y2, r2, a - Math.PI / 2, a + Math.PI / 2);
    c.closePath();
    c.fill();
  };
  c.fillStyle = color;
  seg(x, y, w, kx, ky, w * 0.52);
  seg(kx, ky, w * 0.5, fx, fy, w * 0.34);
  c.fillStyle = '#2b1a12';
  c.save();
  c.translate(fx, fy);
  c.rotate(-a2 * 0.8);
  c.beginPath();
  c.moveTo(-2.6, -2);
  c.lineTo(2.6, -2);
  c.lineTo(4.6, 4);
  c.lineTo(-3, 4);
  c.closePath();
  c.fill();
  c.restore();
}

/** Олень на скаку; phase — фаза галопа, nose — светящийся красный нос. */
function deer(c: Ctx, phase: number, nose: boolean): void {
  const s = Math.sin(phase);
  c.save();
  c.rotate(-0.05 + 0.07 * Math.sin(phase + 0.9)); // корпус качается в такт скачку
  const front = (p: number): [number, number] => {
    const a = 0.15 + 0.85 * Math.sin(p);
    return [a, a - 0.25 - 1.0 * Math.max(0, Math.cos(p))];
  };
  const hind = (p: number): [number, number] => {
    const a = -0.1 + 0.75 * Math.sin(p);
    return [a + 0.25, a - 0.45 - 0.7 * Math.max(0, Math.cos(p))];
  };
  const dark = '#5a3620';
  const fur = '#8c5a36';
  // дальние ноги темнее
  limb(c, 24, 4, ...front(phase + 0.55), 21, 24, 6.4, dark);
  limb(c, -27, 1, ...hind(phase + Math.PI + 0.5), 21, 25, 8, dark);

  // хвост
  c.fillStyle = '#f3e6d6';
  c.beginPath();
  c.ellipse(-41, -11 - s * 2, 8, 4.2, -0.9 - s * 0.2, 0, TAU);
  c.fill();

  // корпус с шеей
  const body = c.createLinearGradient(0, -30, 0, 16);
  body.addColorStop(0, '#a06a40');
  body.addColorStop(0.6, fur);
  body.addColorStop(1, '#d9b48c');
  c.fillStyle = body;
  c.beginPath();
  c.moveTo(-39, -8);
  c.bezierCurveTo(-38, -21, -22, -21, -8, -17);
  c.bezierCurveTo(6, -14, 16, -17, 24, -27);
  c.bezierCurveTo(29, -34, 34, -43, 40, -50);
  c.lineTo(54, -41);
  c.bezierCurveTo(48, -30, 44, -18, 41, -6);
  c.bezierCurveTo(38, 6, 28, 12, 14, 9);
  c.bezierCurveTo(0, 6, -12, 5, -22, 8);
  c.bezierCurveTo(-34, 11, -41, 2, -39, -8);
  c.closePath();
  c.fill();
  // светлая грудка
  c.fillStyle = 'rgba(247,232,212,0.75)';
  c.beginPath();
  c.moveTo(52, -40);
  c.bezierCurveTo(47, -28, 45, -16, 41, -5);
  c.bezierCurveTo(37, -10, 38, -28, 47, -42);
  c.closePath();
  c.fill();

  // рога
  c.strokeStyle = '#e7cda3';
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const [dx, w, a] of [[-3, 2.4, 0.75], [1, 3, 1]] as const) {
    c.globalAlpha = a;
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(44 + dx, -58);
    c.bezierCurveTo(36 + dx, -70, 26 + dx, -76, 22 + dx, -92);
    c.moveTo(38.5 + dx, -67);
    c.quadraticCurveTo(44 + dx, -75, 43 + dx, -84);
    c.moveTo(29.5 + dx, -76);
    c.quadraticCurveTo(36 + dx, -84, 34 + dx, -94);
    c.moveTo(26 + dx, -81);
    c.quadraticCurveTo(18 + dx, -83, 13 + dx, -90);
    c.stroke();
  }
  c.globalAlpha = 1;

  // голова
  c.save();
  c.translate(50, -51);
  c.rotate(0.42 + 0.06 * s);
  c.fillStyle = '#7a4c2d';
  c.beginPath();
  c.ellipse(-8, -6, 8, 3.6, -2.5, 0, TAU); // ухо
  c.fill();
  c.fillStyle = '#9a653d';
  c.beginPath();
  c.moveTo(-10, -4);
  c.bezierCurveTo(-7, -12, 5, -11, 12, -6);
  c.bezierCurveTo(18, -3, 25, -2, 26, 2);
  c.bezierCurveTo(26, 7, 17, 7, 10, 7);
  c.bezierCurveTo(1, 9, -10, 8, -10, -4);
  c.closePath();
  c.fill();
  c.fillStyle = '#e9d2b4';
  c.beginPath();
  c.ellipse(20, 3.6, 6.2, 3, 0.1, 0, TAU);
  c.fill();
  c.fillStyle = '#1b100a';
  c.beginPath();
  c.arc(5, -3.4, 1.9, 0, TAU);
  c.fill();
  c.fillStyle = '#fff';
  c.beginPath();
  c.arc(5.6, -4, 0.7, 0, TAU);
  c.fill();
  if (nose) {
    const g = c.createRadialGradient(26, 1, 0, 26, 1, 17);
    g.addColorStop(0, 'rgba(255,70,50,0.85)');
    g.addColorStop(1, 'rgba(255,40,30,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(26, 1, 17, 0, TAU);
    c.fill();
  }
  c.fillStyle = nose ? '#ff3b2f' : '#24140d';
  c.beginPath();
  c.arc(25.6, 1, nose ? 4 : 2.8, 0, TAU);
  c.fill();
  // уздечка
  c.strokeStyle = '#d3222f';
  c.lineWidth = 1.8;
  c.beginPath();
  c.moveTo(14, -5);
  c.lineTo(13, 7);
  c.moveTo(13.6, 1);
  c.lineTo(-7, -4);
  c.stroke();
  c.restore();

  // ближние ноги
  limb(c, 27, 4, ...front(phase), 21, 24, 7, fur);
  limb(c, -26, 0, ...hind(phase + Math.PI), 21, 25, 9, fur);

  // попона и сбруя с бубенцами
  c.fillStyle = '#c81d2b';
  c.beginPath();
  c.moveTo(-15, -19);
  c.quadraticCurveTo(0, -15, 12, -18);
  c.lineTo(10, -2);
  c.quadraticCurveTo(-2, 1, -14, -1);
  c.closePath();
  c.fill();
  c.strokeStyle = '#ffcf57';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(10, -2.5);
  c.quadraticCurveTo(-2, 0.5, -14, -1.5);
  c.stroke();
  c.strokeStyle = '#d3222f';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(30, -33);
  c.quadraticCurveTo(37, -17, 44, -20);
  c.stroke();
  c.fillStyle = '#ffd76a';
  for (const [x, y] of [[31, -28], [34.5, -22.5], [39.5, -19.5]]) {
    c.beginPath();
    c.arc(x, y, 2.3, 0, TAU);
    c.fill();
  }
  c.restore();
}

function sleigh(c: Ctx, t: number): void {
  // мешок с подарками
  c.fillStyle = '#8e2433';
  c.beginPath();
  c.moveTo(-62, -14);
  c.bezierCurveTo(-82, -52, -58, -78, -40, -70);
  c.bezierCurveTo(-16, -74, -8, -40, -18, -12);
  c.closePath();
  c.fill();
  c.fillStyle = 'rgba(255,255,255,0.12)';
  c.beginPath();
  c.ellipse(-52, -44, 7, 18, 0.35, 0, TAU);
  c.fill();
  const gift = (x: number, y: number, w: number, h: number, a: number, box: string, tape: string) => {
    c.save();
    c.translate(x, y);
    c.rotate(a);
    c.fillStyle = box;
    c.fillRect(-w / 2, -h / 2, w, h);
    c.fillStyle = tape;
    c.fillRect(-w * 0.1, -h / 2, w * 0.2, h);
    c.fillRect(-w / 2, -h * 0.1, w, h * 0.2);
    c.beginPath();
    c.ellipse(-4, -h / 2 - 3, 5, 2.8, 0.5, 0, TAU);
    c.ellipse(4, -h / 2 - 3, 5, 2.8, -0.5, 0, TAU);
    c.fill();
    c.restore();
  };
  gift(-58, -72, 20, 18, -0.28, '#2f8f5b', '#ffe08a');
  gift(-37, -80, 18, 20, 0.16, '#2f6fd0', '#ffffff');
  gift(-22, -66, 16, 15, 0.4, '#f0b429', '#c81d2b');

  // Дед Мороз: шуба, воротник, борода, шапка
  c.save();
  c.translate(6, -26);
  c.rotate(0.03 * Math.sin(t * 5));
  const coat = c.createLinearGradient(-20, 0, 22, 0);
  coat.addColorStop(0, '#a3121f');
  coat.addColorStop(1, '#e02b38');
  c.fillStyle = coat;
  c.beginPath();
  c.moveTo(-21, 18);
  c.bezierCurveTo(-27, -12, -17, -33, 0, -34);
  c.bezierCurveTo(18, -33, 27, -10, 23, 18);
  c.closePath();
  c.fill();
  c.fillStyle = '#ffd76a';
  c.fillRect(-23, 1, 46, 5); // пояс
  c.fillStyle = '#f6efe2';
  c.beginPath();
  c.ellipse(2, -32, 17, 6.5, 0.06, 0, TAU); // воротник
  c.fill();
  // лицо
  c.fillStyle = '#f3c19d';
  c.beginPath();
  c.ellipse(4, -46, 12, 12.5, 0, 0, TAU);
  c.fill();
  // борода
  c.fillStyle = '#ffffff';
  c.beginPath();
  c.moveTo(-8, -47);
  c.bezierCurveTo(-11, -30, -4, -15, 9, -10 + Math.sin(t * 6));
  c.bezierCurveTo(19, -18, 20, -32, 16, -44);
  c.bezierCurveTo(12, -39, 4, -38, -1, -42);
  c.closePath();
  c.fill();
  c.beginPath();
  c.ellipse(6, -40.5, 5.4, 2.6, 0.25, 0, TAU);
  c.ellipse(14, -41, 4.6, 2.4, -0.3, 0, TAU);
  c.fill();
  c.fillStyle = '#ea8f78';
  c.beginPath();
  c.arc(12.4, -45.6, 3.1, 0, TAU); // нос
  c.fill();
  c.fillStyle = '#20130d';
  c.beginPath();
  c.arc(7.4, -49.6, 1.5, 0, TAU);
  c.fill();
  c.strokeStyle = '#fff';
  c.lineWidth = 2.4;
  c.beginPath();
  c.moveTo(4, -53.5);
  c.lineTo(10, -54);
  c.stroke();
  // шапка
  c.fillStyle = '#d11f2d';
  c.beginPath();
  c.moveTo(-11, -53);
  c.bezierCurveTo(-12, -74, 6, -80, 15, -54);
  c.closePath();
  c.fill();
  c.fillStyle = '#fff';
  c.beginPath();
  c.roundRect(-13.5, -58, 31, 7.5, 3.7);
  c.fill();
  c.beginPath();
  c.arc(-1, -75, 5, 0, TAU);
  c.fill();
  // рука с вожжами: машет
  const wave = Math.sin(t * 5) * 2.5;
  c.strokeStyle = '#c81d2b';
  c.lineCap = 'round';
  c.lineWidth = 11;
  c.beginPath();
  c.moveTo(8, -22);
  c.quadraticCurveTo(20, -14, 32, -21 + wave);
  c.stroke();
  c.strokeStyle = '#fff';
  c.lineWidth = 11.5;
  c.lineCap = 'butt';
  c.beginPath();
  c.moveTo(29, -20 + wave * 0.9);
  c.lineTo(33.5, -22.2 + wave);
  c.stroke();
  c.fillStyle = '#1f7a4a';
  c.beginPath();
  c.arc(37.5, -23.5 + wave, 5.4, 0, TAU);
  c.fill();
  c.restore();

  // сани
  const wood = c.createLinearGradient(0, -34, 0, 14);
  wood.addColorStop(0, '#2c7be0');
  wood.addColorStop(1, '#123c8c');
  c.fillStyle = wood;
  c.beginPath();
  c.moveTo(-72, -36);
  c.bezierCurveTo(-84, -40, -88, -24, -76, -20);
  c.bezierCurveTo(-74, 2, -62, 12, -42, 12);
  c.lineTo(36, 12);
  c.bezierCurveTo(56, 12, 66, -4, 72, -24);
  c.bezierCurveTo(78, -32, 68, -38, 62, -30);
  c.bezierCurveTo(52, -14, 40, -10, 22, -10);
  c.bezierCurveTo(-14, -8, -44, -12, -60, -34);
  c.bezierCurveTo(-63, -38, -67, -38, -72, -36);
  c.closePath();
  c.fill();
  c.strokeStyle = '#ffd76a';
  c.lineWidth = 2.6;
  c.stroke();
  // золотая снежинка на борту
  c.save();
  c.translate(-8, 1);
  c.lineWidth = 1.7;
  c.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    c.rotate(TAU / 6);
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(0, -8);
    c.moveTo(-2.4, -7);
    c.lineTo(0, -4.6);
    c.lineTo(2.4, -7);
    c.stroke();
  }
  c.restore();
  // полозья
  c.strokeStyle = '#e8b84a';
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(-74, 28);
  c.lineTo(56, 28);
  c.bezierCurveTo(82, 28, 92, 10, 80, 2);
  c.bezierCurveTo(74, -1, 70, 6, 75, 9);
  c.stroke();
  c.lineWidth = 3;
  for (const x of [-44, -4, 34]) {
    c.beginPath();
    c.moveTo(x, 11);
    c.lineTo(x - 3, 28);
    c.stroke();
  }
}

/** Вся упряжка; wave(x) — на сколько поднята точка x (все летят по одной волне). */
export function drawTrain(c: Ctx, t: number, wave: (x: number) => number): void {
  const at = (x: number) => BASE_Y + wave(x);
  // вожжи и упряжь — под фигурами
  c.lineCap = 'round';
  c.strokeStyle = '#b3202c';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(SLEIGH_X + 43, at(SLEIGH_X) - 48);
  for (const x of DEER_X) c.quadraticCurveTo(x - 48, at(x) - 14, x - 6, at(x) - 16);
  c.stroke();
  c.strokeStyle = '#6d4420';
  c.lineWidth = 2.4;
  c.beginPath();
  c.moveTo(SLEIGH_X + 72, at(SLEIGH_X) + 2);
  for (const x of DEER_X) c.lineTo(x + 26, at(x) - 6);
  c.stroke();

  c.save();
  c.translate(SLEIGH_X, at(SLEIGH_X));
  c.rotate((wave(SLEIGH_X + 30) - wave(SLEIGH_X - 30)) / 60);
  sleigh(c, t);
  c.restore();
  DEER_X.forEach((x, i) => {
    c.save();
    c.translate(x, at(x) - Math.abs(Math.sin(t * 5 + i * 0.9)) * 5);
    c.rotate((wave(x + 30) - wave(x - 30)) / 60);
    deer(c, t * 10 + i * 1.8, i === DEER_X.length - 1);
    c.restore();
  });
}

/** Полёт через экран. */
export class Santa {
  /** Самая высокая линия полёта, доля высоты экрана. */
  top = 0.16;
  private canvas: HTMLCanvasElement | null = null;
  private t = 0;
  private dir = 1;
  private y = 0;
  private dust = 0;

  /** host — куда вешать холст с упряжкой: вся страница или её часть. */
  constructor(
    private readonly engine: Engine,
    private readonly host: HTMLElement = document.body,
  ) {}

  get flying(): boolean {
    return this.canvas !== null;
  }

  /** За сколько секунд пролетает экран. */
  get duration(): number {
    return (this.engine.worldW + TRAIN_W) / SPEED;
  }

  fly(dir: 1 | -1 = 1): void {
    this.stop();
    const cv = document.createElement('canvas');
    cv.style.cssText = `position:${this.host === document.body ? 'fixed' : 'absolute'};left:0;top:0;height:auto;z-index:2;pointer-events:none;will-change:transform;filter:drop-shadow(0 0 5px rgba(255,236,190,.55))`;
    this.host.append(cv);
    this.canvas = cv;
    this.t = 0;
    this.dir = dir;
    this.y = (this.top + Math.random() * 0.12) * this.engine.worldH;
  }

  stop(): void {
    this.canvas?.remove();
    this.canvas = null;
  }

  update(dt: number): void {
    const cv = this.canvas;
    if (!cv) return;
    this.t += dt;
    const W = this.engine.worldW;
    const travelled = this.t * SPEED;
    if (travelled > W + TRAIN_W) {
      this.stop();
      return;
    }
    const unit = this.engine.unit; // физических пикселей в единице мира
    const css = this.engine.canvas.clientHeight / this.engine.worldH; // CSS-пикселей
    const w = Math.ceil(TRAIN_W * unit);
    const h = Math.ceil(TRAIN_H * unit);
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
      cv.style.width = `${TRAIN_W * css}px`;
      cv.style.height = `${TRAIN_H * css}px`;
    }
    // левый край упряжки в мире: летим вправо или влево
    const left = this.dir > 0 ? travelled - TRAIN_W : W - travelled;
    cv.style.transform = `translate(${left * css}px, ${this.y * css}px) scaleX(${this.dir})`;

    // волна закреплена в воздухе: сани повторяют путь оленей
    const wave = (x: number) => {
      const s = travelled - TRAIN_W + x;
      return 24 * Math.sin(s / 170) + 9 * Math.sin(s / 71 + 1);
    };
    const c = cv.getContext('2d')!;
    c.setTransform(unit, 0, 0, unit, 0, 0);
    c.clearRect(0, 0, TRAIN_W, TRAIN_H);
    drawTrain(c, this.t, wave);

    // золотая пыль из-под полозьев
    this.dust += dt * 150;
    while (this.dust > 1) {
      this.dust--;
      const lx = SLEIGH_X - 78 + Math.random() * 150;
      const x = left + (this.dir > 0 ? lx : TRAIN_W - lx);
      const gold = Math.random() < 0.7;
      this.engine.ps.star({
        x,
        y: this.y + BASE_Y + wave(lx) + 30 + (Math.random() - 0.5) * 8,
        vx: this.dir * SPEED * 0.25 + (Math.random() - 0.5) * 50,
        vy: (Math.random() - 0.4) * 40,
        life: 0.7 + Math.random() * 1.6,
        size: 0.35 + Math.random() * 0.4,
        bright: 3 + Math.random() * 3,
        drag: 1.4,
        grav: 26,
        color: gold ? [1, 0.66, 0.24] : [0.85, 0.92, 1],
        glow: 0.5,
        strobe: Math.random() < 0.35 ? 9 : 0,
      });
    }
  }
}
