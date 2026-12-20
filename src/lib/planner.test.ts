import { describe, expect, it } from 'vitest';
import { estimatesFrom, planMinutes, planSession } from './planner';
import type { ReviewState } from './srs';

const T = '2026-11-12';
const ids = Array.from({ length: 30 }, (_, i) => `L${String(i + 1).padStart(2, '0')}`);
const st = (due: string, mastery = 4, last = '2026-11-01'): ReviewState => ({
  stage: 1, due, last, reps: 1, mastery: mastery as ReviewState['mastery'],
});
const plan = (progress: Map<string, ReviewState>, minutes: number) =>
  planSession({ lessonIds: ids, progress, today: T, minutes });
const kinds = (p: ReturnType<typeof plan>) => p.map((i) => `${i.kind}:${i.lessonId}`);

describe('planSession', () => {
  it('مستخدم جديد بخمس دقائق يحصل على أول درس ولا تخرج الجلسة فارغة', () => {
    expect(kinds(plan(new Map(), 5))).toEqual(['new:L01']);
  });

  it('مستخدم جديد بثلاثين دقيقة: درسان جديدان', () => {
    expect(kinds(plan(new Map(), 30))).toEqual(['new:L01', 'new:L02']);
  });

  it('المراجعات المستحقة أولًا، الأشد تأخرًا قبل غيرها', () => {
    const p = new Map([
      ['L01', st('2026-11-12')],
      ['L02', st('2026-11-05')],
      ['L03', st('2026-11-10')],
      ['L04', st('2026-12-01')],
    ]);
    expect(kinds(plan(p, 9))).toEqual(['review:L02', 'review:L03', 'review:L01']);
  });

  it('خمس دقائق تكفي مراجعة واحدة فقط', () => {
    const p = new Map([['L01', st(T)], ['L02', st(T)], ['L03', st(T)]]);
    expect(kinds(plan(p, 5))).toEqual(['review:L01']);
  });

  it('بعد المراجعات يُضاف درس جديد إن بقي 15 دقيقة', () => {
    const p = new Map([['L01', st(T)], ['L02', st(T)]]);
    expect(kinds(plan(p, 21))).toEqual(['review:L01', 'review:L02', 'new:L03']);
    // 14 دقيقة باقية لا تكفي درسًا جديدًا، ولا مقاطع أخرى للمراجعة الإضافية
    expect(kinds(plan(p, 20))).toEqual(['review:L01', 'review:L02']);
  });

  it('لا درس جديد إذا تجاوزت المراجعات المستحقة عشرة', () => {
    const p = new Map(ids.slice(0, 11).map((id) => [id, st(T)] as const));
    const out = plan(p, 120);
    expect(out.filter((i) => i.kind === 'new')).toEqual([]);
    expect(out.filter((i) => i.kind === 'review').length).toBe(11);
  });

  it('عشر مراجعات مستحقة بالضبط تسمح بدرس جديد', () => {
    const p = new Map(ids.slice(0, 10).map((id) => [id, st(T)] as const));
    expect(plan(p, 60).filter((i) => i.kind === 'new').length).toBe(2);
  });

  it('جلسة طويلة: سقف أربعة دروس جديدة والباقي لأضعف المقاطع', () => {
    const p = new Map([
      ['L01', st('2026-12-01', 5, '2026-11-10')],
      ['L02', st('2026-12-01', 2, '2026-11-10')],
      ['L03', st('2026-12-01', 2, '2026-11-03')],
    ]);
    const out = plan(p, 180);
    expect(out.filter((i) => i.kind === 'new').map((i) => i.lessonId)).toEqual(['L04', 'L05', 'L06', 'L07']);
    expect(out.filter((i) => i.kind === 'extra').map((i) => i.lessonId)).toEqual(['L03', 'L02', 'L01']);
  });

  it('لا يتكرر مقطع في الخطة، والمدة لا تتجاوز الوقت إلا عند أول عنصر', () => {
    const p = new Map(ids.slice(0, 8).map((id, i) => [id, st(i % 2 ? T : '2026-12-01', (i % 5) + 1)] as const));
    for (const m of [5, 15, 30, 60, 120]) {
      const out = plan(p, m);
      expect(new Set(out.map((i) => i.lessonId)).size).toBe(out.length);
      if (out.length > 1) expect(planMinutes(out)).toBeLessThanOrEqual(m);
    }
  });

  it('لا شيء مستحق ولا وقت لدرس: مراجعة أضعف مقطع', () => {
    const p = new Map([['L01', st('2026-12-01', 5)], ['L02', st('2026-12-01', 1)]]);
    expect(kinds(plan(p, 5))).toEqual(['extra:L02']);
  });

  it('انتهى المسار ولا شيء مستحق: جلسة فارغة فقط إن لم يبق ما يُراجع', () => {
    expect(planSession({ lessonIds: [], progress: new Map(), today: T, minutes: 30 })).toEqual([]);
  });
});

describe('estimatesFrom', () => {
  it('يبقى على الافتراضي قبل عشر عيّنات', () => {
    const s = Array.from({ length: 9 }, () => ({ kind: 'review', seconds: 600 }));
    expect(estimatesFrom(s)).toEqual({ review: 3, fresh: 15 });
  });

  it('يتبع متوسط المستخدم بعد عشر عيّنات، ضمن الحدود', () => {
    const r = Array.from({ length: 10 }, () => ({ kind: 'review', seconds: 300 }));
    const n = Array.from({ length: 10 }, () => ({ kind: 'new', seconds: 3 * 3600 }));
    expect(estimatesFrom([...r, ...n])).toEqual({ review: 5, fresh: 40 });
  });
});
