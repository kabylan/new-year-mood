import { Engine } from '../engine/engine';
import type { RenderSettings } from '../engine/renderer';
import { pick, range, seed } from '../engine/rng';
import { SHELLS, SHELL_IDS, type ShellId } from '../engine/shells';

const canvas = document.getElementById('fx') as HTMLCanvasElement;
const engine = new Engine(canvas);
engine.start();

let selected: ShellId = 'blue-copper';
let auto = false;
let autoTimer = 0;

// ---------- автоматическое шоу ----------
const AUTO_SHELLS = SHELL_IDS.filter((id) => id !== 'text-2027');
engine.onFrame = (dt) => {
  if (!auto) return;
  autoTimer -= dt;
  if (autoTimer > 0) return;
  autoTimer = range(0.6, 1.8);
  engine.launch(
    pick(AUTO_SHELLS),
    range(0.15, 0.85) * engine.worldW,
    range(0.14, 0.45) * engine.worldH,
    range(0.8, 1.15),
  );
};

// ---------- панель ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const shellBox = $('shells');
SHELL_IDS.forEach((id, i) => {
  const b = document.createElement('button');
  b.dataset.shell = id;
  b.innerHTML = `<kbd>${i + 1}</kbd>`;
  b.append(SHELLS[id].title);
  b.onclick = () => select(id);
  shellBox.append(b);
});

function select(id: ShellId): void {
  selected = id;
  shellBox.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.shell === id));
}
select(selected);

function setBg(bg: string): void {
  document.body.dataset.bg = bg;
  $('bgs')
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('on', b.dataset.bg === bg));
}
$('bgs').addEventListener('click', (e) => {
  const bg = (e.target as HTMLElement).dataset.bg;
  if (bg) setBg(bg);
});

function setAuto(on: boolean): void {
  auto = on;
  autoTimer = 0;
  $('auto').classList.toggle('on', on);
  $('auto').textContent = on ? '❚❚ Авто' : '▶ Авто';
}
$('auto').onclick = () => setAuto(!auto);
$('clear').onclick = () => engine.clear();
$('salvo').onclick = () => salvo();

function salvo(): void {
  const n = 5;
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n) * engine.worldW * 0.8 + engine.worldW * 0.1;
    setTimeout(() => engine.launch(pick(AUTO_SHELLS), x, range(0.15, 0.35) * engine.worldH), i * 120);
  }
}

for (const key of ['exposure', 'bloom', 'haze', 'persistence'] as const) {
  const input = $<HTMLInputElement>(key);
  input.value = String(engine.settings[key]);
  input.oninput = () => {
    engine.settings[key as keyof RenderSettings] = Number(input.value);
  };
}

setInterval(() => {
  $('stats').textContent = `${engine.stats.fps} fps · ${engine.stats.particles} частиц`;
}, 300);

// ---------- мышь и клавиши ----------
canvas.addEventListener('pointerdown', (e) => {
  const x = (e.clientX / canvas.clientWidth) * engine.worldW;
  const y = (e.clientY / canvas.clientHeight) * engine.worldH;
  if (e.shiftKey) engine.burst(selected, x, y);
  else engine.launch(selected, x, y);
});

window.addEventListener('keydown', (e) => {
  const n = Number(e.key);
  if (n >= 1 && n <= SHELL_IDS.length) select(SHELL_IDS[n - 1]);
  else if (e.code === 'Space') { setAuto(!auto); e.preventDefault(); }
  else if (e.key === 'h' || e.key === 'р') $('panel').classList.toggle('hidden');
  else if (e.key === 'c' || e.key === 'с') engine.clear();
  else if (e.key === 'p' || e.key === 'з') engine.paused = !engine.paused;
});

window.addEventListener('resize', () => engine.resize());

// ---------- для снимков: детерминированный кадр ----------
declare global {
  interface Window {
    lab: unknown;
  }
}
window.lab = {
  engine,
  /** Взорвать заряд в точке (доли экрана) и показать кадр через t секунд. */
  snapshot(id: ShellId, t = 0.8, bg?: string, x = 0.5, y = 0.42, scale = 1) {
    if (bg) setBg(bg);
    setAuto(false);
    engine.paused = true;
    engine.clear();
    seed(20270101);
    engine.burst(id, x * engine.worldW, y * engine.worldH, 0, 0, scale);
    engine.simulate(t);
  },
  resume() {
    engine.paused = false;
  },
  hidePanel(hide = true) {
    $('panel').classList.toggle('hidden', hide);
  },
};
