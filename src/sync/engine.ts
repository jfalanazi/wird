/**
 * محرّك المزامنة بين Dexie والخادم.
 *
 * كل كتابة تذهب إلى Dexie أولًا، وهذا المحرّك يرفعها لاحقًا.
 * - الرفع: كل صف dirty=1 يُرفع، وكل شاهد حذف يُبلَّغ.
 * - السحب: كل ما تغيّر على الخادم منذ آخر مزامنة، بتوقيت الخادم لا ساعة الجهاز.
 * - التعارض: الرفع يسبق السحب، فآخر جهاز يزامن هو الذي يثبت. والصف الذي
 *   تغيّر محليًا أثناء المزامنة لا يُستبدل بنسخة الخادم.
 *
 * المحرّك لا يعرف Supabase: يتعامل مع واجهة Remote، فيُختبر بخادم وهمي.
 */
import type { Table } from 'dexie';
import {
  DEFAULT_SETTINGS, db, type Activity, type FamilyNote, type JournalEntry, type LinkItem,
  type Participant, type ProgressItem, type Settings, type Synced, type Tombstone,
} from '../db';
import type { Mastery } from '../lib/srs';
import { isHttpUrl } from '../lib/links';

export type Row = Record<string, unknown>;
export type SyncTable = Tombstone['table'];
export type RemoteTable = SyncTable | 'settings';

export interface Remote {
  /** يُدرج الصفوف أو يحدّثها. الخادم يملأ owner_id و updated_at. */
  upsert(table: RemoteTable, rows: Row[]): Promise<void>;
  /** يعلّم صفوفًا بأنها محذوفة. صف غير موجود على الخادم يُتجاهل. */
  markDeleted(table: SyncTable, keys: Record<string, string>[]): Promise<void>;
  /** صفوف updated_at فيها >= since، مرتبة تصاعديًا، صفحةً صفحة. */
  pull(table: RemoteTable, since: string | null, offset: number, limit: number): Promise<Row[]>;
}

export class OwnerMismatchError extends Error {
  constructor() {
    super('بيانات هذا الجهاز تخص حسابًا آخر');
    this.name = 'OwnerMismatchError';
  }
}

export interface SyncResult {
  pushed: number;
  pulled: number;
}

const PUSH_CHUNK = 200;
const PULL_PAGE = 500;
const PULL_OVERLAP_MS = 10_000;

const iso = (ms: number) => new Date(ms || Date.now()).toISOString();
const ms = (v: unknown) => Date.parse(String(v)) || Date.now();
const str = (v: unknown, max: number) => (typeof v === 'string' ? v : '').slice(0, max);
const clamp = (v: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(v)) || lo));
const mastery = (v: unknown) => (v == null ? undefined : (clamp(v, 1, 5) as Mastery));

/* ---------- التحويل بين صف الجهاز وصف الخادم ---------- */
/* القيم تُقصّ إلى حدود الخادم، حتى لا يعلق الرفع كله بسبب صف واحد مخالف. */

interface Spec<L extends Synced> {
  remote: SyncTable;
  local: () => Table<L>;
  toRemote: (l: L) => Row;
  /** null: صف من الخادم لا يصلح للجهاز فيُتجاهل */
  fromRemote: (r: Row) => L | null;
  /** الصف المحلي المقابل لصف الخادم */
  find: (r: Row) => Promise<L | undefined>;
  /** المفتاح الأساسي المحلي */
  pk: (l: L) => unknown;
}

const byUid = <L extends Synced>(t: () => Table<L>) => (r: Row) =>
  t().where('uid').equals(String(r.id)).first();
const numericId = (l: Synced) => (l as { id?: number }).id;

const SPECS: Spec<never>[] = [
  {
    remote: 'participants',
    local: () => db.participants as unknown as Table<Participant>,
    toRemote: (p: Participant) => ({
      id: p.id,
      name: str(p.name, 60) || 'بلا اسم',
      kind: p.kind,
      reached: str(p.reached, 200),
      suits: str(p.suits, 200),
      deleted: false,
    }),
    fromRemote: (r): Participant | null =>
      typeof r.id === 'string' && ['self', 'spouse', 'child'].includes(String(r.kind))
        ? {
            id: r.id,
            name: str(r.name, 60),
            kind: r.kind as Participant['kind'],
            reached: str(r.reached, 200),
            suits: str(r.suits, 200),
          }
        : null,
    find: (r) => db.participants.get(String(r.id)),
    pk: (p: Participant) => p.id,
  } satisfies Spec<Participant>,
  {
    remote: 'progress',
    local: () => db.progress as unknown as Table<ProgressItem>,
    toRemote: (p: ProgressItem) => ({
      participant_id: p.participantId,
      lesson_id: p.lessonId,
      stage: clamp(p.stage, 0, 20),
      due: p.due,
      last: p.last,
      reps: Math.max(1, Math.round(p.reps) || 1),
      mastery: clamp(p.mastery, 1, 5),
      deleted: false,
    }),
    fromRemote: (r): ProgressItem | null =>
      typeof r.lesson_id === 'string' && typeof r.due === 'string' && typeof r.last === 'string'
        ? {
            participantId: String(r.participant_id),
            lessonId: r.lesson_id,
            stage: clamp(r.stage, 0, 20),
            due: r.due,
            last: r.last,
            reps: Math.max(1, Number(r.reps) || 1),
            mastery: clamp(r.mastery, 1, 5) as Mastery,
            updatedAt: ms(r.updated_at),
          }
        : null,
    find: (r) => db.progress.get([String(r.participant_id), String(r.lesson_id)]),
    pk: (p: ProgressItem) => [p.participantId, p.lessonId],
  } satisfies Spec<ProgressItem>,
  {
    remote: 'activity',
    local: () => db.activity as unknown as Table<Activity>,
    toRemote: (a: Activity) => ({
      id: a.uid,
      participant_id: a.participantId,
      day: a.day,
      lesson_id: str(a.lessonId, 32),
      kind: a.kind,
      seconds: clamp(a.seconds, 0, 86400),
      mastery: a.mastery ? clamp(a.mastery, 1, 5) : null,
      min: a.min ? clamp(a.min, 1, 240) : null,
      at: iso(a.at),
      deleted: false,
    }),
    fromRemote: (r): Activity | null =>
      typeof r.day === 'string'
        ? {
            uid: String(r.id),
            participantId: String(r.participant_id),
            day: r.day,
            lessonId: str(r.lesson_id, 32),
            kind: (['new', 'review', 'extra'].includes(String(r.kind)) ? r.kind : 'imported') as Activity['kind'],
            seconds: clamp(r.seconds, 0, 86400),
            mastery: mastery(r.mastery),
            min: r.min == null ? undefined : clamp(r.min, 1, 240),
            at: ms(r.at),
          }
        : null,
    find: byUid(() => db.activity as unknown as Table<Activity>),
    pk: numericId,
  } satisfies Spec<Activity>,
  {
    remote: 'journal',
    local: () => db.journal as unknown as Table<JournalEntry>,
    toRemote: (j: JournalEntry) => ({
      id: j.uid,
      participant_id: j.participantId,
      day: j.day,
      at: iso(j.at),
      done: j.done ?? [],
      seconds: clamp(j.seconds, 0, 86400),
      struggled: str(j.struggled, 5000),
      reflection: str(j.reflection, 5000),
      deleted: false,
    }),
    fromRemote: (r): JournalEntry | null =>
      typeof r.day === 'string'
        ? {
            uid: String(r.id),
            participantId: String(r.participant_id),
            day: r.day,
            at: ms(r.at),
            done: Array.isArray(r.done) ? (r.done as JournalEntry['done']) : [],
            seconds: clamp(r.seconds, 0, 86400),
            struggled: str(r.struggled, 5000),
            reflection: str(r.reflection, 5000),
          }
        : null,
    find: byUid(() => db.journal as unknown as Table<JournalEntry>),
    pk: numericId,
  } satisfies Spec<JournalEntry>,
  {
    remote: 'links',
    local: () => db.links as unknown as Table<LinkItem>,
    toRemote: (l: LinkItem) => ({
      id: l.uid,
      url: str(l.url, 2000),
      note: str(l.note, 300),
      status: l.status,
      skill: str(l.skill, 5000),
      at: iso(l.at),
      deleted: false,
    }),
    fromRemote: (r): LinkItem | null =>
      isHttpUrl(r.url)
        ? {
            uid: String(r.id),
            url: r.url as string,
            note: str(r.note, 300),
            status: r.status === 'processed' ? 'processed' : 'new',
            skill: str(r.skill, 5000),
            at: ms(r.at),
          }
        : null,
    find: byUid(() => db.links as unknown as Table<LinkItem>),
    pk: numericId,
  } satisfies Spec<LinkItem>,
  {
    remote: 'family_notes',
    local: () => db.familyNotes as unknown as Table<FamilyNote>,
    toRemote: (n: FamilyNote) => ({
      id: n.uid,
      participant_id: n.participantId,
      day: n.day,
      body: str(n.body, 5000) || '—',
      at: iso(n.at),
      deleted: false,
    }),
    fromRemote: (r): FamilyNote | null =>
      typeof r.day === 'string'
        ? {
            uid: String(r.id),
            participantId: String(r.participant_id),
            day: r.day,
            body: str(r.body, 5000),
            at: ms(r.at),
          }
        : null,
    find: byUid(() => db.familyNotes as unknown as Table<FamilyNote>),
    pk: numericId,
  } satisfies Spec<FamilyNote>,
] as unknown as Spec<never>[];

type AnySpec = Spec<Synced>;
const specs = SPECS as unknown as AnySpec[];

/* ---------- المؤشرات وصاحب البيانات ---------- */

const cursorKey = (t: RemoteTable) => `sync.cursor.${t}`;
const getMeta = async <T>(key: string) => (await db.meta.get(key))?.value as T | undefined;

/** الحساب الذي زامن معه هذا الجهاز آخر مرة */
export const getSyncOwner = () => getMeta<string>('sync.owner');

/**
 * يمسح بيانات الجهاز ليستقبل بيانات حساب آخر. لا يُستدعى إلا بطلب صريح من المستخدم.
 */
export async function adoptAccount(ownerId: string) {
  await db.transaction('rw', db.tables, async () => {
    for (const s of specs) await s.local().clear();
    await db.tombstones.clear();
    const keep = new Set(['migratedV1']);
    await db.meta.filter((m) => !keep.has(m.key)).delete();
    await db.participants.put({ id: 'self', name: 'أنا', kind: 'self', dirty: 0, updatedAt: Date.now() });
    await db.meta.put({ key: 'sync.owner', value: ownerId });
  });
}

/* ---------- الرفع ---------- */

async function pushTombstones(remote: Remote): Promise<number> {
  const all = await db.tombstones.toArray();
  for (const s of specs) {
    const mine = all.filter((t) => t.table === s.remote);
    for (let i = 0; i < mine.length; i += PUSH_CHUNK) {
      const chunk = mine.slice(i, i + PUSH_CHUNK);
      await remote.markDeleted(s.remote, chunk.map((t) => t.keys));
      await db.tombstones.bulkDelete(chunk.map((t) => t.id!));
    }
  }
  return all.length;
}

async function pushTable(remote: Remote, s: AnySpec): Promise<number> {
  const table = s.local();
  const dirty = await table.where('dirty').equals(1).toArray();
  for (let i = 0; i < dirty.length; i += PUSH_CHUNK) {
    const chunk = dirty.slice(i, i + PUSH_CHUNK);
    await remote.upsert(s.remote, chunk.map(s.toRemote));
    // لا يُعلَّم نظيفًا إلا الصف الذي لم يتغيّر أثناء رفعه
    await db.transaction('rw', table, async () => {
      for (const sent of chunk) {
        const now = await table.get(s.pk(sent) as never);
        if (now && now.updatedAt === sent.updatedAt) {
          await table.update(s.pk(sent) as never, { dirty: 0 } as never);
        }
      }
    });
  }
  return dirty.length;
}

async function pushSettings(remote: Remote): Promise<number> {
  const mark = await getMeta<unknown>('settingsDirty');
  if (!mark) return 0;
  const s = { ...DEFAULT_SETTINGS, ...((await getMeta<Partial<Settings>>('settings')) ?? {}) };
  await remote.upsert('settings', [
    {
      daily_min: [5, 10, 15, 20, 30].includes(s.dailyMin) ? s.dailyMin : DEFAULT_SETTINGS.dailyMin,
      allow_rest: !!s.allowRest,
      reminder_time: /^\d{2}:\d{2}$/.test(s.reminderTime ?? '') ? s.reminderTime : null,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone?.slice(0, 64) ?? null,
    },
  ]);
  await db.transaction('rw', db.meta, async () => {
    if ((await getMeta<unknown>('settingsDirty')) === mark) await db.meta.delete('settingsDirty');
  });
  return 1;
}

/* ---------- السحب ---------- */

async function pullAll(remote: Remote, table: RemoteTable): Promise<Row[]> {
  // يُعاد سحب آخر ثوانٍ قبل المؤشر: كتابة من جهاز آخر قد تُثبَّت على الخادم
  // بعد سحبنا وهي تحمل وقتًا أقدم منه. وإعادة تطبيق الصف نفسه لا تضر.
  const cursor = await getMeta<string>(cursorKey(table));
  const since = cursor ? new Date(Date.parse(cursor) - PULL_OVERLAP_MS).toISOString() : null;
  const rows: Row[] = [];
  for (let offset = 0; ; offset += PULL_PAGE) {
    const page = await remote.pull(table, since, offset, PULL_PAGE);
    rows.push(...page);
    if (page.length < PULL_PAGE) break;
  }
  return rows;
}

const maxCursor = (rows: Row[]) =>
  rows.reduce<string | null>((m, r) => {
    const u = String(r.updated_at ?? '');
    return u && (!m || Date.parse(u) > Date.parse(m)) ? u : m;
  }, null);

async function pullTable(remote: Remote, s: AnySpec): Promise<number> {
  const rows = await pullAll(remote, s.remote);
  if (rows.length === 0) return 0;
  const table = s.local();
  let applied = 0;
  await db.transaction('rw', table, db.meta, async () => {
    for (const r of rows) {
      const existing = await s.find(r);
      // تعديل محلي لم يُرفع بعد يبقى، ويُرفع في المزامنة التالية
      if (existing?.dirty === 1) continue;
      if (r.deleted) {
        if (existing) {
          await table.delete(s.pk(existing) as never);
          applied++;
        }
        continue;
      }
      const incoming = s.fromRemote(r);
      if (!incoming) continue;
      const id = existing ? numericId(existing) : undefined;
      await table.put({
        ...incoming,
        ...(id !== undefined ? { id } : {}),
        dirty: 0,
        updatedAt: incoming.updatedAt ?? Date.now(),
      } as never);
      applied++;
    }
    const cursor = maxCursor(rows);
    if (cursor) await db.meta.put({ key: cursorKey(s.remote), value: cursor });
  });
  return applied;
}

async function pullSettings(remote: Remote): Promise<number> {
  const rows = await pullAll(remote, 'settings');
  const r = rows[0];
  if (!r) return 0;
  return db.transaction('rw', db.meta, async () => {
    const cursor = maxCursor(rows);
    const seen = await getMeta<string>(cursorKey('settings'));
    if (cursor) await db.meta.put({ key: cursorKey('settings'), value: cursor });
    if ((await getMeta<unknown>('settingsDirty')) || cursor === seen) return 0;
    const value: Settings = {
      dailyMin: [5, 10, 15, 20, 30].includes(Number(r.daily_min)) ? Number(r.daily_min) : DEFAULT_SETTINGS.dailyMin,
      allowRest: typeof r.allow_rest === 'boolean' ? r.allow_rest : DEFAULT_SETTINGS.allowRest,
      // الخادم يعيد الوقت بالثواني HH:MM:SS
      reminderTime: typeof r.reminder_time === 'string' ? r.reminder_time.slice(0, 5) : null,
    };
    await db.meta.put({ key: 'settings', value });
    return 1;
  });
}

/* ---------- المزامنة ---------- */

let running: Promise<SyncResult> | null = null;

/**
 * مزامنة كاملة: رفع ثم سحب. الاستدعاءات المتزامنة تشترك في مزامنة واحدة.
 * ترمي OwnerMismatchError إن كان الجهاز قد زامن من قبل مع حساب آخر.
 */
export function syncNow(remote: Remote, ownerId: string): Promise<SyncResult> {
  running ??= (async () => {
    const owner = await getSyncOwner();
    if (owner && owner !== ownerId) throw new OwnerMismatchError();
    if (!owner) await db.meta.put({ key: 'sync.owner', value: ownerId });

    let pushed = await pushTombstones(remote);
    for (const s of specs) pushed += await pushTable(remote, s);
    pushed += await pushSettings(remote);

    let pulled = 0;
    for (const s of specs) pulled += await pullTable(remote, s);
    pulled += await pullSettings(remote);

    await db.meta.put({ key: 'sync.lastAt', value: Date.now() });
    return { pushed, pulled };
  })().finally(() => {
    running = null;
  });
  return running;
}

/** عدد ما ينتظر الرفع */
export async function pendingCount(): Promise<number> {
  let n = await db.tombstones.count();
  for (const s of specs) n += await s.local().where('dirty').equals(1).count();
  if (await getMeta<unknown>('settingsDirty')) n += 1;
  return n;
}
