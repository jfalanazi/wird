-- ورد التدبر — صلاحيات الدور authenticated على جداول المزامنة
--
-- مشاريع Supabase الجديدة لا تمنح المستخدم المسجَّل أي صلاحية على جداول public تلقائيًا،
-- فبدون هذا الملف يُرفض كل طلب من التطبيق قبل أن يصل إلى سياسات RLS.
-- لا صلاحية delete: الحذف «ناعم» بعمود deleted، فلا يستطيع التطبيق محو صف نهائيًا.
grant select, insert, update on
  public.participants,
  public.progress,
  public.activity,
  public.journal,
  public.links,
  public.family_notes,
  public.settings
to authenticated;
