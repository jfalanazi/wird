// اختبار المسارات الأساسية على البناء النهائي.
import { chromium } from 'playwright';
import { preview } from 'vite';
import { mkdirSync } from 'node:fs';

const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const server = await preview({ preview: { port: 4179, strictPort: true } });
const url = 'http://localhost:4179/';
const browser = await chromium.launch();
const errors = [];
let failed = false;
const check = (name, ok) => {
  console.log(`${ok ? '✓' : '✗'} ${name}`);
  if (!ok) failed = true;
};
const phone = { viewport: { width: 390, height: 844 }, locale: 'ar' };
const open = async (ctx) => {
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
};
const ready = (page) => page.waitForSelector('#start-session, .lesshead b');
const bar = (page) => page.textContent('.bar');
/** يكمل المقطع المعروض: خطوات الدرس الجديد إن وُجدت ثم التقييم */
const finishItem = async (page, mastery = 5) => {
  while (await page.locator('.card:not(.flat) .row .btn:not(.quiet):not(#finish-item)').count()) {
    await page.click('.card:not(.flat) .row .btn:not(.quiet):not(#finish-item)');
  }
  await page.click(`.mastery button:nth-child(${mastery})`);
  await page.click('#finish-item');
};

try {
  /* ---- جلسة أولى لمستخدم جديد ---- */
  const ctx = await browser.newContext(phone);
  const page = await open(ctx);
  await page.goto(url, { waitUntil: 'networkidle' });
  await ready(page);
  check('يفتح على سؤال الوقت', (await page.textContent('main')).includes('كم معك من الوقت؟'));
  check('خطة ١٥ دقيقة لمستخدم جديد: درس جديد', (await page.textContent('main')).includes('درس جديد'));
  check('لا تمرير أفقي', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (shots) await page.screenshot({ path: `${shots}/1-time.png` });

  await page.click('.timebtn:nth-child(3)'); // ٣٠ دقيقة: درسان جديدان
  await page.click('#start-session');
  await page.waitForSelector('.sessbar');
  check('الجلسة تبدأ بسورة الناس', (await page.textContent('.card:not(.flat) .lesshead b')).includes('الناس'));
  check('شريط الجلسة: المقطع ١ من ٢', (await page.textContent('.sessbar')).includes('١ من ٢'));
  await page.evaluate(() => document.fonts.ready);
  check('خط المصحف محمّل', await page.evaluate(() => document.fonts.check('25px "Amiri Quran"', 'قُلۡ')));
  check('درس جديد بخمس خطوات', (await page.locator('.card:not(.flat) .steprail div').count()) === 5);
  if (shots) await page.screenshot({ path: `${shots}/2-lesson.png` });
  await finishItem(page);
  await page.waitForFunction(() => document.querySelector('.card:not(.flat) .lesshead b')?.textContent.includes('الفلق'));
  check('ينتقل إلى المقطع الثاني', (await page.textContent('.sessbar')).includes('٢ من ٢'));

  /* ---- استكمال الجلسة بعد إغلاق التطبيق ---- */
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.sessbar');
  check('الجلسة تُستكمل بعد إعادة التحميل', (await page.textContent('.card:not(.flat) .lesshead b')).includes('الفلق'));
  check('التقدم محفوظ', (await bar(page)).includes('١/٦٩'));
  check('السلسلة تبدأ بأول مقطع', (await bar(page)).includes('✓ ١ يوم'));

  /* ---- بدون إنترنت ---- */
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('.sessbar', { timeout: 8000 });
  check('يعمل بدون إنترنت', (await page.textContent('.card:not(.flat) .lesshead b')).includes('الفلق'));
  check('خط المصحف متاح بدون إنترنت', await page.evaluate(async () => {
    await document.fonts.ready;
    return document.fonts.check('25px "Amiri Quran"', 'قُلۡ');
  }));
  await finishItem(page, 4);
  await page.waitForSelector('#start-session');
  check('ملخص الجلسة بعد آخر مقطع', (await page.textContent('main')).includes('انتهت الجلسة'));
  check('مقطعان منجزان', (await bar(page)).includes('٢/٦٩'));
  if (shots) await page.screenshot({ path: `${shots}/3-summary.png` });
  /* ---- اليوميات: الجلسة تُسجَّل تلقائيًا، والملاحظة اختيارية ---- */
  await page.fill('#j-reflection', 'الخنّاس يتأخر عند الذكر');
  await page.click('#save-journal');
  await page.click('nav button:nth-child(3)');
  await page.waitForSelector('[data-entry]');
  const entry = await page.textContent('[data-entry]');
  check('الجلسة في اليوميات بمقطعيها', entry.includes('مقطعان') && entry.includes('الناس') && entry.includes('الفلق'));
  check('والخاطرة محفوظة معها', entry.includes('الخنّاس يتأخر عند الذكر'));
  await page.fill('#free-note', 'خاطرة بلا جلسة');
  await page.click('#add-note');
  await page.waitForFunction(() => document.querySelectorAll('[data-entry]').length === 2);
  check('خاطرة حرة تُضاف', (await page.textContent('[data-entry]')).includes('خاطرة بلا جلسة'));
  if (shots) await page.screenshot({ path: `${shots}/5-journal.png`, fullPage: true });

  /* ---- قائمة المزيد بلا شبكة ---- */
  await page.click('nav button:nth-child(4)');
  await page.click('[data-sub="similar"]');
  await page.waitForSelector('.pair');
  check('المتشابهات تُعرض بلا شبكة', (await page.locator('.pair').count()) === 16);
  await ctx.setOffline(false);

  /* ---- صندوق الروابط ---- */
  await page.click('.backlink');
  await page.click('[data-sub="links"]');
  await page.fill('#link-url', 'ليس رابطًا');
  await page.click('#add-link');
  check('يرفض ما ليس رابطًا', (await page.locator('[data-link]').count()) === 0);
  await page.fill('#link-url', 'youtu.be/abc123');
  await page.fill('#link-note', 'طريقة الربط بين الصفحات');
  await page.click('#add-link');
  await page.waitForSelector('[data-link]');
  check('يضيف الرابط ويكمل البروتوكول', (await page.getAttribute('[data-link] a', 'href')) === 'https://youtu.be/abc123');
  check('الرابط يفتح في نافذة جديدة بأمان', (await page.getAttribute('[data-link] a', 'rel')).includes('noopener'));
  await page.click('[data-link] .chip');
  await page.fill('[data-link] textarea', 'اقرأ آخر آية في الصفحة مع أول آية بعدها خمس مرات');
  await page.click('[data-link] .btn:not(.quiet)');
  await page.waitForFunction(() => document.querySelectorAll('[data-link]').length === 0);
  await page.click('text=تمت معالجته · ١');
  check('تسجيل المهارة ينقله إلى المعالَج', (await page.textContent('[data-link]')).includes('خمس مرات'));
  if (shots) await page.screenshot({ path: `${shots}/6-links.png`, fullPage: true });

  /* ---- متابعة الأسرة ---- */
  await page.click('.backlink');
  await page.click('[data-sub="family"]');
  await page.fill('#member-name', 'سالم');
  await page.click('#add-member');
  await page.waitForSelector('[data-member]');
  await page.fill('[data-member] input >> nth=0', 'أتمّ الناس');
  await page.click('[data-member] .btn:not(.quiet)');
  await page.fill('[data-member] textarea', 'يحفظ أسرع بالتلقين');
  await page.click('[data-member] .btn.quiet');
  await page.waitForSelector('.famnote');
  check('فرد الأسرة وملاحظته', (await page.textContent('.famnote')).includes('يحفظ أسرع بالتلقين'));
  if (shots) await page.screenshot({ path: `${shots}/7-family.png`, fullPage: true });
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('nav button:nth-child(4)');
  await page.waitForFunction(() => document.querySelector('.menu')?.textContent.includes('في المتابعة'));
  check('القائمة تعرض العدّادات بعد إعادة التحميل',
    (await page.textContent('.menu')).includes('١ في المتابعة') && !(await page.textContent('.menu')).includes('تنتظر المعالجة'));
  await page.click('[data-sub="family"]');
  await page.waitForSelector('[data-member]');
  check('بيانات الفرد محفوظة', (await page.inputValue('[data-member] input >> nth=0')) === 'أتمّ الناس');

  /* ---- إنهاء الجلسة مبكرًا ---- */
  await page.click('nav button:nth-child(1)');
  await page.click('#start-session');
  await page.waitForSelector('.sessbar');
  await page.click('.sessbar .chip');
  await page.waitForSelector('#start-session');
  check('إنهاء جلسة بلا إنجاز يعيد لسؤال الوقت', !(await page.textContent('main')).includes('انتهت الجلسة'));

  /* ---- الإعداد: الحد الأدنى بالدقائق ---- */
  await page.click('nav button:nth-child(4)');
  await page.click('[data-sub="settings"]');
  await page.click('text=٣٠ دقيقة');
  await page.waitForFunction(() => !document.querySelector('.bar')?.textContent.includes('✓'));
  check('رفع الحد الأدنى يلغي تحقق اليوم إن لم تكفِ الدقائق', (await bar(page)).includes('٠ يوم'));
  await page.click('text=٥ دقيقة');
  await page.waitForFunction(() => document.querySelector('.bar')?.textContent.includes('✓'));

  /* ---- اليوم التالي: المراجعة قبل الجديد ---- */
  const ctx2 = await browser.newContext({ ...phone, colorScheme: 'dark' });
  const p2 = await open(ctx2);
  await p2.clock.install({ time: new Date(Date.now() + 26 * 3600 * 1000) });
  await p2.goto(url, { waitUntil: 'networkidle' });
  await ready(p2);
  await p2.click('#start-session');
  await p2.waitForSelector('.sessbar');
  await finishItem(p2, 4);
  await p2.waitForSelector('#start-session');
  await p2.clock.fastForward(26 * 3600 * 1000);
  await p2.reload({ waitUntil: 'networkidle' });
  await ready(p2);
  check('في الغد: الخطة تبدأ بالمراجعة المستحقّة', (await p2.textContent('main')).includes('١ مراجعة مستحقّة'));
  check('السلسلة حيّة واليوم لم يُنجز بعد', (await bar(p2)).includes('١ يوم') && !(await bar(p2)).includes('✓'));
  await p2.click('#start-session');
  await p2.waitForSelector('.sessbar');
  check('المراجعة مختصرة: استحضار ثم تقييم',
    (await p2.locator('.card:not(.flat) .steprail').count()) === 0 && (await p2.locator('.mastery button').count()) === 5);
  if (shots) await p2.screenshot({ path: `${shots}/4-review-dark.png` });
  await finishItem(p2, 5);
  await p2.waitForFunction(() => document.querySelector('.bar')?.textContent.includes('✓ ٢ يوم'));
  check('السلسلة تصير يومين', true);

  /* ---- نقل تقدم النسخة التجريبية من localStorage ---- */
  const day = (back) => new Date(Date.now() - back * 864e5).toLocaleDateString('en-CA');
  const ctx3 = await browser.newContext(phone);
  await ctx3.addInitScript(([d1]) => {
    if (!localStorage.getItem('wird.v1'))
      localStorage.setItem('wird.v1', JSON.stringify({
        items: { 's114-1': { stage: 1, last: d1, due: '2099-01-01', reps: 2, m: 5 },
                 's113-1': { stage: 0, last: d1, due: '2099-01-01', reps: 1, m: 4 } },
        streak: 3, lastDay: d1 }));
  }, [day(1)]);
  const p3 = await open(ctx3);
  await p3.goto(url, { waitUntil: 'networkidle' });
  await p3.waitForFunction(() => document.querySelector('.bar')?.textContent.includes('٢/٦٩'), null, { timeout: 8000 });
  check('ينقل تقدم النسخة التجريبية', (await p3.textContent('main')).includes('الإخلاص'));
  check('ويحفظ سلسلتها', (await bar(p3)).includes('٣ يوم'));

  /* ---- ترقية قاعدة بيانات الإصدار الأول ---- */
  const ctx4 = await browser.newContext(phone);
  await ctx4.addInitScript(([d1]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const req = indexedDB.open('wird', 10); // الإصدار 1 في Dexie
    req.onupgradeneeded = () => {
      const idb = req.result;
      idb.createObjectStore('participants', { keyPath: 'id' }).put({ id: 'self', name: 'أنا', kind: 'self' });
      const pr = idb.createObjectStore('progress', { keyPath: ['participantId', 'lessonId'] });
      pr.createIndex('participantId', 'participantId');
      pr.createIndex('due', 'due');
      pr.put({ participantId: 'self', lessonId: 's114-1', stage: 0, due: '2099-01-01', last: d1, reps: 1, mastery: 4, updatedAt: 1 });
      const meta = idb.createObjectStore('meta', { keyPath: 'key' });
      meta.put({ key: 'streak', value: { count: 4, lastDay: d1 } });
      meta.put({ key: 'migratedV1', value: true });
    };
    req.onsuccess = () => req.result.close();
  }, [day(1)]);
  const p4 = await open(ctx4);
  await p4.goto(url, { waitUntil: 'networkidle' });
  await p4.waitForFunction(() => document.querySelector('.bar')?.textContent.includes('١/٦٩'), null, { timeout: 8000 });
  check('ترقية بيانات الإصدار الأول تحفظ التقدم والسلسلة', (await bar(p4)).includes('٤ يوم'));

  /* ---- الحساب والمزامنة، على خادم وهمي يحاكي Supabase ---- */
  const fake = { tables: {}, clock: Date.now(), calls: [] };
  const KEYS = { participants: ['id'], progress: ['participant_id', 'lesson_id'], settings: [] };
  const TEST_USER = { id: '11111111-1111-4111-8111-111111111111', email: 'test@example.com' };
  const TEST_PASSWORD = 'e2e-only-' + Math.random().toString(36).slice(2);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (route, status, body) =>
    route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const mockSupabase = (ctx) =>
    ctx.route('https://*.supabase.co/**', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (u.pathname === '/auth/v1/token') {
        const body = req.postDataJSON();
        if (body.password !== TEST_PASSWORD)
          return json(route, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
        const exp = Math.floor(Date.now() / 1000) + 3600;
        return json(route, 200, {
          access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: TEST_USER.id, exp, role: 'authenticated' })}.sig`,
          token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'refresh',
          user: { ...TEST_USER, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
        });
      }
      if (u.pathname === '/auth/v1/user') {
        if (req.method() === 'PUT') fake.calls.push('PUT user ' + Object.keys(req.postDataJSON()).join(','));
        return json(route, 200, { ...TEST_USER, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });
      }
      if (u.pathname === '/auth/v1/recover') fake.calls.push('POST recover');
      if (u.pathname.startsWith('/auth/v1/')) return json(route, 200, {});
      // دالة التذكير لم تُنشر في هذا الخادم الوهمي
      if (u.pathname.startsWith('/functions/v1/')) return json(route, 503, { error: 'not deployed' });
      const table = u.pathname.replace('/rest/v1/', '');
      const rows = (fake.tables[table] ??= new Map());
      const keyOf = (r) => (KEYS[table] ?? ['id']).map((k) => r[k]).join('|');
      const touch = () => new Date((fake.clock += 1000)).toISOString();
      fake.calls.push(`${req.method()} ${table}${u.search}`);
      if (req.method() === 'POST') {
        for (const r of req.postDataJSON()) rows.set(keyOf(r), { ...rows.get(keyOf(r)), ...r, updated_at: touch() });
        return json(route, 201, []);
      }
      if (req.method() === 'PATCH') {
        const ids = (u.searchParams.get('id') ?? '').replace(/^in\.\(|\)$/g, '').split(',').map((x) => x.replace(/"/g, ''));
        for (const [k, r] of rows) if (ids.includes(String(r.id))) rows.set(k, { ...r, ...req.postDataJSON(), updated_at: touch() });
        return json(route, 204, []);
      }
      const since = (u.searchParams.get('updated_at') ?? '').replace(/^gte\./, '');
      const offset = Number(u.searchParams.get('offset') ?? 0);
      const limit = Number(u.searchParams.get('limit') ?? 1000);
      const out = [...rows.values()].filter((r) => !since || r.updated_at >= since)
        .sort((a, b) => a.updated_at.localeCompare(b.updated_at));
      return json(route, 200, out.slice(offset, offset + limit));
    });
  const openSettings = async (page) => {
    await page.click('nav button:nth-child(4)');
    await page.click('[data-sub="settings"]');
    await page.waitForSelector('#account-card');
  };
  const live = (t) => [...(fake.tables[t]?.values() ?? [])].filter((r) => !r.deleted);

  // الجهاز الأول: يدرس بلا حساب، ثم يدخل فيُرفع ما عنده
  const ctxA = await browser.newContext(phone);
  await mockSupabase(ctxA);
  const pa = await open(ctxA);
  await pa.goto(url, { waitUntil: 'networkidle' });
  await ready(pa);
  await pa.click('#start-session');
  await pa.waitForSelector('.sessbar');
  await finishItem(pa, 5);
  await pa.waitForSelector('#j-reflection');
  await pa.fill('#j-reflection', 'خاطرة من الجهاز الأول');
  await pa.click('#save-journal');
  await openSettings(pa);
  check('بطاقة الحساب تظهر بلا دخول والتطبيق يعمل بدونه', (await pa.locator('#acc-signin').count()) === 1);
  check('زر الدخول معطَّل حتى تكتمل البيانات', await pa.isDisabled('#acc-signin'));
  check('التذكير يطلب حسابًا أولًا', (await pa.textContent('#reminder-card')).includes('يحتاج حسابًا'));
  await pa.fill('#acc-email', TEST_USER.email);
  await pa.fill('#acc-password', 'wrong-password');
  await pa.click('#acc-signin');
  await pa.waitForSelector('#acc-message');
  check('كلمة مرور خاطئة تعطي رسالة واضحة', (await pa.textContent('#acc-message')).includes('غير صحيحة'));
  // المتصفح يسجّل رد الخادم 400 على كلمة المرور الخاطئة، وهو متوقَّع هنا
  errors.splice(0, errors.length, ...errors.filter((e) => !e.includes('status of 400') && !e.includes('status of 503')));
  await pa.fill('#acc-password', TEST_PASSWORD);
  await pa.click('#acc-signin');
  await pa.waitForFunction(() => document.querySelector('#sync-status')?.textContent.includes('آخر مزامنة'), null, { timeout: 8000 });
  check('بعد الدخول يُرفع التقدم والنشاط واليومية',
    live('progress').length === 1 && live('activity').length === 1 && live('journal').length === 1 &&
    live('journal')[0].reflection === 'خاطرة من الجهاز الأول');
  check('الرفع لا يرسل معرّف المالك من الجهاز', live('progress').every((r) => !('owner_id' in r)));
  check('لا شيء ينتظر الرفع بعد المزامنة', !(await pa.textContent('#sync-status')).includes('ينتظر'));
  await ctxA.grantPermissions(['notifications']);
  await pa.fill('#reminder-time', '20:30');
  await pa.click('#reminder-on');
  await pa.waitForSelector('#reminder-message');
  check('تعذّر خدمة التذكير يعطي رسالة ولا يحفظ وقتًا', (await pa.textContent('#reminder-message')).includes('غير جاهزة') &&
    live('settings').every((r) => !r.reminder_time));
  if (shots) await pa.screenshot({ path: `${shots}/5-account.png` });

  // الجهاز الثاني: يدخل فيستلم كل شيء
  const ctxB = await browser.newContext(phone);
  await mockSupabase(ctxB);
  const pb = await open(ctxB);
  await pb.goto(url, { waitUntil: 'networkidle' });
  await ready(pb);
  await openSettings(pb);
  await pb.fill('#acc-email', TEST_USER.email);
  await pb.fill('#acc-password', TEST_PASSWORD);
  await pb.click('#acc-signin');
  await pb.waitForFunction(() => document.querySelector('.bar')?.textContent.includes('١/٦٩'), null, { timeout: 8000 });
  await pb.waitForFunction(() => document.querySelector('.bar')?.textContent.includes('✓ ١ يوم'), null, { timeout: 8000 });
  check('الجهاز الثاني يستلم التقدم والسلسلة', true);
  await pb.click('nav button:nth-child(3)');
  await pb.waitForFunction(() => document.querySelector('main')?.textContent.includes('خاطرة من الجهاز الأول'));
  check('ويستلم اليوميات', true);

  // بلا إنترنت: الكتابة محلية، وتُرفع عند عودة الاتصال
  await ctxB.setOffline(true);
  await pb.fill('#free-note', 'كُتبت بلا إنترنت');
  await pb.click('#add-note');
  await pb.waitForFunction(() => document.querySelector('main')?.textContent.includes('كُتبت بلا إنترنت'));
  await pb.waitForTimeout(3500);
  check('بلا إنترنت: اليومية تُحفظ محليًا ولا تصل الخادم', live('journal').length === 1);
  await ctxB.setOffline(false);
  await pb.waitForFunction(() => true);
  const t0 = Date.now();
  while (live('journal').length < 2 && Date.now() - t0 < 8000) await pb.waitForTimeout(200);
  check('عند عودة الاتصال تُرفع تلقائيًا', live('journal').length === 2);

  // حذف من الجهاز الثاني يصل الأول
  await pb.click('nav button:nth-child(4)');
  await pb.click('[data-sub="settings"]');
  await pb.waitForSelector('#sync-now');
  await pa.click('#sync-now');
  await pa.waitForFunction(() => document.querySelector('#sync-status')?.textContent.includes('آخر مزامنة'));
  await pa.click('nav button:nth-child(3)');
  await pa.waitForFunction(() => document.querySelector('main')?.textContent.includes('كُتبت بلا إنترنت'), null, { timeout: 8000 });
  check('الجهاز الأول يستلم ما كُتب على الثاني', true);

  // استعادة كلمة المرور: طلب الرابط، ثم فتح التطبيق من الرابط وتعيين كلمة جديدة
  const ctxR = await browser.newContext(phone);
  await mockSupabase(ctxR);
  const pr = await open(ctxR);
  await pr.goto(url, { waitUntil: 'networkidle' });
  await ready(pr);
  await openSettings(pr);
  await pr.fill('#acc-email', TEST_USER.email);
  await pr.click('#acc-forgot');
  await pr.waitForSelector('#acc-message');
  check('طلب استعادة كلمة المرور يُرسَل', fake.calls.includes('POST recover'));
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: TEST_USER.id, exp, role: 'authenticated' })}.sig`;
  await pr.goto(`${url}#access_token=${token}&refresh_token=refresh&expires_in=3600&expires_at=${exp}&token_type=bearer&type=recovery`);
  await pr.reload({ waitUntil: 'networkidle' });
  await pr.waitForSelector('#acc-new-password', { timeout: 8000 });
  check('رابط الاستعادة يفتح نموذج كلمة المرور الجديدة', true);
  await pr.fill('#acc-new-password', TEST_PASSWORD);
  await pr.click('#acc-save-password');
  await pr.waitForFunction(() => !document.querySelector('#acc-new-password'), null, { timeout: 8000 });
  check('كلمة المرور الجديدة تُحفظ', fake.calls.some((c) => c.startsWith('PUT user') && c.includes('password')));

  /* ---- وضع الطريق، بملف صوت قصير بدل التلاوة الحقيقية ---- */
  const wav = (() => {
    const rate = 8000, n = Math.floor(rate * 0.3), b = Buffer.alloc(44 + n * 2);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
    b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
    b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
    return b;
  })();
  const audioHits = [];
  const ctxD = await browser.newContext(phone);
  await ctxD.route('https://everyayah.com/**', (route) => {
    audioHits.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'audio/wav' }, body: wav });
  });
  const pd = await open(ctxD);
  await pd.goto(url, { waitUntil: 'networkidle' });
  await ready(pd);
  const skipVerses = async (page, n) => {
    for (let i = 0; i < n; i++) {
      await page.waitForSelector('#drive-stage');
      await page.click('#drive-next');
      await page.waitForTimeout(450);
    }
  };
  // مستخدم جديد: تهيئة سمعية للدرس الأول، بلا تسجيل
  await pd.click('#drive-open');
  await pd.click('#drive-start');
  await pd.waitForSelector('#drive-stage[data-phase="listen"]', { timeout: 8000 });
  check('وضع الطريق لمستخدم جديد يبدأ بسماع الآية', (await pd.textContent('#drive-stage')).trim().length > 5);
  check('التلاوة تُطلب بمرجع السورة والآية', audioHits.includes('/data/Hudhaify_64kbps/114001.mp3') && audioHits.length === 6);
  await skipVerses(pd, 6);
  await pd.waitForSelector('#drive-done', { timeout: 8000 });
  check('التهيئة السمعية لا تُسجَّل في التقدم', (await bar(pd)).includes('٠/٦٩'));
  await pd.click('#drive >> text=رجوع');
  // تنزيل الجزء كاملًا للسفر
  await pd.click('#drive-open');
  await pd.waitForFunction(() => document.querySelector('#drive-saved')?.textContent.includes('٦ من ٥٦٤'));
  check('يعرض ما على الجهاز من التلاوة', true);
  await pd.click('#drive-download');
  await pd.waitForFunction(() => document.querySelector('#drive-saved')?.textContent.includes('كاملة'), null, { timeout: 30000 });
  check('تنزيل جزء عمّ كاملًا: كل آية مرة واحدة', new Set(audioHits).size === 564 && audioHits.length === 564);
  await pd.click('#drive >> text=رجوع');
  // بعد حفظ الدرس: مراجعة بالتسميع، وتقييم بزر واحد
  await pd.click('#start-session');
  await pd.waitForSelector('.sessbar');
  await finishItem(pd, 3);
  await pd.waitForSelector('#start-session');
  audioHits.length = 0;
  await pd.click('#drive-open');
  await pd.click('#drive-start');
  await pd.waitForSelector('#drive-stage[data-phase="recite"]', { timeout: 8000 });
  if (shots) await pd.screenshot({ path: `${shots}/6-drive.png` });
  check('المراجعة تبدأ بالتسميع قبل السماع', (await pd.textContent('#drive-stage')).includes('سمّع الآية'));
  check('التلاوة المحفوظة على الجهاز لا تُطلب من الشبكة ثانية', audioHits.length === 0);
  await pd.click('#drive-pause');
  check('الإيقاف المؤقت يتحول إلى متابعة', (await pd.textContent('#drive-pause')).includes('متابعة'));
  await pd.click('#drive-pause');
  await skipVerses(pd, 6);
  await pd.waitForSelector('#drive-solid', { timeout: 8000 });
  await pd.click('#drive-solid');
  await pd.waitForSelector('#drive-done', { timeout: 8000 });
  check('تقييم وضع الطريق يُسجَّل مراجعة', (await pd.textContent('#drive')).includes('سُجّلت ١'));
  const driveRows = await pd.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('wird');
    req.onsuccess = () => {
      const tx = req.result.transaction(['activity', 'progress']);
      const out = {};
      tx.objectStore('activity').getAll().onsuccess = (e) => (out.activity = e.target.result.map((a) => a.kind + ':' + a.mastery));
      tx.objectStore('progress').getAll().onsuccess = (e) => (out.reps = e.target.result.map((p) => p.reps));
      tx.oncomplete = () => resolve(out);
    };
  }));
  check('والتكرار يزيد دون درس جديد', driveRows.activity.join() === 'new:3,extra:4' && driveRows.reps.join() === '2');

  // الخروج يبقي البيانات على الجهاز
  await pb.click('#acc-signout');
  await pb.waitForSelector('#acc-signin');
  check('الخروج يبقي التقدم على الجهاز', (await bar(pb)).includes('١/٦٩'));

  errors.splice(0, errors.length, ...errors.filter((e) => !e.includes('status of 503')));
  check('لا أخطاء في لوحة المتصفح', errors.length === 0);
  if (errors.length) console.log(errors);
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
process.exit(failed ? 1 : 0);
