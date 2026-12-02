// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { sanitizeHtmlFragment } from '../../../src/view/sanitize';
import { PLAINTEXT } from '../../../src/shared/sanitize-rules';
import { INLINE_TEXT_SANITIZE } from '../../../src/components/shared/inline-content-sanitize';
import type { SanitizerRule } from '../../../types';
import type { TagConfig } from '../../../types/configs/sanitizer-config';

describe('view sanitizeHtmlFragment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('DOM-free guarantee', () => {
    it('runs without document or window (node environment)', () => {
      expect(typeof document).toBe('undefined');
      expect(typeof window).toBe('undefined');

      const result = sanitizeHtmlFragment('<p onclick="x()">hello <b>bold</b></p>', {
        p: true,
        b: {},
      });

      expect(result).toBe('<p>hello <b>bold</b></p>');
    });
  });

  describe('attribute escaping', () => {
    // WHATWG "escaping a string", attribute mode: & NBSP < > and ".
    it('writes < and > in a kept attribute as &lt; and &gt;', () => {
      const result = sanitizeHtmlFragment('<a title="1 < 2 > 0" onclick="x()">t</a>', { a: { title: true } });

      expect(result).toBe('<a title="1 &lt; 2 &gt; 0">t</a>');
    });
  });

  describe('tag names that match Object.prototype keys', () => {
    it('unwraps <constructor> and drops its event handlers', () => {
      const result = sanitizeHtmlFragment('<constructor onclick="alert(1)">hi</constructor>', { b: {} });

      expect(result).toBe('hi');
    });

    it('drops on* attributes even when a rule lists them or keeps every attribute', () => {
      expect(sanitizeHtmlFragment('<b onclick="x()" class="c">b</b>', { b: { onclick: true, class: true } })).toBe('<b class="c">b</b>');
      expect(sanitizeHtmlFragment('<b onclick="x()" class="c">b</b>', { b: () => true })).toBe('<b class="c">b</b>');
    });

    it('drops a script URL from URL attributes other than href/src', () => {
      expect(sanitizeHtmlFragment('<table background="javascript:alert(1)" title="t"></table>', { table: () => true }))
        .toBe('<table title="t"></table>');
    });

    it('drops attributes named like Object.prototype keys', () => {
      const result = sanitizeHtmlFragment('<b constructor="1" __proto__="2" tostring="3">b</b>', { b: {} });

      expect(result).toBe('<b>b</b>');
    });
  });

  describe('allowlist enforcement per rule shape', () => {
    it('keeps tags allowed with an empty attr-map and strips their attributes', () => {
      const result = sanitizeHtmlFragment('<b class="x" onclick="y()">text</b>', { b: {} });

      expect(result).toBe('<b>text</b>');
    });

    it('`true` rule keeps only safe attributes (class/id/title/role/dir/lang + data-*/aria-*)', () => {
      const input = '<p class="c" id="i" title="t" role="note" dir="ltr" lang="en" data-x="1" aria-label="l" onclick="y()" style="color:red" href="#">x</p>';
      const result = sanitizeHtmlFragment(input, { p: true });

      expect(result).toBe('<p class="c" id="i" title="t" role="note" dir="ltr" lang="en" data-x="1" aria-label="l">x</p>');
    });

    it('attr-map keeps only listed attributes', () => {
      const result = sanitizeHtmlFragment('<a href="https://x.y" target="_blank" onclick="z()">l</a>', {
        a: { href: true, target: true },
      });

      expect(result).toBe('<a href="https://x.y" target="_blank">l</a>');
    });

    it('attr-map string value keeps the attribute only when it matches (janitor semantics, no forcing)', () => {
      const kept = sanitizeHtmlFragment('<a href="https://x.y" rel="nofollow">l</a>', {
        a: { href: true, rel: 'nofollow' },
      });
      const dropped = sanitizeHtmlFragment('<a href="https://x.y" rel="noopener">l</a>', {
        a: { href: true, rel: 'nofollow' },
      });
      const absentStaysAbsent = sanitizeHtmlFragment('<a href="https://x.y">l</a>', {
        a: { href: true, rel: 'nofollow' },
      });

      expect(kept).toBe('<a href="https://x.y" rel="nofollow">l</a>');
      expect(dropped).toBe('<a href="https://x.y">l</a>');
      expect(absentStaysAbsent).toBe('<a href="https://x.y">l</a>');
    });

    it('function rule string values are forced onto the element (applyAttributeOverrides semantics)', () => {
      const rule: SanitizerRule = () => ({ href: true, rel: 'nofollow' });
      const result = sanitizeHtmlFragment('<a href="https://x.y" rel="noopener">l</a>', { a: rule });

      expect(result).toBe('<a href="https://x.y" rel="nofollow">l</a>');

      const added = sanitizeHtmlFragment('<a href="https://x.y">l</a>', { a: rule });

      expect(added).toBe('<a href="https://x.y" rel="nofollow">l</a>');
    });

    it('function rule returning false unwraps the tag', () => {
      const rule: SanitizerRule = () => false;
      const result = sanitizeHtmlFragment('<span>inner</span>', { span: rule });

      expect(result).toBe('inner');
    });

    it('function rule returning true keeps all attributes except event handlers', () => {
      const rule: SanitizerRule = () => true;
      const result = sanitizeHtmlFragment('<span foo="1" onclick="x()">inner</span>', { span: rule });

      expect(result).toBe('<span foo="1">inner</span>');
    });

    it('function rule returning null keeps the tag without attributes (wrapFunctionRule semantics)', () => {
      const rule = (() => null) as unknown as SanitizerRule;
      const result = sanitizeHtmlFragment('<span foo="1">inner</span>', { span: rule });

      expect(result).toBe('<span>inner</span>');
    });

    it('function rule receives an element facade with tagName/getAttribute/hasAttribute/attributes', () => {
      const seen: Record<string, unknown> = {};
      const rule: SanitizerRule = (el: Element): TagConfig => {
        seen.tagName = el.tagName;
        seen.href = el.getAttribute('href');
        seen.hasTarget = el.hasAttribute('target');
        seen.attributeNames = Array.from(el.attributes).map((attr) => attr.name);

        return { href: true };
      };

      sanitizeHtmlFragment('<a href="/x" target="_blank">l</a>', { a: rule });

      expect(seen.tagName).toBe('A');
      expect(seen.href).toBe('/x');
      expect(seen.hasTarget).toBe(true);
      expect(seen.attributeNames).toEqual(['href', 'target']);
    });
  });

  describe('unwrap semantics (html-janitor parity)', () => {
    it('unwraps non-allowlisted tags keeping their children', () => {
      const result = sanitizeHtmlFragment('<div><b>keep</b> tail</div>', { b: {} });

      expect(result).toBe('<b>keep</b> tail');
    });

    it('unwraps deeply, re-evaluating hoisted children against the config', () => {
      const result = sanitizeHtmlFragment('<div><section><i>x</i></section></div>', { i: {} });

      expect(result).toBe('<i>x</i>');
    });

    it('strips all tags with an empty config, keeping text', () => {
      const result = sanitizeHtmlFragment('<p>a<b>b</b></p>', {});

      expect(result).toBe('ab');
    });

    it('unwraps nested block elements even when allowed (janitor keepNestedBlockElements=false)', () => {
      const result = sanitizeHtmlFragment('<li><p>x</p></li>', { li: {}, p: {} });

      expect(result).toBe('<li>x</li>');
    });

    it('unwraps inline elements containing block elements (invalid markup)', () => {
      const result = sanitizeHtmlFragment('<b><p>x</p></b>', { b: {}, p: {} });

      expect(result).toBe('<p>x</p>');
    });

    it('removes whitespace-only text nodes adjacent to block elements', () => {
      const result = sanitizeHtmlFragment('<p>a</p>\n  <p>b</p>', { p: {} });

      expect(result).toBe('<p>a</p><p>b</p>');
    });
  });

  describe('script/style/comment removal', () => {
    it('drops script elements entirely, including contents', () => {
      const result = sanitizeHtmlFragment('a<script>alert(1)</script>b', { p: {} });

      expect(result).toBe('ab');
    });

    it('drops style elements entirely, including contents', () => {
      const result = sanitizeHtmlFragment('a<style>.x{color:red}</style>b', { p: {} });

      expect(result).toBe('ab');
    });

    it('drops comment nodes', () => {
      const result = sanitizeHtmlFragment('a<!-- comment -->b', {});

      expect(result).toBe('ab');
    });
  });

  describe('URL scheme policy on href/src', () => {
    it('strips javascript: href but keeps the element', () => {
      const result = sanitizeHtmlFragment('<a href="javascript:alert(1)">l</a>', { a: { href: true } });

      expect(result).toBe('<a>l</a>');
    });

    it('strips smuggled schemes ("java\\nscript:")', () => {
      const result = sanitizeHtmlFragment('<a href="java\nscript:alert(1)">l</a>', { a: { href: true } });

      expect(result).toBe('<a>l</a>');
    });

    it('strips vbscript: src', () => {
      const result = sanitizeHtmlFragment('<img src="vbscript:x">', { img: { src: true } });

      expect(result).toBe('<img>');
    });

    it('keeps safe raster data:image src', () => {
      const result = sanitizeHtmlFragment('<img src="data:image/png;base64,AAAA">', { img: { src: true } });

      expect(result).toBe('<img src="data:image/png;base64,AAAA">');
    });

    it('strips non-image data: src (svg+xml, text/html)', () => {
      const svg = sanitizeHtmlFragment('<img src="data:image/svg+xml,<svg/>">', { img: { src: true } });
      const html = sanitizeHtmlFragment('<img src="data:text/html,x">', { img: { src: true } });

      expect(svg).toBe('<img>');
      expect(html).toBe('<img>');
    });

    it('strips data: and blob: href, keeps blob: src', () => {
      const dataHref = sanitizeHtmlFragment('<a href="data:image/png;base64,AAAA">l</a>', { a: { href: true } });
      const blobHref = sanitizeHtmlFragment('<a href="blob:https://x/uuid">l</a>', { a: { href: true } });
      const blobSrc = sanitizeHtmlFragment('<img src="blob:https://x/uuid">', { img: { src: true } });

      expect(dataHref).toBe('<a>l</a>');
      expect(blobHref).toBe('<a>l</a>');
      expect(blobSrc).toBe('<img src="blob:https://x/uuid">');
    });

    it('keeps http(s), relative and unknown-custom scheme URLs', () => {
      const result = sanitizeHtmlFragment('<a href="slack://open">l</a><a href="/rel">m</a>', { a: { href: true } });

      expect(result).toBe('<a href="slack://open">l</a><a href="/rel">m</a>');
    });
  });

  describe('markup-free fields skip the parser', () => {
    const nbsp = String.fromCharCode(160);

    it.each([
      ['ascii prose', 'ordinary article text'],
      ['cyrillic prose', 'обычный текст статьи'],
      ['a tab', `tab${String.fromCharCode(9)}here`],
      ['a form feed', `a${String.fromCharCode(12)}b`],
      ['an astral emoji', 'emoji \u{1F389}'],
      ['a lone surrogate', `x${String.fromCharCode(0xd800)}y`],
      ['quotes and apostrophes', `she said "hi" and it's fine`],
    ])('returns %s unchanged', (_label, input) => {
      expect(sanitizeHtmlFragment(input, { b: {} })).toBe(input);
    });

    /**
     * The six characters the fast path must never claim. Each one changes under
     * a parse-and-serialize round trip, so skipping the parser for a field
     * holding one would silently emit different markup than the sanitizer.
     */
    it.each([
      ['<', 'a < b', 'a &lt; b'],
      ['>', 'a > b', 'a &gt; b'],
      ['&', 'a & b', 'a &amp; b'],
      ['a no-break space', `a${nbsp}b`, 'a&nbsp;b'],
      ['a carriage return', `cr${String.fromCharCode(13)}here`, 'cr\nhere'],
      ['a NUL', `nul${String.fromCharCode(0)}here`, 'nulhere'],
    ])('still normalizes %s', (_label, input, expected) => {
      expect(sanitizeHtmlFragment(input, { b: {} })).toBe(expected);
    });
  });

  describe('PLAINTEXT sentinel', () => {
    it('returns entity-escaped text when the whole config is PLAINTEXT', () => {
      const result = sanitizeHtmlFragment('<b>a & b</b> "q" \'s\'', PLAINTEXT);

      expect(result).toBe('&lt;b&gt;a &amp; b&lt;/b&gt; &quot;q&quot; &#39;s&#39;');
    });

    it('treats a PLAINTEXT tag-level rule as not allowlisted (clean() drops such entries)', () => {
      const result = sanitizeHtmlFragment('<code>x</code>', { code: PLAINTEXT });

      expect(result).toBe('x');
    });
  });

  describe('real function rules from inline-content-sanitize', () => {
    const config = INLINE_TEXT_SANITIZE;

    it('preserveColorStyles keeps only color/background-color styles on mark', () => {
      const result = sanitizeHtmlFragment(
        '<mark style="color: red; font-size: 2em; background-color: blue">x</mark>',
        config
      );

      expect(result).toBe('<mark style="color: red; background-color: blue;">x</mark>');
    });

    it('preserveColorStyles strips the style attribute when no color props remain', () => {
      const result = sanitizeHtmlFragment('<mark style="font-size: 2em">x</mark>', config);

      expect(result).toBe('<mark>x</mark>');
    });

    it('preserveEquationSpan keeps spans with data-latex and only that attribute', () => {
      const result = sanitizeHtmlFragment(
        '<span data-latex="a^2" class="katex" contenteditable="false">a²</span>',
        config
      );

      // The span's content is DERIVED from the source, so it is normalized back
      // to the source rather than carried through (see the DOM-side rule).
      expect(result).toBe('<span data-latex="a^2">a^2</span>');
    });

    /**
     * Documents saved before the write-side fix carry the concatenated text of
     * KaTeX's MathML + HTML layers inside the span. The view renderer is a READ
     * path over that existing data, so it heals it the same way instead of
     * displaying the concatenation.
     */
    it('heals legacy KaTeX residue persisted inside an equation span', () => {
      const result = sanitizeHtmlFragment(
        '<span data-latex="E=mc^2">E=mc2E=mc^2E=mc2</span>',
        config
      );

      expect(result).toBe('<span data-latex="E=mc^2">E=mc^2</span>');
    });

    it('preserveEquationSpan unwraps spans without data-latex', () => {
      const result = sanitizeHtmlFragment('<span class="decor">plain</span>', config);

      expect(result).toBe('plain');
    });

    it('round-trips the full inline mark set', () => {
      const input = '<strong>b</strong> <em>i</em> <u>u</u> <s>s</s> <a href="https://x.y" target="_blank" rel="noopener">l</a> <code>c</code><br>';
      const result = sanitizeHtmlFragment(input, config);

      expect(result).toBe(input);
    });
  });
});
