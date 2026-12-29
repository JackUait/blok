import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseFragment, type ChildNode, type DocumentFragment, type Element } from '../../../src/html';
import { Parser } from '../../../src/html/parser';
import { readPlainInline } from '../../../src/html/plain-inline';

const DIV = parseFragment('<div></div>').childNodes[0] as Element;

/** What the full parser builds. */
const parseInFull = (html: string, context: Element | null = null): DocumentFragment => {
  const parser = Parser.getFragmentParser(context);

  parser.tokenizer.write(html);

  return parser.getFragment();
};

/** The tree without its parent links, plus whether every link is right. */
const shape = (nodes: ChildNode[], parent: unknown): unknown[] => nodes.map((node) => {
  const { parentNode, ...rest } = node;
  const children = 'childNodes' in node ? { childNodes: shape(node.childNodes, node) } : {};

  return { ...rest, ...children, isLinked: parentNode === parent };
});

const expectSame = (html: string): void => {
  const pairs = [
    [parseFragment(html), parseInFull(html)],
    [parseFragment(DIV, html), parseInFull(html, DIV)],
  ];

  pairs.forEach(([actual, full]) => {
    expect(shape(actual.childNodes, actual), JSON.stringify(html)).toEqual(shape(full.childNodes, full));
  });
};

describe('plain inline markup', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    'just text',
    'a <b>bold</b> and <i>slanted <u>both</u></i> word',
    '<a href="https://example.com/?a=1&amp;b=2" target="_blank">link</a>',
    '<mark style="color: red; background-color: transparent">x</mark><br>y',
    'one&nbsp;two &lt;three&gt; &quot;four&quot; &amp;amp; 😀',
    '',
  ])('reads %j without the full parser', (html) => {
    const full = vi.spyOn(Parser, 'getFragmentParser');

    parseFragment(html);
    parseFragment(DIV, html);

    expect(full).not.toHaveBeenCalled();
    full.mockRestore();
    expectSame(html);
  });

  it('leaves an element that is no body to the full parser', () => {
    const select = parseFragment('<select></select>').childNodes[0] as Element;

    expect(shape(parseFragment(select, '<b>x</b>').childNodes, null)).toEqual(shape(parseInFull('<b>x</b>', select).childNodes, null));
  });

  it.each([
    '<b>open',
    'closed</b>',
    '<b><i>crossed</b></i>',
    '<a href="a">one<a href="b">two</a></a>',
    '<p>block</p>',
    '<b class=x>bare value</b>',
    '<b class="x" class="y">twice</b>',
    '<b hidden>no value</b>',
    '<B>upper</B>',
    '<b  id="x">two spaces</b>',
    '<b title="a>b">sign in value</b>',
    '&copy; &ampx &#38; &',
    'line\r\nbreak',
    'nul\0char',
    '<br></br>',
    '<b/>x',
    '</>',
    '<',
    '<b',
    '<b id="x"title="y">z</b>',
    '<b ="x">z</b>',
    '<b a"="x">z</b>',
  ])('leaves %j to the full parser', (html) => {
    expect(readPlainInline(html)).toBeNull();
    expectSame(html);
  });

  it('builds what the full parser builds, whatever the pieces', () => {
    const seed = { value: 7 };
    const pick = <T>(from: readonly T[]): T => {
      seed.value = (seed.value * 16807) % 2147483647;

      return from[seed.value % from.length];
    };
    const names = ['b', 'i', 'u', 's', 'em', 'strong', 'code', 'mark', 'span', 'a', 'sub', 'sup', 'small', 'del', 'ins', 'strike', 'kbd', 'font'];
    const attributes = ['', '', ' href="x"', ' style="color:red"', ' data-x="1" id="y"', ' title="a&amp;b"', ' title="&quot;&nbsp;"', ' title="é\n\t"', ' id="1" id="2"', ' x', ' title="&copy"'];
    const texts = ['word', ' ', '\n', '\t \f', '&amp;', '&nbsp;', '&lt;b&gt;', '&', '&ampere', '😀', '\ud800', '\udc00', 'é', '\ufeff', '\u0001', '\u00a0', '>', '"', '<br>', '<br/>', '<', 'x=y'];
    const inline = (depth: number): string => Array.from({ length: 1 + pick([0, 1, 2]) }, () => {
      const name = pick(names);

      return depth === 0 || pick([true, false]) ? pick(texts) : `<${name}${pick(attributes)}>${inline(depth - 1)}</${pick([name, name, name, name, name, name, name, pick(names)])}>`;
    }).join('');
    const samples = Array.from({ length: 4000 }, () => inline(pick([0, 1, 3, 6])));

    samples.forEach(expectSame);
    expect(samples.filter((html) => readPlainInline(html) !== null).length).toBeGreaterThan(800);
  });
});
