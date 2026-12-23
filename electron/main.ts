import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  BrowserWindow,
  Menu,
  type MenuItemConstructorOptions,
  Tray,
  app,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  screen,
} from 'electron';
import { PLANS, Scheduler } from './schedule.js';
import { DEFAULT_SETTINGS, type Intensity, type MoodCommand, type MoodEnv, type MoodSettings } from './shared.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const isMac = process.platform === 'darwin';
const isLinux = process.platform === 'linux';
const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const APP_NAME = 'Новогоднее настроение';

// Linux: «поверх всех окон» и сквозные клики надёжно работают только в X11,
// поэтому даже в сессии Wayland запускаемся через XWayland.
if (isLinux) app.commandLine.appendSwitch('ozone-platform', 'x11');
// звук без клика пользователя и без притормаживания фонового окна
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');

interface Overlay {
  win: BrowserWindow;
  /** Страница загрузилась и слушает команды. */
  ready: boolean;
}
/** По окну на каждый монитор, ключ — id монитора. */
const overlays = new Map<number, Overlay>();
const schedule = new Scheduler();
let tray: Tray | null = null;
let settings: MoodSettings = { ...DEFAULT_SETTINGS };

// ---------- настройки ----------

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings(): MoodSettings {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) as Partial<MoodSettings>;
    const songs = Array.isArray(raw.songs) ? raw.songs.filter((s) => typeof s?.path === 'string').map((s) => ({ path: s.path, from: Number(s.from) || 0 })) : [];
    return { ...DEFAULT_SETTINGS, ...raw, songs, paused: false };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(): void {
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2));
  } catch (err) {
    console.error('Не удалось сохранить настройки', err);
  }
}

function update(patch: Partial<MoodSettings>): void {
  settings = { ...settings, ...patch };
  saveSettings();
  if ('paused' in patch) applyPause();
  if ('autostart' in patch && !isLinux) app.setLoginItemSettings({ openAtLogin: settings.autostart });
  send('mood:settings', pageSettings());
  buildMenu();
}

/** То же для страницы: пути к песням превращаем в адреса. */
function pageSettings(): MoodSettings {
  return { ...settings, songs: settings.songs.map((s) => ({ ...s, path: pathToFileURL(s.path).href })) };
}

async function addSongs(): Promise<void> {
  const r = await dialog.showOpenDialog({
    title: 'Песни для большого салюта',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Музыка', extensions: ['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'wav'] }],
  });
  if (!r.canceled) update({ songs: [...settings.songs, ...r.filePaths.map((p) => ({ path: p, from: 0 }))], music: true });
}

/** Меню «Свои песни»: у каждой — с какой секунды начинать и «Убрать». */
function songsMenu(): MenuItemConstructorOptions[] {
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const change = (i: number, from: number) => update({ songs: settings.songs.map((s, k) => (k === i ? { ...s, from: Math.max(0, from) } : s)) });
  return [
    ...settings.songs.map((s, i): MenuItemConstructorOptions => ({
      label: `${path.parse(s.path).name.replace(/&/g, '&&')} — с ${clock(s.from)}`,
      submenu: [
        ...[30, 10, 1].map((d) => ({ label: `Начинать на ${d} с позже`, click: () => change(i, s.from + d) })),
        ...[1, 10, 30].map((d) => ({ label: `Начинать на ${d} с раньше`, enabled: s.from > 0, click: () => change(i, s.from - d) })),
        { type: 'separator' as const },
        { label: 'Убрать', click: () => update({ songs: settings.songs.filter((_, k) => k !== i) }) },
      ],
    })),
    { type: 'separator' },
    { label: 'Добавить…', click: () => void addSongs() },
  ];
}

// ---------- окно-оверлей ----------

function envFor(display: Electron.Display): MoodEnv {
  const b = display.bounds;
  const w = display.workArea;
  const workBottom = w.y + w.height - b.y;
  // панель задач снизу — сугроб ложится на её верхний край, иначе на низ экрана
  const groundY = workBottom < b.height - 4 ? workBottom : b.height;
  return {
    groundY,
    height: b.height,
    lead: display.id === screen.getPrimaryDisplay().id,
  };
}

function createOverlay(display: Electron.Display): void {
  const b = display.bounds;
  const id = display.id;

  const win = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    title: APP_NAME,
    ...(isMac ? { type: 'panel' } : {}),
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });

  overlays.set(id, { win, ready: false });

  // клики проходят насквозь — под салютом можно спокойно работать
  win.setIgnoreMouseEvents(true);
  win.setAlwaysOnTop(true, 'screen-saver');
  if (!isLinux) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return;
    if (!settings.paused) win.showInactive();
    fit(win, b);
  });

  win.webContents.on('render-process-gone', () => {
    // если страница упала — поднимаем заново
    if (overlays.get(id)?.win !== win) return;
    overlays.delete(id);
    win.destroy();
    setTimeout(syncOverlays, 1000);
  });

  if (DEV_URL) void win.loadURL(`${DEV_URL}/index.html`);
  else void win.loadFile(path.join(here, '..', 'dist', 'index.html'));
}

/**
 * Растянуть окно на весь монитор. Если у мониторов разный масштаб, после переезда
 * Windows пересчитывает размер по-своему, поэтому при несовпадении ставим ещё раз.
 * На macOS это же растягивает окно на строку меню.
 */
function fit(win: BrowserWindow, b: Electron.Rectangle): void {
  win.setBounds(b);
  const now = win.getBounds();
  if (now.x !== b.x || now.y !== b.y || now.width !== b.width || now.height !== b.height) win.setBounds(b);
}

/** Привести окна в соответствие с мониторами: добавить, убрать, переставить. */
function syncOverlays(): void {
  const displays = screen.getAllDisplays();
  for (const [id, { win }] of overlays) {
    if (displays.some((d) => d.id === id)) continue;
    overlays.delete(id);
    win.destroy();
  }
  for (const display of displays) {
    const o = overlays.get(display.id);
    if (!o) {
      createOverlay(display);
      continue;
    }
    fit(o.win, display.bounds);
    if (o.ready) o.win.webContents.send('mood:env', envFor(display));
  }
}

function applyPause(): void {
  for (const { win } of overlays.values()) {
    if (settings.paused) win.hide();
    else {
      win.showInactive();
      win.setAlwaysOnTop(true, 'screen-saver');
    }
  }
}

function send(channel: string, ...args: unknown[]): void {
  for (const { win, ready } of overlays.values()) if (ready) win.webContents.send(channel, ...args);
}

function command(c: MoodCommand, arg?: number): void {
  if (settings.paused) update({ paused: false });
  send('mood:command', c, arg);
}

/** Дед Мороз летит с монитора на монитор слева направо, а не на всех сразу. */
function flySanta(): void {
  if (settings.paused) update({ paused: false });
  const order = screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
  let delay = 0;
  for (const d of order) {
    const o = overlays.get(d.id);
    if (o?.ready) o.win.webContents.send('mood:command', 'santa', delay);
    // столько же, сколько считает страница: (ширина + упряжка) / скорость
    delay += ((d.bounds.width / d.bounds.height) * 1000 + 640) / 215;
  }
}

// ---------- график ----------

/** Для проверки: MOOD_SPEED=60 — минута графика проходит за секунду. */
const SPEED = Number(process.env.MOOD_SPEED) || 1;

function toggleShow(on: boolean): void {
  if (on) {
    schedule.startShow(PLANS[settings.intensity]);
    command('show', schedule.showLeft / SPEED);
  } else {
    schedule.stopShow();
    command('show-end');
  }
  buildMenu();
}

function startSchedule(): void {
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    // после сна компьютера время не «догоняем»
    const dt = Math.min(1, (now - last) / 1000);
    last = now;
    if (settings.paused) return;
    const event = schedule.tick(dt * SPEED, PLANS[settings.intensity]);
    if (!event) return;
    if (process.env.MOOD_SPEED) console.log(`${(now / 1000).toFixed(1)} с: ${event}`);
    if (event === 'santa') flySanta();
    else command(event, event === 'show' ? schedule.showLeft / SPEED : undefined);
    if (event === 'show' || event === 'show-end') buildMenu();
  }, 250);
}

ipcMain.on('mood:ready', (e) => {
  for (const [id, o] of overlays) {
    if (o.win.webContents !== e.sender) continue;
    const display = screen.getAllDisplays().find((d) => d.id === id);
    if (!display) return;
    o.ready = true;
    e.sender.send('mood:env', envFor(display));
    e.sender.send('mood:settings', pageSettings());
    // монитор подключили посреди шоу — сразу присоединяемся
    if (schedule.showLeft > 0) e.sender.send('mood:command', 'show', schedule.showLeft / SPEED);
    else e.sender.send('mood:command', 'intro');
  }
});

// ---------- трей ----------

function resource(name: string): string {
  return path.join(here, '..', 'resources', name);
}

function trayImage(): Electron.NativeImage {
  if (isMac) {
    const img = nativeImage.createFromPath(resource('trayTemplate.png'));
    img.setTemplateImage(true);
    return img;
  }
  return nativeImage.createFromPath(resource('tray.png'));
}

function shortcutLabel(key: string): string {
  return `${isMac ? '⌘⌥' : 'Ctrl+Alt+'}${key}`;
}

function buildMenu(): void {
  if (!tray) return;
  const intensity = (value: Intensity, label: string): MenuItemConstructorOptions => ({
    label,
    type: 'radio',
    checked: settings.intensity === value,
    click: () => update({ intensity: value }),
  });
  const volume = (value: number): MenuItemConstructorOptions => ({
    label: `${Math.round(value * 100)}%`,
    type: 'radio',
    checked: Math.abs(settings.volume - value) < 0.01,
    // выбрали громкость при выключенном звуке — значит, хотят слышать
    click: () => update({ volume: value, ...(settings.sound || settings.ambient || settings.music ? {} : { sound: true, ambient: true, music: true }) }),
  });

  const template: MenuItemConstructorOptions[] = [
    { label: 'Праздник!', click: () => command('intro') },
    { label: `Залп  (${shortcutLabel('F')})`, click: () => command('salvo') },
    { label: 'Дед Мороз', click: flySanta },
    {
      label: 'Большой салют на 20 минут',
      type: 'checkbox',
      checked: schedule.showLeft > 0,
      click: (i) => toggleShow(i.checked),
    },
    { type: 'separator' },
    {
      label: 'Салют',
      submenu: [
        intensity('calm', 'Спокойно — раз в 3 минуты'),
        intensity('festive', 'Празднично — раз в минуту, раз в час большой салют'),
        intensity('crazy', 'Безумие — без остановки'),
      ],
    },
    { label: `Снег  (${shortcutLabel('Shift+1')})`, type: 'checkbox', checked: settings.snow, click: (i) => update({ snow: i.checked }) },
    { label: 'Гирлянда перед салютом', type: 'checkbox', checked: settings.garland, click: (i) => update({ garland: i.checked }) },
    { label: 'Звук салюта', type: 'checkbox', checked: settings.sound, click: (i) => update({ sound: i.checked }) },
    { label: 'Зимний фон (ветер, бубенцы)', type: 'checkbox', checked: settings.ambient, click: (i) => update({ ambient: i.checked }) },
    { label: `Музыка  (${shortcutLabel('Shift+2')})`, type: 'checkbox', checked: settings.music, click: (i) => update({ music: i.checked }) },
    { label: 'Свои песни для большого салюта', submenu: songsMenu() },
    { label: 'Громкость', submenu: [0.25, 0.5, 0.75, 1].map(volume) },
    {
      label: 'Дымка за салютом (виднее на светлых окнах)',
      type: 'checkbox',
      checked: settings.haze,
      click: (i) => update({ haze: i.checked }),
    },
    { type: 'separator' },
    { label: 'Репетиция полуночи', click: () => command('countdown') },
    {
      label: `Пауза  (${shortcutLabel('P')})`,
      type: 'checkbox',
      checked: settings.paused,
      click: (i) => update({ paused: i.checked }),
    },
    {
      label: 'Запускать при входе в систему',
      type: 'checkbox',
      visible: !isLinux,
      checked: settings.autostart,
      click: (i) => update({ autostart: i.checked }),
    },
    { type: 'separator' },
    { label: `Выход  (${shortcutLabel('Q')})`, click: () => app.quit() },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function createTray(): void {
  tray = new Tray(trayImage());
  tray.setToolTip(APP_NAME);
  if (!isMac) tray.on('click', () => tray?.popUpContextMenu());
  buildMenu();
}

function registerShortcuts(): void {
  const mod = 'CommandOrControl+Alt+';
  const bind = (key: string, fn: () => void) => {
    try {
      globalShortcut.register(mod + key, fn);
    } catch {
      /* сочетание занято другой программой — не страшно, есть меню в трее */
    }
  };
  bind('F', () => command('salvo'));
  // с Shift и цифрами: Ctrl+Alt+буква почти все заняты в Visual Studio и JetBrains
  bind('Shift+1', () => update({ snow: !settings.snow }));
  bind('Shift+2', () => update({ music: !settings.music }));
  bind('P', () => update({ paused: !settings.paused }));
  bind('Q', () => app.quit());
}

// ---------- снимки для проверки (только при MOOD_CAPTURE) ----------

/** MOOD_CAPTURE="секунды,секунды:папка" — снимает только наш слой, без чужих окон под ним. */
function scheduleCapture(): void {
  const spec = process.env.MOOD_CAPTURE;
  if (!spec) return;
  const i = spec.indexOf(':');
  const dir = spec.slice(i + 1);
  const times = spec.slice(0, i).split(',').map(Number);
  let left = times.length;
  for (const at of times) {
    setTimeout(async () => {
      let n = 0;
      for (const [id, { win }] of overlays) {
        const want = screen.getAllDisplays().find((d) => d.id === id);
        const fps = await win.webContents.executeJavaScript('overlay.engine.stats.fps').catch(() => 0);
        console.log('музыка:', await win.webContents.executeJavaScript('overlay.music.mode + " " + overlay.music.now').catch(String));
        console.log(`снимок ${at} с, монитор ${n}: окно ${JSON.stringify(win.getBounds())}, монитор ${JSON.stringify(want?.bounds)}, ${want?.displayFrequency} Гц, ${fps} кадров/с`);
        try {
          // слой прозрачный: кладём его на тёмный фон, как он ляжет на рабочий стол
          const shot = (await win.webContents.capturePage()).resize({ width: 1100 });
          const px = shot.toBitmap();
          for (let k = 0; k < px.length; k += 4) {
            const under = 1 - px[k + 3] / 255;
            px[k] = Math.min(255, px[k] + 84 * under);
            px[k + 1] = Math.min(255, px[k + 1] + 56 * under);
            px[k + 2] = Math.min(255, px[k + 2] + 44 * under);
            px[k + 3] = 255;
          }
          fs.writeFileSync(path.join(dir, `shot-${at}-${n}.png`), nativeImage.createFromBitmap(px, shot.getSize()).toPNG());
        } catch (e) {
          console.error('снимок не получился:', e);
        }
        n++;
      }
      if (--left === 0 && process.env.MOOD_CAPTURE_QUIT) app.quit();
    }, at * 1000);
  }
}

// ---------- запуск ----------

// для проверки — отдельный профиль, чтобы не трогать настройки
if (process.env.MOOD_PROFILE) app.setPath('userData', process.env.MOOD_PROFILE);
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // повторный запуск ярлыка — ещё один праздник в уже работающей программе
  app.on('second-instance', () => command('intro'));

  void app.whenReady().then(() => {
    if (isMac) app.dock?.hide();
    settings = loadSettings();
    syncOverlays();
    createTray();
    registerShortcuts();
    startSchedule();
    scheduleCapture();
    screen.on('display-metrics-changed', syncOverlays);
    screen.on('display-added', syncOverlays);
    screen.on('display-removed', syncOverlays);
  });

  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => {
    /* живём в трее, окно пересоздаётся само */
  });
}
