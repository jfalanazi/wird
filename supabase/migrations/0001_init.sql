-- ورد التدبر — الجداول الأساسية للمزامنة
-- يُشغَّل مرة واحدة من SQL Editor في لوحة Supabase.
--
-- القاعدة: كل صف يحمل owner_id، وسياسة RLS تحصر كل مستخدم في صفوفه قراءةً وكتابةً.
-- المعرّفات يولّدها التطبيق (يعمل بدون إنترنت)، والحذف «ناعم» بعمود deleted
-- حتى ينتقل الحذف بين الأجهزة.

-- يحدّث updated_at بتوقيت الخادم عند كل كتابة، فلا يُعتمد على ساعة الجهاز في المزامنة
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- المشاركون: صاحب الحساب (self) وأفراد الأسرة المتابَعون
create table public.participants (
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null check (char_length(id) between 1 and 64),
  name       text not null check (char_length(name) between 1 and 60),
  kind       text not null check (kind in ('self', 'spouse', 'child')),
  reached    text not null default '' check (char_length(reached) <= 200),
  suits      text not null default '' check (char_length(suits) <= 200),
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (owner_id, id)
);

-- تقدم الحفظ: صف لكل مقطع لكل مشارك
create table public.progress (
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  participant_id text not null,
  lesson_id      text not null check (char_length(lesson_id) between 1 and 32),
  stage          smallint not null check (stage between 0 and 20),
  due            date not null,
  last           date not null,
  reps           integer not null check (reps >= 1),
  mastery        smallint not null check (mastery between 1 and 5),
  deleted        boolean not null default false,
  updated_at     timestamptz not null default now(),
  primary key (owner_id, participant_id, lesson_id)
);

-- سجل النشاط: سطر لكل مقطع أُنجز. منه تُحسب السلسلة.
create table public.activity (
  id             uuid primary key,
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  participant_id text not null,
  day            date not null,
  lesson_id      text not null default '' check (char_length(lesson_id) <= 32),
  kind           text not null check (kind in ('new', 'review', 'extra', 'imported')),
  seconds        integer not null check (seconds between 0 and 86400),
  mastery        smallint check (mastery between 1 and 5),
  min            smallint check (min between 1 and 240),
  at             timestamptz not null,
  deleted        boolean not null default false,
  updated_at     timestamptz not null default now()
);

-- اليوميات
create table public.journal (
  id             uuid primary key,
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  participant_id text not null,
  day            date not null,
  at             timestamptz not null,
  done           jsonb not null default '[]'::jsonb check (jsonb_typeof(done) = 'array'),
  seconds        integer not null default 0 check (seconds between 0 and 86400),
  struggled      text not null default '' check (char_length(struggled) <= 5000),
  reflection     text not null default '' check (char_length(reflection) <= 5000),
  deleted        boolean not null default false,
  updated_at     timestamptz not null default now()
);

-- صندوق الروابط
create table public.links (
  id         uuid primary key,
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  url        text not null check (url ~* '^https?://' and char_length(url) <= 2000),
  note       text not null default '' check (char_length(note) <= 300),
  status     text not null default 'new' check (status in ('new', 'processed')),
  skill      text not null default '' check (char_length(skill) <= 5000),
  at         timestamptz not null,
  deleted    boolean not null default false,
  updated_at timestamptz not null default now()
);

-- ملاحظات متابعة الأسرة
create table public.family_notes (
  id             uuid primary key,
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  participant_id text not null,
  day            date not null,
  body           text not null check (char_length(body) between 1 and 5000),
  at             timestamptz not null,
  deleted        boolean not null default false,
  updated_at     timestamptz not null default now()
);

-- الإعدادات: صف واحد لكل حساب
create table public.settings (
  owner_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  daily_min     smallint not null default 5 check (daily_min in (5, 10, 15, 20, 30)),
  allow_rest    boolean not null default true,
  reminder_time time,
  timezone      text check (char_length(timezone) <= 64),
  updated_at    timestamptz not null default now()
);

-- فهارس سحب التغييرات: «أعطني ما تغيّر عندي منذ آخر مزامنة»
create index participants_sync on public.participants (owner_id, updated_at);
create index progress_sync     on public.progress     (owner_id, updated_at);
create index activity_sync     on public.activity     (owner_id, updated_at);
create index journal_sync      on public.journal      (owner_id, updated_at);
create index links_sync        on public.links        (owner_id, updated_at);
create index family_notes_sync on public.family_notes (owner_id, updated_at);

-- RLS وختم الوقت لكل جدول
do $$
declare
  t text;
begin
  foreach t in array array[
    'participants', 'progress', 'activity', 'journal', 'links', 'family_notes', 'settings'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (owner_id = (select auth.uid()))
         with check (owner_id = (select auth.uid()))',
      t || '_owner', t
    );
    execute format(
      'create trigger %I before insert or update on public.%I
         for each row execute function public.touch_updated_at()',
      t || '_touch', t
    );
    -- الزائر غير المسجَّل لا يصل إلى شيء
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;
