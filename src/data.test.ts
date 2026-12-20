import { describe, expect, it } from 'vitest';
import { LESSONS, QURAN, SIMILAR, TEACHER, verse } from './data';

describe('سلامة المحتوى', () => {
  it('جزء عمّ كاملًا: 37 سورة و564 آية', () => {
    const ids = Object.keys(QURAN).map(Number);
    expect(ids.length).toBe(37);
    expect(Math.min(...ids)).toBe(78);
    expect(Math.max(...ids)).toBe(114);
    expect(Object.values(QURAN).reduce((n, s) => n + s.v.length, 0)).toBe(564);
    for (const s of Object.values(QURAN)) expect(s.v.length).toBe(s.count);
  });

  it('كل آية مغطاة بدرس واحد بالضبط', () => {
    const seen = new Map<string, number>();
    for (const l of LESSONS) {
      for (let v = l.from; v <= l.to; v++) {
        const k = `${l.sid}:${v}`;
        seen.set(k, (seen.get(k) ?? 0) + 1);
      }
    }
    expect(seen.size).toBe(564);
    expect([...seen.values()].every((n) => n === 1)).toBe(true);
  });

  it('معرّفات الدروس فريدة', () => {
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
  });

  it('لكل سورة محتوى معلم', () => {
    for (const sid of Object.keys(QURAN)) {
      const t = TEACHER[sid];
      expect(t, `سورة ${sid}`).toBeDefined();
      expect(t.theme.length).toBeGreaterThan(0);
      expect(t.tadabbur.length).toBeGreaterThan(0);
      expect(t.tajweed.length).toBeGreaterThan(0);
    }
  });

  it('مراجع المتشابهات تشير إلى آيات موجودة', () => {
    for (const p of SIMILAR) {
      expect(() => verse(p.a)).not.toThrow();
      expect(() => verse(p.b)).not.toThrow();
    }
  });
});
