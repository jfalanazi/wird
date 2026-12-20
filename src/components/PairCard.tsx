import { ar } from '../lib/arabic';
import { diffVerses, type Word } from '../lib/diff';
import { surah, verse, type SimilarPair } from '../data';

function Side({ words }: { words: Word[] }) {
  return (
    <div className="side">
      {words.map((w, i) => (
        <span key={i}>
          {w.diff ? <mark>{w.text}</mark> : w.text}
          {i < words.length - 1 ? ' ' : ''}
        </span>
      ))}
    </div>
  );
}

export function PairCard({ pair }: { pair: SimilarPair }) {
  const d = diffVerses(verse(pair.a), verse(pair.b));
  return (
    <div className="pair">
      <div className="tag">
        {surah(pair.a.s).n} · الآية {ar(pair.a.v)}
      </div>
      <Side words={d.a} />
      <div className="tag">
        {surah(pair.b.s).n} · الآية {ar(pair.b.v)}
      </div>
      <Side words={d.b} />
      <div className="note">
        {d.same && <b>متطابقتان حرفيًا. </b>}
        <span dangerouslySetInnerHTML={{ __html: pair.note }} />
      </div>
    </div>
  );
}
