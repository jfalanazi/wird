import { ar } from '../lib/arabic';
import { lessonRange, lessonTitle } from '../lib/lesson';
import { LESSONS } from '../data';
import type { ProgressItem } from '../db';

export function Path({ progress, today }: { progress: ProgressItem[]; today: string }) {
  const byId = new Map(progress.map((p) => [p.lessonId, p]));
  const nextNew = LESSONS.find((l) => !byId.has(l.id));
  let lastSid: number | null = null;

  return (
    <div className="card">
      <div className="eyebrow">جزء عمّ — من الناس صعودًا إلى النبأ</div>
      <p className="tiny muted">
        {ar(LESSONS.length)} درسًا. كل درس يدخل خطة المراجعة المتباعدة فور إتمامه.
      </p>
      {LESSONS.map((l, i) => {
        const it = byId.get(l.id);
        const due = !!it && it.due <= today;
        const isNext = nextNew?.id === l.id;
        const cls = due ? 'due' : it ? 'done' : isNext ? 'next' : '';
        const sub = it
          ? due
            ? `مستحقّة اليوم · تكرار ${ar(it.reps)}`
            : `المراجعة ${ar(it.due)} · تكرار ${ar(it.reps)} · إتقان ${ar(it.mastery)}`
          : isNext
            ? 'التالي'
            : 'لم يبدأ';
        const head = l.sid !== lastSid;
        lastSid = l.sid;
        return (
          <div key={l.id}>
            {head && <div className="stagehead">سورة {l.name}</div>}
            <div className={`node ${cls}`}>
              <div className="dot">{it ? (due ? '!' : '✓') : ar(i + 1)}</div>
              <div style={{ minWidth: 0 }}>
                <h4>{lessonTitle(l)}</h4>
                <div className="tiny">
                  {lessonRange(l)} · {sub}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
