import { useRef, useState } from 'react';
import { ar } from '../lib/arabic';
import { LESSONS } from '../data';
import { AccountCard } from '../components/AccountCard';
import { ReminderCard } from '../components/ReminderCard';
import { exportBackup, importBackup, resetAll, saveSettings, type Settings as SettingsValue } from '../db';

export type Theme = '' | 'light' | 'dark';

interface Props {
  theme: Theme;
  onTheme: (t: Theme) => void;
  settings: SettingsValue;
  onToast: (msg: string) => void;
}

export function Settings({ theme, onTheme, settings, onToast }: Props) {
  const file = useRef<HTMLInputElement>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const doExport = async () => {
    const data = await exportBackup();
    const name = `wird-${data.exportedAt.slice(0, 10)}.json`;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    // على الآيفون التنزيل المباشر غير موثوق في التطبيق المثبَّت، فنستخدم ورقة المشاركة
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'نسخة احتياطية — ورد التدبر' });
        return;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const doImport = async (f: File | undefined) => {
    if (!f) return;
    try {
      const n = await importBackup(JSON.parse(await f.text()));
      onToast(`اُستورد ${ar(n)} مقطعًا`);
    } catch {
      onToast('الملف غير صالح');
    }
    if (file.current) file.current.value = '';
  };

  return (
    <>
      <AccountCard onToast={onToast} />
      <ReminderCard settings={settings} onToast={onToast} />

      <div className="card">
        <div className="eyebrow">المظهر</div>
        <div className="chips">
          {(
            [
              ['', 'تلقائي'],
              ['light', 'فاتح'],
              ['dark', 'داكن'],
            ] as [Theme, string][]
          ).map(([v, label]) => (
            <button key={v} className={`chip ${theme === v ? 'on' : ''}`} onClick={() => onTheme(v)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="eyebrow">الحد الأدنى اليومي</div>
        <p className="tiny muted">
          ما يحفظ سلسلتك في اليوم. عند ٥ دقائق تكفي مراجعة واحدة، وما فوقها يُحسب بالدقائق الفعلية.
        </p>
        <div className="chips" style={{ marginTop: 10 }}>
          {[5, 10, 15, 20, 30].map((m) => (
            <button
              key={m}
              className={`chip ${settings.dailyMin === m ? 'on' : ''}`}
              onClick={() => saveSettings({ dailyMin: m })}
            >
              {ar(m)} دقيقة
            </button>
          ))}
        </div>
        <div className="switchrow">
          <span className="t13">يوم سماح واحد كل أسبوع لا يكسر السلسلة</span>
          <button
            className={`chip ${settings.allowRest ? 'on' : ''}`}
            role="switch"
            aria-checked={settings.allowRest}
            onClick={() => saveSettings({ allowRest: !settings.allowRest })}
          >
            {settings.allowRest ? 'مفعّل' : 'معطّل'}
          </button>
        </div>
      </div>

      <div className="card">
        <div className="eyebrow">تثبيت التطبيق على جوالك</div>
        <ol className="steps muted">
          <li>
            <b>آيفون:</b> افتح الرابط في Safari، ثم زر المشاركة، ثم «إضافة إلى الشاشة الرئيسية».
          </li>
          <li>
            <b>أندرويد:</b> افتحه في Chrome، ثم القائمة، ثم «تثبيت التطبيق».
          </li>
          <li>بعدها يعمل بأيقونة وشاشة كاملة، ويفتح بدون إنترنت.</li>
        </ol>
      </div>

      <div className="card">
        <div className="eyebrow">نسخة احتياطية</div>
        <p className="tiny muted">
          بلا حساب، تقدّمك محفوظ في هذا الجهاز فقط: صدّره قبل تغيير الجهاز أو مسح بيانات المتصفّح.
          ومع الحساب تبقى النسخة ملفًا عندك للاحتياط. النسخة تشمل التقدّم واليوميات والروابط وملاحظات الأسرة. الاستيراد يستبدل ما عندك بما
          في الملف، ويقبل أيضًا ملف النسخة التجريبية.
        </p>
        <div className="row">
          <button className="btn quiet" onClick={doExport}>
            تصدير تقدّمي
          </button>
          <button className="btn quiet" onClick={() => file.current?.click()}>
            استيراد
          </button>
          <input
            ref={file}
            id="import-file"
            type="file"
            accept="application/json"
            hidden
            onChange={(e) => doImport(e.target.files?.[0])}
          />
        </div>
        <div className="row tightrow">
          <button
            className="btn quiet"
            style={{ color: 'var(--bad)', borderColor: 'var(--bad)' }}
            onClick={async () => {
              if (!confirmReset) {
                setConfirmReset(true);
                setTimeout(() => setConfirmReset(false), 4000);
                return;
              }
              await resetAll();
              setConfirmReset(false);
              onToast('صُفِّر تقدّم الحفظ. يومياتك وروابطك باقية.');
            }}
          >
            {confirmReset ? 'اضغط مرّة أخرى للتأكيد' : 'تصفير تقدّم الحفظ'}
          </button>
        </div>
      </div>

      <div className="card">
        <div className="eyebrow">المصادر</div>
        <p className="tiny muted">
          النص العثماني من <b>موسوعة القرآن الكريم</b> (quranenc.com) برخصة CC BY 4.0. جزء عمّ كاملًا:
          ٣٧ سورة، ٥٦٤ آية، في {ar(LESSONS.length)} درسًا.
        </p>
        <p className="tiny muted">
          محتوى التدبّر والتجويد والمتشابهات كُتب لهذا التطبيق ولم يراجعه مختصّ بعد. ما أشكل عليك فمرجعه
          أهل العلم.
        </p>
      </div>
    </>
  );
}
