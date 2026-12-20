/**
 * حالة الحساب والمزامنة، ومتى تُشغَّل المزامنة.
 * التطبيق يعمل كاملًا بلا حساب. الحساب يضيف نسخة على الخادم ومزامنة بين الأجهزة.
 */
import { useSyncExternalStore } from 'react';
import { db, localChanges } from '../db';
import { OwnerMismatchError, adoptAccount, syncNow } from './engine';
import { disablePush } from './push';
import { supabase, supabaseRemote } from './supabase';

export type SyncStatus = 'signedOut' | 'idle' | 'syncing' | 'offline' | 'error' | 'mismatch';

export interface AccountState {
  email: string | null;
  userId: string | null;
  status: SyncStatus;
  /** آخر مزامنة ناجحة، بالميلي ثانية */
  lastAt: number | null;
  error: string | null;
  /** فُتح التطبيق من رابط استعادة كلمة المرور، وينتظر كلمة جديدة */
  recovery: boolean;
}

const EMAIL_KEY = 'wird.account';
const AFTER_WRITE_MS = 3000;
const ON_RETURN_MIN_GAP_MS = 60_000;

let state: AccountState = {
  email: null, userId: null, status: 'signedOut', lastAt: null, error: null, recovery: false,
};
const listeners = new Set<() => void>();

function set(patch: Partial<AccountState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function useAccount(): AccountState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;

/** رسالة عربية لأخطاء الدخول المعروفة */
function authMessage(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes('invalid login')) return 'البريد أو كلمة المرور غير صحيحة.';
  if (m.includes('not confirmed')) return 'البريد لم يؤكَّد بعد. افتح رابط التأكيد في بريدك ثم ادخل.';
  if (m.includes('already registered')) return 'لهذا البريد حساب. اضغط «دخول».';
  if (m.includes('signups not allowed') || m.includes('signup is disabled')) return 'إنشاء الحسابات مغلق.';
  if (m.includes('password')) return 'كلمة المرور ضعيفة أو قصيرة. ثمانية أحرف على الأقل.';
  if (m.includes('rate limit')) return 'محاولات كثيرة. انتظر قليلًا ثم أعد.';
  if (m.includes('fetch') || m.includes('network')) return 'لا اتصال بالإنترنت.';
  return 'تعذّر إتمام العملية. حاول مرة أخرى.';
}

/** مزامنة الآن إن كان هناك حساب واتصال. لا ترمي: النتيجة في الحالة. */
export async function sync(): Promise<void> {
  if (!state.userId || state.status === 'mismatch') return;
  if (!online()) {
    set({ status: 'offline' });
    return;
  }
  set({ status: 'syncing', error: null });
  try {
    await syncNow(supabaseRemote, state.userId);
    set({ status: 'idle', lastAt: Date.now() });
  } catch (e) {
    if (e instanceof OwnerMismatchError) set({ status: 'mismatch' });
    else if (!online()) set({ status: 'offline' });
    else set({ status: 'error', error: 'تعذّرت المزامنة. ستُعاد المحاولة تلقائيًا.' });
  }
}

async function onSession(user: { id: string; email?: string } | null) {
  if (!user) {
    set({ email: null, userId: null, status: 'signedOut', error: null });
    return;
  }
  if (state.userId === user.id) return;
  try {
    localStorage.setItem(EMAIL_KEY, user.email ?? '');
  } catch {
    /* للعرض فقط */
  }
  const lastAt = ((await db.meta.get('sync.lastAt'))?.value as number | undefined) ?? null;
  set({ email: user.email ?? '', userId: user.id, status: 'idle', lastAt, error: null });
  void sync();
}

let started = false;

/** يُستدعى مرة واحدة عند فتح التطبيق */
export function startAccount() {
  if (started) return;
  started = true;

  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') set({ recovery: true });
    if (event === 'SIGNED_OUT') {
      try {
        localStorage.removeItem(EMAIL_KEY);
      } catch {
        /* للعرض فقط */
      }
    }
    // خارج دورة حدث المكتبة، لتفادي استدعائها من داخل نفسها
    setTimeout(() => void onSession(session?.user ?? null), 0);
  });

  void supabase.auth.getSession().then(({ data }) => {
    if (data.session) return;
    // بلا اتصال قد يتعذّر تجديد الجلسة: يبقى الحساب ظاهرًا إلى أن يعود الاتصال
    let cached: string | null = null;
    try {
      cached = localStorage.getItem(EMAIL_KEY);
    } catch {
      /* لا شيء */
    }
    if (cached && !online()) set({ email: cached, status: 'offline' });
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  localChanges.addEventListener('change', () => {
    if (!state.userId) return;
    clearTimeout(timer);
    timer = setTimeout(() => void sync(), AFTER_WRITE_MS);
  });

  window.addEventListener('online', () => void sync());
  window.addEventListener('offline', () => {
    if (state.userId) set({ status: 'offline' });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !state.userId) return;
    if (!state.lastAt || Date.now() - state.lastAt > ON_RETURN_MIN_GAP_MS) void sync();
  });
}

/** null عند النجاح، وإلا رسالة تُعرض */
export async function signIn(email: string, password: string): Promise<string | null> {
  if (!online()) return 'لا اتصال بالإنترنت.';
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  return error ? authMessage(error.message) : null;
}

export type SignUpResult = { ok: true; needsConfirm: boolean } | { ok: false; message: string };

export async function signUp(email: string, password: string): Promise<SignUpResult> {
  if (!online()) return { ok: false, message: 'لا اتصال بالإنترنت.' };
  const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
  if (error) return { ok: false, message: authMessage(error.message) };
  return { ok: true, needsConfirm: !data.session };
}

/** يرسل رابط استعادة كلمة المرور. null عند النجاح. */
export async function requestPasswordReset(email: string): Promise<string | null> {
  if (!online()) return 'لا اتصال بالإنترنت.';
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: window.location.origin + window.location.pathname,
  });
  return error ? authMessage(error.message) : null;
}

/** يحفظ كلمة المرور الجديدة بعد فتح رابط الاستعادة. null عند النجاح. */
export async function setNewPassword(password: string): Promise<string | null> {
  if (!online()) return 'لا اتصال بالإنترنت.';
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return authMessage(error.message);
  set({ recovery: false });
  return null;
}

/** الخروج يبقي بيانات الجهاز كما هي، ويوقف المزامنة فقط */
export async function signOut() {
  // تذكير هذا الجهاز يتوقف مع الخروج، والجلسة لازمة لمحو اشتراكه من الخادم
  await disablePush();
  await supabase.auth.signOut({ scope: 'local' });
}

/** يستبدل بيانات الجهاز ببيانات الحساب الحالي. بطلب صريح فقط. */
export async function replaceDeviceData() {
  if (!state.userId) return;
  await adoptAccount(state.userId);
  set({ status: 'idle', lastAt: null });
  await sync();
}
