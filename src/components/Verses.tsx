import { ar } from '../lib/arabic';
import { lessonVerses, type Lesson } from '../data';

/** 0 = النص كامل، 1 = بلا الكلمة الأخيرة، 2 = نصف الآية، 3 = الكلمة الأولى فقط */
export type MaskLevel = 0 | 1 | 2 | 3;

function visiblePart(text: string, level: MaskLevel): string {
  const w = text.split(' ');
  if (level === 1) return w.slice(0, Math.max(1, w.length - 1)).join(' ');
  if (level === 2) return w.slice(0, Math.ceil(w.length / 2)).join(' ');
  return w[0];
}

interface Props {
  lesson: Lesson;
  level?: MaskLevel;
  revealed?: Record<number, boolean>;
  onToggle?: (index: number) => void;
}

export function Verses({ lesson, level = 0, revealed = {}, onToggle }: Props) {
  return (
    <div className="verses frame">
      {lessonVerses(lesson).map((text, i) => {
        const open = level === 0 || revealed[i];
        return (
          <span
            key={i}
            className="v"
            role={onToggle ? 'button' : undefined}
            tabIndex={onToggle ? 0 : undefined}
            onClick={onToggle ? () => onToggle(i) : undefined}
            onKeyDown={
              onToggle
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onToggle(i);
                    }
                  }
                : undefined
            }
          >
            {open ? (
              text
            ) : (
              <>
                {visiblePart(text, level)} <span className="gap" />
              </>
            )}
            <span className="num">{ar(lesson.from + i)}</span>
          </span>
        );
      })}
    </div>
  );
}
