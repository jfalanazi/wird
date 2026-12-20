/** تاريخ اليوم YYYY-MM-DD في منطقة زمنية محددة (الافتراضي منطقة الجهاز) */
export function todayIn(timeZone?: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** جمع أيام على تاريخ YYYY-MM-DD دون المرور بالمناطق الزمنية */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/** تاريخ للعرض: «الخميس ١٢ نوفمبر»، ومع السنة إن اختلفت عن سنة اليوم */
export function formatDay(day: string, today?: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const withYear = !!today && !today.startsWith(String(y));
  return new Intl.DateTimeFormat('ar-u-ca-gregory-nu-arab', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: withYear ? 'numeric' : undefined,
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** الفرق بالأيام بين تاريخين (b - a) */
export function daysBetween(a: string, b: string): number {
  const p = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((p(b) - p(a)) / 86_400_000);
}
