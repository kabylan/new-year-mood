// Общие типы главного процесса и окна-оверлея. Без импортов — файл
// подключается и в Node (главный процесс), и в браузерную часть.

export type Intensity = 'calm' | 'festive' | 'crazy';

/** Песня пользователя: файл с его диска и секунда, с которой начинать. */
export interface Song {
  path: string;
  from: number;
}

export interface MoodSettings {
  /** Как часто идёт салют. */
  intensity: Intensity;
  snow: boolean;
  garland: boolean;
  /** Звуки салюта. */
  sound: boolean;
  /** Зимний фон: ветер и далёкие бубенцы. */
  ambient: boolean;
  /** Музыка: спокойная фоном, весёлая на большом салюте. */
  music: boolean;
  /** Свои песни для большого салюта; пусто — играют встроенные. */
  songs: Song[];
  /** Громкость 0…1. */
  volume: number;
  /** «Ночная дымка» за взрывом — чтобы салют был виден на светлых окнах. */
  haze: boolean;
  paused: boolean;
  autostart: boolean;
}

export const DEFAULT_SETTINGS: MoodSettings = {
  intensity: 'festive',
  snow: true,
  garland: true,
  sound: true,
  ambient: true,
  music: true,
  songs: [],
  volume: 0.6,
  haze: true,
  paused: false,
  autostart: false,
};

export interface MoodEnv {
  /** Где «земля» для сугроба (верх панели задач), в CSS-пикселях от верха окна. */
  groundY: number;
  /** Высота окна в CSS-пикселях. */
  height: number;
  /** Главное окно: с него звучат фон, отсчёт и хлопушки. */
  lead: boolean;
}

/**
 * Команды окну. У 'show' аргумент — сколько секунд идти шоу, у 'santa' — через
 * сколько секунд вылет (чтобы с монитора на монитор он летел по очереди).
 */
export type MoodCommand = 'intro' | 'salvo' | 'countdown' | 'clear' | 'garland' | 'shot' | 'volley' | 'show' | 'show-end' | 'santa';

/** То, что preload отдаёт странице в window.mood. */
export interface MoodBridge {
  ready(): void;
  onSettings(cb: (s: MoodSettings) => void): void;
  onEnv(cb: (e: MoodEnv) => void): void;
  onCommand(cb: (c: MoodCommand, arg?: number) => void): void;
}
