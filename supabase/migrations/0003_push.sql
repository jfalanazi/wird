-- ورد التدبر — التذكير اليومي بإشعارات Web Push
--
-- لا أحد يكتب سرًّا بيده: مفتاح VAPID تولّده الدالة السحابية عند أول تشغيل وتحفظه هنا،
-- وسرّ الجدولة يولَّد في هذا الملف. كلاهما في مخطط private الذي لا تعرضه واجهة البيانات.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.config (
  key   text primary key,
  value text not null
);
revoke all on private.config from public, anon, authenticated;
-- بلا أي سياسة: لا يصل إليه إلا الدوال المعرَّفة أدناه بصلاحية مالكها
alter table private.config enable row level security;

insert into private.config (key, value)
values ('cron_secret', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (key) do nothing;

-- اشتراكات الإشعار: صف لكل متصفح أو جهاز مثبَّت عليه التطبيق
create table public.push_subscriptions (
  endpoint      text primary key check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  owner_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p256dh        text not null check (char_length(p256dh) between 1 and 200),
  auth          text not null check (char_length(auth) between 1 and 100),
  created_at    timestamptz not null default now(),
  -- آخر يوم (بمنطقة المستخدم) أُرسل فيه تذكير، حتى لا يتكرر في اليوم نفسه
  last_sent_day date
);
create index push_subscriptions_owner on public.push_subscriptions (owner_id);

alter table public.push_subscriptions enable row level security;
alter table public.push_subscriptions force row level security;
create policy push_subscriptions_owner on public.push_subscriptions for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
revoke all on public.push_subscriptions from anon;
-- الحذف هنا حقيقي: إلغاء الاشتراك يمحو الصف
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- منطقة المستخدم الزمنية، أو الرياض إن غابت أو كانت غير صالحة
create or replace function private.tz(owner uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.timezone
       from public.settings s
      where s.owner_id = owner
        and exists (select 1 from pg_catalog.pg_timezone_names n where n.name = s.timezone)),
    'Asia/Riyadh');
$$;

-- من يستحق التذكير الآن: حلّ وقت تذكيره خلال الساعة الماضية بتوقيته،
-- ولم يُذكَّر اليوم، ولم يسجّل أي إنجاز اليوم.
create or replace function public.due_reminders()
returns table (endpoint text, p256dh text, auth text)
language sql
stable
security definer
set search_path = ''
as $$
  select ps.endpoint, ps.p256dh, ps.auth
    from public.push_subscriptions ps
    join public.settings s on s.owner_id = ps.owner_id
   cross join lateral (
     select (now() at time zone private.tz(ps.owner_id)) as local_now
   ) t
   where s.reminder_time is not null
     and t.local_now::time >= s.reminder_time
     -- طرح الوقتين لا يلتفّ عند منتصف الليل، فتذكير الساعة ٢٣:٣٠ يُرسل حتى آخر اليوم
     and t.local_now::time - s.reminder_time < interval '1 hour'
     and ps.last_sent_day is distinct from t.local_now::date
     and not exists (
       select 1 from public.activity a
        where a.owner_id = ps.owner_id
          and a.participant_id = 'self'
          and a.day = t.local_now::date
          and not a.deleted);
$$;

-- بعد الإرسال: يختم ما أُرسل، ويمحو الاشتراكات التي أبلغت خدمة الإشعار بانتهائها
create or replace function public.reminders_done(sent text[], gone text[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.push_subscriptions ps
     set last_sent_day = (now() at time zone private.tz(ps.owner_id))::date
   where ps.endpoint = any (sent);
  delete from public.push_subscriptions ps where ps.endpoint = any (gone);
$$;

create or replace function public.push_config_get(k text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select value from private.config where key = k;
$$;

-- يحفظ القيمة إن لم تكن موجودة، ويعيد القيمة المحفوظة في الحالتين
create or replace function public.push_config_init(k text, v text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.config (key, value) values (k, v) on conflict (key) do nothing;
  return (select value from private.config where key = k);
end;
$$;

-- هذه الدوال للدالة السحابية وحدها (service_role)، لا للتطبيق ولا للزائر
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.due_reminders()',
    'public.reminders_done(text[], text[])',
    'public.push_config_get(text)',
    'public.push_config_init(text, text)',
    'private.tz(uuid)'
  ]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  grant execute on function public.due_reminders() to service_role;
  grant execute on function public.reminders_done(text[], text[]) to service_role;
  grant execute on function public.push_config_get(text) to service_role;
  grant execute on function public.push_config_init(text, text) to service_role;
end;
$$;
