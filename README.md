# ورد التدبر · Wird

تطبيق ويب (PWA) لحفظ القرآن وفهمه، يعمل على الجوال بدون إنترنت.

A Progressive Web App for memorizing and understanding the Quran. Offline first, Arabic RTL, phone first.

---

## المزايا

- **درس بخمس خطوات:** قراءة، تدبر، استحضار، تسميع، مراجعة.
- **مراجعة متباعدة:** كل مقطع يرجع لك في وقته حسب أدائك.
- **جلسة مرنة:** تحدد وقتك اليومي، والتطبيق يوزعه بين الجديد والمراجعة.
- **حد أدنى يومي وسلسلة أيام.**
- **يوميات** وصندوق روابط للدروس والمقاطع.
- **متابعة الأسرة:** بطاقة لكل فرد وملاحظات مؤرخة.
- **وضع الطريق:** مراجعة بالسمع آية بآية، وتستمر مع قفل الشاشة.
- **تذكير يومي** بإشعارات Web Push.
- **حساب اختياري** يزامن التقدم بين الأجهزة. بدون حساب يشتغل كل شي على الجهاز.

## Features

- Five-step lesson flow and spaced repetition review
- Flexible daily sessions, a daily minimum and streaks
- Journal, link inbox and family progress notes
- Hands-free "road mode" with verse-by-verse audio that survives screen lock
- Daily reminders over Web Push
- Optional account with cross-device sync; everything works locally without it

## التقنية · Stack

React 19 · TypeScript · Vite · Tailwind CSS 4 · Dexie (IndexedDB) · Supabase (Auth, Postgres + RLS, Edge Functions, pg_cron) · Vitest · Playwright · Cloudflare Workers (static assets)

## التشغيل · Getting started

```bash
npm install
cp .env.example .env.local   # optional: only needed for account sync
npm run dev
```

| Command | |
|---|---|
| `npm run dev` | تشغيل محلي · local dev server |
| `npm run test` | اختبارات المنطق · unit tests |
| `npm run typecheck` | فحص الأنواع · type check |
| `npm run build` | بناء الإنتاج · production build |
| `npm run e2e` | اختبار المسارات على البناء · end-to-end (needs `npx playwright install chromium`) |

## المزامنة والتذكير (اختياري) · Sync and reminders (optional)

1. Create a Supabase project and put its URL and publishable key in `.env.local`.
2. Run the SQL files in `supabase/migrations/` in order from the SQL Editor. Every table has row level security, so a user can only read their own rows.
3. Deploy the edge function with `supabase functions deploy push`, and set the `APP_URL` secret to your deployed app URL.
4. Store a random value as `cron_secret` in `private.config`, put your project URL and publishable key in `0004_cron.sql`, then run it.

No secret key ever goes into the front-end code.

## النشر · Deploy

`wrangler.jsonc` serves the `dist` folder as a single-page app on Cloudflare Workers:

```bash
npm run build
npx wrangler deploy
```

Any static host works too, since the build uses relative paths.

## المصادر · Sources

- **نص القرآن:** النص العثماني من [موسوعة القرآن الكريم](https://quranenc.com) برخصة CC BY 4.0، عبر حزمة quran-json. النص لا يُعدَّل يدويًا.
- **التلاوة:** ملفات آية بآية من [EveryAyah](https://everyayah.com)، تُجلب وقت الاستخدام ولا تُحفظ في المستودع.

## الرخصة · License

Code: MIT, see [LICENSE](LICENSE). The Quran text keeps its own CC BY 4.0 license.
