import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Grams, requiredText } from './grams';

describe('grams', () => {
  it('finds text that is there and forgets the last file', () => {
    const g = new Grams();
    g.load(strToU8('/*! jQuery v3.4.1 */'));
    expect([g.mayContain('jQuery v'), g.mayContain('Handlebars'), g.mayContain('abc')]).toEqual([true, false, true]);
    g.load(strToU8('nothing'));
    expect(g.mayContain('jQuery v')).toBe(false);
  });

  it('takes only text a match cannot do without', () => {
    expect(requiredText('/\\*!? jQuery v([0-9.]+)')).toBe(' jQuery v');
    expect(requiredText('\\.version="([0-9][a-z\\]()]+)".{20,60}\\.isMoment==')).toBe('.isMoment==');
    expect(requiredText('colou?r{2}abcde+(?:x|yyyyyyyy)')).toBe('abcde');
    expect(requiredText('a={[^}]+]{2}wxyz')).toBe('wxyz');
    expect(requiredText('jquery|zepto')).toBeNull();
    expect(requiredText('\\x41bcdef')).toBeNull();
    expect(requiredText('ab[cdef]gh')).toBeNull();
  });
});
