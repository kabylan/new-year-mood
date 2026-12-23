/// <reference types="vite/client" />
import type { Song } from '../../electron/shared';

// Музыка. Между салютами тихо играют спокойные мелодии с паузами, а на большом
// салюте и в полночь — весёлые: свои песни пользователя, если он их добавил,
// иначе встроенные (откуда они — в music/README.md).

const FILES = import.meta.glob<string>('./music/*.{oga,opus,mp3}', { eager: true, query: '?url', import: 'default' });
const pick = (kind: string): Song[] =>
  Object.entries(FILES)
    .filter(([name]) => name.includes(`/${kind}-`))
    .map(([, url]) => ({ path: url, from: 0 }));
const CALM = pick('calm');
const MERRY = pick('merry');

/** Какой громкости (RMS) добиваемся от любой записи: одни сведены в 15 раз тише других. */
const CALM_LEVEL = 0.022;
const MERRY_LEVEL = 0.115;
/** Пауза между спокойными мелодиями, секунд: сплошная музыка весь день утомляет. */
const CALM_GAP: [number, number] = [25, 60];

export type MusicMode = 'off' | 'calm' | 'merry';

const loudness = new Map<string, Promise<number>>();
/** Средняя громкость записи; считается один раз в низком качестве. */
function measure(url: string): Promise<number> {
  let p = loudness.get(url);
  if (!p) {
    p = (async () => {
      try {
        const data = await (await fetch(url)).arrayBuffer();
        const d = (await new OfflineAudioContext(1, 1, 8000).decodeAudioData(data)).getChannelData(0);
        let sum = 0;
        for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
        return Math.max(0.01, Math.sqrt(sum / d.length));
      } catch {
        return 0.15; // не измерили — считаем обычной
      }
    })();
    loudness.set(url, p);
  }
  return p;
}

/** Один проигрыватель с плавным появлением и затиханием. */
class Deck {
  private el: HTMLAudioElement | null = null;
  private level = 0;
  /** Множитель, который приводит текущую песню к нужной громкости. */
  private trim = 0;
  private wait = 0;
  private index = 0;
  private failures = 0;

  constructor(
    private readonly target: number,
    private readonly gap: [number, number],
    private readonly fadeOut: number,
  ) {}

  private list: Song[] = [];

  setList(list: Song[]): void {
    if (list.length === this.list.length && list.every((s, i) => s.path === this.list[i].path && s.from === this.list[i].from)) return;
    this.list = list;
    this.index = 0;
    this.failures = 0;
    this.drop();
  }

  /** Измерить громкость заранее, чтобы песня вступила сразу. */
  async prepare(): Promise<void> {
    for (const s of this.list) await measure(s.path);
  }

  get playing(): string {
    return this.el && !this.el.paused ? `${decodeURIComponent(this.el.src.split('/').pop() ?? '')} @${this.el.currentTime.toFixed(1)}` : '';
  }

  private drop(): void {
    this.el?.pause();
    this.el?.removeAttribute('src');
    this.el = null;
  }

  private start(): void {
    const song = this.list[this.index % this.list.length];
    this.index++;
    const el = new Audio();
    el.preload = 'auto';
    // #t= — с какой секунды; браузер перематывает ещё до первого звука
    el.src = song.from > 0 ? `${song.path}#t=${song.from}` : song.path;
    el.volume = 0;
    const next = (failed: boolean) => {
      if (this.el !== el) return;
      this.el = null;
      this.failures = failed ? this.failures + 1 : 0;
      this.wait = this.gap[0] + (this.gap[1] - this.gap[0]) * Math.random();
    };
    el.onended = () => next(false);
    el.onerror = () => {
      console.error('Песня не открылась:', song.path);
      next(true);
    };
    this.el = el;
    this.trim = 0;
    void measure(song.path).then((rms) => {
      if (this.el !== el) return;
      this.trim = Math.min(1, this.target / rms);
      void el.play().catch(() => undefined);
    });
  }

  /** Ни один файл не открылся. */
  get dead(): boolean {
    return this.list.length > 0 && this.failures >= this.list.length;
  }

  /** Каждые 100 мс. restart — начать со первой песни, когда включат снова. */
  update(on: boolean, volume: number, restart: boolean): void {
    const DT = 0.1;
    if (on) {
      if (!this.el) {
        this.wait -= DT;
        // если ни один файл не открывается (удалили с диска) — не долбим
        if (this.wait <= 0 && this.list.length && this.failures < this.list.length) this.start();
      }
      this.level = Math.min(1, this.level + DT / 1.2);
    } else {
      this.level = Math.max(0, this.level - DT / this.fadeOut);
      if (this.level === 0) {
        if (restart) {
          this.drop();
          this.index = 0;
          this.wait = 0;
          this.failures = 0;
        } else this.el?.pause();
      }
    }
    if (this.el) {
      if (on && this.trim > 0 && this.el.paused && !this.el.ended && this.el.readyState > 0) void this.el.play().catch(() => undefined);
      this.el.volume = Math.min(1, this.trim * volume * this.level ** 1.5);
    }
  }
}

export class Music {
  enabled = false;
  paused = false;
  volume = 0.6;
  /** Играет только главное окно, иначе на двух мониторах музыка двоится. */
  lead = true;
  /** Идёт большой салют или полночь. */
  merry = false;
  private songs: Song[] = MERRY;

  private readonly calm = new Deck(CALM_LEVEL, CALM_GAP, 2.5);
  private readonly show = new Deck(MERRY_LEVEL, [0.5, 0.5], 4);

  constructor() {
    this.calm.setList(CALM);
    this.show.setList(MERRY);
    // свой таймер: на паузе кадры не идут, а музыку нужно плавно увести
    setInterval(() => this.tick(), 100);
  }

  /** Свои песни; пустой список — встроенные. */
  setSongs(songs: Song[]): void {
    const list = songs.length ? songs : MERRY;
    this.show.setList(list);
    if (JSON.stringify(list) !== JSON.stringify(this.songs)) this.songs = list;
  }

  get mode(): MusicMode {
    if (!this.enabled || !this.lead || this.paused) return 'off';
    return this.merry ? 'merry' : 'calm';
  }

  /** Что сейчас звучит (для проверок). */
  get now(): string {
    return this.show.playing || this.calm.playing;
  }

  private prepared: Song[] | null = null;

  private tick(): void {
    const m = this.mode;
    if (m !== 'off' && this.prepared !== this.songs) {
      this.prepared = this.songs;
      void this.show.prepare();
    }
    // свои песни удалили или перенесли — играем встроенные
    if (this.show.dead && this.songs !== MERRY) {
      this.songs = MERRY;
      this.show.setList(MERRY);
    }
    this.calm.update(m === 'calm', this.volume, false);
    // на паузе песня ждёт на том же месте, а новое шоу начинает с первой
    this.show.update(m === 'merry', this.volume, !this.merry);
  }
}
