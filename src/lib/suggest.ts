/**
 * اقتراحات المساعد من سجل المستخدم نفسه.
 *
 * قواعد ثابتة تُحسب على الجهاز بلا إنترنت ولا ذكاء اصطناعي: كل اقتراح له سبب
 * ظاهر في الأرقام، ويُعرض السبب معه. القواعد مرتبة بالأولوية ويُعرض أهم اثنين.
 */
import { addDays, daysBetween } from './dates';
import { MAX_DUE_FOR_NEW } from './planner';

export interface SuggestActivity {
  day: string;
  lessonId: string;
  kind: string;
  seconds: number;
  mastery?: number;
}

export interface SuggestInput {
  /** مقاطع المستخدم الحالية */
  progress: { lessonId: string; due: string }[];
  activity: SuggestActivity[];
  today: string;
  dailyMin: number;
  totalLessons: number;
}

export type Suggestion =
  /** عاد بعد انقطاع: مراجعة قصيرة أولًا */
  | { kind: 'comeback'; days: number }
  /** مراجعات متراكمة تمنع الجديد */
  | { kind: 'backlog'; due: number }
  /** مقطع قُيّم ضعيفًا أكثر من مرة */
  | { kind: 'weak'; lessonId: string; times: number }
  /** الحد الأدنى أعلى من المستطاع هذا الأسبوع */
  | { kind: 'lowerMin'; missed: number; to: number }
  /** ينجز ضعف الحد الأدنى كل يوم */
  | { kind: 'raiseMin'; avgMin: number; to: number }
  /** معدل الدروس الجديدة وموعد الختم المتوقع */
  | { kind: 'pace'; perWeek: number; weeksLeft: number };

export const MIN_OPTIONS = [5, 10, 15, 20, 30];
const COMEBACK_DAYS = 3;
const WEAK_WINDOW_DAYS = 30;
const WEAK_TIMES = 2;
const MAX_SUGGESTIONS = 2;

export function suggest({ progress, activity, today, dailyMin, totalLessons }: SuggestInput): Suggestion[] {
  const out: Suggestion[] = [];
  // «imported» أيام منقولة بلا تفاصيل: تُحسب نشاطًا ولا تدخل في التقييمات والمعدلات
  const real = activity.filter((a) => a.kind !== 'imported');
  const activeToday = activity.some((a) => a.day === today);

  // 1) العودة بعد انقطاع
  const lastDay = activity.reduce<string | null>((m, a) => (a.day < today && (!m || a.day > m) ? a.day : m), null);
  if (lastDay && !activeToday) {
    const days = daysBetween(lastDay, today) - 1;
    if (days >= COMEBACK_DAYS) out.push({ kind: 'comeback', days });
  }

  // 2) تراكم المراجعات
  const due = progress.filter((p) => p.due <= today).length;
  if (due > MAX_DUE_FOR_NEW) out.push({ kind: 'backlog', due });

  // 3) أضعف مقطع: أكثر مقطع قُيّم 1 أو 2 خلال آخر ثلاثين يومًا
  const windowStart = addDays(today, -WEAK_WINDOW_DAYS);
  const current = new Set(progress.map((p) => p.lessonId));
  const lows = new Map<string, number>();
  for (const a of real) {
    if (a.day >= windowStart && a.mastery !== undefined && a.mastery <= 2 && current.has(a.lessonId)) {
      lows.set(a.lessonId, (lows.get(a.lessonId) ?? 0) + 1);
    }
  }
  const weakest = [...lows.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  if (weakest && weakest[1] >= WEAK_TIMES) out.push({ kind: 'weak', lessonId: weakest[0], times: weakest[1] });

  // 4 و 5) هل الحد الأدنى مناسب؟ يُقاس على الأيام السبعة السابقة لليوم
  const minutesByDay = new Map<string, number>();
  for (const a of activity) minutesByDay.set(a.day, (minutesByDay.get(a.day) ?? 0) + a.seconds / 60);
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, -(i + 1)));
  const activeDays = week.filter((d) => minutesByDay.has(d));
  const idx = MIN_OPTIONS.indexOf(dailyMin);
  if (idx > 0) {
    // من يحاول معظم الأيام ولا يبلغ الحد، فالحد هو المشكلة لا الهمّة
    const missed = week.filter((d) => (minutesByDay.get(d) ?? 0) < dailyMin).length;
    if (missed >= 4 && activeDays.length >= 4) out.push({ kind: 'lowerMin', missed, to: MIN_OPTIONS[idx - 1] });
  }
  if (idx >= 0 && idx < MIN_OPTIONS.length - 1 && activeDays.length === 7) {
    const all = week.map((d) => minutesByDay.get(d) ?? 0);
    if (all.every((m) => m >= dailyMin * 2)) {
      const avgMin = Math.round(all.reduce((n, m) => n + m, 0) / 7);
      out.push({ kind: 'raiseMin', avgMin, to: MIN_OPTIONS[idx + 1] });
    }
  }

  // 6) المعدل وموعد الختم: يحتاج أسبوعين من السجل على الأقل ليكون له معنى
  const firstDay = real.reduce<string | null>((m, a) => (!m || a.day < m ? a.day : m), null);
  const remaining = totalLessons - progress.length;
  if (firstDay && remaining > 0 && daysBetween(firstDay, today) >= 13) {
    const from = addDays(today, -13);
    const fresh = real.filter((a) => a.kind === 'new' && a.day >= from).length;
    if (fresh >= 2) {
      const perWeek = fresh / 2;
      out.push({ kind: 'pace', perWeek, weeksLeft: Math.ceil(remaining / perWeek) });
    }
  }

  return out.slice(0, MAX_SUGGESTIONS);
}
