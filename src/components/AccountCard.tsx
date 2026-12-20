import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ar } from '../lib/arabic';
import { pendingCount } from '../sync/engine';
import {
  replaceDeviceData, requestPasswordReset, setNewPassword, signIn, signOut, signUp, sync, useAccount,
} from '../sync/account';

function lastSyncLabel(at: number | null): string {
  if (!at) return 'لم تتم مزامنة بعد';
  const time = new Intl.DateTimeFormat('ar-u-nu-arab', {
    weekday: 'long', hour: 'numeric', minute: '2-digit',
  }).format(new Date(at));
  return `آخر مزامنة: ${time}`;
}

export function AccountCard({ onToast }: { onToast: (msg: string) => void }) {
  const account = useAccount();
  const pending = useLiveQuery(() => pendingCount(), []) ?? 0;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmReplace, setConfirmReplace] = useState(false);

  const valid = /^\S+@\S+\.\S+$/.test(email.trim()) && password.length >= 8;

  const run = async (action: 'in' | 'up') => {
    if (!valid || busy) return;
    setBusy(true);
    setMessage('');
    if (action === 'in') {
      const err = await signIn(email, password);
      if (err) setMessage(err);
      else setPassword('');
    } else {
      const res = await signUp(email, password);
      if (!res.ok) setMessage(res.message);
      else if (res.needsConfirm) setMessage('أُرسل رابط تأكيد إلى بريدك. افتحه ثم عد هنا واضغط «دخول».');
      else setPassword('');
    }
    setBusy(false);
  };

  /* ---------- فُتح من رابط الاستعادة: كلمة مرور جديدة ---------- */
  if (account.recovery) {
    return (
      <div className="card" id="account-card">
        <div className="eyebrow">كلمة مرور جديدة</div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (password.length < 8 || busy) return;
            setBusy(true);
            const err = await setNewPassword(password);
            setBusy(false);
            if (err) setMessage(err);
            else {
              setPassword('');
              setMessage('');
              onToast('حُفظت كلمة المرور الجديدة');
            }
          }}
        >
          <div className="field" style={{ marginTop: 6 }}>
            <label htmlFor="acc-new-password">كلمة المرور الجديدة · ثمانية أحرف على الأقل</label>
            <input
              id="acc-new-password"
              type="password"
              dir="ltr"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {message && (
            <p className="tiny" role="alert">
              {message}
            </p>
          )}
          <div className="row">
            <button className="btn" id="acc-save-password" type="submit" disabled={password.length < 8 || busy}>
              {busy ? 'لحظة…' : 'حفظ كلمة المرور'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  /* ---------- بلا حساب ---------- */
  if (!account.email) {
    return (
      <div className="card" id="account-card">
        <div className="eyebrow">الحساب والمزامنة</div>
        <p className="tiny muted">
          التطبيق يعمل بلا حساب وتقدّمك محفوظ في هذا الجهاز. الحساب يحفظ نسخة على الخادم ويزامن بين
          أجهزتك.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run('in');
          }}
        >
          <div className="field" style={{ marginTop: 10 }}>
            <label htmlFor="acc-email">البريد</label>
            <input
              id="acc-email"
              type="email"
              dir="ltr"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="acc-password">كلمة المرور · ثمانية أحرف على الأقل</label>
            <input
              id="acc-password"
              type="password"
              dir="ltr"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {message && (
            <p className="tiny" role="alert" id="acc-message">
              {message}
            </p>
          )}
          <div className="row">
            <button className="btn" id="acc-signin" type="submit" disabled={!valid || busy}>
              {busy ? 'لحظة…' : 'دخول'}
            </button>
            <button
              className="btn quiet"
              id="acc-signup"
              type="button"
              disabled={!valid || busy}
              onClick={() => void run('up')}
            >
              حساب جديد
            </button>
          </div>
          <div className="row tightrow">
            <button
              className="chip"
              id="acc-forgot"
              type="button"
              disabled={!/^\S+@\S+\.\S+$/.test(email.trim()) || busy}
              onClick={async () => {
                setBusy(true);
                const err = await requestPasswordReset(email);
                setBusy(false);
                setMessage(err ?? 'إن كان لهذا البريد حساب فسيصله رابط لتعيين كلمة مرور جديدة.');
              }}
            >
              نسيت كلمة المرور؟
            </button>
          </div>
        </form>
      </div>
    );
  }

  /* ---------- بحساب ---------- */
  const statusLine =
    account.status === 'syncing' ? 'جارٍ المزامنة…'
    : account.status === 'offline' ? 'بلا اتصال. تُزامَن تغييراتك عند عودته.'
    : account.status === 'error' ? (account.error ?? 'تعذّرت المزامنة.')
    : lastSyncLabel(account.lastAt);

  return (
    <div className="card" id="account-card">
      <div className="eyebrow">الحساب والمزامنة</div>
      <p className="t13" dir="ltr" style={{ textAlign: 'start' }}>
        {account.email}
      </p>

      {account.status === 'mismatch' ? (
        <>
          <p className="tiny" role="alert">
            بيانات هذا الجهاز زومنت من قبل مع حساب آخر، فلن تُرفع إلى هذا الحساب. اخرج وادخل بالحساب
            الأول، أو استبدل بيانات الجهاز ببيانات هذا الحساب.
          </p>
          <div className="row">
            <button
              className="btn quiet"
              style={{ color: 'var(--bad)', borderColor: 'var(--bad)' }}
              onClick={async () => {
                if (!confirmReplace) {
                  setConfirmReplace(true);
                  setTimeout(() => setConfirmReplace(false), 4000);
                  return;
                }
                setConfirmReplace(false);
                await replaceDeviceData();
                onToast('اُستبدلت بيانات الجهاز ببيانات الحساب');
              }}
            >
              {confirmReplace ? 'اضغط مرّة أخرى: يُمسح ما على الجهاز' : 'استبدل بيانات الجهاز'}
            </button>
          </div>
        </>
      ) : (
        <p className="tiny muted" id="sync-status">
          {statusLine}
          {pending > 0 && account.status !== 'syncing' ? ` · ${ar(pending)} تغييرًا ينتظر الرفع` : ''}
        </p>
      )}

      <div className="row">
        {account.status !== 'mismatch' && (
          <button
            className="btn quiet"
            id="sync-now"
            disabled={account.status === 'syncing' || !account.userId}
            onClick={() => void sync()}
          >
            زامن الآن
          </button>
        )}
        <button className="btn quiet" id="acc-signout" onClick={() => void signOut()}>
          خروج
        </button>
      </div>
    </div>
  );
}
