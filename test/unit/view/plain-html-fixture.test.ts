import { afterEach, describe, expect, it, vi } from 'vitest';
import { htmlToSegmentsNode } from '../../../src/view/rich-text-node';
import fixture from '../server-conformance/fixtures/plain-html.json';

const OWN_TEXT = /^[^<&\n\r\0]+$/;

// The servers answer such a field themselves instead of starting the script engine.
describe('HTML that is its own text', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is read without looking for a tag', () => {
    const search = vi.spyOn(String.prototype, 'indexOf');

    htmlToSegmentsNode('just text');
    expect(search).not.toHaveBeenCalled();
  });

  it.each(fixture.plain)('reads %j as one run holding the same string', (html) => {
    expect(OWN_TEXT.test(html)).toBe(true);
    expect(htmlToSegmentsNode(html)).toEqual([{ text: html }]);
  });

  it.each(fixture.markup)('leaves %j to the parser', (html) => {
    expect(OWN_TEXT.test(html)).toBe(false);
  });

  it('holds for every character the servers let through', () => {
    const characters = Array.from({ length: 0x10000 }, (_, unit) => String.fromCharCode(unit)).filter((char) => OWN_TEXT.test(char));
    const changed = characters.filter((char) => {
      const html = `${char}a ${char} b${char}`;

      return JSON.stringify(htmlToSegmentsNode(html)) !== JSON.stringify([{ text: html }]);
    });

    expect(changed).toEqual([]);
  });
});
