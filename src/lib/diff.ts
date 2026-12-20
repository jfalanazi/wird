import { bare } from './arabic';

export interface Word {
  text: string;
  /** الكلمة ضمن موضع الاختلاف بين الآيتين */
  diff: boolean;
}

export interface VerseDiff {
  a: Word[];
  b: Word[];
  /** الآيتان متطابقتان بعد تجريد التشكيل */
  same: boolean;
}

/**
 * فرق على مستوى الكلمة: البادئة واللاحقة المشتركتان تبقيان، وما بينهما هو موضع الاختلاف.
 * المقارنة بعد تجريد التشكيل، والعرض بالنص الأصلي كما هو.
 */
export function diffVerses(a: string, b: string): VerseDiff {
  const A = a.split(' ');
  const B = b.split(' ');
  const na = A.map(bare);
  const nb = B.map(bare);

  let p = 0;
  while (p < na.length && p < nb.length && na[p] === nb[p]) p++;

  let s = 0;
  while (
    s < na.length - p &&
    s < nb.length - p &&
    na[na.length - 1 - s] === nb[nb.length - 1 - s]
  ) {
    s++;
  }

  const mark = (arr: string[]): Word[] =>
    arr.map((text, i) => ({ text, diff: i >= p && i < arr.length - s }));

  return { a: mark(A), b: mark(B), same: p === na.length && p === nb.length };
}
