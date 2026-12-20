import { useEffect, useRef, useState } from 'react';
import { ar } from '../lib/arabic';
import type { Mastery } from '../lib/srs';
import type { ItemKind } from '../lib/planner';
import { lessonRange, lessonTitle } from '../lib/lesson';
import { LESSONS, TEACHER, lessonVerses, similarFor, surah, type Lesson } from '../data';
import { Verses, type MaskLevel } from './Verses';
import { PairCard } from './PairCard';

type StepKey = 'tadabbur' | 'photo' | 'recall' | 'detail' | 'link';

const STEP_INFO: Record<StepKey, { title: string; hint: string }> = {
  tadabbur: { title: 'تدبّر', hint: 'افهم قبل أن تحفظ' },
  photo: { title: 'قراءة تصويرية', hint: '٦٠ ثانية بالعين' },
  recall: { title: 'استحضار', hint: 'من الذاكرة' },
  detail: { title: 'متشابهات وتجويد', hint: 'الفروق والأداء' },
  link: { title: 'الربط والتطبيق', hint: 'بالدرس القادم' },
};
const NEW_STEPS: StepKey[] = ['tadabbur', 'photo', 'recall', 'detail', 'link'];
/** المراجعة مختصرة: استحضار ثم تقييم — القسم 5.3 */
const REVIEW_STEPS: StepKey[] = ['recall'];

const KIND_LABEL: Record<ItemKind, string> = {
  new: 'درس جديد',
  review: 'مراجعة مجدولة',
  extra: 'مراجعة إضافية',
};
const MASK_LABEL = ['النص كامل', 'أُخفيت الكلمة الأخيرة', 'أُخفي نصف كل آية', 'بقيت الكلمة الأولى'];
/** سقف المدة المسجّلة للمقطع، حتى لا يُحسب ترك التطبيق مفتوحًا وقتَ دراسة */
const CAP_SECONDS: Record<ItemKind, number> = { new: 45 * 60, review: 15 * 60, extra: 15 * 60 };

/** ثواني بقاء الصفحة ظاهرة منذ فتح المقطع */
function useVisibleSeconds() {
  const total = useRef(0);
  const since = useRef<number | null>(document.hidden ? null : Date.now());
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) {
        if (since.current !== null) total.current += Date.now() - since.current;
        since.current = null;
      } else if (since.current === null) {
        since.current = Date.now();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  return () => (total.current + (since.current !== null ? Date.now() - since.current : 0)) / 1000;
}

function Countdown() {
  const [left, setLeft] = useState(60);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return <div className="timer">{left > 0 ? ar(left) : 'انتهى الوقت'}</div>;
}

const Html = ({ html, className }: { html: string; className?: string }) => (
  <p className={className} dangerouslySetInnerHTML={{ __html: html }} />
);

interface Props {
  lesson: Lesson;
  kind: ItemKind;
  onDone: (mastery: Mastery, seconds: number) => Promise<void> | void;
}

/** يعرض مقطعًا واحدًا بخطواته ثم التقييم. يُعاد إنشاؤه لكل مقطع عبر key. */
export function LessonRunner({ lesson, kind, onDone }: Props) {
  const [step, setStep] = useState(0);
  const [level, setLevel] = useState<MaskLevel>(1);
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const [mastery, setMastery] = useState<Mastery | null>(null);
  const [saving, setSaving] = useState(false);
  const seconds = useVisibleSeconds();

  const steps = kind === 'new' ? NEW_STEPS : REVIEW_STEPS;
  const key = steps[step];
  const atEnd = step === steps.length - 1;
  const note = TEACHER[String(lesson.sid)];
  const sims = similarFor(lesson.sid);
  const after = LESSONS[LESSONS.indexOf(lesson) + 1];

  const go = (delta: number) => {
    setStep((s) => Math.max(0, Math.min(steps.length - 1, s + delta)));
    setRevealed({});
    window.scrollTo(0, 0);
  };
  const pickLevel = (n: MaskLevel) => {
    setLevel(n);
    setRevealed({});
  };
  const finish = async () => {
    if (!mastery || saving) return;
    setSaving(true);
    try {
      await onDone(mastery, Math.min(seconds(), CAP_SECONDS[kind]));
    } catch {
      // فشل الحفظ: أعد الزر ليحاول المستخدم مجددًا
      setSaving(false);
    }
  };

  let body;
  if (key === 'tadabbur') {
    body = (
      <>
        <div className="eyebrow">محور السورة</div>
        <Html className="muted" html={note.theme} />
        {note.sabab && (
          <>
            <div className="sep" />
            <div className="eyebrow">سبب النزول</div>
            <Html className="t13 muted" html={note.sabab} />
          </>
        )}
        <div className="sep" />
        <div className="eyebrow">المعنى والبناء</div>
        <Html html={note.tadabbur} />
        <div className="sep" />
        <Verses lesson={lesson} />
      </>
    );
  } else if (key === 'photo') {
    body = (
      <>
        <p className="tiny muted">
          اقرأ بعينك فقط بلا صوت. لاحظ شكل الآيات: أين تبدأ وأين تنتهي، وأطوالها، والكلمات المكرّرة.
          لا تحاول الحفظ الآن، صوّرها فقط.
        </p>
        <Countdown />
        <Verses lesson={lesson} />
      </>
    );
  } else if (key === 'recall') {
    body = (
      <>
        <p className="tiny muted">
          استحضر من ذاكرتك قبل أن تكشف. اضغط أي آية لكشفها، وارفع المستوى تدريجيًا.
        </p>
        <div className="chips" style={{ margin: '11px 0' }}>
          {([1, 2, 3] as MaskLevel[]).map((n) => (
            <button key={n} className={`chip ${level === n ? 'on' : ''}`} onClick={() => pickLevel(n)}>
              مستوى {ar(n)}
            </button>
          ))}
          <button className={`chip ${level === 0 ? 'on' : ''}`} onClick={() => pickLevel(0)}>
            كشف الكل
          </button>
        </div>
        <div className="eyebrow">{MASK_LABEL[level]}</div>
        <Verses
          lesson={lesson}
          level={level}
          revealed={revealed}
          onToggle={(i) => setRevealed((r) => ({ ...r, [i]: !r[i] }))}
        />
      </>
    );
  } else if (key === 'detail') {
    body = (
      <>
        <div className="eyebrow">ملاحظة الأداء والتجويد</div>
        <Html className="t13" html={note.tajweed} />
        <div className="sep" />
        {sims.length > 0 ? (
          <>
            <div className="eyebrow">مواضع يختلط فيها الحفظ</div>
            <p className="tiny muted">اضبط الفرق الآن، فهو أسهل من تصحيحه بعد أن يرسخ.</p>
            {sims.map((p, i) => (
              <PairCard key={i} pair={p} />
            ))}
          </>
        ) : (
          <p className="tiny muted">لا توجد متشابهات مسجّلة تخصّ هذه السورة.</p>
        )}
      </>
    );
  } else {
    body = (
      <>
        {after ? (
          <>
            <p className="tiny muted">
              اربط آخر آية هنا بأول آية في الدرس القادم، حتى لا يتوقّف لسانك عند حدّ المقطع في السرد
              المتّصل.
            </p>
            <div className="pair">
              <div className="tag">آخر آية — {lessonTitle(lesson)}</div>
              <div className="side">{lessonVerses(lesson).at(-1)}</div>
              <div className="tag">أول آية — {lessonTitle(after)}</div>
              <div className="side">{lessonVerses(after)[0]}</div>
              <div className="note">كرّرهما متّصلتين ثلاث مرات بنفَس واحد، بلا وقفة بينهما.</div>
            </div>
          </>
        ) : (
          <p className="tiny muted">هذا آخر درس في المسار.</p>
        )}
        {note.qs.length > 0 && (
          <>
            <div className="sep" />
            <div className="eyebrow">أسئلة للتدبّر</div>
            <ol className="qlist t13 muted">
              {note.qs.map((q, i) => (
                <li key={i}>{q}</li>
              ))}
            </ol>
          </>
        )}
      </>
    );
  }

  return (
    <>
      <div className="card">
        {steps.length > 1 && (
          <div className="steprail">
            {steps.map((_, i) => (
              <div key={i} className={i < step ? 'done' : i === step ? 'now' : ''} />
            ))}
          </div>
        )}
        <div className="eyebrow">
          {KIND_LABEL[kind]}
          {steps.length > 1 && ` · الخطوة ${ar(step + 1)} من ${ar(steps.length)}`}
        </div>
        <div className="lesshead">
          <b>{lessonTitle(lesson)}</b>
          <span>
            {lessonRange(lesson)} · {surah(lesson.sid).type}
          </span>
        </div>
        <div className="eyebrow" style={{ color: 'var(--accent)', marginTop: 9 }}>
          {STEP_INFO[key].title} — {STEP_INFO[key].hint}
        </div>
        {body}
        {steps.length > 1 && (
          <div className="row">
            {step > 0 && (
              <button className="btn quiet" onClick={() => go(-1)}>
                السابق
              </button>
            )}
            {!atEnd && (
              <button className="btn" onClick={() => go(1)}>
                {STEP_INFO[steps[step + 1]].title} ←
              </button>
            )}
          </div>
        )}
      </div>

      {atEnd && (
        <div className="card">
          <div className="eyebrow">قيّم إتقانك</div>
          <p className="tiny muted">
            {kind === 'new'
              ? 'أول مراجعة لهذا المقطع غدًا. التقييم يُحفظ لتعرف أضعف مقاطعك.'
              : 'يحدّد موعد المراجعة القادمة: ٤–٥ تباعدها، ٣ تبقيها، ١–٢ ترجعها للغد.'}
          </p>
          <div className="mastery">
            {([1, 2, 3, 4, 5] as Mastery[]).map((n) => (
              <button key={n} className={mastery === n ? 'sel' : ''} onClick={() => setMastery(n)}>
                {ar(n)}
              </button>
            ))}
          </div>
          <div className="mlabels">
            <span>متعثّر</span>
            <span>متقن</span>
          </div>
          <div className="row">
            <button className="btn" id="finish-item" disabled={!mastery || saving} onClick={finish}>
              {kind === 'new' ? 'إتمام الدرس' : 'إتمام المراجعة'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
