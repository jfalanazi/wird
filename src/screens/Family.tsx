import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { formatDay } from '../lib/dates';
import {
  SELF, addFamilyMember, addFamilyNote, db, deleteFamilyMember, deleteFamilyNote, updateFamilyMember,
  type FamilyNote, type Participant,
} from '../db';

const KIND_LABEL = { spouse: 'الزوجة', child: 'ابن أو ابنة', self: '' } as const;

function Member({ member, notes, today }: { member: Participant; notes: FamilyNote[]; today: string }) {
  const [reached, setReached] = useState(member.reached ?? '');
  const [suits, setSuits] = useState(member.suits ?? '');
  const [note, setNote] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const dirty = reached !== (member.reached ?? '') || suits !== (member.suits ?? '');

  return (
    <div className="card" data-member={member.id}>
      <div className="eyebrow">{KIND_LABEL[member.kind]}</div>
      <div className="lesshead">
        <b>{member.name}</b>
      </div>
      <div className="field">
        <label htmlFor={`reached-${member.id}`}>أين وصل</label>
        <input
          id={`reached-${member.id}`}
          type="text"
          value={reached}
          maxLength={200}
          placeholder="مثلًا: أتمّ الناس والفلق"
          onChange={(e) => setReached(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={`suits-${member.id}`}>ما يناسبه</label>
        <input
          id={`suits-${member.id}`}
          type="text"
          value={suits}
          maxLength={200}
          placeholder="مثلًا: عشر دقائق بعد المغرب، بالتلقين"
          onChange={(e) => setSuits(e.target.value)}
        />
      </div>
      {dirty && (
        <div className="row tightrow">
          <button
            className="btn sm"
            onClick={() => updateFamilyMember(member.id, { reached: reached.trim(), suits: suits.trim() })}
          >
            حفظ
          </button>
        </div>
      )}

      <div className="sep" />
      <div className="eyebrow">ملاحظات المتابعة</div>
      <div className="field" style={{ marginTop: 4 }}>
        <label htmlFor={`note-${member.id}`}>ملاحظة جديدة</label>
        <textarea id={`note-${member.id}`} value={note} maxLength={1500} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="row tightrow">
        <button
          className="btn quiet sm"
          disabled={!note.trim()}
          onClick={async () => {
            await addFamilyNote(member.id, today, note);
            setNote('');
          }}
        >
          إضافة الملاحظة
        </button>
      </div>
      {notes.map((n) => (
        <div key={n.id} className="famnote">
          <div className="tag">{formatDay(n.day, today)}</div>
          <p className="t13 pre">{n.body}</p>
          <button className="chip" onClick={() => deleteFamilyNote(n.id!)}>
            حذف
          </button>
        </div>
      ))}

      <div className="sep" />
      <button
        className="chip"
        style={confirmDel ? { color: 'var(--bad)' } : undefined}
        onClick={() => {
          if (confirmDel) void deleteFamilyMember(member.id);
          else {
            setConfirmDel(true);
            setTimeout(() => setConfirmDel(false), 4000);
          }
        }}
      >
        {confirmDel ? 'اضغط للتأكيد: يُحذف مع ملاحظاته' : `حذف ${member.name} من المتابعة`}
      </button>
    </div>
  );
}

export function Family({ today }: { today: string }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'spouse' | 'child'>('child');
  const members = useLiveQuery(() => db.participants.where('id').notEqual(SELF).toArray(), []);
  const notes = useLiveQuery(() => db.familyNotes.reverse().sortBy('at'), []);

  if (!members || !notes) return <div className="empty">جاري التحميل…</div>;

  return (
    <>
      <div className="card">
        <div className="eyebrow">متابعة الأسرة</div>
        <p className="tiny muted">
          صفحة ملاحظاتك عن أهل بيتك في الحفظ. لا حسابات لهم ولا دخول، وما تكتبه هنا يبقى في جهازك.
        </p>
        <div className="field">
          <label htmlFor="member-name">الاسم</label>
          <input id="member-name" type="text" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="chips" style={{ marginTop: 10 }}>
          <button className={`chip ${kind === 'child' ? 'on' : ''}`} onClick={() => setKind('child')}>
            ابن أو ابنة
          </button>
          <button className={`chip ${kind === 'spouse' ? 'on' : ''}`} onClick={() => setKind('spouse')}>
            الزوجة
          </button>
        </div>
        <div className="row tightrow">
          <button
            className="btn sm"
            id="add-member"
            disabled={!name.trim()}
            onClick={async () => {
              await addFamilyMember(name, kind);
              setName('');
            }}
          >
            إضافة
          </button>
        </div>
      </div>
      {members.length === 0 && (
        <div className="card flat">
          <div className="empty tiny">أضف أول فرد لتبدأ متابعته.</div>
        </div>
      )}
      {members.map((m) => (
        <Member key={m.id} member={m} notes={notes.filter((n) => n.participantId === m.id)} today={today} />
      ))}
    </>
  );
}
