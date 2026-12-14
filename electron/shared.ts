// Общие типы главного процесса и окна-оверлея. Без импортов — файл
// подключается и в Node (главный процесс), и в браузерную часть.

export type Intensity = 'calm' | 'festive' | 'crazy';

export interface MoodSettings {
  /** Как часто идёт салют. */
  intensity: Intensity;
  snow: boolean;
  garland: boolean;
  sound: boolean;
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
  sound: false,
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
}

export type MoodCommand = 'intro' | 'salvo' | 'countdown' | 'clear';

/** То, что preload отдаёт странице в window.mood. */
export interface MoodBridge {
  ready(): void;
  onSettings(cb: (s: MoodSettings) => void): void;
  onEnv(cb: (e: MoodEnv) => void): void;
  onCommand(cb: (c: MoodCommand) => void): void;
}
