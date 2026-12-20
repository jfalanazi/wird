import Dexie, { type EntityTable } from 'dexie';
import type { Mastery, ReviewState } from './lib/srs';
import { review } from './lib/srs';
import { addDays } from './lib/dates';
import type { ItemKind, PlanItem } from './lib/planner';
import { DEFAULT_DAILY_MIN, type DayLog } from './lib/streak';
import { isHttpUrl } from './lib/links';

export interface Participant {
  id: string;
  name: string;
  kind: 'self' | 'spouse' | 'child';
  /** لأفراد الأسرة: أين وصل في الحفظ */
  reached?: string;
  /** لأفراد الأسرة: ما يناسبه من طرق ومدد */
  suits?: string;
  dirty?: 0 | 1;
  updatedAt?: number;
}

/**
 * حقول المزامنة في الصفوف ذات المعرّف الرقمي المحلي.
 * uid هو المعرّف الثابت بين الأجهزة، و dirty=1 يعني «لم يُرفع بعد».
 */
export interface Synced {
  uid?: string;
  dirty?: 0 | 1;
  updatedAt?: number;
}

/** شاهد حذف: صف حُذف محليًا وينتظر أن يُبلَّغ الخادم. keys بأسماء أعمدة الخادم. */
export interface Tombstone {
  id?: number;
  table: 'participants' | 'progress' | 'activity' | 'journal' | 'links' | 'family_notes';
  keys: Record<string, string>;
}

export interface DoneItem {
  lessonId: string;
  kind: ItemKind;
  mastery: Mastery;
}

/** يومية: جلسة منجزة مع ما كُتب عنها، أو خاطرة حرة بلا جلسة (done فارغة) */
export interface JournalEntry extends Synced {
  id?: number;
  participantId: string;
  day: string;
  at: number;
  done: DoneItem[];
  seconds: number;
  struggled: string;
  reflection: string;
}

export interface LinkItem extends Synced {
  id?: number;
  url: string;
  note: string;
  status: 'new' | 'processed';
  /** المهارة المستخرجة من الرابط بعد معالجته */
  skill: string;
  at: number;
}

export interface FamilyNote extends Synced {
  id?: number;
  participantId: string;
  day: string;
  body: string;
  at: number;
}

/** التقدم مربوط بالمشارك لا بالحساب */
export interface ProgressItem extends ReviewState {
  participantId: string;
  lessonId: string;
  updatedAt: number;
  dirty?: 0 | 1;
}

/** سطر لكل مقطع أُنجز. منه تُحسب السلسلة وتقديرات المدد. */
export interface Activity extends Synced {
  id?: number;
  participantId: string;
  /** يوم الإنجاز YYYY-MM-DD بمنطقة المستخدم */
  day: string;
  lessonId: string;
  /** imported: يوم منقول من نسخة سابقة بلا تفاصيل */
  kind: ItemKind | 'imported';
  seconds: number;
  mastery?: Mastery;
  /** الحد الأدنى اليومي الساري وقت الإنجاز */
  min?: number;
  at: number;
}

export interface Settings {
  /** الحد الأدنى اليومي بالدقائق */
  dailyMin: number;
  /** يوم سماح واحد كل سبعة أيام لا يكسر السلسلة */
  allowRest: boolean;
  /** وقت التذكير اليومي HH:MM بتوقيت المستخدم، أو null بلا تذكير */
  reminderTime: string | null;
}

export const DEFAULT_SETTINGS: Settings = { dailyMin: DEFAULT_DAILY_MIN, allowRest: true, reminderTime: null };

/** جلسة جارية، تُحفظ ليُستكمل منها بعد إغلاق التطبيق في اليوم نفسه */
export interface ActiveSession {
  day: string;
  plannedMin: number;
  items: PlanItem[];
  index: number;
  doneSeconds: number;
  startedAt: number;
  /** ما أُنجز في الجلسة حتى الآن، لليوميات */
  done?: DoneItem[];
}

export interface Meta {
  key: string;
  value: unknown;
}

export const SELF = 'self';

/** معرّف UUID يولَّد على الجهاز، فيعمل بدون إنترنت */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** يُطلق حدث change بعد كل كتابة محلية، لتبدأ المزامنة بعدها */
export const localChanges = new EventTarget();

let lastTick = 0;

/**
 * ختم كل كتابة محلية: يعلّم الصف بأنه لم يُرفع، ويعطيه رقمًا متزايدًا
 * تعرف به المزامنة إن تغيّر الصف أثناء رفعه.
 */
export function stamp(): { dirty: 1; updatedAt: number } {
  lastTick = Math.max(Date.now(), lastTick + 1);
  queueMicrotask(() => localChanges.dispatchEvent(new Event('change')));
  return { dirty: 1, updatedAt: lastTick };
}

/** صف جديد بمعرّف ثابت وختم كتابة */
const fresh = <T extends object>(row: T): T & Synced => ({ ...row, uid: newId(), ...stamp() });

/** أيام متتابعة منتهية بيوم معيّن، لحفظ سلسلة منقولة من نسخة سابقة */
function importedDays(count: number, lastDay: string | null, skip: Set<string>): Activity[] {
  if (!lastDay || count < 1) return [];
  const rows: Activity[] = [];
  for (let i = 0; i < Math.min(count, 3650); i++) {
    const day = addDays(lastDay, -i);
    if (skip.has(day)) continue;
    rows.push({ participantId: SELF, day, lessonId: '', kind: 'imported', seconds: 300, at: Date.now() });
  }
  return rows;
}

class WirdDB extends Dexie {
  participants!: EntityTable<Participant, 'id'>;
  progress!: Dexie.Table<ProgressItem, [string, string]>;
  activity!: EntityTable<Activity, 'id'>;
  journal!: EntityTable<JournalEntry, 'id'>;
  links!: EntityTable<LinkItem, 'id'>;
  familyNotes!: EntityTable<FamilyNote, 'id'>;
  tombstones!: EntityTable<Tombstone, 'id'>;
  meta!: EntityTable<Meta, 'key'>;

  constructor() {
    super('wird');
    this.version(1).stores({
      participants: 'id',
      progress: '[participantId+lessonId], participantId, due',
      meta: 'key',
    });
    // الإصدار 2: سجل النشاط. السلسلة تُحسب منه بدل عدّاد مخزَّن.
    this.version(2)
      .stores({ activity: '++id, participantId, day' })
      .upgrade(async (tx) => {
        const progress = (await tx.table('progress').toArray()) as ProgressItem[];
        const days = new Set(progress.map((p) => p.last));
        const rows: Activity[] = progress.map((p) => ({
          participantId: p.participantId,
          day: p.last,
          lessonId: p.lessonId,
          kind: 'imported',
          seconds: 300,
          mastery: p.mastery,
          at: p.updatedAt ?? Date.now(),
        }));
        const old = (await tx.table('meta').get('streak'))?.value as
          | { count: number; lastDay: string | null }
          | undefined;
        if (old) rows.push(...importedDays(old.count, old.lastDay, days));
        if (rows.length) await tx.table('activity').bulkAdd(rows);
        await tx.table('meta').delete('streak');
      });
    // الإصدار 3: اليوميات، صندوق الروابط، ملاحظات الأسرة
    this.version(3).stores({
      journal: '++id, participantId, day',
      links: '++id, status',
      familyNotes: '++id, participantId',
    });
    // الإصدار 4: المزامنة. معرّف ثابت لكل صف، وعلامة «لم يُرفع»، وشواهد الحذف.
    this.version(4)
      .stores({
        participants: 'id, dirty',
        progress: '[participantId+lessonId], participantId, due, dirty',
        activity: '++id, participantId, day, &uid, dirty',
        journal: '++id, participantId, day, &uid, dirty',
        links: '++id, status, &uid, dirty',
        familyNotes: '++id, participantId, &uid, dirty',
        tombstones: '++id',
      })
      .upgrade(async (tx) => {
        // كل ما على الجهاز قبل المزامنة يُعلَّم ليُرفع عند أول دخول
        for (const t of ['activity', 'journal', 'links', 'familyNotes']) {
          await tx.table(t).toCollection().modify((r: Synced) => {
            r.uid ??= newId();
            r.dirty = 1;
            r.updatedAt ??= Date.now();
          });
        }
        for (const t of ['participants', 'progress']) {
          await tx.table(t).toCollection().modify((r: Synced) => {
            r.dirty = 1;
            r.updatedAt ??= Date.now();
          });
        }
        if (await tx.table('meta').get('settings')) {
          await tx.table('meta').put({ key: 'settingsDirty', value: true });
        }
      });
    this.on('populate', (tx) => {
      tx.table('participants').add({ id: SELF, name: 'أنا', kind: 'self', dirty: 1, updatedAt: Date.now() });
    });
  }
}

export const db = new WirdDB();

/* ---------- الإعدادات ---------- */

export async function getSettings(): Promise<Settings> {
  const m = await db.meta.get('settings');
  return { ...DEFAULT_SETTINGS, ...((m?.value as Partial<Settings>) ?? {}) };
}

export async function saveSettings(patch: Partial<Settings>) {
  await db.transaction('rw', db.meta, async () => {
    await db.meta.put({ key: 'settings', value: { ...(await getSettings()), ...patch } });
    await db.meta.put({ key: 'settingsDirty', value: stamp().updatedAt });
  });
}

/* ---------- النشاط والسلسلة ---------- */

export async function getDayLogs(): Promise<Map<string, DayLog>> {
  const logs = new Map<string, DayLog>();
  await db.activity.where('participantId').equals(SELF).each((a) => {
    const d = logs.get(a.day) ?? { items: 0, seconds: 0 };
    d.items += 1;
    d.seconds += a.seconds;
    if (a.min) d.min = Math.max(d.min ?? 0, a.min);
    logs.set(a.day, d);
  });
  return logs;
}

/** يسجّل إتمام درس أو مراجعة، ومدته، في معاملة واحدة */
export async function completeLesson(
  lessonId: string,
  mastery: Mastery,
  today: string,
  kind: ItemKind,
  seconds: number,
) {
  return db.transaction('rw', db.progress, db.activity, db.meta, async () => {
    const { dailyMin } = await getSettings();
    const prev = await db.progress.get([SELF, lessonId]);
    const next = review(prev, mastery, today);
    await db.progress.put({ participantId: SELF, lessonId, ...next, ...stamp() });
    await db.activity.add({
      uid: newId(),
      ...stamp(),
      participantId: SELF,
      day: today,
      lessonId,
      kind,
      seconds: Math.max(0, Math.round(seconds)),
      mastery,
      min: dailyMin,
      at: Date.now(),
    });
    return { next, wasReview: !!prev };
  });
}

/* ---------- الجلسة الجارية ---------- */

export async function getActiveSession(): Promise<ActiveSession | null> {
  return ((await db.meta.get('session'))?.value as ActiveSession) ?? null;
}

export const saveActiveSession = (s: ActiveSession) => db.meta.put({ key: 'session', value: s });
export const clearActiveSession = () => db.meta.delete('session');

/* ---------- النسخ الاحتياطي ---------- */

export interface Backup {
  app: 'wird';
  version: 3;
  exportedAt: string;
  progress: ProgressItem[];
  activity: Activity[];
  settings: Settings;
  journal: JournalEntry[];
  links: LinkItem[];
  family: Participant[];
  familyNotes: FamilyNote[];
}

/** الصف كما يُصدَّر: بلا المعرّف المحلي ولا حقول المزامنة */
function plain<T extends Synced & { id?: number }>(row: T): Omit<T, 'id' | 'uid' | 'dirty'> {
  const { id: _id, uid: _uid, dirty: _dirty, ...rest } = row;
  return rest;
}

export async function exportBackup(): Promise<Backup> {
  return {
    app: 'wird',
    version: 3,
    exportedAt: new Date().toISOString(),
    progress: await db.progress.toArray(),
    activity: (await db.activity.toArray()).map(plain),
    settings: await getSettings(),
    // المعرّفات تبقى هنا لأن ملاحظات الأسرة تشير إلى أفرادها
    journal: (await db.journal.toArray()).map(plain),
    links: (await db.links.toArray()).map(plain),
    family: await db.participants.where('id').notEqual(SELF).toArray(),
    familyNotes: (await db.familyNotes.toArray()).map(plain),
  };
}

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function cleanProgress(rows: unknown[]): ProgressItem[] {
  return rows
    .map((r) => r as Record<string, unknown>)
    .filter((r) => r && typeof r.lessonId === 'string' && isDay(r.due) && isDay(r.last))
    .map((r) => ({
      participantId: SELF,
      lessonId: r.lessonId as string,
      stage: Math.max(0, Number(r.stage) || 0),
      due: r.due as string,
      last: r.last as string,
      reps: Math.max(1, Number(r.reps) || 1),
      mastery: Math.min(5, Math.max(1, Number(r.mastery) || 3)) as Mastery,
      ...stamp(),
    }));
}

/**
 * يستورد نسخة هذا التطبيق (الإصدار 1 أو 2) أو ملف التصدير من النسخة التجريبية (wird.v1).
 * يستبدل التقدم والنشاط الحاليين بما في الملف.
 */
export async function importBackup(raw: unknown): Promise<number> {
  if (!raw || typeof raw !== 'object') throw new Error('ملف غير صالح');
  const d = raw as Record<string, unknown>;
  let progress: ProgressItem[];
  let activity: Activity[];
  let settings: Partial<Settings> | null = null;

  const fromProgress = (rows: ProgressItem[], streak: { count: number; lastDay: string | null }) => {
    const acts: Activity[] = rows.map((p) => ({
      participantId: SELF, day: p.last, lessonId: p.lessonId, kind: 'imported',
      seconds: 300, mastery: p.mastery, at: Date.now(),
    }));
    acts.push(...importedDays(streak.count, isDay(streak.lastDay) ? streak.lastDay : null, new Set(rows.map((p) => p.last))));
    return acts;
  };

  if (d.app === 'wird' && Array.isArray(d.progress)) {
    progress = cleanProgress(d.progress);
    if (Array.isArray(d.activity)) {
      activity = (d.activity as Record<string, unknown>[])
        .filter((a) => a && isDay(a.day))
        .map((a) => ({
          participantId: SELF,
          day: a.day as string,
          lessonId: String(a.lessonId ?? ''),
          kind: (['review', 'new', 'extra', 'imported'].includes(a.kind as string) ? a.kind : 'imported') as Activity['kind'],
          seconds: Math.max(0, Number(a.seconds) || 0),
          mastery: a.mastery ? (Math.min(5, Math.max(1, Number(a.mastery))) as Mastery) : undefined,
          min: Number(a.min) > 0 ? Number(a.min) : undefined,
          at: Number(a.at) || Date.now(),
        }));
      const st = (d.settings ?? {}) as Record<string, unknown>;
      settings = {
        dailyMin: [5, 10, 15, 20, 30].includes(Number(st.dailyMin)) ? Number(st.dailyMin) : DEFAULT_SETTINGS.dailyMin,
        allowRest: typeof st.allowRest === 'boolean' ? st.allowRest : DEFAULT_SETTINGS.allowRest,
      };
    } else {
      const s = (d.streak as { count?: number; lastDay?: string | null }) ?? {};
      activity = fromProgress(progress, { count: Number(s.count) || 0, lastDay: s.lastDay ?? null });
    }
  } else if (d.items && typeof d.items === 'object') {
    // صيغة النسخة التجريبية: items = { lessonId: { stage, last, due, reps, m } }
    progress = cleanProgress(
      Object.entries(d.items as Record<string, Record<string, unknown>>).map(([lessonId, it]) => ({
        ...it, lessonId, mastery: it.m,
      })),
    );
    activity = fromProgress(progress, { count: Number(d.streak) || 0, lastDay: (d.lastDay as string) ?? null });
  } else {
    throw new Error('ملف غير صالح');
  }
  if (progress.length === 0) throw new Error('الملف لا يحوي تقدّمًا');

  // اليوميات والروابط والأسرة تُستبدل فقط إن حواها الملف (الإصدار 3 فما فوق)
  const str = (v: unknown, max = 5000) => (typeof v === 'string' ? v.slice(0, max) : '');
  const arr = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]).filter(Boolean) : null);
  const journal = arr(d.journal)
    ?.filter((j) => isDay(j.day))
    .map((j): JournalEntry => ({
      participantId: SELF,
      day: j.day as string,
      at: Number(j.at) || Date.now(),
      done: (arr(j.done) ?? [])
        .filter((x) => typeof x.lessonId === 'string')
        .map((x) => ({
          lessonId: x.lessonId as string,
          kind: (['review', 'new', 'extra'].includes(x.kind as string) ? x.kind : 'review') as ItemKind,
          mastery: Math.min(5, Math.max(1, Number(x.mastery) || 3)) as Mastery,
        })),
      seconds: Math.max(0, Number(j.seconds) || 0),
      struggled: str(j.struggled),
      reflection: str(j.reflection),
    }));
  const links = arr(d.links)
    ?.filter((l) => isHttpUrl(l.url))
    .map((l): LinkItem => ({
      url: l.url as string,
      note: str(l.note),
      status: l.status === 'processed' ? 'processed' : 'new',
      skill: str(l.skill),
      at: Number(l.at) || Date.now(),
    }));
  const family = arr(d.family)
    ?.filter((p) => typeof p.id === 'string' && p.id !== SELF && typeof p.name === 'string')
    .map((p): Participant => ({
      id: p.id as string,
      name: str(p.name, 60),
      kind: p.kind === 'spouse' ? 'spouse' : 'child',
      reached: str(p.reached),
      suits: str(p.suits),
    }));
  const famIds = new Set(family?.map((p) => p.id));
  const familyNotes = arr(d.familyNotes)
    ?.filter((n) => isDay(n.day) && famIds.has(n.participantId as string))
    .map((n): FamilyNote => ({
      participantId: n.participantId as string,
      day: n.day as string,
      body: str(n.body),
      at: Number(n.at) || Date.now(),
    }));

  await db.transaction(
    'rw',
    [db.progress, db.activity, db.meta, db.journal, db.links, db.participants, db.familyNotes, db.tombstones],
    async () => {
      await buryProgress();
      await bury('activity', db.activity);
      await db.progress.bulkPut(progress);
      await db.activity.bulkAdd(activity.map(fresh));
      await db.meta.delete('session');
      if (settings) {
        // وقت التذكير ليس في النسخة الاحتياطية، فيبقى ما على الجهاز
        await db.meta.put({ key: 'settings', value: { ...(await getSettings()), ...settings } });
        await db.meta.put({ key: 'settingsDirty', value: stamp().updatedAt });
      }
      if (journal) {
        await bury('journal', db.journal);
        await db.journal.bulkAdd(journal.map(fresh));
      }
      if (links) {
        await bury('links', db.links);
        await db.links.bulkAdd(links.map(fresh));
      }
      if (family) {
        const old = await db.participants.where('id').notEqual(SELF).primaryKeys();
        await db.tombstones.bulkAdd(old.map((id) => ({ table: 'participants' as const, keys: { id } })));
        await db.participants.bulkDelete(old);
        await bury('family_notes', db.familyNotes);
        await db.participants.bulkPut(family.map((p) => ({ ...p, ...stamp() })));
        if (familyNotes) await db.familyNotes.bulkAdd(familyNotes.map(fresh));
      }
    },
  );
  return progress.length;
}

/* ---------- الحذف مع شاهد، ليصل الحذف إلى بقية الأجهزة ---------- */

type UidTable = EntityTable<Synced & { id?: number }, 'id'>;

/** يفرغ جدولًا ويترك شاهد حذف لكل صف فيه. يُستدعى داخل معاملة تشمل tombstones. */
async function bury(table: Tombstone['table'], local: unknown) {
  const t = local as UidTable;
  const rows = await t.toArray();
  await db.tombstones.bulkAdd(rows.filter((r) => r.uid).map((r) => ({ table, keys: { id: r.uid! } })));
  await t.clear();
}

async function buryProgress() {
  const rows = await db.progress.toArray();
  await db.tombstones.bulkAdd(
    rows.map((p) => ({ table: 'progress' as const, keys: { participant_id: p.participantId, lesson_id: p.lessonId } })),
  );
  await db.progress.clear();
}

/** يحذف صفًا واحدًا بمعرّفه المحلي ويترك شاهده */
function removeOne(table: Tombstone['table'], local: unknown, id: number) {
  const t = local as UidTable;
  return db.transaction('rw', t, db.tombstones, async () => {
    const row = await t.get(id);
    if (!row) return;
    if (row.uid) await db.tombstones.add({ table, keys: { id: row.uid } });
    await t.delete(id);
  });
}

export async function resetAll() {
  await db.transaction('rw', db.progress, db.activity, db.meta, db.tombstones, async () => {
    await buryProgress();
    await bury('activity', db.activity);
    await db.meta.delete('session');
  });
}

/* ---------- اليوميات ---------- */

export function addJournalEntry(e: Omit<JournalEntry, 'id' | 'participantId' | 'at'>): Promise<number> {
  return db.journal.add(fresh({ ...e, participantId: SELF, at: Date.now() })) as Promise<number>;
}

export const updateJournalEntry = (id: number, patch: Pick<JournalEntry, 'struggled' | 'reflection'>) =>
  db.journal.update(id, { ...patch, ...stamp() });

export const deleteJournalEntry = (id: number) => removeOne('journal', db.journal, id);

/* ---------- صندوق الروابط ---------- */

export const addLink = (url: string, note: string) =>
  db.links.add(fresh({ url, note: note.trim(), status: 'new' as const, skill: '', at: Date.now() }));

export const updateLink = (id: number, patch: Partial<Pick<LinkItem, 'status' | 'skill' | 'note'>>) =>
  db.links.update(id, { ...patch, ...stamp() });

export const deleteLink = (id: number) => removeOne('links', db.links, id);

/* ---------- متابعة الأسرة ---------- */

export function addFamilyMember(name: string, kind: 'spouse' | 'child') {
  const id = `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return db.participants.add({ id, name: name.trim(), kind, reached: '', suits: '', ...stamp() });
}

export const updateFamilyMember = (id: string, patch: Partial<Pick<Participant, 'name' | 'reached' | 'suits'>>) =>
  db.participants.update(id, { ...patch, ...stamp() });

export function deleteFamilyMember(id: string) {
  if (id === SELF) return Promise.resolve();
  return db.transaction('rw', db.participants, db.familyNotes, db.tombstones, async () => {
    const notes = await db.familyNotes.where('participantId').equals(id).toArray();
    await db.tombstones.bulkAdd(
      notes.filter((n) => n.uid).map((n) => ({ table: 'family_notes' as const, keys: { id: n.uid! } })),
    );
    await db.tombstones.add({ table: 'participants', keys: { id } });
    await db.familyNotes.where('participantId').equals(id).delete();
    await db.participants.delete(id);
  });
}

export const addFamilyNote = (participantId: string, day: string, body: string) =>
  db.familyNotes.add(fresh({ participantId, day, body: body.trim(), at: Date.now() }));

export const deleteFamilyNote = (id: number) => removeOne('family_notes', db.familyNotes, id);

let migration: Promise<number> | null = null;

/**
 * ينقل تقدم النسخة التجريبية تلقائيًا مرة واحدة، إن وُجد في localStorage لنفس النطاق
 * ولم يكن في هذا التطبيق تقدم بعد.
 */
export function migrateFromPrototype(): Promise<number> {
  migration ??= (async () => {
    if ((await db.meta.get('migratedV1'))?.value) return 0;
    let n = 0;
    try {
      const raw = localStorage.getItem('wird.v1');
      if (raw && (await db.progress.count()) === 0) {
        const d = JSON.parse(raw);
        if (d?.items && Object.keys(d.items).length > 0) n = await importBackup(d);
      }
    } catch {
      /* لا شيء يُنقل */
    }
    await db.meta.put({ key: 'migratedV1', value: true });
    return n;
  })();
  return migration;
}
