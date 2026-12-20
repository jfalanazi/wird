import { addDays } from './dates';

/** فواصل المراجعة بالأيام — القسم 5.4 من المواصفات */
export const INTERVALS = [1, 3, 7, 15, 30, 60, 120] as const;

export type Mastery = 1 | 2 | 3 | 4 | 5;

export interface ReviewState {
  stage: number;
  /** تاريخ الاستحقاق القادم YYYY-MM-DD */
  due: string;
  /** تاريخ آخر مراجعة YYYY-MM-DD */
  last: string;
  reps: number;
  mastery: Mastery;
}

/**
 * يحسب حالة المقطع بعد جلسة.
 * - أول إتمام: المراجعة الأولى في الغد دائمًا، مهما كان التقييم.
 * - إتقان 4 أو 5: ينتقل للفاصل التالي.
 * - إتقان 3: يبقى على فاصله.
 * - إتقان 1 أو 2: يعود إلى يوم واحد.
 */
export function review(prev: ReviewState | undefined, mastery: Mastery, today: string): ReviewState {
  let stage: number;
  if (!prev) stage = 0;
  else if (mastery >= 4) stage = Math.min(prev.stage + 1, INTERVALS.length - 1);
  else if (mastery <= 2) stage = 0;
  else stage = prev.stage;

  return {
    stage,
    due: addDays(today, INTERVALS[stage]),
    last: today,
    reps: (prev?.reps ?? 0) + 1,
    mastery,
  };
}

export const isDue = (s: ReviewState, today: string): boolean => s.due <= today;
