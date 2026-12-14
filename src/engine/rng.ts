// Детерминируемый генератор случайных чисел (mulberry32).
// Один общий поток на весь движок: можно зафиксировать seed и получить
// повторяемую картинку (нужно для снимков в лаборатории).

let state = 0x9e3779b9;

export function seed(value: number): void {
  state = value >>> 0 || 1;
}

export function rnd(): number {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function range(a: number, b: number): number {
  return a + (b - a) * rnd();
}

export function pick<T>(items: readonly T[]): T {
  return items[(rnd() * items.length) | 0];
}

/** Случайное направление на плоскости, умноженное на длину. */
export function randDir2(len: number): [number, number] {
  const a = rnd() * Math.PI * 2;
  return [Math.cos(a) * len, Math.sin(a) * len];
}
