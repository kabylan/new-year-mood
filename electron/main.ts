import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BrowserWindow,
  Menu,
  type MenuItemConstructorOptions,
  Tray,
  app,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  nativeImage,
  screen,
} from 'electron';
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

let overlay: BrowserWindow | null = null;
let tray: Tray | null = null;
let settings: MoodSettings = { ...DEFAULT_SETTINGS };
let rendererReady = false;

// ---------- настройки ----------

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings(): MoodSettings {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) as Partial<MoodSettings>;
    return { ...DEFAULT_SETTINGS, ...raw, paused: false };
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
  send('mood:settings', settings);
  buildMenu();
}

// ---------- окно-оверлей ----------

function envFor(display: Electron.Display): MoodEnv {
  const b = display.bounds;
  const w = display.workArea;
  const workBottom = w.y + w.height - b.y;
  // панель задач снизу — сугроб ложится на её верхний край, иначе на низ экрана
  const groundY = workBottom < b.height - 4 ? workBottom : b.height;
  return { groundY, height: b.height };
}

function createOverlay(): void {
  const display = screen.getPrimaryDisplay();
  const b = display.bounds;
  rendererReady = false;

  overlay = new BrowserWindow({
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

  // клики проходят насквозь — под салютом можно спокойно работать
  overlay.setIgnoreMouseEvents(true);
  overlay.setAlwaysOnTop(true, 'screen-saver');
  if (!isLinux) overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  overlay.once('ready-to-show', () => {
    if (!overlay) return;
    if (!settings.paused) overlay.showInactive();
    overlay.setBounds(b); // macOS: растянуть и на строку меню
  });

  overlay.webContents.on('render-process-gone', () => {
    // если страница упала — поднимаем заново
    overlay?.destroy();
    overlay = null;
    setTimeout(createOverlay, 1000);
  });

  if (DEV_URL) void overlay.loadURL(`${DEV_URL}/index.html`);
  else void overlay.loadFile(path.join(here, '..', 'dist', 'index.html'));
}

function placeOverlay(): void {
  if (!overlay) return;
  const display = screen.getPrimaryDisplay();
  overlay.setBounds(display.bounds);
  send('mood:env', envFor(display));
}

function applyPause(): void {
  if (!overlay) return;
  if (settings.paused) overlay.hide();
  else {
    overlay.showInactive();
    overlay.setAlwaysOnTop(true, 'screen-saver');
  }
}

function send(channel: string, data: unknown): void {
  if (overlay && rendererReady) overlay.webContents.send(channel, data);
}

function command(c: MoodCommand): void {
  if (settings.paused) update({ paused: false });
  send('mood:command', c);
}

ipcMain.on('mood:ready', (e) => {
  if (!overlay || e.sender !== overlay.webContents) return;
  rendererReady = true;
  send('mood:settings', settings);
  send('mood:env', envFor(screen.getPrimaryDisplay()));
  send('mood:command', 'intro');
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
    click: () => update({ volume: value, sound: true }),
  });

  const template: MenuItemConstructorOptions[] = [
    { label: 'Праздник!', click: () => command('intro') },
    { label: `Залп  (${shortcutLabel('F')})`, click: () => command('salvo') },
    { type: 'separator' },
    {
      label: 'Салют',
      submenu: [intensity('calm', 'Спокойно'), intensity('festive', 'Празднично'), intensity('crazy', 'Безумие')],
    },
    { label: 'Снег', type: 'checkbox', checked: settings.snow, click: (i) => update({ snow: i.checked }) },
    { label: 'Гирлянда', type: 'checkbox', checked: settings.garland, click: (i) => update({ garland: i.checked }) },
    { label: 'Звук', type: 'checkbox', checked: settings.sound, click: (i) => update({ sound: i.checked }) },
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
  bind('P', () => update({ paused: !settings.paused }));
  bind('Q', () => app.quit());
}

// ---------- снимок экрана для проверки (только при MOOD_CAPTURE) ----------

function scheduleCapture(): void {
  const spec = process.env.MOOD_CAPTURE; // "секунды:путь.png[;секунды:путь.png]"
  if (!spec) return;
  const shots = spec.split(';').map((s) => {
    const i = s.indexOf(':');
    return { at: Number(s.slice(0, i)), file: s.slice(i + 1) };
  });
  let left = shots.length;
  for (const shot of shots) {
    setTimeout(async () => {
      try {
        const d = screen.getPrimaryDisplay();
        // размер должен быть целым: при масштабе 125 % получается дробь
        const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
        const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
        if (sources[0]) fs.writeFileSync(shot.file, sources[0].thumbnail.toPNG());
      } catch (e) {
        console.error('снимок не получился:', e);
      }
      if (--left === 0 && process.env.MOOD_CAPTURE_QUIT) app.quit();
    }, shot.at * 1000);
  }
}

// ---------- запуск ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // повторный запуск ярлыка — ещё один праздник в уже работающей программе
  app.on('second-instance', () => command('intro'));

  void app.whenReady().then(() => {
    if (isMac) app.dock?.hide();
    settings = loadSettings();
    createOverlay();
    createTray();
    registerShortcuts();
    scheduleCapture();
    screen.on('display-metrics-changed', placeOverlay);
    screen.on('display-added', placeOverlay);
    screen.on('display-removed', placeOverlay);
  });

  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => {
    /* живём в трее, окно пересоздаётся само */
  });
}
