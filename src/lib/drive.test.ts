import { describe, expect, it } from 'vitest';
import { audioUrl, cueWav, driveSteps, gapMs } from './drive';

describe('وضع الطريق', () => {
  it('التسميع: صمت للتلاوة ثم الآية للتصحيح، لكل آية', () => {
    expect(driveSteps(112, 1, 2, 'recall')).toEqual([
      { type: 'recite', ref: { s: 112, v: 1 } }, { type: 'listen', ref: { s: 112, v: 1 } },
      { type: 'recite', ref: { s: 112, v: 2 } }, { type: 'listen', ref: { s: 112, v: 2 } },
    ]);
  });

  it('الترديد: الآية أولًا ثم صمت لترديدها', () => {
    expect(driveSteps(114, 6, 6, 'repeat')).toEqual([
      { type: 'listen', ref: { s: 114, v: 6 } }, { type: 'recite', ref: { s: 114, v: 6 } },
    ]);
  });

  it('مدة الصمت تتبع طول الآية ضمن حدّين', () => {
    expect(gapMs(8)).toBe(12000);
    expect(gapMs(0.5)).toBe(4000);
    expect(gapMs(300)).toBe(60000);
    expect(gapMs(NaN)).toBe(4000);
  });

  it('ملف الصمت: ترويسة WAV صحيحة، نغمة في أوله، وصمت بعدها حتى تمام المدة', () => {
    const wav = cueWav(5000, 1);
    const view = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
    expect(view.getUint32(24, true)).toBe(8000);
    expect(view.getUint32(40, true)).toBe(40000);
    expect(wav.length).toBe(44 + 40000);
    expect(new Set(wav.slice(44, 44 + 1000)).size).toBeGreaterThan(10);
    expect(wav.slice(44 + 8000).every((b) => b === 128)).toBe(true);
  });

  it('نغمتان للتقييم', () => {
    const wav = cueWav(2000, 2);
    const second = wav.slice(44 + 2400, 44 + 2400 + 1000);
    expect(new Set(second).size).toBeGreaterThan(10);
  });

  it('عنوان ملف الآية بثلاث خانات للسورة وثلاث للآية', () => {
    expect(audioUrl({ s: 78, v: 1 })).toBe('https://everyayah.com/data/Hudhaify_64kbps/078001.mp3');
    expect(audioUrl({ s: 114, v: 6 })).toBe('https://everyayah.com/data/Hudhaify_64kbps/114006.mp3');
  });
});
