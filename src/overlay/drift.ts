import type { DriftSource } from './matte';

/**
 * Сугроб на верхнем краю панели задач: снежинки, долетевшие до «земли»,
 * понемногу наметают неровный холмик. Высота — по столбцам.
 */
export class Drift implements DriftSource {
  readonly cols = 384;
  readonly heights = new Float32Array(this.cols);
  /** Уровень земли в единицах мира (1000 = низ экрана). */
  groundY = 1000;
  worldW = 1777;
  alpha = 1;
  /** Тает ли сугроб (когда снег выключен). */
  melting = false;

  private readonly cap = new Float32Array(this.cols);

  constructor(maxHeight = 15) {
    // у каждого места свой предел — получается волнистый край, а не ровная полоса
    const s1 = Math.random() * 10;
    const s2 = Math.random() * 10;
    for (let i = 0; i < this.cols; i++) {
      const t = i / this.cols;
      const wave = 0.5 + 0.25 * Math.sin(t * 17 + s1) + 0.25 * Math.sin(t * 41 + s2);
      this.cap[i] = maxHeight * (0.45 + 0.55 * wave);
    }
  }

  private col(x: number): number {
    return Math.min(this.cols - 1, Math.max(0, Math.floor((x / this.worldW) * this.cols)));
  }

  height(x: number): number {
    return this.heights[this.col(x)];
  }

  /** Где поверхность снега над точкой x. */
  surface(x: number): number {
    return this.groundY - this.heights[this.col(x)];
  }

  /** Снежинка размера r легла в точке x. */
  add(x: number, r: number): void {
    const c = this.col(x);
    const amount = r * 0.55;
    for (let k = -2; k <= 2; k++) {
      const i = c + k;
      if (i < 0 || i >= this.cols) continue;
      const w = Math.exp(-k * k * 0.5);
      this.heights[i] = Math.min(this.cap[i], this.heights[i] + amount * w);
    }
  }

  update(dt: number): void {
    const h = this.heights;
    // осыпание: слишком крутые ступеньки сглаживаются
    for (let i = 0; i < this.cols - 1; i++) {
      const d = h[i] - h[i + 1];
      if (Math.abs(d) > 1.2) {
        const flow = d * Math.min(1, dt * 4) * 0.25;
        h[i] -= flow;
        h[i + 1] += flow;
      }
    }
    if (this.melting) {
      const k = Math.exp(-dt / 6);
      for (let i = 0; i < this.cols; i++) h[i] *= k;
    }
  }
}
