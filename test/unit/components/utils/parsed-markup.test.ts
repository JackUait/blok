import { describe, expect, it } from 'vitest';

import { parseUntrustedHtml } from '../../../../src/components/utils/inert-html';
import { ParsedMarkup } from '../../../../src/components/utils/parsed-markup';
import { hostileHtml, inlineHtml } from '../../helpers/hostile-html';

const settled = (html: string, change: (root: HTMLElement) => void = () => undefined): ParsedMarkup => {
  const markup = new ParsedMarkup(html);

  change(markup.root);
  markup.settle();

  return markup;
};

describe('ParsedMarkup', () => {
  it('keeps the tree of a text of ordinary marks', () => {
    const html = 'a <strong>b</strong> <a href="https://example.com/?a=1&amp;b=2">c<br></a><mark style="color: red;">d</mark>';
    const markup = settled(html);

    expect(markup.isParsed).toBe(true);
    expect(markup.text).toBe(html);
  });

  it('gives the text back as written while nothing changed it', () => {
    const markup = new ParsedMarkup('1 < 2 <b>x');

    expect(markup.root.querySelector('b')).not.toBeNull();
    expect(markup.text).toBe('1 < 2 <b>x');
  });

  it.each([
    ['a link in a link', (root: HTMLElement) => {
      root.append(parseUntrustedHtml('<a href="https://example.com/"><b></b></a>'));
      root.querySelector('div')?.replaceWith(...root.querySelectorAll('a'));
      root.querySelector('b')?.append(document.createElement('a'));
    }],
    ['a paragraph', (root: HTMLElement) => root.append(document.createElement('p'))],
    ['a tag with raw text', (root: HTMLElement) => root.append(document.createElement('style'))],
    ['SVG', (root: HTMLElement) => root.append(document.createElementNS('http://www.w3.org/2000/svg', 'a'))],
    ['a comment', (root: HTMLElement) => root.append(document.createComment('x'))],
    ['a carriage return', (root: HTMLElement) => root.append('a\rb')],
    ['a carriage return in an attribute', (root: HTMLElement) => root.querySelector('i')?.setAttribute('title', 'a\rb')],
    ['a line break with content', (root: HTMLElement) => {
      const line = document.createElement('br');

      line.append('x');
      root.append(line);
    }],
    ['a style a script wrote', (root: HTMLElement) => root.querySelector('i')?.setAttribute('style', 'color: red;')],
  ])('drops the tree when it holds %s', (_name, change) => {
    const markup = settled('<i>x</i>', change);

    expect(markup.isParsed).toBe(false);
    expect(markup.root.isEqualNode(parseUntrustedHtml(markup.text))).toBe(true);
  });

  it('drops the tree of an element parsed with `is`, which is written out with it even once removed', () => {
    const markup = settled('<b is="x">y</b>', (root) => root.querySelector('b')?.removeAttribute('is'));

    expect(markup.isParsed).toBe(false);
  });

  it('a kept tree is always the one its text parses to', () => {
    const texts = [...hostileHtml(4000, 7), ...inlineHtml(4000, 7)];
    const kept = texts.map((html) => settled(html)).filter((markup) => markup.isParsed);

    expect(kept.length).toBeGreaterThan(500);
    expect(kept.filter((markup) => !markup.root.isEqualNode(parseUntrustedHtml(markup.text))).map(({ text }) => text)).toEqual([]);
  });
});
