import { describe, it, expect } from 'vitest';
import { bare, inkOn } from './ink';

describe('inkOn', () => {
  it('sets white ink on a deep color', () => {
    expect(inkOn('#FF0000')).toBe('#fff');
    expect(inkOn('#000000')).toBe('#fff');
    expect(inkOn('#0077FF')).toBe('#fff');
  });

  it('sets dark ink on a light color', () => {
    expect(inkOn('#FFFFFF')).toBe('#1f1f1d');
    expect(inkOn('#FFFC00')).toBe('#1f1f1d');
    expect(inkOn('#53FC19')).toBe('#1f1f1d');
  });

  it('falls back to dark ink for anything that is not #rrggbb', () => {
    expect(inkOn('red')).toBe('#1f1f1d');
  });
});

describe('bare', () => {
  it('drops the scheme and www', () => {
    expect(bare('https://www.youtube.com/embed/abc')).toBe('youtube.com/embed/abc');
    expect(bare('http://vimeo.com/1')).toBe('vimeo.com/1');
    expect(bare('https://open.spotify.com/show/1')).toBe('open.spotify.com/show/1');
  });
});
