/**
 * عنوان مشروع Supabase ومفتاحه العام، من متغيرات البيئة وقت البناء.
 * المفتاح العام (publishable / anon) مصمَّم ليظهر في المتصفح، والحماية في سياسات RLS.
 * لا تضع هنا أي مفتاح سري (service_role).
 *
 * Supabase URL and publishable key, read from build-time env vars.
 * Without them the app still works fully offline; only account sync is off.
 */
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || 'http://localhost:54321';
export const SUPABASE_KEY: string = import.meta.env.VITE_SUPABASE_KEY || 'local-dev-key';
export const SYNC_ENABLED = Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_KEY);
