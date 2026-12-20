/**
 * وضع الطريق: مراجعة بالسمع بلا نظر إلى الشاشة.
 * هذا الملف منطق خالص: ترتيب الخطوات، مدة الصمت، وعناوين ملفات التلاوة.
 */
import type { VerseRef } from '../data';

/** recall: سمّع الآية ثم اسمعها للتصحيح · repeat: اسمع الآية ثم ردّدها */
export type DriveMode = 'recall' | 'repeat';

export type DriveStep =
  /** صمت يتلو فيه المستخدم الآية، وطوله من مدة تلاوتها */
  | { type: 'recite'; ref: VerseRef }
  /** تشغيل الآية بصوت القارئ */
  | { type: 'listen'; ref: VerseRef };

/** خطوات مقطع واحد بالترتيب */
export function driveSteps(sid: number, from: number, to: number, mode: DriveMode): DriveStep[] {
  const steps: DriveStep[] = [];
  for (let v = from; v <= to; v++) {
    const ref = { s: sid, v };
    if (mode === 'recall') steps.push({ type: 'recite', ref }, { type: 'listen', ref });
    else steps.push({ type: 'listen', ref }, { type: 'recite', ref });
  }
  return steps;
}

const MIN_GAP_MS = 4000;
const MAX_GAP_MS = 60_000;

/**
 * مدة الصمت لتلاوة آية: مدة تلاوة القارئ وربعها، وثانيتان للبدء.
 * الحافظ من ذاكرته أبطأ قليلًا من القارئ المرتِّل.
 */
export function gapMs(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return MIN_GAP_MS;
  return Math.min(MAX_GAP_MS, Math.max(MIN_GAP_MS, Math.round(durationSec * 1250 + 2000)));
}

const WAV_RATE = 8000;
const TONE_HZ = 880;
const TONE_SEC = 0.18;
const TONE_SPACING_SEC = 0.3;

/**
 * ملف صوتي: نغمة أو أكثر ثم صمت حتى تمام المدة.
 *
 * الصمت بين الآيات يُشغَّل ملفًا صوتيًا لا مؤقِّتًا، لأن الهاتف يوقف مؤقتات الصفحة
 * حين تُقفل الشاشة ويُبقي الصوت الجاري. فبهذا يستمر وضع الطريق والشاشة مقفلة.
 * WAV أحادي 8 بت بمعدل 8000: ثمانية كيلوبايت للثانية.
 */
export function cueWav(ms: number, tones: number): Uint8Array<ArrayBuffer> {
  const samples = Math.max(1, Math.round((ms / 1000) * WAV_RATE));
  const bytes = new Uint8Array(new ArrayBuffer(44 + samples));
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, s: string) => [...s].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)));
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, WAV_RATE, true);
  view.setUint32(28, WAV_RATE, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  ascii(36, 'data');
  view.setUint32(40, samples, true);
  bytes.fill(128, 44); // 128 هو الصمت في WAV ذي 8 بت
  const toneLen = Math.round(TONE_SEC * WAV_RATE);
  for (let t = 0; t < tones; t++) {
    const start = Math.round(t * TONE_SPACING_SEC * WAV_RATE);
    for (let i = 0; i < toneLen && start + i < samples; i++) {
      // تلاشٍ في الطرفين حتى لا تُسمع طقّة
      const fade = Math.min(1, i / 200, (toneLen - i) / 200);
      bytes[44 + start + i] = 128 + Math.round(38 * fade * Math.sin((2 * Math.PI * TONE_HZ * i) / WAV_RATE));
    }
  }
  return bytes;
}

/** القارئ المعتمد وملفاته آية بآية */
export const RECITER = { name: 'علي بن عبدالرحمن الحذيفي', folder: 'Hudhaify_64kbps' };

/** ملف الآية عند EveryAyah: رقم السورة ثم رقم الآية، كلٌّ بثلاث خانات */
export function audioUrl(ref: VerseRef): string {
  const p = (n: number) => String(n).padStart(3, '0');
  return `https://everyayah.com/data/${RECITER.folder}/${p(ref.s)}${p(ref.v)}.mp3`;
}

/** تقييم وضع الطريق زرّان فقط، لأن اليد على المقود */
export const DRIVE_MASTERY = { solid: 4, shaky: 2 } as const;
