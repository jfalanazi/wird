import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ar } from '../lib/arabic';
import { normalizeUrl } from '../lib/links';
import { addLink, db, deleteLink, updateLink, type LinkItem } from '../db';

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

function LinkCard({ link }: { link: LinkItem }) {
  const id = link.id!;
  const [open, setOpen] = useState(false);
  const [skill, setSkill] = useState(link.skill);
  const [confirmDel, setConfirmDel] = useState(false);
  const processed = link.status === 'processed';

  return (
    <div className="pair" data-link={id}>
      <div className="tag">
        {processed ? 'تمت معالجته' : 'جديد'} · {host(link.url)}
      </div>
      <a className="linkurl" href={link.url} target="_blank" rel="noopener noreferrer">
        {link.url}
      </a>
      {link.note && <p className="t13 muted pre" style={{ marginTop: 6 }}>{link.note}</p>}
      {processed && link.skill && !open && <div className="note pre">{link.skill}</div>}

      {open ? (
        <>
          <div className="field">
            <label htmlFor={`skill-${id}`}>المهارة المستخرجة من الرابط</label>
            <textarea
              id={`skill-${id}`}
              value={skill}
              maxLength={3000}
              placeholder="اكتب المهارة كخطوات تطبّقها، لا كعنوان."
              onChange={(e) => setSkill(e.target.value)}
            />
          </div>
          <div className="row tightrow">
            <button
              className="btn sm"
              disabled={!skill.trim()}
              onClick={async () => {
                await updateLink(id, { skill: skill.trim(), status: 'processed' });
                setOpen(false);
              }}
            >
              حفظ كمعالَج
            </button>
            <button
              className="btn quiet sm"
              onClick={() => {
                setSkill(link.skill);
                setOpen(false);
              }}
            >
              إلغاء
            </button>
          </div>
        </>
      ) : (
        <div className="chips" style={{ marginTop: 10 }}>
          <button className="chip" onClick={() => setOpen(true)}>
            {processed ? 'تعديل المهارة' : 'سجّل المهارة'}
          </button>
          {processed && (
            <button className="chip" onClick={() => updateLink(id, { status: 'new' })}>
              أعده إلى الجديد
            </button>
          )}
          <button
            className="chip"
            style={confirmDel ? { color: 'var(--bad)' } : undefined}
            onClick={() => {
              if (confirmDel) void deleteLink(id);
              else {
                setConfirmDel(true);
                setTimeout(() => setConfirmDel(false), 4000);
              }
            }}
          >
            {confirmDel ? 'اضغط للتأكيد' : 'حذف'}
          </button>
        </div>
      )}
    </div>
  );
}

export function Links({ onToast }: { onToast: (m: string) => void }) {
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [filter, setFilter] = useState<'new' | 'processed'>('new');
  const links = useLiveQuery(() => db.links.reverse().sortBy('at'), []);

  if (!links) return <div className="empty">جاري التحميل…</div>;
  const counts = { new: links.filter((l) => l.status === 'new').length, processed: links.filter((l) => l.status === 'processed').length };
  const shown = links.filter((l) => l.status === filter);

  const add = async () => {
    const clean = normalizeUrl(url);
    if (!clean) {
      onToast('الرابط غير صالح');
      return;
    }
    if (links.some((l) => l.url === clean)) {
      onToast('هذا الرابط موجود في الصندوق');
      return;
    }
    await addLink(clean, note);
    setUrl('');
    setNote('');
    setFilter('new');
    onToast('أُضيف إلى الصندوق');
  };

  return (
    <div className="card">
      <div className="eyebrow">صندوق الروابط</div>
      <p className="tiny muted">
        الصق رابط فيديو أو مقال فيه مهارة للحفظ أو التدبّر. بعد مشاهدته سجّل المهارة هنا كخطوات.
      </p>
      <div className="field">
        <label htmlFor="link-url">الرابط</label>
        <input
          id="link-url"
          type="url"
          inputMode="url"
          dir="ltr"
          value={url}
          placeholder="https://"
          onChange={(e) => setUrl(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="link-note">ملاحظة · اختياري</label>
        <input id="link-note" type="text" value={note} maxLength={300} placeholder="لماذا حفظته؟" onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="row tightrow">
        <button className="btn sm" id="add-link" disabled={!url.trim()} onClick={add}>
          إضافة
        </button>
      </div>

      <div className="sep" />
      <div className="chips">
        <button className={`chip ${filter === 'new' ? 'on' : ''}`} onClick={() => setFilter('new')}>
          جديد · {ar(counts.new)}
        </button>
        <button className={`chip ${filter === 'processed' ? 'on' : ''}`} onClick={() => setFilter('processed')}>
          تمت معالجته · {ar(counts.processed)}
        </button>
      </div>
      {shown.length === 0 ? (
        <div className="empty tiny">
          {filter === 'new' ? 'لا روابط تنتظر المعالجة.' : 'لم تُعالَج روابط بعد.'}
        </div>
      ) : (
        shown.map((l) => <LinkCard key={l.id} link={l} />)
      )}
    </div>
  );
}
