import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, todayIn } from './dates';

describe('dates', () => {
  it('يجمع الأيام عبر نهاية الشهر والسنة', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('يحسب اليوم بمنطقة المستخدم لا بتوقيت الخادم', () => {
    // 21:30 UTC = 00:30 اليوم التالي في الرياض
    const now = new Date('2026-11-11T21:30:00Z');
    expect(todayIn('Asia/Riyadh', now)).toBe('2026-11-12');
    expect(todayIn('UTC', now)).toBe('2026-11-11');
  });

  it('الفرق بالأيام', () => {
    expect(daysBetween('2026-11-11', '2026-11-14')).toBe(3);
    expect(daysBetween('2026-11-14', '2026-11-11')).toBe(-3);
  });
});
