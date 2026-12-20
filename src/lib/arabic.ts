/** أرقام هندية للعرض */
export const ar = (n: number | string): string =>
  String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

/** عدد مع معدوده بصيغته الصحيحة: مفرد، مثنى، جمع (٣–١٠)، ثم مفرد منصوب */
export function count(n: number, forms: [one: string, two: string, few: string, many: string]): string {
  if (n === 1) return forms[0];
  if (n === 2) return forms[1];
  if (n >= 3 && n <= 10) return `${ar(n)} ${forms[2]}`;
  return `${ar(n)} ${forms[3]}`;
}
export const SEGMENTS: [string, string, string, string] = ['مقطع واحد', 'مقطعان', 'مقاطع', 'مقطعًا'];
export const DAYS: [string, string, string, string] = ['يوم واحد', 'يومان', 'أيام', 'يومًا'];
export const MINUTES: [string, string, string, string] = ['دقيقة واحدة', 'دقيقتان', 'دقائق', 'دقيقة'];

/**
 * تجريد التشكيل وتوحيد صور الألف والياء، للمقارنة فقط لا للعرض.
 * النطاق 064B-065F يشمل علامات التنوين المتتابع في الرسم العثماني (مثل 0657).
 */
export const bare = (w: string): string =>
  w
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
    .replace(/\u0649/g, '\u064A');
