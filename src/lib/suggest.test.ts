import { describe, expect, it } from 'vitest';
import { addDays } from './dates';
import { suggest, type SuggestActivity, type SuggestInput } from './suggest';

const TODAY = '2026-11-20';
const d = (back: number) => addDays(TODAY, -back);
const act = (back: number, over: Partial<SuggestActivity> = {}): SuggestActivity => ({
  day: d(back), lessonId: 'l1', kind: 'review', seconds: 300, mastery: 4, ...over,
});
const base = (over: Partial<SuggestInput> = {}): SuggestInput => ({
  progress: [{ lessonId: 'l1', due: d(-3) }], activity: [], today: TODAY, dailyMin: 5, totalLessons: 69, ...over,
});
const kinds = (i: SuggestInput) => suggest(i).map((s) => s.kind);

describe('اقتراحات المساعد', () => {
  it('لا اقتراح لمستخدم جديد بلا سجل', () => {
    expect(suggest(base({ progress: [] }))).toEqual([]);
  });

  it('لا اقتراح حين يسير كل شيء على ما يرام', () => {
    expect(suggest(base({ activity: [act(1), act(2), act(3)] }))).toEqual([]);
  });

  it('العودة بعد انقطاع ثلاثة أيام فأكثر', () => {
    expect(suggest(base({ activity: [act(4)] }))).toEqual([{ kind: 'comeback', days: 3 }]);
    expect(kinds(base({ activity: [act(3)] }))).not.toContain('comeback');
  });

  it('لا تُعرض العودة بعد أن يبدأ اليوم', () => {
    expect(kinds(base({ activity: [act(6), act(0)] }))).not.toContain('comeback');
  });

  it('تراكم المراجعات فوق حد منع الجديد', () => {
    const progress = Array.from({ length: 11 }, (_, i) => ({ lessonId: `l${i}`, due: d(1) }));
    expect(suggest(base({ progress, activity: [act(1)] }))[0]).toEqual({ kind: 'backlog', due: 11 });
    expect(kinds(base({ progress: progress.slice(0, 10), activity: [act(1)] }))).not.toContain('backlog');
  });

  it('أضعف مقطع: تقييم ضعيف مرتين خلال شهر', () => {
    const activity = [
      act(1, { lessonId: 'l2', mastery: 2 }), act(5, { lessonId: 'l2', mastery: 1 }),
      act(2, { lessonId: 'l1', mastery: 2 }), act(1),
    ];
    const progress = [{ lessonId: 'l1', due: d(-1) }, { lessonId: 'l2', due: d(-1) }];
    expect(suggest(base({ progress, activity }))).toEqual([{ kind: 'weak', lessonId: 'l2', times: 2 }]);
  });

  it('التقييم الضعيف القديم أو لمقطع حُذف لا يُحسب', () => {
    const old = [act(40, { mastery: 1 }), act(35, { mastery: 1 }), act(1)];
    expect(kinds(base({ activity: old }))).not.toContain('weak');
    const gone = [act(1, { lessonId: 'x', mastery: 1 }), act(2, { lessonId: 'x', mastery: 1 })];
    expect(kinds(base({ activity: gone }))).not.toContain('weak');
  });

  it('يقترح خفض الحد الأدنى لمن يحاول ولا يبلغه', () => {
    const activity = [1, 2, 3, 4, 5].map((b) => act(b, { seconds: 240 }));
    expect(suggest(base({ dailyMin: 15, activity }))).toContainEqual({ kind: 'lowerMin', missed: 7, to: 10 });
  });

  it('لا يقترح الخفض لمن انقطع، ولا عند أدنى حد', () => {
    expect(kinds(base({ dailyMin: 15, activity: [act(1, { seconds: 60 })] }))).not.toContain('lowerMin');
    const activity = [1, 2, 3, 4, 5].map((b) => act(b, { seconds: 60 }));
    expect(kinds(base({ dailyMin: 5, activity }))).not.toContain('lowerMin');
  });

  it('يقترح رفع الحد لمن ينجز ضعفه سبعة أيام متتالية', () => {
    const activity = [1, 2, 3, 4, 5, 6, 7].map((b) => act(b, { seconds: 1200 }));
    expect(suggest(base({ dailyMin: 10, activity }))).toContainEqual({ kind: 'raiseMin', avgMin: 20, to: 15 });
    expect(kinds(base({ dailyMin: 10, activity: activity.slice(1) }))).not.toContain('raiseMin');
    expect(kinds(base({ dailyMin: 30, activity }))).not.toContain('raiseMin');
  });

  it('المعدل وموعد الختم بعد أسبوعين من السجل', () => {
    const activity = [act(13, { kind: 'new' }), act(9, { kind: 'new' }), act(4, { kind: 'new' }), act(1, { kind: 'new' })];
    const progress = Array.from({ length: 9 }, (_, i) => ({ lessonId: `l${i}`, due: d(-2) }));
    expect(suggest(base({ progress, activity }))).toEqual([{ kind: 'pace', perWeek: 2, weeksLeft: 30 }]);
  });

  it('لا معدل قبل أسبوعين، ولا بعد إتمام كل الدروس', () => {
    const early = [act(6, { kind: 'new' }), act(1, { kind: 'new' })];
    expect(kinds(base({ activity: early }))).not.toContain('pace');
    const activity = [act(13, { kind: 'new' }), act(1, { kind: 'new' })];
    expect(kinds(base({ activity, totalLessons: 1 }))).not.toContain('pace');
  });

  it('الأيام المنقولة بلا تفاصيل لا تدخل في المعدل ولا التقييم', () => {
    const activity = [act(13, { kind: 'imported', mastery: 1 }), act(2, { kind: 'imported', mastery: 1 }), act(1)];
    expect(suggest(base({ activity }))).toEqual([]);
  });

  it('يُعرض أهم اقتراحين فقط، بالأولوية', () => {
    const progress = Array.from({ length: 12 }, (_, i) => ({ lessonId: `l${i}`, due: d(1) }));
    const activity = [act(8, { mastery: 1 }), act(6, { mastery: 1 })];
    expect(kinds(base({ progress, activity }))).toEqual(['comeback', 'backlog']);
  });
});
