import { describe, expect, it } from 'vitest';
import { normalizeUrl } from './links';

describe('normalizeUrl', () => {
  it('يقبل رابطًا كاملًا كما هو', () => {
    expect(normalizeUrl('https://www.youtube.com/watch?v=abc')).toBe('https://www.youtube.com/watch?v=abc');
  });
  it('يضيف https لرابط بلا بروتوكول', () => {
    expect(normalizeUrl(' youtu.be/abc ')).toBe('https://youtu.be/abc');
  });
  it('يرفض ما ليس عنوان ويب', () => {
    for (const bad of ['', 'كلام عادي', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'localhost', 'two words.com'])
      expect(normalizeUrl(bad), bad).toBeNull();
  });
});
