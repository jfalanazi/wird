import type { ReviewState } from './srs';

/** مرتِّب الجلسة — القسم 5.1 من المواصفات */

export type ItemKind = 'review' | 'new' | 'extra';

export interface PlanItem {
  lessonId: string;
  /** review: مراجعة مستحقة · new: درس جديد · extra: مراجعة إضافية لمقطع ضعيف */
  kind: ItemKind;
  minutes: number;
  /** مراجعة تُعرض بخطوات الدرس الخمس كاملة، لمقطع يحتاج إعادة دراسة */
  full?: boolean;
}

export interface Estimates {
  /** دقائق المراجعة الواحدة */
  review: number;
  /** دقائق الدرس الجديد */
  fresh: number;
}

export const DEFAULT_ESTIMATES: Estimates = { review: 3, fresh: 15 };
/** لا درس جديد إذا تجاوزت المراجعات المستحقة هذا العدد */
export const MAX_DUE_FOR_NEW = 10;
/** سقف الدروس الجديدة في الجلسة الواحدة مهما طال الوقت */
export const MAX_NEW_PER_SESSION = 4;

interface PlanInput {
  /** معرّفات الدروس بترتيب المسار */
  lessonIds: string[];
  progress: Map<string, ReviewState>;
  today: string;
  minutes: number;
  estimates?: Estimates;
}

export function planSession({
  lessonIds,
  progress,
  today,
  minutes,
  estimates = DEFAULT_ESTIMATES,
}: PlanInput): PlanItem[] {
  const order = new Map(lessonIds.map((id, i) => [id, i]));
  const pos = (id: string) => order.get(id) ?? Number.MAX_SAFE_INTEGER;
  const learned = lessonIds.filter((id) => progress.has(id));
  const unlearned = lessonIds.filter((id) => !progress.has(id));

  const items: PlanItem[] = [];
  let remaining = Math.max(0, minutes);

  // 1. المراجعات المستحقة، الأشد تأخرًا أولًا
  const due = learned
    .filter((id) => progress.get(id)!.due <= today)
    .sort((a, b) => progress.get(a)!.due.localeCompare(progress.get(b)!.due) || pos(a) - pos(b));
  for (const id of due) {
    if (items.length > 0 && remaining < estimates.review) break;
    items.push({ lessonId: id, kind: 'review', minutes: estimates.review });
    remaining -= estimates.review;
  }

  // 2. الدروس الجديدة، إن لم تتراكم المراجعات
  if (due.length <= MAX_DUE_FOR_NEW) {
    const n = Math.min(Math.floor(remaining / estimates.fresh), MAX_NEW_PER_SESSION, unlearned.length);
    for (let i = 0; i < n; i++) {
      items.push({ lessonId: unlearned[i], kind: 'new', minutes: estimates.fresh });
      remaining -= estimates.fresh;
    }
  }

  // 3. ما بقي من الوقت لأضعف المقاطع: أقل إتقانًا ثم أقدم مراجعة
  const planned = new Set(items.map((i) => i.lessonId));
  const weakest = learned
    .filter((id) => !planned.has(id))
    .sort((a, b) => {
      const A = progress.get(a)!;
      const B = progress.get(b)!;
      return A.mastery - B.mastery || A.last.localeCompare(B.last) || pos(a) - pos(b);
    });
  for (const id of weakest) {
    if (remaining < estimates.review) break;
    items.push({ lessonId: id, kind: 'extra', minutes: estimates.review });
    remaining -= estimates.review;
  }

  // لا تخرج الجلسة فارغة ما دام هناك ما يُعمل
  if (items.length === 0) {
    if (weakest.length > 0) items.push({ lessonId: weakest[0], kind: 'extra', minutes: estimates.review });
    else if (unlearned.length > 0) items.push({ lessonId: unlearned[0], kind: 'new', minutes: estimates.fresh });
  }
  return items;
}

export const planMinutes = (items: PlanItem[]): number => items.reduce((n, i) => n + i.minutes, 0);

/**
 * يعدّل التقديرات من مدد المستخدم الفعلية بعد 10 عيّنات من النوع نفسه،
 * بمتوسط آخر 30 عيّنة، ضمن حدود معقولة.
 */
export function estimatesFrom(samples: { kind: string; seconds: number }[]): Estimates {
  const avg = (kinds: string[], fallback: number, lo: number, hi: number) => {
    const xs = samples.filter((s) => kinds.includes(s.kind) && s.seconds > 0).slice(-30);
    if (xs.length < 10) return fallback;
    const m = xs.reduce((n, s) => n + s.seconds, 0) / xs.length / 60;
    return Math.min(hi, Math.max(lo, Math.round(m)));
  };
  return {
    review: avg(['review', 'extra'], DEFAULT_ESTIMATES.review, 1, 10),
    fresh: avg(['new'], DEFAULT_ESTIMATES.fresh, 5, 40),
  };
}
