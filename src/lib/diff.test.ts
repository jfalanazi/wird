import { describe, expect, it } from 'vitest';
import { diffVerses } from './diff';
import { SIMILAR, verse } from '../data';

// النصوص تُقرأ من المصحف بالمرجع، ولا تُكتب في الاختبار
const marked = (ws: { text: string; diff: boolean }[]) => ws.filter((w) => w.diff).length;

describe('diffVerses', () => {
  it('الفلق 1 والناس 1: الفرق في الكلمة الأخيرة فقط', () => {
    const d = diffVerses(verse({ s: 113, v: 1 }), verse({ s: 114, v: 1 }));
    expect(d.same).toBe(false);
    expect(marked(d.a)).toBe(1);
    expect(marked(d.b)).toBe(1);
    expect(d.a.at(-1)!.diff).toBe(true);
    expect(d.b.at(-1)!.diff).toBe(true);
  });

  it('الكافرون 3 و5 متطابقتان بلا تمييز', () => {
    const d = diffVerses(verse({ s: 109, v: 3 }), verse({ s: 109, v: 5 }));
    expect(d.same).toBe(true);
    expect(marked(d.a) + marked(d.b)).toBe(0);
  });

  it('الشرح 5 و6: الفرق في الكلمة الأولى فقط', () => {
    const d = diffVerses(verse({ s: 94, v: 5 }), verse({ s: 94, v: 6 }));
    expect(d.same).toBe(false);
    expect(d.a[0].diff).toBe(true);
    expect(marked(d.a)).toBe(1);
    expect(marked(d.b)).toBe(1);
  });

  it('لا يغيّر النص الأصلي لأي زوج', () => {
    for (const p of SIMILAR) {
      const a = verse(p.a);
      const b = verse(p.b);
      const d = diffVerses(a, b);
      expect(d.a.map((w) => w.text).join(' ')).toBe(a);
      expect(d.b.map((w) => w.text).join(' ')).toBe(b);
    }
  });
});
