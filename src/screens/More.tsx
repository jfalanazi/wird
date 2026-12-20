import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ar } from '../lib/arabic';
import { SIMILAR } from '../data';
import { SELF, db, type Settings as SettingsValue } from '../db';
import { Similar } from './Similar';
import { Links } from './Links';
import { Family } from './Family';
import { Settings, type Theme } from './Settings';

type Sub = 'similar' | 'links' | 'family' | 'settings';

interface Props {
  today: string;
  theme: Theme;
  onTheme: (t: Theme) => void;
  settings: SettingsValue;
  onToast: (msg: string) => void;
}

export function More(props: Props) {
  const [sub, setSub] = useState<Sub | null>(null);
  const newLinks = useLiveQuery(() => db.links.where('status').equals('new').count(), []) ?? 0;
  const members = useLiveQuery(() => db.participants.where('id').notEqual(SELF).count(), []) ?? 0;

  const open = (s: Sub | null) => {
    setSub(s);
    window.scrollTo(0, 0);
  };

  if (sub) {
    return (
      <>
        <button className="backlink" onClick={() => open(null)}>
          → المزيد
        </button>
        {sub === 'similar' && <Similar />}
        {sub === 'links' && <Links onToast={props.onToast} />}
        {sub === 'family' && <Family today={props.today} />}
        {sub === 'settings' && (
          <Settings theme={props.theme} onTheme={props.onTheme} settings={props.settings} onToast={props.onToast} />
        )}
      </>
    );
  }

  const items: { id: Sub; title: string; hint: string }[] = [
    { id: 'similar', title: 'المتشابهات', hint: `${ar(SIMILAR.length)} موضعًا مع ضابط التمييز` },
    { id: 'links', title: 'صندوق الروابط', hint: newLinks ? `${ar(newLinks)} تنتظر المعالجة` : 'مهارات من الفيديوهات والمقالات' },
    { id: 'family', title: 'متابعة الأسرة', hint: members ? `${ar(members)} في المتابعة` : 'ملاحظاتك عن أهل بيتك' },
    { id: 'settings', title: 'الإعداد', hint: 'الحساب والمزامنة، الحد الأدنى، المظهر' },
  ];

  return (
    <div className="card menu">
      {items.map((it) => (
        <button key={it.id} className="menuitem" data-sub={it.id} onClick={() => open(it.id)}>
          <span>
            <b>{it.title}</b>
            <span className="tiny muted">{it.hint}</span>
          </span>
          <span aria-hidden="true">‹</span>
        </button>
      ))}
    </div>
  );
}
