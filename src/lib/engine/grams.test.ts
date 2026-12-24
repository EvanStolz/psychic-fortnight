import { describe, expect, it } from 'vitest';
import { Grams, requiredTexts } from './grams';

describe('grams', () => {
  it('finds text that is there and forgets the last file', () => {
    const g = new Grams();
    g.load('/*! jQuery v3.4.1 */');
    expect([g.mayContain('jQuery v'), g.mayContain('Handlebars'), g.mayContain('abc')]).toEqual([true, false, true]);
    g.load('nothing');
    expect(g.mayContain('jQuery v')).toBe(false);
  });

  it('adds to a text without forgetting it', () => {
    const g = new Grams();
    g.load('window["ev\\x61l"]');
    expect([g.mayContain('window'), g.mayContain('"eval"')]).toEqual([true, false]);
    g.add('window["eval"]', 7, 14);
    expect([g.mayContain('window'), g.mayContain('"eval"')]).toEqual([true, true]);
  });

  it('takes only text a match cannot do without', () => {
    expect(requiredTexts('/\\*!? jQuery v([0-9.]+)')).toEqual([' jQuery v']);
    expect(requiredTexts('\\.version="([0-9][a-z\\]()]+)".{20,60}\\.isMoment==')).toEqual(['.isMoment==', '.version="']);
    expect(requiredTexts('colou?r{2}abcde+(?:x|yyyyyyyy)')).toEqual(['abcde', 'colo']);
    expect(requiredTexts('a={[^}]+]{2}wxyz')).toEqual(['wxyz']);
    expect(requiredTexts('jquery|zepto')).toEqual([]);
    expect(requiredTexts('\\x41bcdef')).toEqual([]);
    expect(requiredTexts('ab[cdef]gh')).toEqual([]);
  });
});
