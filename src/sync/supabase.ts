import { createClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from '../config';
import type { Remote, RemoteTable, Row, SyncTable } from './engine';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    // الدخول بالبريد وكلمة المرور داخل التطبيق. الرابط الوحيد الذي يحمل جلسة
    // هو رابط استعادة كلمة المرور.
    detectSessionInUrl: true,
    storageKey: 'wird.auth',
  },
});

/** أعمدة التعارض عند الإدراج. owner_id يملؤه الخادم من الجلسة. */
const CONFLICT: Record<RemoteTable, string> = {
  participants: 'owner_id,id',
  progress: 'owner_id,participant_id,lesson_id',
  activity: 'id',
  journal: 'id',
  links: 'id',
  family_notes: 'id',
  settings: 'owner_id',
};

/** ترتيب ثابت بعد updated_at، حتى لا تتداخل صفحات السحب */
const TIEBREAK: Record<RemoteTable, string[]> = {
  participants: ['id'],
  progress: ['participant_id', 'lesson_id'],
  activity: ['id'],
  journal: ['id'],
  links: ['id'],
  family_notes: ['id'],
  settings: [],
};

function check(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export const supabaseRemote: Remote = {
  async upsert(table, rows) {
    if (rows.length === 0) return;
    const { error } = await supabase.from(table).upsert(rows, { onConflict: CONFLICT[table] });
    check(error);
  },

  async markDeleted(table: SyncTable, keys) {
    if (keys.length === 0) return;
    if (table === 'progress') {
      for (const k of keys) {
        const { error } = await supabase.from(table).update({ deleted: true }).match(k);
        check(error);
      }
      return;
    }
    const { error } = await supabase
      .from(table)
      .update({ deleted: true })
      .in('id', keys.map((k) => k.id));
    check(error);
  },

  async pull(table, since, offset, limit) {
    let q = supabase.from(table).select('*');
    if (since) q = q.gte('updated_at', since);
    q = q.order('updated_at', { ascending: true });
    for (const col of TIEBREAK[table]) q = q.order(col, { ascending: true });
    const { data, error } = await q.range(offset, offset + limit - 1);
    check(error);
    return (data ?? []) as Row[];
  },
};
