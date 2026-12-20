import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ar } from './lib/arabic';
import { todayIn } from './lib/dates';
import { LESSONS } from './data';
import { computeStreak } from './lib/streak';
import { DEFAULT_SETTINGS, SELF, db, getDayLogs, getSettings, migrateFromPrototype } from './db';
import { AccountCard } from './components/AccountCard';
import { startAccount, useAccount } from './sync/account';
import { Today } from './screens/Today';
import { Path } from './screens/Path';
import { Journal } from './screens/Journal';
import { More } from './screens/More';
import type { Theme } from './screens/Settings';

type Tab = 'today' | 'path' | 'journal' | 'more';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'today', label: 'اليوم', icon: 'M12 3v3M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM8 13h8M8 17h5' },
  { id: 'path', label: 'المسار', icon: 'M6 6v10a4 4 0 0 0 4 4h6M6 11h6M6 4a2 2 0 1 0 0 .01M18 20a2 2 0 1 0 0 .01' },
  { id: 'journal', label: 'اليوميات', icon: 'M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6zM6 3v18M10 8h5M10 12h5' },
  { id: 'more', label: 'المزيد', icon: 'M5 12h.01M12 12h.01M19 12h.01' },
];

const THEME_KEY = 'wird.theme';

function readTheme(): Theme {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === 'light' || t === 'dark' ? t : '';
  } catch {
    return '';
  }
}

export function App() {
  const [tab, setTab] = useState<Tab>('today');
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [today, setToday] = useState(() => todayIn());
  const [toast, setToast] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const progress = useLiveQuery(() => db.progress.where('participantId').equals(SELF).toArray(), []);
  const settings = useLiveQuery(() => getSettings(), []) ?? DEFAULT_SETTINGS;
  const logs = useLiveQuery(() => getDayLogs(), []);
  const streak = computeStreak(logs ?? new Map(), today, settings.dailyMin, settings.allowRest);

  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* تفضيل عرض فقط */
    }
  }, [theme]);

  // يتبدّل اليوم إن بقي التطبيق مفتوحًا عبر منتصف الليل
  useEffect(() => {
    const tick = () => setToday(todayIn());
    document.addEventListener('visibilitychange', tick);
    const i = setInterval(tick, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', tick);
      clearInterval(i);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2400);
  }, []);

  const go = (t: Tab) => {
    setTab(t);
    window.scrollTo(0, 0);
  };

  useEffect(() => {
    startAccount();
  }, []);

  useEffect(() => {
    migrateFromPrototype().then((n) => {
      if (n > 0) showToast(`نُقل تقدّمك من النسخة التجريبية: ${ar(n)} مقطعًا`);
    });
  }, [showToast]);

  const account = useAccount();
  const dueCount = progress?.filter((p) => p.due <= today).length ?? 0;

  return (
    <>
      <div className="wrap">
        <header className="bar">
          <div className="brand">
            <i /> ورد التدبر
          </div>
          <div className="chips">
            <span className={`chip ${streak.todayDone ? 'on' : ''}`}>
              {streak.todayDone ? '✓ ' : ''}
              {ar(streak.count)} يوم متتابع
            </span>
            <span className="chip">
              {ar(progress?.length ?? 0)}/{ar(LESSONS.length)} درس
            </span>
            {dueCount > 0 && <span className="chip due">{ar(dueCount)} مراجعة</span>}
          </div>
        </header>

        <main>
          {/* من رابط الاستعادة: نموذج كلمة المرور الجديدة يظهر أينما كان المستخدم */}
          {account.recovery && tab !== 'more' && <AccountCard onToast={showToast} />}
          {!progress || !logs ? (
            <div className="empty">جاري التحميل…</div>
          ) : tab === 'today' ? (
            <Today progress={progress} today={today} settings={settings} streak={streak} onToast={showToast} />
          ) : tab === 'path' ? (
            <Path progress={progress} today={today} />
          ) : tab === 'journal' ? (
            <Journal today={today} onToast={showToast} />
          ) : (
            <More today={today} theme={theme} onTheme={setTheme} settings={settings} onToast={showToast} />
          )}
        </main>
      </div>

      <nav className="nav">
        {TABS.map((t) => (
          <button key={t.id} aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={t.icon} />
            </svg>
            {t.label}
          </button>
        ))}
      </nav>

      <div className={`toast ${toast ? 'show' : ''}`} role="status">
        <span>{toast}</span>
      </div>
    </>
  );
}
