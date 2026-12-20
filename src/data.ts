import quranJson from './data/quran.json';
import lessonsJson from './data/lessons.json';
import teacherJson from './data/teacher.json';
import similarJson from './data/similar.json';

export interface Surah {
  n: string;
  type: string;
  count: number;
  v: string[];
}

export interface Lesson {
  id: string;
  sid: number;
  name: string;
  from: number;
  to: number;
  part: number;
  parts: number;
  words: number;
}

export interface TeacherNote {
  theme: string;
  tadabbur: string;
  sabab?: string;
  tajweed: string;
  qs: string[];
}

export interface VerseRef {
  s: number;
  v: number;
}

export interface SimilarPair {
  a: VerseRef;
  b: VerseRef;
  note: string;
}

export const QURAN = quranJson as Record<string, Surah>;
export const LESSONS = lessonsJson as Lesson[];
export const TEACHER = teacherJson as Record<string, TeacherNote>;
export const SIMILAR = similarJson as SimilarPair[];

/** نص آية بمرجعها. المصدر الوحيد للنص القرآني في التطبيق. */
export function verse(ref: VerseRef): string {
  const s = QURAN[String(ref.s)];
  const t = s?.v[ref.v - 1];
  if (t === undefined) throw new Error(`مرجع آية غير موجود: ${ref.s}:${ref.v}`);
  return t;
}

export const surah = (sid: number): Surah => QURAN[String(sid)];
export const lessonVerses = (l: Lesson): string[] => surah(l.sid).v.slice(l.from - 1, l.to);
export const lessonById = (id: string): Lesson | undefined => LESSONS.find((l) => l.id === id);
export const similarFor = (sid: number): SimilarPair[] =>
  SIMILAR.filter((p) => p.a.s === sid || p.b.s === sid);
