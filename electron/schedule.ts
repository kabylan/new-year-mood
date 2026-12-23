// График праздника. Без импортов из Electron: этот же файл использует
// страница, когда открыта в обычном браузере, и его проверяют тесты.
import type { Intensity } from './shared.js';

export interface Plan {
  /** Раз в сколько секунд один салют (0 — никогда). */
  shot: number;
  /** Раз в сколько секунд залп и пятисекундная канонада. */
  volley: number;
  /** Раз в сколько секунд большое шоу… */
  show: number;
  /** …и сколько оно идёт. */
  showLength: number;
  /** Раз в сколько секунд пролетает Дед Мороз. */
  santa: number;
}

const MIN = 60;

export const PLANS: Record<Intensity, Plan> = {
  calm: { shot: 3 * MIN, volley: 30 * MIN, show: 0, showLength: 20 * MIN, santa: 30 * MIN },
  festive: { shot: MIN, volley: 10 * MIN, show: 60 * MIN, showLength: 20 * MIN, santa: 30 * MIN },
  // «Безумие» стреляет без остановки само, но гирлянда и залпы идут по графику
  crazy: { shot: 0, volley: 10 * MIN, show: 0, showLength: 20 * MIN, santa: 30 * MIN },
};

/** За сколько секунд до залпа и шоу загорается гирлянда. */
export const GARLAND_LEAD = 12;

/** Дед Мороз летит на 5 минут раньше круглого времени — между залпами и не во время шоу. */
const SANTA_LEAD = 5 * MIN;

export type ScheduleEvent = 'garland' | 'santa' | 'shot' | 'volley' | 'show' | 'show-end';

/**
 * Считает время работы программы (пауза и сон компьютера не в счёт)
 * и говорит, что пора показать. Одно событие за раз: шоу важнее залпа,
 * залп важнее одиночного салюта.
 */
export class Scheduler {
  private t = 0;
  private left = 0;

  /** Сколько секунд ещё идёт большое шоу (0 — не идёт). */
  get showLeft(): number {
    return this.left;
  }

  /** Начать шоу прямо сейчас. */
  startShow(plan: Plan): void {
    this.left = plan.showLength;
  }

  stopShow(): void {
    this.left = 0;
  }

  tick(dt: number, plan: Plan): ScheduleEvent | null {
    const before = this.t;
    this.t += dt;
    if (this.left > 0) {
      this.left = Math.max(0, this.left - dt);
      return this.left === 0 ? 'show-end' : null;
    }
    const due = (period: number, lead = 0) =>
      period > 0 && this.t + lead >= period && Math.floor((this.t + lead) / period) > Math.floor((before + lead) / period);
    if (due(plan.show)) {
      this.startShow(plan);
      return 'show';
    }
    if (due(plan.volley)) return 'volley';
    if (due(plan.show, GARLAND_LEAD) || due(plan.volley, GARLAND_LEAD)) return 'garland';
    if (due(plan.santa, SANTA_LEAD)) return 'santa';
    if (due(plan.shot)) return 'shot';
    return null;
  }
}
