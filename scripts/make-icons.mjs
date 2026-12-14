// Рисует иконки приложения и трея. Запуск: npm run icons
// (работает внутри Electron: рисуем на canvas в скрытом окне и сохраняем PNG).
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const DRAW = /* js */ `
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function squircle(ctx, s, r) {
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.arcTo(s, 0, s, s, r);
  ctx.arcTo(s, s, 0, s, r);
  ctx.arcTo(0, s, 0, 0, r);
  ctx.arcTo(0, 0, s, 0, r);
  ctx.closePath();
}

// большая иконка: ночное небо, разноцветный разрыв, снежинки
function appIcon(S) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  const m = S * 0.06;
  const s = S - 2 * m;
  ctx.translate(m, m);
  squircle(ctx, s, s * 0.22);
  ctx.save();
  ctx.clip();
  const bg = ctx.createRadialGradient(s * 0.5, s * 1.05, s * 0.1, s * 0.5, s * 0.6, s * 0.95);
  bg.addColorStop(0, '#1c2b66');
  bg.addColorStop(0.55, '#0b1233');
  bg.addColorStop(1, '#04060f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, s, s);

  const R = rng(2027);
  ctx.globalCompositeOperation = 'lighter';
  // звёзды на фоне
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = 'rgba(255,255,255,' + (0.15 + R() * 0.35) + ')';
    ctx.beginPath();
    ctx.arc(R() * s, R() * s * 0.9, s * (0.002 + R() * 0.003), 0, 7);
    ctx.fill();
  }
  const cx = s * 0.5, cy = s * 0.44;
  // мягкое свечение разрыва
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 0.42);
  glow.addColorStop(0, 'rgba(255,200,120,0.55)');
  glow.addColorStop(0.4, 'rgba(255,120,60,0.18)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, s, s);

  const colors = ['#ff3b30', '#ffb02e', '#3d7bff', '#2bd96b', '#c25bff', '#ff5fa8'];
  const N = 30;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + (R() - 0.5) * 0.08;
    const len = s * (0.27 + R() * 0.09);
    const col = colors[i % colors.length];
    const x1 = cx + Math.cos(a) * s * 0.05, y1 = cy + Math.sin(a) * s * 0.05;
    const x2 = cx + Math.cos(a) * len, y2 = cy + Math.sin(a) * len + len * len / s * 0.18;
    const g = ctx.createLinearGradient(x1, y1, x2, y2);
    g.addColorStop(0, 'rgba(255,230,180,0)');
    g.addColorStop(0.55, 'rgba(255,190,110,0.55)');
    g.addColorStop(1, col);
    ctx.strokeStyle = g;
    ctx.lineWidth = s * 0.014;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(cx + Math.cos(a) * len * 0.7, cy + Math.sin(a) * len * 0.7, x2, y2);
    ctx.stroke();
    // звезда на конце: цветной ореол и белое ядро
    const h = ctx.createRadialGradient(x2, y2, 0, x2, y2, s * 0.045);
    h.addColorStop(0, '#ffffff');
    h.addColorStop(0.25, col);
    h.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = h;
    ctx.beginPath();
    ctx.arc(x2, y2, s * 0.045, 0, 7);
    ctx.fill();
  }
  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 0.07);
  core.addColorStop(0, '#ffffff');
  core.addColorStop(0.4, 'rgba(255,220,160,0.8)');
  core.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.07, 0, 7);
  ctx.fill();

  // сугроб внизу
  ctx.globalCompositeOperation = 'source-over';
  const snow = ctx.createLinearGradient(0, s * 0.82, 0, s);
  snow.addColorStop(0, '#ffffff');
  snow.addColorStop(1, '#c9d6f2');
  ctx.fillStyle = snow;
  ctx.beginPath();
  ctx.moveTo(0, s * 0.9);
  ctx.bezierCurveTo(s * 0.2, s * 0.82, s * 0.38, s * 0.92, s * 0.55, s * 0.87);
  ctx.bezierCurveTo(s * 0.72, s * 0.82, s * 0.85, s * 0.86, s, s * 0.84);
  ctx.lineTo(s, s);
  ctx.lineTo(0, s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  return cv.toDataURL('image/png');
}

// значок для трея: золотой разрыв без фона; template — чёрный силуэт для macOS
function trayIcon(S, template) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  const c = S / 2;
  const rays = 8;
  ctx.lineCap = 'round';
  const stroke = (color, w) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2 - Math.PI / 2;
      const r1 = S * 0.17, r2 = S * (i % 2 ? 0.36 : 0.44);
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
      ctx.lineTo(c + Math.cos(a) * r2, c + Math.sin(a) * r2);
      ctx.stroke();
    }
  };
  if (template) {
    stroke('#000', S * 0.1);
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(c, c, S * 0.1, 0, 7);
    ctx.fill();
  } else {
    stroke('rgba(60,30,0,0.55)', S * 0.16); // тёмная обводка — видно и на светлой панели
    stroke('#ffc44d', S * 0.1);
    ctx.fillStyle = 'rgba(60,30,0,0.55)';
    ctx.beginPath();
    ctx.arc(c, c, S * 0.15, 0, 7);
    ctx.fill();
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath();
    ctx.arc(c, c, S * 0.1, 0, 7);
    ctx.fill();
  }
  return cv.toDataURL('image/png');
}

({
  'build/icon.png': appIcon(1024),
  'resources/icon.png': appIcon(256),
  'resources/tray.png': trayIcon(32, false),
  'resources/tray@2x.png': trayIcon(64, false),
  'resources/trayTemplate.png': trayIcon(22, true),
  'resources/trayTemplate@2x.png': trayIcon(44, true),
});
`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<html><body></body></html>');
  const files = await win.webContents.executeJavaScript(DRAW);
  for (const [rel, url] of Object.entries(files)) {
    const out = path.join(root, rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(String(url).split(',')[1], 'base64'));
    console.log('  ' + rel);
  }
  app.quit();
});
