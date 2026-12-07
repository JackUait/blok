import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { splitTsv } from '../../../../src/components/utils/tsv';

describe('splitTsv', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps a quoted line break inside its field', () => {
    expect(splitTsv('a\t"line1\nline2"\nc\td')).toEqual([['a', 'line1\nline2'], ['c', 'd']]);
  });

  it('reads a doubled quote inside a quoted field as one quote', () => {
    expect(splitTsv('"say ""hi"""\tx')).toEqual([['say "hi"', 'x']]);
  });

  it('keeps quotes that do not wrap the whole field', () => {
    expect(splitTsv('say "hi"\t"x" y\t"open')).toEqual([['say "hi"', '"x" y', '"open']]);
  });

  it('splits CRLF lines and drops one trailing line break', () => {
    expect(splitTsv('a\tb\r\n"c\r\nd"\te\r\n')).toEqual([['a', 'b'], ['c\r\nd', 'e']]);
  });

  it('keeps empty fields, quoted or not', () => {
    expect(splitTsv('\t""\tz')).toEqual([['', '', 'z']]);
  });
});
