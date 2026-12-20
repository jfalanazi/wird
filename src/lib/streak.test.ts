import { describe, expect, it } from 'vitest';
import { computeStreak, dayAchieved, type DayLog } from './streak';
import { addDays } from './dates';

const T = '2026-11-12';
const done: DayLog = { items: 1, seconds: 200 };
/** أيام منجزة بإزاحات سالبة عن اليوم: 0 = اليوم، 1 = أمس */
const logs = (...back: number[]) => new Map(back.map((k) => [addDays(T, -k), done] as const));

describe('dayAchieved', () => {
  it('عند الحد الافتراضي تكفي مراجعة واحدة', () => {
    expect(dayAchieved({ items: 1, seconds: 90 }, 5)).toBe(true);
    expect(dayAchieved({ items: 0, seconds: 900 }, 5)).toBe(false);
    expect(dayAchieved(undefined, 5)).toBe(false);
  });

  it('عند حد أعلى تلزم الدقائق', () => {
    expect(dayAchieved({ items: 2, seconds: 500 }, 15)).toBe(false);
    expect(dayAchieved({ items: 2, seconds: 900 }, 15)).toBe(true);
  });
});

describe('computeStreak', () => {
  it('أيام متتابعة حتى اليوم', () => {
    expect(computeStreak(logs(0, 1, 2), T, 5, true)).toEqual({ count: 3, todayDone: true });
  });

  it('اليوم الذي لم يُنجز بعد لا يكسر السلسلة', () => {
    expect(computeStreak(logs(1, 2, 3), T, 5, true)).toEqual({ count: 3, todayDone: false });
  });

  it('يوم سماح واحد يُتجاوز ولا يُحسب', () => {
    expect(computeStreak(logs(0, 1, 3, 4), T, 5, true).count).toBe(4);
  });

  it('يومان فائتان متتاليان يكسران السلسلة', () => {
    expect(computeStreak(logs(0, 1, 4, 5), T, 5, true).count).toBe(2);
  });

  it('يوما سماح في أسبوع واحد: الثاني يكسر', () => {
    expect(computeStreak(logs(0, 2, 4, 5), T, 5, true).count).toBe(2);
  });

  it('يوم سماح كل سبعة أيام يحفظ سلسلة طويلة', () => {
    // فائت عند الإزاحة 3 و10
    const back = [0, 1, 2, 4, 5, 6, 7, 8, 9, 11, 12];
    expect(computeStreak(logs(...back), T, 5, true).count).toBe(11);
  });

  it('بلا يوم سماح: أي يوم فائت يكسر', () => {
    expect(computeStreak(logs(0, 1, 3, 4), T, 5, false).count).toBe(2);
  });

  it('أمس فائت واليوم لم يُنجز: السلسلة حيّة بيوم السماح', () => {
    expect(computeStreak(logs(2, 3), T, 5, true)).toEqual({ count: 2, todayDone: false });
  });

  it('رفع الحد الأدنى لا يهدم الأيام الماضية', () => {
    // أيام ماضية أُنجزت بالحد الافتراضي، ثم رُفع الحد إلى 30 دقيقة
    expect(computeStreak(logs(1, 2, 3), T, 30, true)).toEqual({ count: 3, todayDone: false });
    expect(computeStreak(logs(0, 1, 2), T, 30, true)).toEqual({ count: 2, todayDone: false });
  });

  it('يوم ماضٍ لم يبلغ الحد الساري يومها لا يُحسب', () => {
    const m = logs(0, 2);
    m.set(addDays(T, -1), { items: 1, seconds: 200, min: 15 });
    expect(computeStreak(m, T, 5, false).count).toBe(1);
  });

  it('لا نشاط: صفر', () => {
    expect(computeStreak(new Map(), T, 5, true)).toEqual({ count: 0, todayDone: false });
  });
});
