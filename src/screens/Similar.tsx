import { SIMILAR } from '../data';
import { PairCard } from '../components/PairCard';

export function Similar() {
  return (
    <div className="card">
      <div className="eyebrow">سجل المتشابهات</div>
      <p className="tiny muted">
        المواضع التي يختلط فيها الحفظ في جزء عمّ. الفروق مميّزة تلقائيًا، ومع كل موضع ضابط التمييز.
      </p>
      {SIMILAR.map((p, i) => (
        <PairCard key={i} pair={p} />
      ))}
    </div>
  );
}
