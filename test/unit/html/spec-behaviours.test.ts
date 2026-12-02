// @vitest-environment node
/**
 * Hand-written expectations from the WHATWG HTML spec, so parse5 is not the
 * only proof of these behaviours.
 */
import { describe, expect, it } from 'vitest';

import { parse, parseFragment, serialize, type ChildNode, type Element } from '../../../src/html';

const L = '\uDC00';

const body = (html: string): string => {
  const out = serialize(parse(html));

  return out.slice('<html><head></head><body>'.length, -'</body></html>'.length);
};

const first = (nodes: ChildNode[]): Element => nodes[0] as Element;

describe('the own parser follows the HTML spec', () => {
  // Preprocessing: a surrogate is a parse error only; the code unit stays.
  describe('lone surrogates', () => {
    it('keeps two low surrogates in text', () => {
      expect(serialize(parseFragment(`a${L}${L}b`))).toBe(`a${L}${L}b`);
    });

    it('keeps two low surrogates in an attribute value', () => {
      expect(serialize(parseFragment(`<a title="${L}${L}">x</a>`))).toBe(`<a title="${L}${L}">x</a>`);
    });

    it('parses a document holding them', () => {
      expect(serialize(parse(`<p>${L}${L}</p>`))).toBe(`<html><head></head><body><p>${L}${L}</p></body></html>`);
    });
  });

  // In body, "any other end tag": only an HTML element of that name matches; a
  // special element (SVG desc is one) stops the search and the tag is ignored.
  it('does not close an SVG desc for </desc> in body', () => {
    expect(body('<svg><desc><b>x</desc>y')).toBe('<svg><desc><b>xy</b></desc></svg>');
  });

  // Tree construction counts U+000D as whitespace, so before <body> it is dropped.
  it('drops a CR char ref before the body like a space', () => {
    expect(body('&#13;A')).toBe('A');
    expect(body('&#x0D;A')).toBe('A');
  });

  // "Reset the insertion mode appropriately" looks at HTML elements only.
  describe('foreign elements do not select an insertion mode', () => {
    it.each([
      [
        '<table><td><svg><select><desc><table></table><td>x',
        '<table><tbody><tr><td><svg><select><desc><table></table></desc></select></svg></td><td>x</td></tr></tbody></table>',
      ],
      ['<svg><template><desc><table></table>x<p>y', '<svg><template><desc><table></table>x<p>y</p></desc></template></svg>'],
      [
        '<table><svg><template><desc><select><template></template><td>x',
        '<svg><template><desc><select><template></template></select></desc></template></svg><table><tbody><tr><td>x</td></tr></tbody></table>',
      ],
    ])('%s', (input, expected) => {
      expect(body(input)).toBe(expected);
    });

    it('in an SVG select fragment context', () => {
      const select = first(first(parseFragment('<svg><select>').childNodes).childNodes);

      expect(serialize(parseFragment(select, '<p><table></table><div>x'))).toBe('<p></p><table></table><div>x</div>');
    });
  });

  // "Generate implied end tags" pops HTML elements only.
  it('does not pop an SVG option for </form>', () => {
    expect(serialize(parseFragment('<form><svg><option></form><g>'))).toBe('<form><svg><option><g></g></option></svg></form>');
  });

  // Foreign end tags match ASCII case-insensitively; U+212A is not "k".
  it.each([
    ['<svg><a\u212A><desc></a\u212A>x', '<svg><a\u212A><desc></desc></a\u212A>x</svg>'],
    ['<svg><a\u212A><desc></ak>x', '<svg><a\u212A><desc>x</desc></a\u212A></svg>'],
  ])('matches the foreign end tag of %s by ASCII case only', (input, expected) => {
    expect(serialize(parseFragment(input))).toBe(expected);
  });

  // A foreign end tag that matches nothing goes to the HTML rules, at the fragment root too.
  it('hands an unmatched foreign </form> to the HTML rules in a fragment', () => {
    const div = first(parseFragment('<div>').childNodes);

    expect(serialize(parseFragment(div, '<div><form></div><svg></form></svg><form>x'))).toBe('<div><form></form></div><svg></svg><form>x</form>');
  });

  // The fragment's form element pointer is the nearest HTML form ancestor only.
  it('does not take an SVG form ancestor of the context as the form pointer', () => {
    const desc = first(first(first(parseFragment('<svg><form><desc>').childNodes).childNodes).childNodes);

    expect(serialize(parseFragment(desc, '<form>x'))).toBe('<form>x</form>');
  });

  // Adoption agency step 2, and the formatting element must itself be in scope.
  it.each([
    ['<b id=1><b><b><b><b></b></b></b></b>x', '<b id="1"><b><b><b><b></b></b></b></b>x</b>'],
    ['<b id=1><svg><desc><b><b><b><b></b></b></b></b>x', '<b id="1"><svg><desc><b><b><b><b></b></b></b></b>x</desc></svg></b>'],
    ['<b id=1><svg><desc><b><b><b><b></b></b></b><i></b>x', '<b id="1"><svg><desc><b><b><b><b></b></b></b><i>x</i></b></desc></svg></b>'],
  ])('adoption agency on %s', (input, expected) => {
    expect(serialize(parseFragment(input))).toBe(expected);
  });
});
