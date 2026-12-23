import { DEFAULT_SETTINGS, type MoodBridge, type MoodCommand, type MoodEnv, type MoodSettings } from '../../electron/shared';
import { PLANS, Scheduler } from '../../electron/schedule';
import { Engine } from '../engine/engine';
import { Confetti } from './confetti';
import { Director } from './director';
import { Drift } from './drift';
import { Garland } from './garland';
import { FLOATS_PER_SHAPE, MatteRenderer } from './matte';
import { Music } from './music';
import { Santa } from './santa';
import { Snow } from './snow';
import { Sound } from './sound';

declare global {
  interface Window {
    mood?: MoodBridge;
    overlay?: unknown;
  }
}

const canvas = document.getElementById('fx') as HTMLCanvasElement;
const engine = new Engine(canvas, { maxDpr: 2 });
engine.settings = { exposure: 1, bloom: 0.9, haze: 0.3, dim: 0, persistence: 0.03 };

const matte = new MatteRenderer(engine.renderer.gl);
const drift = new Drift();
const snow = new Snow();
const confetti = new Confetti();
const garland = new Garland();
const sound = new Sound();
const music = new Music();
const santa = new Santa(engine);
const director = new Director({ engine, confetti, garland, santa, drift, sound });
const shapes = new Float32Array(6000 * FLOATS_PER_SHAPE);

let env: MoodEnv = { groundY: window.innerHeight, height: window.innerHeight, lead: true };

function layout(): void {
  engine.resize();
  drift.worldW = engine.worldW;
  drift.groundY = (env.groundY / Math.max(1, env.height || window.innerHeight)) * engine.worldH;
  garland.layout(engine.worldW);
  sound.lead = env.lead;
  music.lead = env.lead;
}

engine.onFrame = (dt) => {
  director.update(dt);
  music.merry = director.merry;
  snow.update(dt, engine.worldW, engine.worldH, drift);
  drift.melting = !snow.enabled;
  drift.update(dt);
  confetti.update(dt, engine.worldW, drift);
  garland.update(dt);
  santa.update(dt);
  sound.update(dt, snow.gust);
};
engine.inject = (out, n) => garland.writeGlow(out, n);
engine.keepAwake = () => snow.active || confetti.count > 0 || garland.level > 0.01 || drift.heights.some((h) => h > 0.05);
engine.isCalm = () => confetti.count === 0;
engine.afterComposite = (dt) => {
  let n = 0;
  n = garland.writeMatte(shapes, n);
  n = confetti.write(shapes, n);
  n = snow.write(shapes, n);
  matte.draw(drift, shapes, n, engine.renderer.width, engine.renderer.height, engine.unit, dt);
};
engine.hooks = {
  launch: (x, flight) => sound.launch(x, flight),
  burst: (x, scale) => sound.boom(x, scale),
  crackle: (x) => sound.crackle(x),
};

function apply(s: MoodSettings): void {
  director.intensity = s.intensity;
  snow.enabled = s.snow;
  garland.enabled = s.garland;
  sound.setVolume(s.volume);
  sound.configure({ enabled: s.sound && !s.paused, ambient: s.ambient && !s.paused });
  music.enabled = s.music;
  music.paused = s.paused;
  music.volume = s.volume;
  music.setSongs(s.songs);
  engine.settings.haze = s.haze ? 0.3 : 0;
  if (s.paused) engine.stop();
  else engine.start();
}

function run(c: MoodCommand, arg = 0): void {
  if (c === 'intro') director.intro();
  else if (c === 'salvo') director.salvo();
  else if (c === 'countdown') director.countdown(10);
  else if (c === 'garland') director.garlandSoon();
  else if (c === 'shot') director.shot();
  else if (c === 'volley') director.volley();
  else if (c === 'show') director.show(arg);
  else if (c === 'show-end') director.endShow();
  else if (c === 'santa') director.santa(arg);
  else if (c === 'clear') {
    director.clear();
    santa.stop();
    engine.clear();
  }
}

window.addEventListener('resize', layout);
layout();

if (window.mood) {
  // внутри приложения: настройки и команды приходят из главного процесса
  window.mood.onSettings(apply);
  window.mood.onEnv((e) => {
    env = e;
    layout();
  });
  window.mood.onCommand(run);
  engine.start();
  window.mood.ready();
} else {
  // в обычном браузере (для разработки): ночное небо вместо рабочего стола,
  // настройки по умолчанию, клавиши для проверки
  document.body.style.background = 'radial-gradient(120% 90% at 50% 100%, #0b1430 0%, #04060f 55%, #000 100%)';
  apply(DEFAULT_SETTINGS);
  run('intro');
  const schedule = new Scheduler();
  setInterval(() => {
    const e = schedule.tick(0.25, PLANS[director.intensity]);
    if (e) run(e, schedule.showLeft);
  }, 250);
  window.addEventListener('pointerdown', () => sound.unlock());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'i') run('intro');
    else if (e.key === 's') run('salvo');
    else if (e.key === 't') run('countdown');
    else if (e.key === 'v') run('volley');
    else if (e.key === 'b') run('show', 60);
    else if (e.key === 'd') run('santa');
    else if (e.key === 'c') run('clear');
  });
}

// для отладки и снимков
window.overlay = { engine, director, santa, snow, drift, confetti, garland, sound, music, run, apply };
