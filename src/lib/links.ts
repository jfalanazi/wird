export const isHttpUrl = (v: unknown): v is string => {
  if (typeof v !== 'string') return false;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
};

/** يقبل رابطًا بلا بروتوكول فيضيف https، ويرفض ما ليس عنوان ويب */
export function normalizeUrl(raw: string): string | null {
  const t = raw.trim();
  if (!t || /\s/.test(t)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
  if (!isHttpUrl(withScheme)) return null;
  const u = new URL(withScheme);
  return u.hostname.includes('.') ? u.href : null;
}
