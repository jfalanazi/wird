import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { MINUTES, SEGMENTS, ar, bare, count } from '../lib/arabic';
import { formatDay } from '../lib/dates';
import { lessonById } from '../data';
import {
  SELF, addJournalEntry, db, deleteJournalEntry, updateJournalEntry, type JournalEntry,
} from '../db';

const KIND_MARK = { new: 'جديد', review: 'مراجعة', extra: 'مراجعة' } as const;

function lessonLabel(id: string): string {
  const l = lessonById(id);
  if (!l) return id;
  return l.name + (l.part ? ` ${ar(l.part)}` : '');
}

/** نص اليومية كله للبحث، مجرّدًا من التشكيل */
const haystack = (e: JournalEntry) =>
  bare([e.struggled, e.reflection, ...e.done.map((d) => lessonLabel(d.lessonId))].join(' '));

function Entry({ entry, today }: { entry: JournalEntry; today: string }) {
  const [editing, setEditing] = useState(false);
  const [struggled, setStruggled] = useState(entry.struggled);
  const [reflection, setReflection] = useState(entry.reflection);
  const [confirmDel, setConfirmDel] = useState(false);
  const id = entry.id!;

  return (
    <div className="card" data-entry={id}>
      <div className="eyebrow">{formatDay(entry.day, today)}</div>
      {entry.done.length > 0 ? (
        <>
          <div className="lesshead">
            <b>
              {count(entry.done.length, SEGMENTS)} في{' '}
              {count(Math.max(1, Math.round(entry.seconds / 60)), MINUTES)}
            </b>
          </div>
          <div className="chips" style={{ marginTop: 8 }}>
            {entry.done.map((d, i) => (
              <span key={i} className={`chip ${d.kind === 'new' ? 'on' : ''}`}>
                {lessonLabel(d.lessonId)} · {KIND_MARK[d.kind]} · {ar(d.mastery)}/٥
              </span>
            ))}
          </div>
        </>
      ) : (
        <div className="lesshead">
          <b>خاطرة</b>
        </div>
      )}

      {editing ? (
        <>
          <div className="field">
            <label htmlFor={`s-${id}`}>أين تعثّرت؟</label>
            <textarea id={`s-${id}`} value={struggled} maxLength={2000} onChange={(e) => setStruggled(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor={`r-${id}`}>خاطرة تدبّر</label>
            <textarea id={`r-${id}`} value={reflection} maxLength={2000} onChange={(e) => setReflection(e.target.value)} />
          </div>
          <div className="row tightrow">
            <button
              className="btn sm"
              onClick={async () => {
                await updateJournalEntry(id, { struggled: struggled.trim(), reflection: reflection.trim() });
                setEditing(false);
              }}
            >
              حفظ
            </button>
            <button
              className="btn quiet sm"
              onClick={() => {
                setStruggled(entry.struggled);
                setReflection(entry.reflection);
                setEditing(false);
              }}
            >
              إلغاء
            </button>
          </div>
        </>
      ) : (
        <>
          {entry.struggled && (
            <>
              <div className="sep" />
              <div className="eyebrow">تعثّرت في</div>
              <p className="t13 pre">{entry.struggled}</p>
            </>
          )}
          {entry.reflection && (
            <>
              <div className="sep" />
              <div className="eyebrow">خاطرة تدبّر</div>
              <p className="t13 pre">{entry.reflection}</p>
            </>
          )}
          <div className="chips" style={{ marginTop: 12 }}>
            <button className="chip" onClick={() => setEditing(true)}>
              {entry.struggled || entry.reflection ? 'تعديل' : 'أضف ملاحظة'}
            </button>
            <button
              className="chip"
              style={confirmDel ? { color: 'var(--bad)' } : undefined}
              onClick={() => {
                if (confirmDel) void deleteJournalEntry(id);
                else {
                  setConfirmDel(true);
                  setTimeout(() => setConfirmDel(false), 4000);
                }
              }}
            >
              {confirmDel ? 'اضغط للتأكيد' : 'حذف'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function Journal({ today, onToast }: { today: string; onToast: (m: string) => void }) {
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  const entries = useLiveQuery(
    () => db.journal.where('participantId').equals(SELF).reverse().sortBy('at'),
    [],
  );

  const shown = useMemo(() => {
    if (!entries) return [];
    const needle = bare(q.trim());
    return needle ? entries.filter((e) => haystack(e).includes(needle)) : entries;
  }, [entries, q]);

  if (!entries) return <div className="empty">جاري التحميل…</div>;

  return (
    <>
      <div className="card">
        <div className="eyebrow">خاطرة جديدة</div>
        <div className="field" style={{ marginTop: 4 }}>
          <label htmlFor="free-note">اكتب ما وقفت عنده، ولو بلا جلسة</label>
          <textarea id="free-note" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="row tightrow">
          <button
            className="btn sm"
            id="add-note"
            disabled={!note.trim()}
            onClick={async () => {
              await addJournalEntry({ day: today, done: [], seconds: 0, struggled: '', reflection: note.trim() });
              setNote('');
              onToast('أُضيفت إلى يومياتك');
            }}
          >
            إضافة
          </button>
        </div>
      </div>

      {entries.length > 3 && (
        <div className="field">
          <label htmlFor="j-search">بحث في اليوميات</label>
          <input id="j-search" type="text" value={q} placeholder="سورة أو كلمة…" onChange={(e) => setQ(e.target.value)} />
        </div>
      )}

      {entries.length === 0 ? (
        <div className="card flat">
          <div className="empty">
            <h3>يومياتك فارغة</h3>
            <p className="tiny">كل جلسة تنهيها تُسجَّل هنا تلقائيًا: ما أنجزت، وأين تعثّرت، وخاطرتك.</p>
          </div>
        </div>
      ) : shown.length === 0 ? (
        <div className="empty tiny">لا نتائج لهذا البحث.</div>
      ) : (
        shown.map((e) => <Entry key={e.id} entry={e} today={today} />)
      )}
    </>
  );
}
