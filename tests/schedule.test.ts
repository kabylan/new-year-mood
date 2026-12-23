import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GARLAND_LEAD, PLANS, type Plan, Scheduler } from '../electron/schedule.ts';

function run(plan: Plan, seconds: number, dt = 0.25, s = new Scheduler()) {
  const log: { at: number; e: string }[] = [];
  for (let i = 1; i <= Math.round(seconds / dt); i++) {
    const e = s.tick(dt, plan);
    if (e) log.push({ at: i * dt, e });
  }
  return log;
}
const only = (log: { at: number; e: string }[], e: string) => log.filter((x) => x.e === e).map((x) => x.at);

test('первый час: салют раз в минуту, залп раз в 10 минут', () => {
  const log = run(PLANS.festive, 3599);
  assert.deepEqual(only(log, 'volley'), [600, 1200, 1800, 2400, 3000]);
  // 59 минутных отметок минус 5 залпов и 2 пролёта Деда Мороза
  assert.equal(only(log, 'shot').length, 52);
  assert.equal(only(log, 'shot')[0], 60);
  assert.equal(only(log, 'show').length, 0);
});

test('раз в час — шоу ровно на 20 минут, в это время других событий нет', () => {
  const log = run(PLANS.festive, 3 * 3600);
  assert.deepEqual(only(log, 'show'), [3600, 7200, 10800]);
  assert.deepEqual(only(log, 'show-end'), [4800, 8400]);
  assert.equal(log.filter((x) => x.at > 3600 && x.at < 4800).length, 0);
  // сразу после шоу залпа нет, следующий — через 10 минут
  assert.equal(only(log, 'volley').find((at) => at >= 4800), 5400);
});

test('гирлянда загорается перед каждым залпом и перед шоу', () => {
  const log = run(PLANS.festive, 3601);
  assert.deepEqual(only(log, 'garland'), [600, 1200, 1800, 2400, 3000, 3600].map((t) => t - GARLAND_LEAD));
});

test('Дед Мороз пролетает раз в 30 минут и не попадает на шоу', () => {
  const log = run(PLANS.festive, 3 * 3600);
  assert.deepEqual(only(log, 'santa'), [25, 55, 85, 115, 145, 175].map((m) => m * 60));
});

test('шоу вручную можно начать и остановить', () => {
  const s = new Scheduler();
  s.startShow(PLANS.calm);
  assert.equal(s.showLeft, 1200);
  s.tick(10, PLANS.calm);
  assert.equal(s.showLeft, 1190);
  s.stopShow();
  assert.equal(s.showLeft, 0);
  assert.equal(s.tick(0.25, PLANS.calm), null);
});

test('в спокойном режиме большого шоу нет', () => {
  assert.equal(only(run(PLANS.calm, 2 * 3600), 'show').length, 0);
});
