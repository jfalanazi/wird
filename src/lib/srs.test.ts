import { describe, expect, it } from 'vitest';
import { INTERVALS, isDue, review, type ReviewState } from './srs';

const T = '2026-11-11';

describe('review', () => {
  it('أول إتمام يجدول المراجعة في الغد مهما كان التقييم', () => {
    for (const m of [1, 3, 5] as const) {
      const r = review(undefined, m, T);
      expect(r).toMatchObject({ stage: 0, due: '2026-11-12', last: T, reps: 1, mastery: m });
    }
  });

  it('إتقان 4 أو 5 ينقل للفاصل التالي', () => {
    const prev: ReviewState = { stage: 0, due: T, last: '2026-11-10', reps: 1, mastery: 4 };
    expect(review(prev, 4, T)).toMatchObject({ stage: 1, due: '2026-11-14', reps: 2 });
    expect(review({ ...prev, stage: 2 }, 5, T)).toMatchObject({ stage: 3, due: '2026-11-26' });
  });

  it('إتقان 3 يبقي الفاصل كما هو', () => {
    const prev: ReviewState = { stage: 3, due: T, last: '2026-10-27', reps: 4, mastery: 4 };
    expect(review(prev, 3, T)).toMatchObject({ stage: 3, due: '2026-11-26', reps: 5 });
  });

  it('إتقان 1 أو 2 يعيد إلى يوم واحد', () => {
    const prev: ReviewState = { stage: 5, due: T, last: '2026-09-12', reps: 7, mastery: 5 };
    expect(review(prev, 2, T)).toMatchObject({ stage: 0, due: '2026-11-12' });
    expect(review(prev, 1, T)).toMatchObject({ stage: 0, due: '2026-11-12' });
  });

  it('لا يتجاوز آخر فاصل', () => {
    const last = INTERVALS.length - 1;
    const prev: ReviewState = { stage: last, due: T, last: '2026-07-14', reps: 9, mastery: 5 };
    expect(review(prev, 5, T)).toMatchObject({ stage: last, due: '2027-03-11' });
  });

  it('الاستحقاق يشمل يومه وما قبله', () => {
    const s: ReviewState = { stage: 0, due: T, last: '2026-11-10', reps: 1, mastery: 4 };
    expect(isDue(s, T)).toBe(true);
    expect(isDue(s, '2026-11-10')).toBe(false);
    expect(isDue(s, '2026-12-01')).toBe(true);
  });
});
