import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  SELF, addFamilyMember, addFamilyNote, addJournalEntry, addLink, completeLesson, db, deleteFamilyMember,
  deleteJournalEntry, getSettings, resetAll, saveSettings, updateJournalEntry,
} from '../db';
import {
  OwnerMismatchError, adoptAccount, pendingCount, syncNow, type Remote, type RemoteTable, type Row,
} from './engine';

const KEYS: Record<RemoteTable, string[]> = {
  participants: ['id'],
  progress: ['participant_id', 'lesson_id'],
  activity: ['id'],
  journal: ['id'],
  links: ['id'],
  family_notes: ['id'],
  settings: [],
};

/** خادم وهمي يحاكي ما يفعله Postgres: مفتاح لكل مالك، و updated_at يتزايد مع كل كتابة */
class FakeServer {
  rows = new Map<string, Row>();
  private clock = Date.parse('2026-11-12T08:00:00Z');
  /** يُستدعى قبل كل سحب، لمحاكاة كتابة محلية أثناء المزامنة */
  beforePull: (() => Promise<void>) | null = null;

  private key(owner: string, table: RemoteTable, r: Row) {
    return [owner, table, ...KEYS[table].map((k) => String(r[k]))].join('|');
  }

  private touch() {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  as(owner: string): Remote {
    return {
      upsert: async (table, rows) => {
        for (const r of rows) {
          const k = this.key(owner, table, r);
          this.rows.set(k, { ...this.rows.get(k), ...r, owner_id: owner, _table: table, updated_at: this.touch() });
        }
      },
      markDeleted: async (table, keys) => {
        for (const keyRow of keys) {
          const k = this.key(owner, table, keyRow);
          const old = this.rows.get(k);
          if (old) this.rows.set(k, { ...old, deleted: true, updated_at: this.touch() });
        }
      },
      pull: async (table, since, offset, limit) => {
        if (this.beforePull) {
          const hook = this.beforePull;
          this.beforePull = null;
          await hook();
        }
        return [...this.rows.values()]
          .filter((r) => r.owner_id === owner && r._table === table)
          .filter((r) => !since || String(r.updated_at) >= since)
          .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)))
          .slice(offset, offset + limit);
      },
    };
  }

  list(owner: string, table: RemoteTable) {
    return [...this.rows.values()].filter((r) => r.owner_id === owner && r._table === table);
  }
}

/** جهاز جديد: قاعدة محلية فارغة */
async function freshDevice() {
  await db.delete();
  await db.open();
}

const A = 'user-a';
const B = 'user-b';
let server: FakeServer;

beforeEach(async () => {
  await freshDevice();
  server = new FakeServer();
});

describe('المزامنة', () => {
  it('ترفع كل ما على الجهاز ثم لا يبقى شيء ينتظر', async () => {
    await completeLesson('l1', 4, '2026-11-12', 'new', 600);
    await addJournalEntry({ day: '2026-11-12', done: [], seconds: 0, struggled: '', reflection: 'خاطرة' });
    await addLink('https://example.com/a', 'ملاحظة');
    await saveSettings({ dailyMin: 15 });
    expect(await pendingCount()).toBeGreaterThan(0);

    await syncNow(server.as(A), A);

    expect(await pendingCount()).toBe(0);
    expect(server.list(A, 'progress')).toHaveLength(1);
    expect(server.list(A, 'activity')).toHaveLength(1);
    expect(server.list(A, 'journal')).toHaveLength(1);
    expect(server.list(A, 'links')).toHaveLength(1);
    expect(server.list(A, 'participants').map((p) => p.id)).toEqual([SELF]);
    expect(server.list(A, 'settings')[0].daily_min).toBe(15);
  });

  it('جهاز ثانٍ يستلم البيانات نفسها', async () => {
    await completeLesson('l1', 5, '2026-11-12', 'new', 700);
    await completeLesson('l2', 3, '2026-11-12', 'new', 500);
    await addJournalEntry({ day: '2026-11-12', done: [], seconds: 0, struggled: 'موضع', reflection: '' });
    await addFamilyMember('سالم', 'child');
    const member = (await db.participants.where('id').notEqual(SELF).first())!;
    await addFamilyNote(member.id, '2026-11-12', 'ملاحظة متابعة');
    await saveSettings({ dailyMin: 20, allowRest: false, reminderTime: '20:30' });
    const before = await db.progress.orderBy('[participantId+lessonId]').toArray();
    await syncNow(server.as(A), A);

    await freshDevice();
    await syncNow(server.as(A), A);

    const after = await db.progress.orderBy('[participantId+lessonId]').toArray();
    expect(after.map(({ lessonId, stage, due, last, reps, mastery }) => ({ lessonId, stage, due, last, reps, mastery })))
      .toEqual(before.map(({ lessonId, stage, due, last, reps, mastery }) => ({ lessonId, stage, due, last, reps, mastery })));
    expect(await db.activity.count()).toBe(2);
    expect((await db.journal.toArray())[0].struggled).toBe('موضع');
    expect(await db.participants.count()).toBe(2);
    expect((await db.familyNotes.toArray())[0].body).toBe('ملاحظة متابعة');
    expect(server.list(A, 'settings')[0].reminder_time).toBe('20:30');
    expect(await getSettings()).toEqual({ dailyMin: 20, allowRest: false, reminderTime: '20:30' });
    expect(await pendingCount()).toBe(0);
  });

  it('تكرار المزامنة لا يكرّر الصفوف', async () => {
    await completeLesson('l1', 4, '2026-11-12', 'new', 600);
    await addJournalEntry({ day: '2026-11-12', done: [], seconds: 0, struggled: '', reflection: 'خاطرة' });
    await syncNow(server.as(A), A);
    await syncNow(server.as(A), A);
    await syncNow(server.as(A), A);
    expect(await db.activity.count()).toBe(1);
    expect(await db.journal.count()).toBe(1);
    expect(server.list(A, 'activity')).toHaveLength(1);
  });

  it('الحذف ينتقل إلى الخادم ثم إلى الجهاز الآخر', async () => {
    const id = await addJournalEntry({ day: '2026-11-12', done: [], seconds: 0, struggled: '', reflection: 'تُحذف' });
    await addJournalEntry({ day: '2026-11-12', done: [], seconds: 0, struggled: '', reflection: 'تبقى' });
    await syncNow(server.as(A), A);
    await deleteJournalEntry(id);
    await syncNow(server.as(A), A);
    expect(server.list(A, 'journal').filter((r) => r.deleted)).toHaveLength(1);

    await freshDevice();
    await syncNow(server.as(A), A);
    expect((await db.journal.toArray()).map((j) => j.reflection)).toEqual(['تبقى']);
  });

  it('حذف من جهاز آخر يزيل الصف المحلي، وتعديله يصل', async () => {
    const keep = await addJournalEntry({ day: '2026-11-12', done: [], seconds: 0, struggled: '', reflection: 'قديم' });
    const gone = await addJournalEntry({ day: '2026-11-12', done: [], seconds: 0, struggled: '', reflection: 'يُحذف' });
    await syncNow(server.as(A), A);
    const other = server.as(A);
    const keepUid = (await db.journal.get(keep))!.uid!;
    const goneUid = (await db.journal.get(gone))!.uid!;
    await other.upsert('journal', [{ id: keepUid, reflection: 'جديد من الجهاز الآخر' }]);
    await other.markDeleted('journal', [{ id: goneUid }]);

    await syncNow(server.as(A), A);

    expect((await db.journal.toArray()).map((j) => j.reflection)).toEqual(['جديد من الجهاز الآخر']);
  });

  it('حذف صف لم يصل الخادم قط لا يترك أثرًا', async () => {
    const id = await addJournalEntry({ day: '2026-11-12', done: [], seconds: 0, struggled: '', reflection: 'عابر' });
    await deleteJournalEntry(id);
    await syncNow(server.as(A), A);
    expect(server.list(A, 'journal')).toHaveLength(0);
    expect(await pendingCount()).toBe(0);
  });

  it('تعديل محلي أثناء المزامنة لا يضيع ولا تستبدله نسخة الخادم', async () => {
    const id = await addJournalEntry({ day: '2026-11-12', done: [], seconds: 0, struggled: '', reflection: 'أول' });
    server.beforePull = async () => {
      await updateJournalEntry(id, { struggled: '', reflection: 'عُدّل أثناء المزامنة' });
    };
    await syncNow(server.as(A), A);
    expect((await db.journal.get(id))!.reflection).toBe('عُدّل أثناء المزامنة');
    expect(await pendingCount()).toBe(1);

    await syncNow(server.as(A), A);
    expect(server.list(A, 'journal')[0].reflection).toBe('عُدّل أثناء المزامنة');
    expect(await pendingCount()).toBe(0);
  });

  it('تصفير التقدم ينتقل، والدرس المعاد بعد التصفير يعود حيًّا', async () => {
    await completeLesson('l1', 4, '2026-11-12', 'new', 600);
    await completeLesson('l2', 4, '2026-11-12', 'new', 600);
    await syncNow(server.as(A), A);
    await resetAll();
    await completeLesson('l1', 5, '2026-11-13', 'new', 300);
    await syncNow(server.as(A), A);

    const live = server.list(A, 'progress').filter((r) => !r.deleted);
    expect(live.map((r) => r.lesson_id)).toEqual(['l1']);

    await freshDevice();
    await syncNow(server.as(A), A);
    expect((await db.progress.toArray()).map((p) => p.lessonId)).toEqual(['l1']);
    expect(await db.activity.count()).toBe(1);
  });

  it('حذف فرد من الأسرة يحذف ملاحظاته على الخادم', async () => {
    await addFamilyMember('سالم', 'child');
    const m = (await db.participants.where('id').notEqual(SELF).first())!;
    await addFamilyNote(m.id, '2026-11-12', 'ملاحظة');
    await syncNow(server.as(A), A);
    await deleteFamilyMember(m.id);
    await syncNow(server.as(A), A);
    expect(server.list(A, 'family_notes').every((r) => r.deleted)).toBe(true);
    expect(server.list(A, 'participants').find((r) => r.id === m.id)!.deleted).toBe(true);
  });

  it('حساب آخر لا يرى بيانات الأول ولا تُرفع إليه بيانات الجهاز', async () => {
    await completeLesson('l1', 4, '2026-11-12', 'new', 600);
    await syncNow(server.as(A), A);

    await expect(syncNow(server.as(B), B)).rejects.toBeInstanceOf(OwnerMismatchError);
    expect(server.list(B, 'progress')).toHaveLength(0);

    await adoptAccount(B);
    await syncNow(server.as(B), B);
    expect(await db.progress.count()).toBe(0);
    expect(server.list(B, 'progress')).toHaveLength(0);
    expect(server.list(A, 'progress')).toHaveLength(1);
  });

  it('أكثر من صفحة سحب واحدة', async () => {
    const rows = Array.from({ length: 1203 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      participant_id: SELF, day: '2026-11-01', lesson_id: 'l1', kind: 'review', seconds: 60,
      mastery: 4, min: 5, at: '2026-11-01T10:00:00Z', deleted: false,
    }));
    await server.as(A).upsert('activity', rows);
    await syncNow(server.as(A), A);
    expect(await db.activity.count()).toBe(1203);
  });
});
