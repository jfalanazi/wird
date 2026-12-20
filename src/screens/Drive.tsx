import { useEffect, useRef, useState } from 'react';
import { ar } from '../lib/arabic';
import { cachedCount, keepStorage, prefetch, verseAudio } from '../lib/audio';
import { DRIVE_MASTERY, RECITER, cueWav, driveSteps, gapMs, type DriveMode, type DriveStep } from '../lib/drive';
import { lessonTitle } from '../lib/lesson';
import type { ItemKind } from '../lib/planner';
import { LESSONS, lessonById, verse, type VerseRef } from '../data';
import { addJournalEntry, completeLesson, type DoneItem } from '../db';

export interface DriveItem {
  lessonId: string;
  /** listen: تهيئة سمعية لدرس لم يُحفظ بعد، لا تُسجَّل */
  kind: ItemKind | 'listen';
  mode: DriveMode;
}

interface Props {
  items: DriveItem[];
  today: string;
  onExit: () => void;
  onToast: (msg: string) => void;
}

type Status = 'ready' | 'loading' | 'running' | 'rating' | 'done' | 'error';
/** ok: انتهى الملف · next و repeat: طلب المستخدم · solid و shaky و skip: تقييم · stop: خروج */
type Signal = 'ok' | 'next' | 'repeat' | 'stop' | 'solid' | 'shaky' | 'skip';

/** ملف صامت قصير: تشغيله داخل ضغطة الزر يفتح الصوت على الآيفون لبقية الجلسة */
const SILENCE =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
const RATE_TIMEOUT_MS = 15_000;

const refsOf = (from: number, to: number, sid: number): VerseRef[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ s: sid, v: from + i }));

/** كل آيات جزء عمّ، لتنزيلها قبل السفر */
const ALL_REFS: VerseRef[] = LESSONS.flatMap((l) => refsOf(l.from, l.to, l.sid));

const wavUrl = (ms: number, tones: number) =>
  URL.createObjectURL(new Blob([cueWav(ms, tones)], { type: 'audio/wav' }));

function durationOf(url: string): Promise<number> {
  return new Promise((resolve) => {
    const probe = new Audio();
    probe.preload = 'metadata';
    const timer = setTimeout(() => resolve(0), 4000);
    probe.onloadedmetadata = () => {
      clearTimeout(timer);
      resolve(probe.duration);
    };
    probe.onerror = () => {
      clearTimeout(timer);
      resolve(0);
    };
    probe.src = url;
  });
}

export function Drive({ items, today, onExit, onToast }: Props) {
  const [status, setStatus] = useState<Status>('ready');
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState<DriveStep | null>(null);
  const [paused, setPaused] = useState(false);
  const [loaded, setLoaded] = useState<[number, number]>([0, 0]);
  const [doneCount, setDoneCount] = useState(0);
  const [saved, setSaved] = useState<number | null>(null);
  const [bulk, setBulk] = useState<[number, number] | null>(null);

  // حالة المشغّل خارج React: الحلقة تقرأها مباشرة دون انتظار إعادة الرسم
  const ctl = useRef({
    cancelled: false,
    audio: null as HTMLAudioElement | null,
    /** يقطع الملف الجاري بإشارة من زر */
    interrupt: null as ((s: Signal) => void) | null,
    lock: null as { release: () => Promise<void> } | null,
    bulk: { cancelled: false },
  });

  useEffect(() => {
    const c = ctl.current;
    void cachedCount().then(setSaved);
    return () => {
      c.cancelled = true;
      c.bulk.cancelled = true;
      c.interrupt?.('stop');
      c.audio?.pause();
      void c.lock?.release().catch(() => undefined);
      if ('mediaSession' in navigator) {
        for (const a of ['play', 'pause', 'nexttrack', 'previoustrack'] as const) {
          navigator.mediaSession.setActionHandler(a, null);
        }
      }
    };
  }, []);

  /**
   * يشغّل ملفًا حتى نهايته أو حتى إشارة من زر.
   * الانتقال يتبع حدث نهاية الصوت لا مؤقِّتًا، فيستمر والشاشة مقفلة.
   */
  const play = (url: string): Promise<Signal> =>
    new Promise((resolve) => {
      const c = ctl.current;
      const audio = c.audio!;
      let settled = false;
      const finish = (s: Signal) => {
        if (settled) return;
        settled = true;
        c.interrupt = null;
        audio.onended = null;
        audio.onerror = null;
        if (s !== 'ok') audio.pause();
        resolve(s);
      };
      if (c.cancelled) return finish('stop');
      c.interrupt = finish;
      audio.onended = () => finish('ok');
      audio.onerror = () => finish('ok');
      audio.src = url;
      audio.play().catch(() => finish('ok'));
    });

  const send = (s: Signal) => ctl.current.interrupt?.(s);

  const setPause = (p: boolean) => {
    const audio = ctl.current.audio;
    if (!audio) return;
    if (p) audio.pause();
    else void audio.play().catch(() => undefined);
    setPaused(p);
  };

  const run = async () => {
    const c = ctl.current;
    const done: DoneItem[] = [];
    let totalSeconds = 0;

    // كل التلاوة تُجهَّز قبل البدء: بعد قفل الشاشة لا يُعتمد على الشبكة ولا على المؤقتات
    const lessons = items.flatMap((item) => {
      const lesson = lessonById(item.lessonId);
      return lesson ? [{ item, lesson, refs: refsOf(lesson.from, lesson.to, lesson.sid) }] : [];
    });
    const allRefs = lessons.flatMap((l) => l.refs);
    setStatus('loading');
    setLoaded([0, allRefs.length]);
    const failed = await prefetch(allRefs, (d, t) => setLoaded([d, t]), c);
    if (c.cancelled) return;
    if (failed > 0) {
      setStatus('error');
      return;
    }

    for (let i = 0; i < lessons.length; i++) {
      if (c.cancelled) return;
      const { item, lesson, refs } = lessons[i];
      setIndex(i);

      // عناوين ومدد آيات المقطع جاهزة في الذاكرة، فالانتقال بين الآيات فوري
      const urls = new Map<number, string>();
      const cues = new Map<number, string>();
      try {
        for (const ref of refs) {
          const url = URL.createObjectURL(await verseAudio(ref));
          urls.set(ref.v, url);
          cues.set(ref.v, wavUrl(gapMs(await durationOf(url)), 1));
        }
      } catch {
        setStatus('error');
        return;
      }
      const release = () => [...urls.values(), ...cues.values()].forEach((u) => URL.revokeObjectURL(u));
      if (c.cancelled) return release();

      setStatus('running');
      setPaused(false);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: lessonTitle(lesson),
          artist: RECITER.name,
          album: 'ورد التدبر · وضع الطريق',
        });
      }
      const steps = driveSteps(lesson.sid, lesson.from, lesson.to, item.mode);
      const started = Date.now();
      let s = 0;
      while (s < steps.length) {
        const st = steps[s];
        setStep(st);
        const signal = await play((st.type === 'listen' ? urls : cues).get(st.ref.v)!);
        if (signal === 'stop' || c.cancelled) return release();
        const verseStart = s - (s % 2);
        if (signal === 'repeat') s = verseStart;
        else if (signal === 'next') s = verseStart + 2;
        else s++;
      }
      release();
      const seconds = Math.round((Date.now() - started) / 1000);
      if (item.kind === 'listen') continue;

      // التقييم بزرّين كبيرين بعد نغمتين. بلا اختيار لا يُسجَّل شيء ويبقى المقطع مستحقًّا.
      setStep(null);
      setStatus('rating');
      const rateCue = wavUrl(RATE_TIMEOUT_MS, 2);
      const choice = await play(rateCue);
      URL.revokeObjectURL(rateCue);
      if (choice === 'stop' || c.cancelled) return;
      if (choice === 'solid' || choice === 'shaky') {
        const mastery = DRIVE_MASTERY[choice];
        try {
          await completeLesson(item.lessonId, mastery, today, item.kind, seconds);
          done.push({ lessonId: item.lessonId, kind: item.kind, mastery });
          totalSeconds += seconds;
          setDoneCount(done.length);
        } catch {
          onToast('تعذّر الحفظ. حاول مرة أخرى.');
        }
      }
    }

    if (done.length > 0) {
      await addJournalEntry({
        day: today, done, seconds: totalSeconds, struggled: '', reflection: '',
      }).catch(() => undefined);
    }
    setStep(null);
    setStatus('done');
  };

  /** يُستدعى من ضغطة الزر مباشرة: فتح الصوت شرطه على الآيفون أن يبدأ من لمسة */
  const start = () => {
    const c = ctl.current;
    c.bulk.cancelled = true;
    c.audio = new Audio();
    c.audio.src = SILENCE;
    void c.audio.play().catch(() => undefined);
    const wl = (navigator as { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    void wl?.request('screen').then((l) => (c.lock = l)).catch(() => undefined);
    if ('mediaSession' in navigator) {
      // أزرار المقود والسماعة وشاشة القفل
      navigator.mediaSession.setActionHandler('play', () => setPause(false));
      navigator.mediaSession.setActionHandler('pause', () => setPause(true));
      navigator.mediaSession.setActionHandler('nexttrack', () => send('next'));
      navigator.mediaSession.setActionHandler('previoustrack', () => send('repeat'));
    }
    void run();
  };

  const downloadAll = async () => {
    const c = ctl.current;
    c.bulk = { cancelled: false };
    setBulk([0, ALL_REFS.length]);
    await keepStorage();
    const failed = await prefetch(ALL_REFS, (d, t) => setBulk([d, t]), c.bulk);
    if (c.cancelled) return;
    setBulk(null);
    setSaved(await cachedCount());
    if (c.bulk.cancelled) return;
    onToast(
      failed > 0
        ? `تعذّر تنزيل ${ar(failed)} آية. أعد المحاولة باتصال أفضل.`
        : 'تلاوة جزء عمّ كاملة على جهازك',
    );
  };

  const item = items[index];
  const lesson = item ? lessonById(item.lessonId) : undefined;
  const allSaved = saved !== null && saved >= ALL_REFS.length;

  return (
    <div className="card" id="drive">
      <div className="eyebrow">وضع الطريق · {RECITER.name}</div>

      {status === 'ready' && (
        <>
          <div className="lesshead">
            <b>{ar(items.length)} {items.length === 1 ? 'مقطع' : 'مقاطع'} بالسمع، بلا نظر إلى الشاشة</b>
          </div>
          <p className="t13 muted">
            {items[0]?.kind === 'listen'
              ? 'تهيئة سمعية لدرسك القادم: تسمع الآية ثم تردّدها بعد النغمة. لا تُحسب حفظًا.'
              : 'بعد كل نغمة سمّع الآية من حفظك، ثم تسمعها من القارئ لتصحّح. في آخر المقطع نغمتان وزرّان للتقييم.'}
          </p>
          <p className="tiny muted">
            ثبّت الهاتف في حامله قبل التحرك. أزرار «التالي» و«السابق» في المقود أو السماعة تتخطى الآية وتعيدها.
          </p>
          <div className="row">
            <button className="btn" id="drive-start" onClick={start}>
              ابدأ
            </button>
            <button className="btn quiet" onClick={onExit}>
              رجوع
            </button>
          </div>

          <div className="sep" />
          <div className="eyebrow">للسفر بلا إنترنت</div>
          <p className="tiny muted" id="drive-saved">
            {saved === null
              ? 'جاري الفحص…'
              : allSaved
                ? 'تلاوة جزء عمّ كاملة على جهازك.'
                : `على جهازك ${ar(saved)} من ${ar(ALL_REFS.length)} آية. الباقي يُنزَّل عند أول تشغيل لمقطعه، أو نزّله كله الآن (نحو ${ar(26)} م.ب).`}
          </p>
          {bulk ? (
            <div className="row tightrow">
              <span className="tiny" id="drive-bulk">
                جاري التنزيل… {ar(bulk[0])}/{ar(bulk[1])}
              </span>
              <button
                className="chip"
                onClick={() => {
                  ctl.current.bulk.cancelled = true;
                }}
              >
                إيقاف
              </button>
            </div>
          ) : (
            !allSaved && (
              <div className="row tightrow">
                <button className="btn quiet" id="drive-download" onClick={() => void downloadAll()}>
                  نزّل جزء عمّ كاملًا
                </button>
              </div>
            )
          )}
        </>
      )}

      {status === 'loading' && (
        <div className="empty" id="drive-loading">
          جاري تجهيز التلاوة… {ar(loaded[0])}/{ar(loaded[1])}
        </div>
      )}

      {status === 'error' && (
        <>
          <p className="t13" role="alert" id="drive-error">
            تعذّر تنزيل التلاوة. وضع الطريق يحتاج اتصالًا أول مرة لكل مقطع، ثم يعمل بدونه.
          </p>
          <div className="row">
            <button className="btn quiet" onClick={onExit}>
              رجوع
            </button>
          </div>
        </>
      )}

      {status === 'running' && lesson && step && (
        <>
          <div className="lesshead">
            <b>{lessonTitle(lesson)}</b>
          </div>
          <p className="tiny muted">
            المقطع {ar(index + 1)} من {ar(items.length)} · الآية {ar(step.ref.v)}
          </p>
          <div className="drivestage" id="drive-stage" data-phase={step.type}>
            {step.type === 'recite' ? (
              <b>{item.mode === 'recall' ? `سمّع الآية ${ar(step.ref.v)}` : 'ردّد الآية'}</b>
            ) : (
              <div className="verses">{verse(step.ref)}</div>
            )}
          </div>
          <div className="drivegrid">
            <button className="drivebtn" id="drive-repeat" onClick={() => send('repeat')}>
              أعد الآية
            </button>
            <button className="drivebtn main" id="drive-pause" onClick={() => setPause(!paused)}>
              {paused ? 'متابعة' : 'إيقاف مؤقت'}
            </button>
            <button className="drivebtn" id="drive-next" onClick={() => send('next')}>
              الآية التالية
            </button>
          </div>
          <div className="row tightrow">
            <button className="chip" id="drive-exit" onClick={onExit}>
              إنهاء وضع الطريق
            </button>
          </div>
        </>
      )}

      {status === 'rating' && lesson && (
        <>
          <div className="lesshead">
            <b>كيف كان «{lessonTitle(lesson)}»؟</b>
          </div>
          <p className="tiny muted">بلا اختيار خلال ربع دقيقة لا يُسجَّل شيء، ويبقى المقطع في مراجعاتك.</p>
          <div className="drivegrid two">
            <button className="drivebtn main" id="drive-solid" onClick={() => send('solid')}>
              أتقنته
            </button>
            <button className="drivebtn" id="drive-shaky" onClick={() => send('shaky')}>
              تعثّرت
            </button>
          </div>
          <div className="row tightrow">
            <button className="chip" onClick={() => send('skip')}>
              تخطَّ بلا تسجيل
            </button>
          </div>
        </>
      )}

      {status === 'done' && (
        <>
          <div className="lesshead">
            <b id="drive-done">انتهى وضع الطريق</b>
          </div>
          <p className="t13 muted">
            {doneCount > 0
              ? `سُجّلت ${ar(doneCount)} مراجعة في تقدّمك ويومياتك.`
              : 'لم يُسجَّل شيء في تقدّمك.'}
          </p>
          <div className="row">
            <button className="btn" onClick={onExit}>
              رجوع
            </button>
          </div>
        </>
      )}
    </div>
  );
}
