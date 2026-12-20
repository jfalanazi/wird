/**
 * اشتراك هذا الجهاز في إشعارات التذكير (Web Push).
 * الإشعار ترسله الدالة السحابية في الوقت الذي اختاره المستخدم، والتطبيق مغلق.
 */
import { SUPABASE_KEY, SUPABASE_URL } from '../config';
import { supabase } from './supabase';

export type PushSupport = 'ok' | 'needs-install' | 'unsupported';

/** على الآيفون لا تتاح الإشعارات إلا للتطبيق المثبَّت على الشاشة الرئيسية */
export function pushSupport(): PushSupport {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'ok';
  const ios =
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true;
  return ios && !standalone ? 'needs-install' : 'unsupported';
}

/** عامل الخدمة غائب في وضع التطوير، فلا ننتظره بلا نهاية */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
  ]);
}

export async function isSubscribed(): Promise<boolean> {
  if (pushSupport() !== 'ok') return false;
  const reg = await registration();
  return !!(await reg?.pushManager.getSubscription());
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** null عند النجاح، وإلا رسالة تُعرض. تُستدعى من ضغطة زر مباشرة (شرط الآيفون). */
export async function enablePush(): Promise<string | null> {
  if (pushSupport() !== 'ok') return 'هذا المتصفح لا يدعم الإشعارات.';
  // طلب الإذن أول شيء، قبل أي انتظار، وإلا رفضه الآيفون
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return 'الإشعارات غير مسموحة لهذا التطبيق. اسمح بها من إعدادات الجهاز ثم أعد المحاولة.';
  }
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/push`, { headers: { apikey: SUPABASE_KEY } });
    if (!res.ok) return 'خدمة التذكير غير جاهزة بعد.';
    const { publicKey } = (await res.json()) as { publicKey?: string };
    if (!publicKey) return 'خدمة التذكير غير جاهزة بعد.';

    const reg = await registration();
    if (!reg) return 'التطبيق لم يكتمل تثبيته بعد. أغلقه وافتحه ثم أعد المحاولة.';
    const key = keyBytes(publicKey);
    let sub = await reg.pushManager.getSubscription();
    // اشتراك قديم بمفتاح آخر لا يصله شيء: يُستبدل
    const old = sub?.options.applicationServerKey;
    if (sub && old && btoa(String.fromCharCode(...new Uint8Array(old))) !== btoa(String.fromCharCode(...key))) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });

    const keys = sub.toJSON().keys ?? {};
    const { error } = await supabase
      .from('push_subscriptions')
      .upsert({ endpoint: sub.endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: 'endpoint' });
    if (error) return 'تعذّر حفظ الاشتراك. تأكد من دخولك ثم أعد المحاولة.';
    return null;
  } catch {
    return navigator.onLine === false ? 'لا اتصال بالإنترنت.' : 'تعذّر تفعيل الإشعارات. حاول مرة أخرى.';
  }
}

interface Receipt {
  at: number;
  shown: boolean;
  error?: string;
}

/** آخر إشعار استلمه عامل الخدمة على هذا الجهاز، كما سجّله في push-sw.js */
async function lastReceipt(): Promise<Receipt | null> {
  try {
    const res = await (await caches.open('wird-push-log')).match('last');
    return res ? ((await res.json()) as Receipt) : null;
  } catch {
    return null;
  }
}

/** ينتظر وصول إشعار إلى هذا الجهاز بعد لحظة معيّنة */
async function waitForReceipt(since: number, timeoutMs: number): Promise<Receipt | null> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const r = await lastReceipt();
    if (r && r.at >= since) return r;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return null;
}

/**
 * يطلب من الخادم إشعارًا تجريبيًا لأجهزة هذا الحساب، ثم يتحقق من وصوله إلى هذا الجهاز.
 * يعيد رسالة تحدد أين توقف الإشعار إن لم يظهر.
 */
export async function sendTestPush(): Promise<string> {
  const started = Date.now() - 2000;
  try {
    const { data, error } = await supabase.functions.invoke('push', { body: { test: true } });
    if (error) return navigator.onLine === false ? 'لا اتصال بالإنترنت.' : 'تعذّر إرسال الإشعار التجريبي.';
    const r = data as { devices?: number; sent?: number };
    if (!r.devices) return 'لا جهاز مشترك في هذا الحساب. فعّل التذكير أولًا.';
    if (!r.sent) return 'خدمة الإشعار رفضت الإرسال. أوقف التذكير ثم فعّله من جديد.';
    const receipt = await waitForReceipt(started, 25_000);
    if (!receipt) {
      return 'خرج الإشعار من الخادم ولم يصل هذا الجهاز خلال ٢٥ ثانية. أوقف التذكير ثم فعّله من جديد وأعد التجربة.';
    }
    if (!receipt.shown) return `وصل الإشعار إلى الجهاز وتعذّر عرضه: ${receipt.error ?? 'سبب غير معروف'}`;
    return 'وصل الإشعار إلى هذا الجهاز وطُلب عرضه. إن لم تره فالجهاز يكتمه: أطفئ وضع التركيز، وراجع الإعدادات ← الإشعارات ← ورد التدبر.';
  } catch {
    return 'تعذّر إرسال الإشعار التجريبي.';
  }
}

/** يلغي اشتراك هذا الجهاز. لا يرمي. */
export async function disablePush(): Promise<void> {
  try {
    const reg = await registration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  } catch {
    /* الاشتراك المنتهي تمحوه الدالة السحابية عند أول إرسال فاشل */
  }
}
