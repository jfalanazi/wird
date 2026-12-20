-- ورد التدبر — جدولة التذكير كل عشر دقائق
-- يُشغَّل بعد نشر الدالة السحابية push. السرّ يُقرأ من private.config وقت كل استدعاء.
-- قبل التشغيل: ضع عنوان مشروعك ومفتاحه العام مكان YOUR-PROJECT و YOUR_PUBLISHABLE_KEY.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.unschedule(jobid) from cron.job where jobname = 'wird-reminders';

select cron.schedule(
  'wird-reminders',
  '*/10 * * * *',
  $job$
  select net.http_post(
    url     := 'https://YOUR-PROJECT.supabase.co/functions/v1/push',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      -- المفتاح العام يكفي بوابة الدوال، والحماية الفعلية بسرّ الجدولة
      'apikey', 'YOUR_PUBLISHABLE_KEY',
      'x-cron-secret', (select value from private.config where key = 'cron_secret')
    ),
    body    := '{}'::jsonb,
    -- المهلة الافتراضية خمس ثوانٍ لا تكفي أول تشغيل للدالة بعد سكونها
    timeout_milliseconds := 30000
  );
  $job$
);
