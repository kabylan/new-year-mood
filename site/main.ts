import { Engine } from '../src/engine/engine';
import { Confetti } from '../src/overlay/confetti';
import { Director } from '../src/overlay/director';
import { Drift } from '../src/overlay/drift';
import { Garland } from '../src/overlay/garland';
import { FLOATS_PER_SHAPE, MatteRenderer } from '../src/overlay/matte';
import { Music } from '../src/overlay/music';
import { Santa, drawTrain } from '../src/overlay/santa';
import { Snow } from '../src/overlay/snow';
import { Sound } from '../src/overlay/sound';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- кнопка «Скачать» под систему посетителя ----------

{
  const ua = navigator.userAgent;
  const phone = /Android|iPhone|iPad|iPod/i.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1);
  const os = phone ? '' : /Windows/.test(ua) ? 'win' : /Mac/.test(ua) ? 'mac' : /Linux/.test(ua) ? 'linux' : '';
  const file = os && document.querySelector<HTMLAnchorElement>(`[data-os=${os}] .file`);
  const get = $<HTMLAnchorElement>('get');
  if (file) {
    get.href = file.href;
    get.querySelector('b')!.textContent = `Скачать для ${{ win: 'Windows', mac: 'macOS', linux: 'Linux' }[os as 'win']}`;
    get.querySelector('span')!.textContent = `Бесплатно, ${file.querySelector('span')!.textContent}`;
  } else if (phone) {
    get.querySelector('b')!.textContent = 'Скачать на компьютер';
  }
}

// ---------- дома с горящими окнами ----------

{
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const row = (base: number, colour: string, lit: number, min: number, max: number) => {
    let out = '';
    for (let x = -20; x < 1620; ) {
      const cols = 5 + ((rnd() * 7) | 0);
      const w = cols * 17 + 12;
      const h = min + rnd() * (max - min);
      const y = base - h;
      out += `<rect x="${x}" y="${y}" width="${w}" height="${h + 80}" fill="${colour}"/><path d="M${x - 3} ${y + 3}q${w / 2} -11 ${w + 6} 0v3h-${w + 6}z" fill="#eaf2f8"/>`;
      if (lit) {
        for (let r = y + 16; r < base - 12; r += 19)
          for (let c = 0; c < cols; c++)
            if (rnd() < lit) out += `<rect x="${x + 9 + c * 17}" y="${r}" width="9" height="10" fill="${['#ffd98a', '#ffc65c', '#ffe9bd', '#9fd8e8'][(rnd() * 4) | 0]}"/>`;
      }
      x += w + 8 + rnd() * 34;
    }
    return out;
  };
  const hill = '<path d="M0 218q180-34 420-10t470-6q220-22 380 4t330-6v80H0z" fill="#f3f7fa"/><path d="M0 218q180-34 420-10t470-6q220-22 380 4t330-6v9q-190 6-330 5t-380-3q-260 24-470 6T0 230z" fill="#d3e2ec"/>';
  $('city').innerHTML = `<svg viewBox="0 0 1600 250" preserveAspectRatio="xMidYMax slice">${row(215, '#2c5f7a', 0, 70, 150)}${row(222, '#153a55', 0.55, 50, 125)}${hill}</svg>`;
}

// ---------- час: шесть дуг гирлянды по десять минут ----------

{
  const colours = ['#c8202f', '#f0a818', '#2c9a57', '#2f6fd0', '#a63fb5'];
  $('hour').innerHTML = [1, 2, 3, 4, 5, 6]
    .map((n) => {
      const y = (t: number) => 8 + 4 * 34 * t * (1 - t);
      let s = `<path d="M0 8Q100 76 200 8" fill="none" stroke="#12283f" stroke-width="2.5"/>`;
      for (let m = 1; m <= 10; m++) {
        const big = m === 10;
        const t = (m - 0.5) / 10;
        const r = big ? 11 : 5;
        s += `<g transform="translate(${t * 200} ${y(t) + r + 3})"><rect x="-3" y="${-r - 5}" width="6" height="7" fill="#12283f"/><ellipse rx="${r * 0.85}" ry="${r * 1.15}" fill="${colours[(n * 10 + m) % 5]}"/><ellipse cx="${-r * 0.28}" cy="${-r * 0.35}" rx="${r * 0.2}" ry="${r * 0.36}" fill="#fff" opacity=".75"/></g>`;
      }
      const santa = n % 3 === 0 ? '<canvas width="640" height="270"></canvas>' : '';
      return `<li><svg viewBox="0 0 200 150">${s}</svg>${santa}${n < 6 ? `${n * 10} минут` : '1 час'}</li>`;
    })
    .join('');
  document.querySelectorAll<HTMLCanvasElement>('#hour canvas').forEach((cv, i) => drawTrain(cv.getContext('2d')!, 1 + i * 0.2, (x) => 14 * Math.sin(x / 170 + i)));
}

// ---------- живой салют: тот же движок, что в программе ----------

function startShow(): void {
  const sky = $('sky');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = innerWidth < 700;
  const engine = new Engine($<HTMLCanvasElement>('fx'), { maxDpr: small ? 1.5 : 2 });
  engine.settings = { exposure: 1, bloom: 0.9, haze: 0.12, dim: 0, persistence: 0.03 };
  const matte = new MatteRenderer(engine.renderer.gl);
  const drift = new Drift();
  const snow = new Snow();
  const confetti = new Confetti();
  const garland = new Garland();
  const sound = new Sound();
  const music = new Music();
  const santa = new Santa(engine, sky);
  santa.top = -0.04; // выше заголовка
  const director = new Director({ engine, confetti, garland, santa, drift, sound });
  const shapes = new Float32Array(6000 * FLOATS_PER_SHAPE);

  const layout = () => {
    engine.resize();
    drift.worldW = engine.worldW;
    drift.groundY = engine.worldH;
    garland.layout(engine.worldW);
  };
  addEventListener('resize', layout);
  layout();

  // на странице график плотнее, чем в программе: посетитель пришёл посмотреть
  let clock = 0;
  let nextShot = 9;
  let nextVolley = 40;
  let nextSanta = 16;
  engine.onFrame = (dt) => {
    clock += dt;
    if (clock > nextVolley) {
      director.volley();
      nextVolley = clock + 50;
      nextShot = clock + 9;
    } else if (clock > nextShot) {
      director.shot();
      nextShot = clock + 4 + Math.random() * 3;
    }
    if (clock > nextSanta) {
      director.santa();
      nextSanta = clock + 75;
    }
    director.update(dt);
    snow.update(dt, engine.worldW, engine.worldH, drift);
    drift.update(dt);
    confetti.update(dt, engine.worldW, drift);
    garland.update(dt);
    santa.update(dt);
    sound.update(dt, snow.gust);
  };
  engine.inject = (out, n) => garland.writeGlow(out, n);
  engine.keepAwake = () => true;
  engine.isCalm = () => confetti.count === 0;
  engine.afterComposite = (dt) => {
    let n = garland.writeMatte(shapes, 0);
    n = confetti.write(shapes, n);
    n = snow.write(shapes, n);
    matte.draw(drift, shapes, n, engine.renderer.width, engine.renderer.height, engine.unit, dt);
  };
  engine.hooks = {
    launch: (x, flight) => sound.launch(x, flight),
    burst: (x, scale) => sound.boom(x, scale),
    crackle: (x) => sound.crackle(x),
  };

  // ушли со страницы или прокрутили ниже — останавливаемся и молчим
  let seen = true;
  let wanted = !still;
  let loud = false;
  const sync = () => {
    const live = seen && !document.hidden;
    if (live && wanted) engine.start();
    else engine.stop();
    sound.configure({ enabled: loud && live, ambient: loud && live });
    music.enabled = loud;
    music.paused = !live;
  };
  new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    sync();
  }, { threshold: 0.15 }).observe(sky);
  document.addEventListener('visibilitychange', sync);

  $('try').hidden = false;
  $('try').addEventListener('click', (e) => {
    const what = (e.target as HTMLElement).dataset.do;
    if (!what) return;
    wanted = true;
    sync();
    if (what === 'volley') {
      director.clear(); // во время вступления залп иначе промолчит
      director.volley();
      nextShot = clock + 9;
    } else {
      director.santa();
      nextSanta = clock + 75;
    }
  });
  $('sound').addEventListener('click', () => {
    loud = !loud;
    wanted = true;
    $('sound').setAttribute('aria-pressed', String(loud));
    $('sound').textContent = loud ? 'Выключить звук' : 'Включить звук';
    sync();
  });

  if (!still) director.intro();
  sync();
  (window as unknown as Record<string, unknown>).demo = { engine, director, santa, music, sound };
}

try {
  startShow();
} catch (e) {
  // нет WebGL2 — страница остаётся с нарисованным городом и ссылками
  console.warn('Салют на странице не запустился:', e);
  $('fx').remove();
}
