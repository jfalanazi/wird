import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DAYS, MINUTES, SEGMENTS, ar, count } from '../lib/arabic';
import type { Mastery } from '../lib/srs';
import { estimatesFrom, planMinutes, planSession, type PlanItem } from '../lib/planner';
import type { Streak } from '../lib/streak';
import { suggest, type Suggestion } from '../lib/suggest';
import { LESSONS, lessonById } from '../data';
import {
  SELF, addJournalEntry, clearActiveSession, completeLesson, db, getActiveSession, saveActiveSession,
  updateJournalEntry, type ActiveSession, type ProgressItem, type Settings,
} from '../db';
import { LessonRunner } from '../components/LessonRunner';
import { Drive, type DriveItem } from './Drive';

const PRESETS = [5, 15, 30, 60];
const LESSON_IDS = LESSONS.map((l) => l.id);

interface Summary {
  done: number;
  planned: number;
  seconds: number;
  /** اليومية التي أُنشئت لهذه الجلسة */
  journalId: number;
}

interface Props {
  progress: ProgressItem[];
  today: string;
  settings: Settings;
  streak: Streak;
  onToast: (msg: string) => void;
}

/** نص الاقتراح وسببه من الأرقام */
function suggestionText(s: Suggestion): { title: string; why: string } {
  switch (s.kind) {
    case 'comeback':
      return {
        title: 'ابدأ بمراجعة قصيرة، ولا تأخذ درسًا جديدًا اليوم.',
        why: `انقطعت ${count(s.days, DAYS)}، والمراجعة أولًا تعيد ما بدأ يضعف.`,
      };
    case 'backlog':
      return {
        title: 'خصّص جلساتك القادمة للمراجعة حتى ينزل المتراكم.',
        why: `عليك ${ar(s.due)} مراجعة مستحقّة، والدروس الجديدة تتوقف فوق ${ar(10)}.`,
      };
    case 'weak': {
      const l = lessonById(s.lessonId);
      const name = l ? `${l.name}${l.part ? ` ${ar(l.part)}` : ''}` : 'مقطع';
      return {
        title: `ادرس مقطع «${name}» من جديد بخطواته الخمس.`,
        why: `قيّمته ضعيفًا ${ar(s.times)} مرات هذا الشهر، والتسميع وحده لم يثبّته.`,
      };
    }
    case 'lowerMin':
      return {
        title: `اجعل حدّك الأدنى ${ar(s.to)} دقائق.`,
        why: `لم تبلغ الحد الحالي في ${ar(s.missed)} من آخر ${ar(7)} أيام مع أنك حاولت. حدّ تبلغه كل يوم خير من حدّ يكسر السلسلة.`,
      };
    case 'raiseMin':
      return {
        title: `ارفع حدّك الأدنى إلى ${ar(s.to)} دقيقة.`,
        why: `أنجزت نحو ${ar(s.avgMin)} دقيقة يوميًا سبعة أيام متتالية، أي ضعف حدّك الحالي.`,
      };
    case 'pace':
      return {
        title: `بمعدلك الحالي تتم جزء عمّ خلال نحو ${ar(s.weeksLeft)} أسبوعًا.`,
        why: `أخذت ${ar(s.perWeek)} درسًا جديدًا في الأسبوع خلال آخر أسبوعين.`,
      };
  }
}

function describePlan(items: PlanItem[]): string {
  const n = (k: PlanItem['kind']) => items.filter((i) => i.kind === k).length;
  const parts = [];
  if (n('review')) parts.push(`${ar(n('review'))} مراجعة مستحقّة`);
  if (n('new')) parts.push(n('new') === 1 ? 'درس جديد' : `${ar(n('new'))} دروس جديدة`);
  if (n('extra')) parts.push(`${ar(n('extra'))} مراجعة إضافية`);
  return parts.join(' · ');
}

export function Today({ progress, today, settings, streak, onToast }: Props) {
  const [minutes, setMinutes] = useState(15);
  const [custom, setCustom] = useState('');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [struggled, setStruggled] = useState('');
  const [reflection, setReflection] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);
  const [drive, setDrive] = useState<DriveItem[] | null>(null);

  // undefined = لم يُحمَّل بعد، null = لا جلسة
  const stored = useLiveQuery(async () => (await getActiveSession()) ?? null, []);
  const samples = useLiveQuery(
    () => db.activity.where('participantId').equals(SELF).toArray(),
    [],
  );

  const byId = useMemo(() => new Map(progress.map((p) => [p.lessonId, p])), [progress]);
  const estimates = useMemo(() => estimatesFrom(samples ?? []), [samples]);
  const suggestions = useMemo(
    () =>
      suggest({
        progress,
        activity: samples ?? [],
        today,
        dailyMin: settings.dailyMin,
        totalLessons: LESSONS.length,
      }),
    [progress, samples, today, settings.dailyMin],
  );
  const plan = useMemo(
    () => planSession({ lessonIds: LESSON_IDS, progress: byId, today, minutes, estimates }),
    [byId, today, minutes, estimates],
  );

  if (stored === undefined) return <div className="empty">جاري التحميل…</div>;

  // تُستكمل جلسة اليوم، أو جلسة بدأت قبل أقل من ست ساعات وعبرت منتصف الليل.
  // ولا تُستكمل جلسة تشير إلى مقطع لم يعد في المسار.
  const fresh = !!stored && (stored.day === today || Date.now() - stored.startedAt < 6 * 3600 * 1000);
  const session =
    stored && fresh && stored.index < stored.items.length &&
    lessonById(stored.items[stored.index].lessonId)
      ? stored
      : null;
  const dueCount = progress.filter((p) => p.due <= today).length;
  const nextNew = LESSONS.find((l) => !byId.has(l.id));

  const start = async () => {
    if (plan.length === 0) return;
    setSummary(null);
    await saveActiveSession({
      day: today, plannedMin: minutes, items: plan, index: 0, doneSeconds: 0, startedAt: Date.now(),
    });
    window.scrollTo(0, 0);
  };

  /** جلسة من مقطع واحد يُعاد درسه كاملًا، ويُسجَّل مراجعةً لا درسًا جديدًا */
  const restudy = async (lessonId: string) => {
    setSummary(null);
    await saveActiveSession({
      day: today,
      plannedMin: estimates.fresh,
      items: [{ lessonId, kind: 'review', minutes: estimates.fresh, full: true }],
      index: 0,
      doneSeconds: 0,
      startedAt: Date.now(),
    });
    window.scrollTo(0, 0);
  };

  const end = async (s: ActiveSession) => {
    await clearActiveSession();
    const done = s.done ?? [];
    if (done.length > 0) {
      // كل جلسة منجزة تُسجَّل في اليوميات تلقائيًا، والملاحظتان اختياريتان
      const journalId = await addJournalEntry({
        day: today, done, seconds: s.doneSeconds, struggled: '', reflection: '',
      });
      setStruggled('');
      setReflection('');
      setNoteSaved(false);
      setSummary({ done: done.length, planned: s.items.length, seconds: s.doneSeconds, journalId });
    }
    window.scrollTo(0, 0);
  };

  const onItemDone = async (s: ActiveSession, mastery: Mastery, seconds: number) => {
    const item = s.items[s.index];
    try {
      await completeLesson(item.lessonId, mastery, today, item.kind, seconds);
    } catch (e) {
      onToast('تعذّر الحفظ. حاول مرة أخرى.');
      throw e;
    }
    const next: ActiveSession = {
      ...s,
      index: s.index + 1,
      doneSeconds: s.doneSeconds + seconds,
      done: [...(s.done ?? []), { lessonId: item.lessonId, kind: item.kind, mastery }],
    };
    if (next.index >= next.items.length) {
      await end(next);
      onToast('أتممت الجلسة');
    } else {
      await saveActiveSession(next);
      window.scrollTo(0, 0);
    }
  };

  /**
   * طابور وضع الطريق: مراجعات الخطة أولًا، وإلا أضعف المحفوظ،
   * وإلا تهيئة سمعية للدرس القادم لمن لم يحفظ شيئًا بعد.
   */
  const driveQueue = (): DriveItem[] => {
    const reviews = plan.filter((i) => i.kind !== 'new');
    if (reviews.length > 0) return reviews.map((i) => ({ lessonId: i.lessonId, kind: i.kind, mode: 'recall' }));
    const weakest = [...progress]
      .sort((a, b) => a.mastery - b.mastery || a.last.localeCompare(b.last))
      .slice(0, 3);
    if (weakest.length > 0) return weakest.map((p) => ({ lessonId: p.lessonId, kind: 'extra', mode: 'recall' }));
    return nextNew ? [{ lessonId: nextNew.id, kind: 'listen', mode: 'repeat' }] : [];
  };

  if (drive) {
    return <Drive items={drive} today={today} onExit={() => setDrive(null)} onToast={onToast} />;
  }

  /* ---------- جلسة جارية ---------- */
  if (session) {
    const item = session.items[session.index];
    const lesson = lessonById(item.lessonId)!;
    const left = planMinutes(session.items.slice(session.index));
    return (
      <>
        <div className="card flat tight">
          <div className="sessbar">
            <span className="tiny">
              المقطع {ar(session.index + 1)} من {ar(session.items.length)} · بقي نحو {ar(left)} دقيقة
            </span>
            <button className="chip" onClick={() => end(session)}>
              إنهاء الجلسة
            </button>
          </div>
          <div className="steprail" style={{ margin: '9px 0 0' }}>
            {session.items.map((_, i) => (
              <div key={i} className={i < session.index ? 'done' : i === session.index ? 'now' : ''} />
            ))}
          </div>
        </div>
        <LessonRunner
          key={`${session.startedAt}-${session.index}`}
          lesson={lesson}
          kind={item.full ? 'new' : item.kind}
          onDone={(m, sec) => onItemDone(session, m, sec)}
        />
      </>
    );
  }

  /* ---------- لا جلسة: ملخص الجلسة السابقة ثم سؤال الوقت ---------- */
  const minLabel =
    settings.dailyMin <= 5 ? 'مراجعة واحدة أو درس' : `${ar(settings.dailyMin)} دقيقة من العمل`;

  return (
    <>
      {summary && (
        <div className="card">
          <div className="eyebrow">انتهت الجلسة</div>
          <div className="lesshead">
            <b>
              {count(summary.done, SEGMENTS)} في {count(Math.max(1, Math.round(summary.seconds / 60)), MINUTES)}
            </b>
          </div>
          <p className="tiny muted">
            {summary.done < summary.planned && `أنجزت ${ar(summary.done)} من ${ar(summary.planned)} في الخطة. `}
            {streak.todayDone ? `ورد اليوم محقَّق، وسلسلتك ${count(streak.count, DAYS)}.` : ''}
          </p>
          <div className="sep" />
          <div className="eyebrow">ليومياتك · اختياري</div>
          <div className="field" style={{ marginTop: 6 }}>
            <label htmlFor="j-struggled">أين تعثّرت؟</label>
            <textarea
              id="j-struggled"
              value={struggled}
              maxLength={2000}
              placeholder="آية نسيتها، موضع اختلط عليك…"
              onChange={(e) => {
                setStruggled(e.target.value);
                setNoteSaved(false);
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="j-reflection">خاطرة تدبّر</label>
            <textarea
              id="j-reflection"
              value={reflection}
              maxLength={2000}
              placeholder="معنى وقفت عنده اليوم…"
              onChange={(e) => {
                setReflection(e.target.value);
                setNoteSaved(false);
              }}
            />
          </div>
          <div className="row tightrow">
            <button
              className="btn quiet"
              id="save-journal"
              disabled={noteSaved || (!struggled.trim() && !reflection.trim())}
              onClick={async () => {
                await updateJournalEntry(summary.journalId, {
                  struggled: struggled.trim(),
                  reflection: reflection.trim(),
                });
                setNoteSaved(true);
                onToast('حُفظت في يومياتك');
              }}
            >
              {noteSaved ? 'حُفظت' : 'حفظ في اليوميات'}
            </button>
          </div>
        </div>
      )}

      <div className="card">
        <div className="eyebrow">جلسة جديدة</div>
        <div className="lesshead">
          <b>كم معك من الوقت؟</b>
        </div>
        <div className="timegrid">
          {PRESETS.map((m) => (
            <button
              key={m}
              aria-pressed={minutes === m && !custom}
              className={`timebtn ${minutes === m && !custom ? 'sel' : ''}`}
              onClick={() => {
                setMinutes(m);
                setCustom('');
              }}
            >
              <b>{ar(m)}</b>
              <span>دقيقة</span>
            </button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="custom-min">أو مدة أخرى بالدقائق</label>
          <input
            id="custom-min"
            type="text"
            inputMode="numeric"
            placeholder="مثلًا ٩٠ أو ١٢٠"
            value={custom}
            onChange={(e) => {
              // يقبل الأرقام الهندية واللاتينية
              const raw = e.target.value.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
              const digits = raw.replace(/\D/g, '').slice(0, 3);
              setCustom(digits ? ar(digits) : '');
              const n = Number(digits);
              // مسح الحقل يعيد المدة الافتراضية، فلا تبقى مدة بلا زر مظلَّل
              setMinutes(n >= 1 ? Math.min(n, 600) : 15);
            }}
          />
        </div>

        <div className="sep" />
        {plan.length > 0 ? (
          <>
            <div className="eyebrow">خطة الجلسة · نحو {ar(planMinutes(plan))} دقيقة</div>
            <p className="t13">{describePlan(plan)}</p>
            <div className="chips">
              {plan.slice(0, 8).map((i) => {
                const l = lessonById(i.lessonId);
                return (
                  <span key={i.lessonId} className={`chip ${i.kind === 'new' ? 'on' : ''}`}>
                    {l?.name}
                    {l?.part ? ` ${ar(l.part)}` : ''}
                  </span>
                );
              })}
              {plan.length > 8 && <span className="chip">+{ar(plan.length - 8)}</span>}
            </div>
            {planMinutes(plan) > minutes && (
              <p className="tiny muted" style={{ marginTop: 9 }}>
                أقصر ما يمكن عمله الآن يحتاج أكثر من وقتك. ابدأه وأنهِ الجلسة متى شئت.
              </p>
            )}
            <div className="row">
              <button className="btn" id="start-session" onClick={start}>
                ابدأ الجلسة
              </button>
              <button
                className="btn quiet"
                id="drive-open"
                onClick={() => {
                  const q = driveQueue();
                  if (q.length > 0) setDrive(q);
                }}
              >
                وضع الطريق
              </button>
            </div>
          </>
        ) : (
          <div className="empty">
            <h3>أتممت جزء عمّ</h3>
            <p className="tiny">لا دروس جديدة ولا مقاطع للمراجعة.</p>
          </div>
        )}
      </div>

      {suggestions.length > 0 && (
        <div className="card flat tight" id="suggestions">
          <div className="eyebrow">اقتراح من سجلّك</div>
          {suggestions.map((s) => {
            const t = suggestionText(s);
            return (
              <div key={s.kind} style={{ marginTop: 6 }}>
                <p className="t13">
                  <b>{t.title}</b> <span className="muted">{t.why}</span>
                </p>
                {s.kind === 'weak' && lessonById(s.lessonId) && (
                  <div className="row tightrow">
                    <button className="btn quiet" id="restudy" onClick={() => restudy(s.lessonId)}>
                      ادرسه الآن
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="card flat tight">
        <div className="eyebrow">حال اليوم</div>
        <p className="t13 muted">
          {streak.todayDone ? 'ورد اليوم محقَّق.' : `الحد الأدنى لم يتحقق بعد: ${minLabel}.`}{' '}
          {dueCount > 0 ? `المستحقّ للمراجعة: ${ar(dueCount)}.` : 'لا مراجعات مستحقّة.'}{' '}
          {nextNew ? `الدرس القادم: ${nextNew.name}${nextNew.part ? ` ${ar(nextNew.part)}` : ''}.` : ''}
        </p>
      </div>
    </>
  );
}
