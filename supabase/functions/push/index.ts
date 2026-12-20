// ورد التدبر — دالة التذكير اليومي (Supabase Edge Function)
//
// GET  : تعيد مفتاح VAPID العام ليشترك به التطبيق.
// POST : يستدعيها pg_cron كل عشر دقائق بسرّ الجدولة، فترسل تذكيرًا لمن حلّ وقته ولم ينجز ورده.
// POST {test:true} برمز المستخدم: ترسل إشعارًا تجريبيًا إلى أجهزة صاحب الرمز وحده.
//
// مفتاح VAPID يولَّد هنا عند أول تشغيل ويُحفظ في private.config، فلا يكتبه أحد بيده.
// بوابة الدوال تقبل المفتاح العام في ترويسة apikey، والإرسال محمي بسرّ الجدولة.
import { withSupabase } from 'jsr:@supabase/server@^1';
import webpush from 'npm:web-push@3.6.7';

// عنوان التطبيق المنشور، يُضبط بسرّ APP_URL في Supabase
const APP_URL = Deno.env.get('APP_URL') ?? 'http://localhost:5173';

/** عميل الخادم بصلاحية service_role، تجهّزه المنصة من مفاتيحها ولا يظهر مفتاحه في هذا الملف */
type Admin = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });

async function config(admin: Admin, key: string): Promise<string | null> {
  const { data, error } = await admin.rpc('push_config_get', { k: key });
  if (error) throw new Error(error.message);
  return (data as string | null) ?? null;
}

async function vapidKeys(admin: Admin): Promise<{ publicKey: string; privateKey: string }> {
  const stored = await config(admin, 'vapid');
  if (stored) return JSON.parse(stored);
  // سباق بين تشغيلين: الدالة في القاعدة تُبقي أول قيمة وتعيدها للاثنين
  const fresh = JSON.stringify(webpush.generateVAPIDKeys());
  const { data, error } = await admin.rpc('push_config_init', { k: 'vapid', v: fresh });
  if (error) throw new Error(error.message);
  return JSON.parse(data as string);
}

function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

interface Sub {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** عميل بصلاحية المستخدم نفسه: سياسات RLS تحصره في صفوفه */
type UserClient = {
  from: (table: string) => {
    select: (cols: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };
};

type Keys = { publicKey: string; privateKey: string };

/** يرسل إشعارًا واحدًا ويعيد رمز رد خدمة الإشعار (201 نجاح، 404 و410 اشتراك منتهٍ) */
async function send(s: Sub, payload: string, keys: Keys): Promise<number> {
  try {
    const res = await webpush.sendNotification(
      { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
      payload,
      { vapidDetails: { subject: APP_URL, ...keys }, TTL: 3600, urgency: 'high' },
    );
    return res.statusCode;
  } catch (e) {
    return (e as { statusCode?: number }).statusCode ?? 0;
  }
}

async function sendTest(admin: Admin, user: UserClient): Promise<Response> {
  const { data, error } = await user.from('push_subscriptions').select('endpoint,p256dh,auth');
  if (error) throw new Error(error.message);
  const subs = (data ?? []) as Sub[];
  const keys = await vapidKeys(admin);
  const payload = JSON.stringify({ title: 'ورد التدبر', body: 'إشعار تجريبي: التذكير يعمل على هذا الجهاز.', url: APP_URL });
  const statuses = await Promise.all(subs.map((s) => send(s, payload, keys)));
  const gone = subs.filter((_, i) => statuses[i] === 404 || statuses[i] === 410).map((s) => s.endpoint);
  if (gone.length) await admin.rpc('reminders_done', { sent: [], gone });
  return json(200, { devices: subs.length, sent: statuses.filter((c) => c >= 200 && c < 300).length, statuses });
}

async function handle(req: Request, admin: Admin, user: UserClient | null): Promise<Response> {
  try {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (req.method === 'GET') {
      const { publicKey } = await vapidKeys(admin);
      return json(200, { publicKey });
    }

    if (req.method !== 'POST') return json(405, { error: 'method' });

    const body = await req.json().catch(() => ({}));
    if (body && body.test === true) {
      if (!user) return json(401, { error: 'unauthorized' });
      return await sendTest(admin, user);
    }

    const secret = await config(admin, 'cron_secret');
    const given = req.headers.get('x-cron-secret') ?? '';
    if (!secret || !sameSecret(given, secret)) return json(401, { error: 'unauthorized' });

    const keys = await vapidKeys(admin);
    const { data, error } = await admin.rpc('due_reminders');
    if (error) throw new Error(error.message);
    const due = (data ?? []) as Sub[];

    const payload = JSON.stringify({
      title: 'ورد التدبر',
      body: 'وردك اليوم ينتظرك. دقائق قليلة تحفظ سلسلتك.',
      url: APP_URL,
    });
    const sent: string[] = [];
    const gone: string[] = [];
    let failed = 0;
    await Promise.all(
      due.map(async (s) => {
        const status = await send(s, payload, keys);
        if (status >= 200 && status < 300) sent.push(s.endpoint);
        // 404 و 410: الاشتراك انتهى عند خدمة الإشعار فيُمحى
        else if (status === 404 || status === 410) gone.push(s.endpoint);
        else failed++;
      }),
    );
    if (sent.length || gone.length) {
      const done = await admin.rpc('reminders_done', { sent, gone });
      if (done.error) throw new Error(done.error.message);
    }
    return json(200, { due: due.length, sent: sent.length, gone: gone.length, failed });
  } catch (e) {
    console.error(e);
    return json(500, { error: 'internal' });
  }
}

// 'none' لأن المتصفح يطلب المفتاح العام بلا دخول، والجدولة تُثبت نفسها بسرّها.
// و 'user' قبلها ليُعرَف صاحب طلب الإشعار التجريبي من رمزه.
export default {
  fetch: withSupabase({ auth: ['user', 'none'] }, (req, ctx) =>
    handle(
      req,
      ctx.supabaseAdmin as unknown as Admin,
      ctx.authMode === 'user' ? (ctx.supabase as unknown as UserClient) : null,
    )),
};
