/**
 * ملفات التلاوة: تُنزَّل مرة وتُحفظ على الجهاز، فيعمل وضع الطريق بلا إنترنت بعدها.
 */
import type { VerseRef } from '../data';
import { audioUrl } from './drive';

const CACHE = 'wird-audio-v1';

async function open(): Promise<Cache | null> {
  try {
    return await caches.open(CACHE);
  } catch {
    return null;
  }
}

/** ملف الآية من الجهاز إن وُجد، وإلا من الشبكة مع حفظه */
export async function verseAudio(ref: VerseRef): Promise<Blob> {
  const url = audioUrl(ref);
  const cache = await open();
  const hit = await cache?.match(url);
  if (hit) return hit.blob();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`audio ${res.status}`);
  if (cache) await cache.put(url, res.clone()).catch(() => undefined);
  return res.blob();
}

export async function isCached(ref: VerseRef): Promise<boolean> {
  const cache = await open();
  return !!(await cache?.match(audioUrl(ref)));
}

/** عدد ملفات التلاوة المحفوظة على الجهاز */
export async function cachedCount(): Promise<number> {
  const cache = await open();
  return cache ? (await cache.keys()).length : 0;
}

const PARALLEL = 4;

/**
 * ينزّل ما ينقص من الآيات، أربعة في وقت واحد. يعيد عدد ما تعذّر تنزيله.
 * ما سبق تنزيله يُتخطى، فالتنزيل المقطوع يُستكمل من حيث وقف.
 */
export async function prefetch(
  refs: VerseRef[],
  onProgress?: (done: number, total: number) => void,
  signal?: { cancelled: boolean },
): Promise<number> {
  let failed = 0;
  let done = 0;
  let next = 0;
  const worker = async () => {
    while (next < refs.length && !signal?.cancelled) {
      const ref = refs[next++];
      try {
        if (!(await isCached(ref))) await verseAudio(ref);
      } catch {
        failed++;
      }
      onProgress?.(++done, refs.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, refs.length) }, worker));
  return failed;
}

/** يطلب من المتصفح ألّا يمحو المحفوظ عند ضيق المساحة. قد يُرفض الطلب. */
export async function keepStorage(): Promise<void> {
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* تحسين لا شرط */
  }
}
