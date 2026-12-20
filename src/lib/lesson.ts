import { ar } from './arabic';
import type { Lesson } from '../data';

export const lessonTitle = (l: Lesson): string =>
  l.name + (l.part ? ` · الجزء ${ar(l.part)} من ${ar(l.parts)}` : '');

export const lessonRange = (l: Lesson): string =>
  l.from === l.to ? `الآية ${ar(l.from)}` : `الآيات ${ar(l.from)}–${ar(l.to)}`;
