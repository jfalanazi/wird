import { addDays } from './dates';

/** السلسلة والحد الأدنى اليومي ويوم السماح — القسم 5.2 من المواصفات */

export interface DayLog {
  /** عدد المقاطع المنجزة في اليوم */
  items: number;
  seconds: number;
  /** الحد الأدنى الذي كان ساريًا يومها. غيابه يعني الحد الافتراضي. */
  min?: number;
}

export const DEFAULT_DAILY_MIN = 5;

/**
 * يتحقق الحد الأدنى بمقطع واحد على الأقل، وبالدقائق المطلوبة إن رفع المستخدم الحد فوق 5.
 * عند الحد الافتراضي تكفي مراجعة واحدة.
 */
export function dayAchieved(log: DayLog | undefined, dailyMin: number): boolean {
  if (!log || log.items < 1) return false;
  return dailyMin <= DEFAULT_DAILY_MIN || log.seconds >= dailyMin * 60;
}

export interface Streak {
  count: number;
  todayDone: boolean;
}

/**
 * عدد الأيام المتتابعة حتى اليوم.
 * - اليوم الذي لم يُنجز بعد لا يكسر السلسلة.
 * - يوم سماح واحد كل سبعة أيام يُتجاوز دون أن يُحسب ودون أن يكسر.
 * - اليوم يُحاسَب بالحد الحالي، والأيام الماضية بالحد الذي كان ساريًا يومها،
 *   فلا يهدم رفعُ الحد سلسلةً سابقة.
 */
export function computeStreak(
  logs: Map<string, DayLog>,
  today: string,
  dailyMin: number,
  allowRest: boolean,
): Streak {
  const todayDone = dayAchieved(logs.get(today), dailyMin);
  let count = todayDone ? 1 : 0;
  let lastRest = -Infinity;

  for (let k = 1; k <= 3650; k++) {
    const log = logs.get(addDays(today, -k));
    if (dayAchieved(log, log?.min ?? DEFAULT_DAILY_MIN)) count++;
    else if (allowRest && k - lastRest >= 7) lastRest = k;
    else break;
  }
  return { count, todayDone };
}
