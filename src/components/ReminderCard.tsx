import { useEffect, useState } from 'react';
import { saveSettings, type Settings } from '../db';
import { useAccount } from '../sync/account';
import { disablePush, enablePush, isSubscribed, pushSupport, sendTestPush } from '../sync/push';

const DEFAULT_TIME = '20:00';

export function ReminderCard({ settings, onToast }: { settings: Settings; onToast: (msg: string) => void }) {
  const account = useAccount();
  const support = pushSupport();
  const [time, setTime] = useState(settings.reminderTime ?? DEFAULT_TIME);
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let alive = true;
    void isSubscribed().then((s) => alive && setSubscribed(s));
    return () => {
      alive = false;
    };
  }, []);

  // وقت غُيّر من جهاز آخر ووصل بالمزامنة
  useEffect(() => {
    if (settings.reminderTime) setTime(settings.reminderTime);
  }, [settings.reminderTime]);

  const on = !!settings.reminderTime && subscribed === true;
  // المنطقة التي يُحسب بها وقت التذكير على الخادم، كما يراها هذا الجهاز
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';

  const enable = async () => {
    setBusy(true);
    setMessage('');
    const err = await enablePush();
    if (err) setMessage(err);
    else {
      await saveSettings({ reminderTime: time });
      setSubscribed(true);
      onToast('فُعّل التذكير اليومي');
    }
    setBusy(false);
  };

  const disable = async () => {
    setBusy(true);
    await disablePush();
    await saveSettings({ reminderTime: null });
    setSubscribed(false);
    setBusy(false);
  };

  let body;
  if (!account.userId) {
    body = <p className="tiny muted">التذكير يُرسَل من الخادم والتطبيق مغلق، فيحتاج حسابًا. ادخل أولًا من البطاقة أعلاه.</p>;
  } else if (support === 'needs-install') {
    body = (
      <p className="tiny muted">
        على الآيفون تعمل الإشعارات للتطبيق المثبَّت فقط: من Safari اضغط زر المشاركة ثم «إضافة إلى الشاشة
        الرئيسية»، وافتح التطبيق من أيقونته ثم عد إلى هنا.
      </p>
    );
  } else if (support === 'unsupported') {
    body = <p className="tiny muted">هذا المتصفح لا يدعم الإشعارات.</p>;
  } else {
    body = (
      <>
        <p className="tiny muted">
          إشعار واحد في اليوم، في الوقت الذي تختاره، وفقط إن لم تبدأ وردك بعد. يُفعَّل لكل جهاز على حدة.
        </p>
        <div className="field" style={{ marginTop: 10 }}>
          <label htmlFor="reminder-time">وقت التذكير · بتوقيت هذا الجهاز ({zone})</label>
          <input
            id="reminder-time"
            type="time"
            value={time}
            onChange={(e) => {
              const v = e.target.value;
              if (!/^\d{2}:\d{2}$/.test(v)) return;
              setTime(v);
              if (settings.reminderTime) void saveSettings({ reminderTime: v });
            }}
          />
        </div>
        {message && (
          <p className="tiny" role="alert" id="reminder-message">
            {message}
          </p>
        )}
        <div className="row">
          {on ? (
            <>
              <button
                className="btn"
                id="reminder-test"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setMessage(await sendTestPush());
                  setBusy(false);
                }}
              >
                {busy ? 'لحظة…' : 'إشعار تجريبي الآن'}
              </button>
              <button className="btn quiet" id="reminder-off" disabled={busy} onClick={() => void disable()}>
                إيقاف التذكير
              </button>
            </>
          ) : (
            <button className="btn" id="reminder-on" disabled={busy || subscribed === null} onClick={() => void enable()}>
              {busy ? 'لحظة…' : settings.reminderTime ? 'فعّل على هذا الجهاز' : 'فعّل التذكير'}
            </button>
          )}
        </div>
      </>
    );
  }

  return (
    <div className="card" id="reminder-card">
      <div className="eyebrow">التذكير اليومي</div>
      {body}
    </div>
  );
}
