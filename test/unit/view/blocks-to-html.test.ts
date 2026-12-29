// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { blocksToHtml, blocksToViewNodes, defineBlokSchema, htmlToBlocks } from '../../../src/view';
import { TableModel } from '../../../src/tools/table/table-model';
import { CODE_CARD_CLASSES, CODE_FILENAME_CLASSES, CODE_HEADER_CLASSES, CODE_WRAPPER_CLASSES } from '../../../src/shared/tool-classes/code';
import {
  PAGE_ICON_CLASSES,
  PAGE_LOCK_ICON,
  PAGE_LINK_CLASSES,
  PAGE_LINK_INK_CLASSES,
  PAGE_TITLE_CLASSES,
  PAGE_TITLE_MUTED_CLASSES,
  PAGE_WRAPPER_CLASSES,
} from '../../../src/shared/tool-classes/page';
import { IconPage20 } from '../../../src/components/icons';

import type { LooseOutputData, OutputBlockData, OutputData } from '../../../types';
import type { LegacyCellContent } from '../../../src/tools/table/types';
import type { PageInfo } from '../../../types/tools/page';

/**
 * Convenience: wrap blocks into an OutputData envelope.
 * @param blocks - blocks for the document
 */
const doc = (blocks: OutputBlockData[]): OutputData => ({ blocks });

describe('blocksToHtml', () => {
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

      const html = blocksToHtml(doc([{ type: 'paragraph', data: { text: 'Hi' } }]));

      expect(html).toBe('<p>Hi</p>');
    });
  });

  describe('paragraph', () => {
    it('renders a <p> with sanitized inline marks', () => {
      const html = blocksToHtml(doc([
        { type: 'paragraph', data: { text: 'Hello <b>world</b> and <a href="https://x.y" target="_blank">link</a>' } },
      ]));

      expect(html).toBe('<p>Hello <b>world</b> and <a href="https://x.y" target="_blank">link</a></p>');
    });

    // WHATWG "escaping a string": < and > in an attribute value come out as &lt; and &gt;.
    it('escapes < and > inside attribute values', () => {
      const html = blocksToHtml(doc([
        { type: 'paragraph', data: { text: '<a href="https://x.test/?q=a>b">link</a>' } },
      ]));

      expect(html).toBe('<p><a href="https://x.test/?q=a&gt;b">link</a></p>');
    });

    it('renders an empty <p> for empty text', () => {
      expect(blocksToHtml(doc([{ type: 'paragraph', data: {} }]))).toBe('<p></p>');
    });
  });

  /**
   * ROOT CAUSE these cover: an equation span's content is DERIVED from its
   * `data-latex` source. Documents in the wild carry the text KaTeX's MathML and
   * HTML layers left behind when the sanitizer unwrapped their tags, so a
   * DOM-free renderer — which cannot re-run KaTeX — printed
   * `E=mc2E=mc^2E=mc2`. The view heals the residue back to the source.
   */
  describe('inline equations', () => {
    const withEquation = (text: string): OutputData => doc([{ type: 'paragraph', data: { text } }]);

    it('renders the LaTeX source instead of persisted KaTeX residue', () => {
      const html = blocksToHtml(withEquation('a <span data-latex="E=mc^2">E=mc2E=mc^2E=mc2</span> b'));

      expect(html).toBe('<p>a <span data-latex="E=mc^2">E=mc^2</span> b</p>');
    });

    it('keeps the source addressable for client-side hydration', () => {
      const nodes = blocksToViewNodes(withEquation('<span data-latex="x^2">x2</span>'));

      expect(JSON.stringify(nodes)).toContain('"data-latex":"x^2"');
    });
  });

  /**
   * ROOT CAUSE these cover: `renderers` is keyed by BLOCK tool, so a consumer
   * had no way to render an inline mark — an equation, a mention — in a
   * DOM-free pass. The only remaining option was to re-implement the whole
   * renderer, or to give up on server rendering and hydrate in the browser.
   */
  describe('inlineRenderers', () => {
    const equationText = 'E is <span data-latex="E=mc^2">E=mc^2</span>.';
    const withText = (text: string): OutputData => doc([{ type: 'paragraph', data: { text } }]);

    /** Stand-in for `katex.renderToString` — markup the inline allowlist would strip. */
    const renderEquation = (element: { attrs: Record<string, string> }): string | undefined =>
      element.attrs['data-latex'] === undefined
        ? undefined
        : `<span class="katex" data-latex="${element.attrs['data-latex']}">math</span>`;

    it('replaces a matching inline element with the renderer output, verbatim', () => {
      const html = blocksToHtml(withText(equationText), { inlineRenderers: { span: renderEquation } });

      expect(html).toBe('<p>E is <span class="katex" data-latex="E=mc^2">math</span>.</p>');
    });

    it('hands the renderer the element tag, sanitized attributes and text', () => {
      const seen: Array<Record<string, unknown>> = [];

      blocksToHtml(withText('<a href="https://x.y" target="_blank">go</a>'), {
        inlineRenderers: {
          a: (element) => {
            seen.push({ ...element });

            return undefined;
          },
        },
      });

      expect(seen).toEqual([
        {
          tag: 'a',
          attrs: { href: 'https://x.y', target: '_blank' },
          html: 'go',
          text: 'go',
        },
      ]);
    });

    it('leaves the element as sanitized when the renderer returns undefined', () => {
      const html = blocksToHtml(withText(equationText), { inlineRenderers: { span: () => undefined } });

      expect(html).toBe('<p>E is <span data-latex="E=mc^2">E=mc^2</span>.</p>');
    });

    it('drops the element when the renderer returns an empty string', () => {
      const html = blocksToHtml(withText(equationText), { inlineRenderers: { span: () => '' } });

      expect(html).toBe('<p>E is .</p>');
    });

    it('never sees an element the sanitizer removed', () => {
      const renderer = vi.fn(() => '<b>replaced</b>');

      // A span without data-latex is unwrapped by the inline allowlist.
      const html = blocksToHtml(withText('<span class="decor">plain</span>'), {
        inlineRenderers: { span: renderer },
      });

      expect(renderer).not.toHaveBeenCalled();
      expect(html).toBe('<p>plain</p>');
    });

    it('flows through the view-node tree as real nodes', () => {
      const nodes = blocksToViewNodes(withText(equationText), { inlineRenderers: { span: renderEquation } });

      expect(JSON.stringify(nodes)).toContain('"class":"katex"');
    });
  });

  describe('inline page references', () => {
    const withReference = doc([{
      type: 'paragraph',
      data: { text: 'See <a data-blok-page-id="p1" href="/old-title" title="Old title">Old title</a>' },
    }]);

    it('shows only authorized host titles and keeps denied or missing pages neutral and unlinked', () => {
      const allowed = blocksToHtml(withReference, {
        pageInfo: () => ({ title: 'Roadmap & plans' }),
        pageHref: () => '/pages/p1',
      });
      const allowedWithoutHref = blocksToHtml(withReference, {
        pageInfo: () => ({ title: 'Roadmap & plans' }),
      });
      const denied = blocksToHtml(withReference, {
        pageInfo: () => ({ access: 'none', title: 'Private roadmap' }),
        pageHref: () => '/pages/p1',
      });
      const missing = blocksToHtml(withReference, {
        pageInfo: () => null,
        pageHref: () => '/pages/p1',
      });

      expect(allowed).toBe('<p>See <a data-blok-page-id="p1" href="/pages/p1">Roadmap &amp; plans</a></p>');
      expect(allowedWithoutHref).toBe('<p>See <a data-blok-page-id="p1">Roadmap &amp; plans</a></p>');
      expect(denied).toBe('<p>See <a data-blok-page-id="p1">Page</a></p>');
      expect(missing).toBe('<p>See <a data-blok-page-id="p1">Page</a></p>');
    });
  });

  describe('header', () => {
    it('respects the stored level', () => {
      expect(blocksToHtml(doc([{ type: 'header', data: { text: 'Title', level: 3 } }]))).toBe('<h3>Title</h3>');
    });

    it('clamps invalid levels into 1..6', () => {
      expect(blocksToHtml(doc([{ type: 'header', data: { text: 'T', level: 9 } }]))).toBe('<h6>T</h6>');
      expect(blocksToHtml(doc([{ type: 'header', data: { text: 'T' } }]))).toBe('<h1>T</h1>');
    });

    it('renders the stored anchor as the heading id', () => {
      expect(blocksToHtml(doc([{ type: 'header', data: { text: 'Title', level: 2, anchor: 'h.2y1ok8y7pef0' } }])))
        .toBe('<h2 id="h.2y1ok8y7pef0">Title</h2>');
    });

    it('escapes an anchor so it cannot break out of the id attribute', () => {
      // The anchor arrives from block data, i.e. from a clipboard — a raw quote
      // here would close the attribute and open a new one.
      const html = blocksToHtml(doc([{ type: 'header', data: { text: 'Title', level: 2, anchor: 'a"onload="x' } }]));

      expect(html).toBe('<h2 id="a&quot;onload=&quot;x">Title</h2>');
    });

    it('omits the id when the anchor is missing or unusable', () => {
      expect(blocksToHtml(doc([{ type: 'header', data: { text: 'T', level: 2 } }]))).toBe('<h2>T</h2>');
      expect(blocksToHtml(doc([{ type: 'header', data: { text: 'T', level: 2, anchor: '  ' } }]))).toBe('<h2>T</h2>');
      expect(blocksToHtml(doc([{ type: 'header', data: { text: 'T', level: 2, anchor: 'two words' } }]))).toBe('<h2>T</h2>');
    });

    it('renders a toggleable header as collapsed details/summary with children inside, whatever isOpen says', () => {
      const html = blocksToHtml(doc([
        { id: 'h1', type: 'header', data: { text: 'Sec', level: 2, isToggleable: true, isOpen: true } },
        { id: 'c1', type: 'paragraph', parent: 'h1', data: { text: 'Body' } },
      ]));

      expect(html).toBe('<details><summary><h2>Sec</h2></summary><p>Body</p></details>');
    });
  });

  describe('quote', () => {
    it('renders a blockquote with inline content', () => {
      expect(blocksToHtml(doc([{ type: 'quote', data: { text: 'Wise <i>words</i>', size: 'default' } }])))
        .toBe('<blockquote>Wise <i>words</i></blockquote>');
    });

    it('includes a cite when a caption is present (defensive legacy shape)', () => {
      expect(blocksToHtml(doc([{ type: 'quote', data: { text: 'Wise', caption: 'Author' } }])))
        .toBe('<blockquote>Wise<cite>Author</cite></blockquote>');
    });

    it('renders its children inside the blockquote, behind the bar, as the editor does', () => {
      const html = blocksToHtml(doc([
        { id: 'q', type: 'quote', data: { text: 'Wise' } },
        { id: 'c', type: 'paragraph', parent: 'q', data: { text: 'Inside' } },
        { id: 'after', type: 'paragraph', data: { text: 'After' } },
      ]));

      expect(html).toBe('<blockquote>Wise<p>Inside</p></blockquote><p>After</p>');
    });

    it('puts its children in the slot the editor mounts them in when classes are on', () => {
      const html = blocksToHtml(doc([
        { id: 'q', type: 'quote', data: { text: 'Wise' } },
        { id: 'c', type: 'paragraph', parent: 'q', data: { text: 'Inside' } },
      ]), { classes: true });

      const quote = /<blockquote[^>]*>Wise<div class="ms-\[-2px\] pe-\[7\.6px\]" data-blok-nested-blocks>(.*)<\/div><\/blockquote>/.exec(html);

      expect(quote?.[1]).toContain('Inside');
    });
  });

  describe('code', () => {
    it('entity-escapes the code and carries a language class', () => {
      const html = blocksToHtml(doc([{ type: 'code', data: { code: 'if (a < b) { c("&"); }', language: 'js' } }]));

      expect(html).toBe('<pre><code class="language-js">if (a &lt; b) { c(&quot;&amp;&quot;); }</code></pre>');
    });

    it('omits the language class when no language is stored', () => {
      expect(blocksToHtml(doc([{ type: 'code', data: { code: 'x' } }]))).toBe('<pre><code>x</code></pre>');
    });

    it('puts the filename in a figcaption above the code when one is set', () => {
      const html = blocksToHtml(doc([{ id: 'c1', type: 'code', data: { code: 'x', language: 'ts', filename: 'block.ts' } }]), { blockIds: true });

      expect(html).toBe('<figure data-blok-id="c1"><figcaption>block.ts</figcaption><pre><code class="language-ts">x</code></pre></figure>');
    });

    it('renders an empty or blank filename exactly like no filename', () => {
      expect(blocksToHtml(doc([{ type: 'code', data: { code: 'x', filename: '' } }]))).toBe('<pre><code>x</code></pre>');
      expect(blocksToHtml(doc([{ type: 'code', data: { code: 'x', filename: '  ' } }]))).toBe('<pre><code>x</code></pre>');
    });

    it('escapes markup in the filename', () => {
      const html = blocksToHtml(doc([{ type: 'code', data: { code: 'x', filename: '<script>alert("x")</script>.ts' } }]));

      expect(html).not.toContain('<script>');
      expect(html).toContain('<figcaption>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;.ts</figcaption>');
    });

    it('under classes, puts a header row with the filename before the code area', () => {
      const header = CODE_HEADER_CLASSES.join(' ');
      const name = CODE_FILENAME_CLASSES.join(' ');
      const html = blocksToHtml(doc([{ type: 'code', data: { code: 'x', filename: '<b>a</b>.ts' } }]), { classes: true });

      expect(html).toContain(`<div class="${CODE_WRAPPER_CLASSES.join(' ')}"><div class="${CODE_CARD_CLASSES.join(' ')}"><div class="${header}"><span class="${name}">&lt;b&gt;a&lt;/b&gt;.ts</span></div><pre class="`);
      expect(html).toMatch(/<pre class="[^"]*\bborder-t border-line-code"/);
    });

    it('under classes, boxes the code in a card inside a plain block root, as the editor does', () => {
      const html = blocksToHtml(doc([{ type: 'code', data: { code: 'x' } }]), { classes: true });

      expect(html).toContain(`<div class="${CODE_WRAPPER_CLASSES.join(' ')}"><div class="${CODE_CARD_CLASSES.join(' ')}"><pre class="`);
      expect(html).toContain('</code></pre></div></div>');
    });

    it('under classes, adds no header row without a filename', () => {
      const html = blocksToHtml(doc([{ type: 'code', data: { code: 'x' } }]), { classes: true });

      expect(html).not.toContain(CODE_HEADER_CLASSES.join(' '));
      expect(html).not.toContain('border-t');
    });
  });

  describe('divider', () => {
    it('renders an <hr>', () => {
      expect(blocksToHtml(doc([{ type: 'divider', data: {} }]))).toBe('<hr>');
    });
  });

  describe('list', () => {
    it('groups consecutive unordered items into one <ul>', () => {
      const html = blocksToHtml(doc([
        { type: 'list', data: { text: 'One', style: 'unordered' } },
        { type: 'list', data: { text: 'Two', style: 'unordered' } },
      ]));

      expect(html).toBe('<ul><li>One</li><li>Two</li></ul>');
    });

    it('renders ordered lists with a start attribute when start > 1', () => {
      const html = blocksToHtml(doc([
        { type: 'list', data: { text: 'Three', style: 'ordered', start: 3 } },
        { type: 'list', data: { text: 'Four', style: 'ordered' } },
      ]));

      expect(html).toBe('<ol start="3"><li>Three</li><li>Four</li></ol>');
    });

    it('nests deeper flat-depth items inside the previous item', () => {
      const html = blocksToHtml(doc([
        { type: 'list', data: { text: 'One', style: 'unordered' } },
        { type: 'list', data: { text: 'Sub', style: 'unordered', depth: 1 } },
        { type: 'list', data: { text: 'Two', style: 'unordered' } },
      ]));

      expect(html).toBe('<ul><li>One<ul><li>Sub</li></ul></li><li>Two</li></ul>');
    });

    it('nests structurally-parented list items inside the parent item', () => {
      const html = blocksToHtml(doc([
        { id: 'a', type: 'list', data: { text: 'One', style: 'unordered' } },
        { id: 'b', type: 'list', parent: 'a', data: { text: 'Sub', style: 'unordered', depth: 1 } },
        { id: 'c', type: 'list', data: { text: 'Two', style: 'unordered' } },
      ]));

      expect(html).toBe('<ul><li>One<ul><li>Sub</li></ul></li><li>Two</li></ul>');
    });

    it('renders checklists with disabled checkbox state', () => {
      const html = blocksToHtml(doc([
        { type: 'list', data: { text: 'Done', style: 'checklist', checked: true } },
        { type: 'list', data: { text: 'Todo', style: 'checklist', checked: false } },
      ]));

      expect(html).toBe('<ul><li><input type="checkbox" checked disabled>Done</li><li><input type="checkbox" disabled>Todo</li></ul>');
    });

    it('splits adjacent runs when the style changes at the same depth', () => {
      const html = blocksToHtml(doc([
        { type: 'list', data: { text: 'A', style: 'unordered' } },
        { type: 'list', data: { text: 'B', style: 'ordered' } },
      ]));

      expect(html).toBe('<ul><li>A</li></ul><ol><li>B</li></ol>');
    });
  });

  describe('callout', () => {
    it('renders an aside with the emoji and the child blocks', () => {
      const html = blocksToHtml(doc([
        { id: 'co', type: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null } },
        { id: 'c1', type: 'paragraph', parent: 'co', data: { text: 'Note' } },
      ]));

      expect(html).toBe('<aside><span>💡</span><p>Note</p></aside>');
    });
  });

  describe('toggle', () => {
    it('renders every toggle collapsed, whatever the input says', () => {
      const html = blocksToHtml(doc([
        { id: 'tg', type: 'toggle', data: { text: 'More', isOpen: true } },
        { id: 'c1', type: 'paragraph', parent: 'tg', data: { text: 'Hidden' } },
      ]));

      expect(html).toBe('<details><summary>More</summary><p>Hidden</p></details>');
      expect(html).not.toMatch(/<details[^>]* open/);
    });

    it('renders closed when isOpen is absent', () => {
      const html = blocksToHtml(doc([
        { id: 'tg', type: 'toggle', data: { text: 'More' } },
      ]));

      expect(html).toBe('<details><summary>More</summary></details>');
    });
  });

  describe('image', () => {
    it('renders figure/img with alt and an entity-escaped figcaption (captions are plain text in the live editor)', () => {
      const html = blocksToHtml(doc([
        { type: 'image', data: { url: 'https://x.y/a.png', alt: 'Alt text', caption: 'Cap <b>bold</b>' } },
      ]));

      expect(html).toBe('<figure><img src="https://x.y/a.png" alt="Alt text"><figcaption>Cap &lt;b&gt;bold&lt;/b&gt;</figcaption></figure>');
    });

    it('omits the figcaption when captionVisible is false', () => {
      const html = blocksToHtml(doc([
        { type: 'image', data: { url: 'https://x.y/a.png', caption: 'Cap', captionVisible: false } },
      ]));

      expect(html).toBe('<figure><img src="https://x.y/a.png" alt=""></figure>');
    });

    it('drops script-capable src schemes', () => {
      const html = blocksToHtml(doc([
        { type: 'image', data: { url: 'javascript:alert(1)' } },
      ]));

      expect(html).not.toContain('javascript:');
      expect(html).toBe('<figure><img alt=""></figure>');
    });
  });

  describe('video', () => {
    it('renders a controls-enabled video with caption', () => {
      const html = blocksToHtml(doc([
        { type: 'video', data: { url: 'https://x.y/v.mp4', caption: 'Clip' } },
      ]));

      expect(html).toBe('<figure><video src="https://x.y/v.mp4" controls></video><figcaption>Clip</figcaption></figure>');
    });

    it('honors autoplay/loop/hideControls flags', () => {
      const html = blocksToHtml(doc([
        { type: 'video', data: { url: 'https://x.y/v.mp4', autoplay: true, loop: true, hideControls: true } },
      ]));

      expect(html).toBe('<figure><video src="https://x.y/v.mp4" autoplay loop></video></figure>');
    });
  });

  describe('audio', () => {
    it('renders audio with caption falling back to title', () => {
      const html = blocksToHtml(doc([
        { type: 'audio', data: { url: 'https://x.y/a.mp3', title: 'Song' } },
      ]));

      expect(html).toBe('<figure><audio src="https://x.y/a.mp3" controls></audio><figcaption>Song</figcaption></figure>');
    });
  });

  describe('file', () => {
    it('renders a download anchor labeled with the file name', () => {
      const html = blocksToHtml(doc([
        { type: 'file', data: { url: 'https://x.y/report.pdf', fileName: 'report.pdf' } },
      ]));

      expect(html).toBe('<a href="https://x.y/report.pdf" download>report.pdf</a>');
    });
  });

  describe('bookmark', () => {
    it('renders an anchor labeled with the title', () => {
      const html = blocksToHtml(doc([
        { type: 'bookmark', data: { url: 'https://x.y', title: 'Example' } },
      ]));

      expect(html).toBe('<a href="https://x.y">Example</a>');
    });

    it('drops unsafe hrefs but keeps the label', () => {
      const html = blocksToHtml(doc([
        { type: 'bookmark', data: { url: 'javascript:alert(1)', title: 'Bad' } },
      ]));

      expect(html).toBe('<a>Bad</a>');
      expect(html).not.toContain('javascript:');
    });
  });

  describe('embed', () => {
    const SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation';
    const FRAME = `sandbox="${SANDBOX}" referrerpolicy="strict-origin-when-cross-origin"`;

    it('derives a registry iframe src from the source and sandboxes it, with caption', () => {
      const html = blocksToHtml(doc([
        { type: 'embed', data: { service: 'youtube', source: 'https://youtu.be/x', embed: 'https://www.youtube.com/embed/x', caption: 'Vid' } },
      ]));

      expect(html).toBe(`<figure><iframe src="https://www.youtube.com/embed/x" ${FRAME}></iframe><figcaption>Vid</figcaption></figure>`);
    });

    it('keeps popups of a code provider inside the sandbox', () => {
      const html = blocksToHtml(doc([
        { type: 'embed', data: { service: 'codepen', source: 'https://codepen.io/team/pen/AbCdEf', embed: '' } },
      ]));

      expect(html).toContain('sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"');
    });

    it('never frames a stored embed URL that differs from the one the source derives', () => {
      const html = blocksToHtml(doc([
        {
          type: 'embed',
          data: { service: 'youtube', source: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', embed: 'https://attacker.example/phish.html' },
        },
      ]));

      expect(html).not.toContain('attacker.example');
      expect(html).toBe(`<figure><iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" ${FRAME}></iframe></figure>`);
    });

    it('renders a non-registry https embed as a link to its source, never an iframe', () => {
      const html = blocksToHtml(doc([
        { type: 'embed', data: { service: 'phish', source: 'https://attacker.example/page', embed: 'https://attacker.example/phish.html' } },
      ]));

      expect(html).not.toContain('<iframe');
      expect(html).toBe('<a href="https://attacker.example/page">https://attacker.example/page</a>');
    });

    it('renders nothing for a registry service whose source does not match it', () => {
      const html = blocksToHtml(doc([
        { type: 'embed', data: { service: 'youtube', source: 'https://attacker.example/x', embed: 'https://www.youtube.com/embed/x' } },
      ]));

      expect(html).toBe('');
    });

    it('renders a script-widget service as a link to its source', () => {
      const html = blocksToHtml(doc([
        { type: 'embed', data: { service: 'twitter', source: 'https://twitter.com/jack/status/20', embed: 'https://twitter.com/i/status/20' } },
      ]));

      expect(html).toBe('<a href="https://twitter.com/jack/status/20">twitter</a>');
    });

    it('passes the derived iframe src through transformUrl', () => {
      const transformUrl = vi.fn((url: string) => `https://proxy.test/?u=${encodeURIComponent(url)}`);
      const html = blocksToHtml(
        doc([{ type: 'embed', data: { service: 'youtube', source: 'https://youtu.be/x', embed: 'https://attacker.example/' } }]),
        { transformUrl }
      );

      expect(transformUrl).toHaveBeenCalledWith('https://www.youtube.com/embed/x', { attr: 'src', blockType: 'embed' });
      // The proxy is another origin, so the frame gets the generic sandbox.
      expect(html).toBe('<figure><iframe src="https://proxy.test/?u=https%3A%2F%2Fwww.youtube.com%2Fembed%2Fx" sandbox="allow-scripts allow-forms allow-popups" referrerpolicy="strict-origin-when-cross-origin"></iframe></figure>');
    });

    it.each([
      ['http', 'http://proxy.test/x'],
      ['relative', '/proxy?u=x'],
      ['protocol-relative', '//proxy.test/x'],
      ['javascript', 'javascript:alert(1)'],
      // These resolve against the page, so the frame would be same-origin with it.
      ['https: with one slash', 'https:/proxy?u=x'],
      ['https: with no slash', 'https:proxy.test/x'],
      ['https: with a backslash', 'https:\\proxy'],
      ['https:// with no host', 'https:///proxy'],
      ['https:// with an empty host', 'https://?u=x'],
    ])('falls back to the source link when transformUrl makes the iframe src %s', (_, rewritten) => {
      const html = blocksToHtml(
        doc([{ type: 'embed', data: { service: 'youtube', source: 'https://youtu.be/x', embed: 'https://www.youtube.com/embed/x' } }]),
        { transformUrl: (url, ctx) => (ctx.attr === 'src' ? rewritten : url) }
      );

      expect(html).not.toContain('<iframe');
      expect(html).toBe('<a href="https://youtu.be/x">youtube</a>');
    });

    it('falls back to the source link when transformUrl drops the iframe src', () => {
      const html = blocksToHtml(
        doc([{ type: 'embed', data: { service: 'youtube', source: 'https://youtu.be/x', embed: 'https://www.youtube.com/embed/x' } }]),
        { transformUrl: (url, ctx) => (ctx.attr === 'src' ? '' : url) }
      );

      expect(html).not.toContain('<iframe');
      expect(html).toBe('<a href="https://youtu.be/x">youtube</a>');
    });

    describe('without URL globals (the Jint server runtime has none)', () => {
      beforeEach(() => {
        vi.stubGlobal('URL', undefined);
        vi.stubGlobal('URLSearchParams', undefined);
      });

      afterEach(() => {
        vi.unstubAllGlobals();
      });

      it.each([
        ['youtube', 'https://www.youtube.com/watch?v=abc&t=30'],
        ['vkvideo', 'https://vk.com/video_ext.php?oid=-1&id=2&hash=h'],
        ['facebookpost', 'https://www.facebook.com/permalink.php?story_fbid=1&id=2'],
      ])('renders a %s embed without throwing', (service, source) => {
        expect(() => blocksToHtml(doc([{ type: 'embed', data: { service, source, embed: '' } }]))).not.toThrow();
      });
    });

    it('degrades a non-https embed to a source anchor', () => {
      const html = blocksToHtml(doc([
        { type: 'embed', data: { service: 'evil', source: 'https://ok.example', embed: 'javascript:alert(1)' } },
      ]));

      expect(html).toBe('<a href="https://ok.example">https://ok.example</a>');
      expect(html).not.toContain('javascript:');
    });
  });

  describe('table', () => {
    it('renders thead from the first row when withHeadings is set', () => {
      const html = blocksToHtml(doc([
        {
          type: 'table',
          data: {
            withHeadings: true,
            withHeadingColumn: false,
            content: [
              [{ blocks: [], text: 'A' }, { blocks: [], text: 'B' }],
              [{ blocks: [], text: '1' }, { blocks: [], text: '2' }],
            ],
          },
        },
      ]));

      expect(html).toBe('<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>');
    });

    it('supports legacy string cells', () => {
      const html = blocksToHtml(doc([
        { type: 'table', data: { withHeadings: false, content: [['x', '<b>y</b>']] } },
      ]));

      expect(html).toBe('<table><tbody><tr><td>x</td><td><b>y</b></td></tr></tbody></table>');
    });

    it('stamps valid column widths and stretched on the table element', () => {
      const html = blocksToHtml(doc([
        { type: 'table', data: { withHeadings: false, stretched: true, colWidths: [120, 360.5], content: [['x', 'y']] } },
        { type: 'table', data: { withHeadings: false, stretched: false, colWidths: [120, 'wide'], content: [['x', 'y']] } },
      ]));

      expect(html).toBe(
        '<table data-blok-col-widths="120,360.5" data-blok-stretched="true"><tbody><tr><td>x</td><td>y</td></tr></tbody></table>'
        + '<table><tbody><tr><td>x</td><td>y</td></tr></tbody></table>'
      );
    });

    it('emits colspan/rowspan from merged-cell data and skips covered cells', () => {
      const html = blocksToHtml(doc([
        {
          type: 'table',
          data: {
            withHeadings: false,
            content: [
              [{ blocks: [], text: 'A', colspan: 2 }, { blocks: [], text: '', mergedInto: [0, 0] }],
              [{ blocks: [], text: 'C' }, { blocks: [], text: 'D' }],
            ],
          },
        },
      ]));

      expect(html).toBe('<table><tbody><tr><td colspan="2">A</td></tr><tr><td>C</td><td>D</td></tr></tbody></table>');
    });

    it.each([
      ['declared cover', { blocks: ['b'], mergedInto: [0, 0] }],
      ['newly claimed cell', { blocks: ['b'] }],
    ])('keeps a text-only origin before blocks moved from a %s', (_case, covered) => {
      const html = blocksToHtml(doc([
        { id: 't', type: 'table', data: { content: [[{ blocks: [], text: 'Origin', colspan: 2 }, covered]] } },
        { id: 'b', type: 'paragraph', parent: 't', data: { text: 'Claimed' } },
      ]));

      expect(html).toBe('<table><tbody><tr><td colspan="2">Origin<p>Claimed</p></td></tr></tbody></table>');
    });

    it('keeps own block ids authoritative over stale origin text after merge repair', () => {
      const html = blocksToHtml(doc([
        { id: 't', type: 'table', data: { content: [[{ blocks: ['a'], text: 'Stale', colspan: 2 }, { blocks: ['b'] }]] } },
        { id: 'a', type: 'paragraph', parent: 't', data: { text: 'Own' } },
        { id: 'b', type: 'paragraph', parent: 't', data: { text: 'Claimed' } },
      ]));

      expect(html).toBe('<table><tbody><tr><td colspan="2"><p>Own</p><p>Claimed</p></td></tr></tbody></table>');
    });

    it('does not show stale text when a block id belongs to an earlier cell', () => {
      const html = blocksToHtml(doc([
        { id: 't', type: 'table', data: { content: [[{ blocks: ['shared'] }, { blocks: ['shared'], text: 'Stale' }]] } },
        { id: 'shared', type: 'paragraph', parent: 't', data: { text: 'First' } },
      ]));

      expect(html).toBe('<table><tbody><tr><td><p>First</p></td><td></td></tr></tbody></table>');
    });

    it('does not show stale text when a cell only has malformed block ids', () => {
      const html = blocksToHtml(doc([
        { type: 'table', data: { content: [[{ blocks: [42, null], text: 'Stale' }]] } },
      ]));

      expect(html).toBe('<table><tbody><tr><td></td></tr></tbody></table>');
    });

    it('keeps multiple claimed legacy cells in row order', () => {
      const html = blocksToHtml(doc([
        { type: 'table', data: { content: [[{ blocks: [], text: 'Origin', colspan: 4 }, 'First', 'Second', 'Third']] } },
      ]));

      expect(html).toBe('<table><tbody><tr><td colspan="4">OriginFirstSecondThird</td></tr></tbody></table>');
    });

    it('keeps a null first row as the empty heading row, as the editor does', () => {
      const html = blocksToHtml(doc([
        { id: 't', type: 'table', data: { withHeadings: true, content: [null, [{ blocks: ['x'] }]] } },
        { id: 'x', type: 'paragraph', parent: 't', data: { text: 'X' } },
      ]));

      expect(html).toBe('<table><thead><tr><th></th></tr></thead><tbody><tr><td><p>X</p></td></tr></tbody></table>');
    });

    it('does not revive stale origin text when dedup removes its own block id', () => {
      const html = blocksToHtml(doc([
        { id: 't', type: 'table', data: { content: [[{ blocks: ['shared'] }, { blocks: ['shared'], text: 'Stale', colspan: 2 }, { blocks: ['claimed'] }]] } },
        { id: 'shared', type: 'paragraph', parent: 't', data: { text: 'First' } },
        { id: 'claimed', type: 'paragraph', parent: 't', data: { text: 'Claimed' } },
      ]));

      expect(html).toBe('<table><tbody><tr><td><p>First</p></td><td colspan="2"><p>Claimed</p></td></tr></tbody></table>');
    });

    it('pads a ragged row before repairing a merge that crosses it', () => {
      const content: LegacyCellContent[][] = [
        [{ blocks: ['a'], colspan: 2, rowspan: 2 }, { blocks: [], mergedInto: [0, 0] }, { blocks: ['c'] }],
        [{ blocks: ['b'], mergedInto: [0, 0] }],
      ];
      const html = blocksToHtml(doc([
        { id: 't', type: 'table', data: { content } },
        { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
        { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
        { id: 'c', type: 'paragraph', parent: 't', data: { text: 'C' } },
      ]));

      expect(html).toBe('<table><tbody><tr><td colspan="2" rowspan="2"><p>A</p><p>B</p></td><td><p>C</p></td></tr><tr><td></td></tr></tbody></table>');
      expect(new TableModel({ content }).findCellForBlock('b')).toEqual({ row: 0, col: 0 });
    });

    it('aligns a ragged row by stable column id before repairing a merge', () => {
      const content: LegacyCellContent[][] = [
        [{ id: 'left', rowId: 'top', blocks: ['a'], colspan: 2 }, { id: 'right', rowId: 'top', blocks: ['c'] }],
        [{ id: 'left', rowId: 'bottom', blocks: [], text: 'L' }, { id: 'middle', rowId: 'bottom', blocks: [], text: 'M' }, { id: 'right', rowId: 'bottom', blocks: [], text: 'R' }],
      ];
      const html = blocksToHtml(doc([
        { id: 't', type: 'table', data: { content } },
        { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
        { id: 'c', type: 'paragraph', parent: 't', data: { text: 'C' } },
      ]));

      expect(html).toBe('<table><tbody><tr><td colspan="2"><p>A</p></td><td><p>C</p></td></tr><tr><td>L</td><td>M</td><td>R</td></tr></tbody></table>');
      expect(new TableModel({ content }).findCellForBlock('c')).toEqual({ row: 0, col: 2 });
    });

    it('paints a cell\'s background, text colour and placement as inline style', () => {
      const html = blocksToHtml(doc([
        { type: 'table', data: { content: [[
          { blocks: [], text: 'A', color: '#fbecdd', textColor: 'rgb(217, 115, 13)', placement: 'bottom-right' },
          { blocks: [], text: 'B', placement: 'middle-center' },
          { blocks: [], text: 'C', placement: 'top-left' },
        ]] } },
      ]));

      expect(html).toBe(
        '<table><tbody><tr>'
        + '<td style="background-color:#fbecdd;color:rgb(217, 115, 13);vertical-align:bottom;text-align:var(--_blok-end-side, right)">A</td>'
        + '<td style="vertical-align:middle;text-align:center">B</td>'
        + '<td style="vertical-align:top">C</td>'
        + '</tr></tbody></table>'
      );
    });

    it('never emits a cell colour or placement the table model would reject', () => {
      const html = blocksToHtml(doc([
        { type: 'table', data: { content: [[
          { blocks: [], text: 'A', color: 'red;position:fixed', textColor: '"><script>x()</script>', placement: 'top-left;color:red' },
          { blocks: [], text: 'B', color: 'url(https://evil.test/x)', textColor: 'expression(alert(1))' },
          { blocks: [], text: 'C', color: 'var(--x);color:red', textColor: 'red/**/' },
          { blocks: [], text: 'D', color: 'rgb(1 2 3', textColor: 'red\nposition:fixed' },
          { blocks: [], text: 'E', color: 'var(--x, url(y))', textColor: 'r\\65 d' },
        ]] } },
      ]));

      expect(html).toBe('<table><tbody><tr><td>A</td><td>B</td><td>C</td><td>D</td><td>E</td></tr></tbody></table>');
    });

    it('upgrades an old preset color in a mark, and leaves text that quotes the old name alone', () => {
      const html = blocksToHtml(doc([
        { type: 'paragraph', data: { text: '<mark style="background-color: var(--blok-color-red-bg);">red</mark> var(--blok-color-red-bg) <code>var(--blok-color-red-bg)</code>' } },
      ]));

      expect(html).toMatch(/<mark style="background-color: var\(--blok-red-fill-soft-overlay\);?">red<\/mark>/);
      expect(html).toContain(' var(--blok-color-red-bg) <code>var(--blok-color-red-bg)</code>');
    });

    it('paints modern, named and token cell colours the table model keeps', () => {
      const content = [[
        { blocks: [], text: 'A', color: 'var(--blok-color-red-bg)', textColor: 'red' },
        { blocks: [], text: 'B', color: 'rgb(1 2 3 / 50%)', textColor: 'hsl(10 20% 30%)' },
      ]];
      const html = blocksToHtml(doc([{ type: 'table', data: { content } }]));
      const model = new TableModel({ content });

      expect(html).toBe(
        '<table><tbody><tr>'
        // A color saved before the token rename renders as today's token: no sheet defines the old name.
        + '<td style="background-color:var(--blok-red-fill-soft-overlay);color:red">A</td>'
        + '<td style="background-color:rgb(1 2 3 / 50%);color:hsl(10 20% 30%)">B</td>'
        + '</tr></tbody></table>'
      );
      expect([model.getCellColor(0, 0), model.getCellTextColor(0, 0), model.getCellColor(0, 1), model.getCellTextColor(0, 1)])
        .toEqual(['var(--blok-color-red-bg)', 'red', 'rgb(1 2 3 / 50%)', 'hsl(10 20% 30%)']);
    });

    it('marks the first column as th when withHeadingColumn is set', () => {
      const html = blocksToHtml(doc([
        { type: 'table', data: { withHeadings: false, withHeadingColumn: true, content: [[{ blocks: [], text: 'K' }, { blocks: [], text: 'V' }]] } },
      ]));

      expect(html).toBe('<table><tbody><tr><th>K</th><td>V</td></tr></tbody></table>');
    });

    it('renders cell child blocks by id and does not re-render them at top level', () => {
      const html = blocksToHtml(doc([
        { id: 't1', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['p1'] }]] } },
        { id: 'p1', type: 'paragraph', parent: 't1', data: { text: 'In cell' } },
      ]));

      expect(html).toBe('<table><tbody><tr><td><p>In cell</p></td></tr></tbody></table>');
    });

    it('falls back to saved cell text when its block reference is unresolved', () => {
      const html = blocksToHtml(doc([
        { type: 'table', data: { content: [[{ blocks: ['missing'], text: 'Saved <b>fallback</b>' }]] } },
      ]));

      expect(html).toBe('<table><tbody><tr><td>Saved <b>fallback</b></td></tr></tbody></table>');
    });
  });

  describe('breadcrumb', () => {
    it('renders nothing: the trail lives in the host, not the document', () => {
      expect(blocksToHtml(doc([
        { type: 'paragraph', data: { text: 'A' } },
        { type: 'breadcrumb', data: {} },
      ]))).toBe('<p>A</p>');
    });

    it('is a known block, so the unknown-block comment never stands in for it', () => {
      expect(blocksToHtml(doc([{ type: 'breadcrumb', data: {} }]), { onUnknownBlock: 'comment' })).toBe('');
    });
  });

  describe('spacer', () => {
    it('renders an empty aria-hidden div', () => {
      expect(blocksToHtml(doc([{ type: 'spacer', data: { height: 40 } }]))).toBe('<div aria-hidden="true"></div>');
    });
  });

  describe('columns', () => {
    it('renders column_list and column children recursively in order', () => {
      const html = blocksToHtml(doc([
        { id: 'cl', type: 'column_list', data: {} },
        { id: 'colA', type: 'column', parent: 'cl', data: {} },
        { id: 'pA', type: 'paragraph', parent: 'colA', data: { text: 'A' } },
        { id: 'colB', type: 'column', parent: 'cl', data: {} },
        { id: 'pB', type: 'paragraph', parent: 'colB', data: { text: 'B' } },
      ]));

      expect(html).toBe('<div><div><p>A</p></div><div><p>B</p></div></div>');
    });
  });

  describe('tabs', () => {
    it('renders every tab as a titled section, in order, with its content', () => {
      const html = blocksToHtml(doc([
        { id: 'tabs', type: 'tabs', data: {} },
        { id: 't1', type: 'tab', parent: 'tabs', data: { title: 'Overview', icon: '📋' } },
        { id: 'p1', type: 'paragraph', parent: 't1', data: { text: 'A' } },
        { id: 't2', type: 'tab', parent: 'tabs', data: { title: 'Details' } },
        { id: 'p2', type: 'paragraph', parent: 't2', data: { text: 'B' } },
      ]));

      expect(html).toBe(
        '<div data-blok-tabs>'
        + '<section data-blok-tab><h4 data-blok-tab-title><span data-blok-tab-icon>📋</span> Overview</h4><p>A</p></section>'
        + '<section data-blok-tab><h4 data-blok-tab-title>Details</h4><p>B</p></section>'
        + '</div>'
      );
    });

    it('escapes the title and icon as plain text', () => {
      const html = blocksToHtml(doc([
        { id: 'tabs', type: 'tabs', data: {} },
        { id: 't1', type: 'tab', parent: 'tabs', data: { title: '<img src=x onerror=alert(1)>', icon: '<b>' } },
      ]));

      expect(html).toBe('<div data-blok-tabs><section data-blok-tab><h4 data-blok-tab-title><span data-blok-tab-icon>&lt;b&gt;</span> &lt;img src=x onerror=alert(1)&gt;</h4></section></div>');
    });

    it('marks a side view, so reading the page back keeps it', () => {
      const html = blocksToHtml(doc([
        { id: 'tabs', type: 'tabs', data: { layout: 'side' } },
        { id: 't1', type: 'tab', parent: 'tabs', data: { title: 'One' } },
      ]));

      expect(html).toBe('<div data-blok-tabs data-blok-tabs-layout="side"><section data-blok-tab><h4 data-blok-tab-title>One</h4></section></div>');
    });

    it('writes no empty heading for an untitled tab without an icon', () => {
      const html = blocksToHtml(doc([
        { id: 'tabs', type: 'tabs', data: {} },
        { id: 't1', type: 'tab', parent: 'tabs', data: { title: '' } },
        { id: 'p1', type: 'paragraph', parent: 't1', data: { text: 'A' } },
      ]));

      expect(html).toBe('<div data-blok-tabs><section data-blok-tab><p>A</p></section></div>');
    });

    it('stamps the tool hook and id on each own root', () => {
      const html = blocksToHtml(doc([
        { id: 'tabs', type: 'tabs', data: {} },
        { id: 't1', type: 'tab', parent: 'tabs', data: { title: 'One' } },
      ]), { toolAttributes: true, blockIds: true });

      expect(html).toBe(
        '<div data-blok-tool="tabs" data-blok-id="tabs" data-blok-tabs>'
        + '<section data-blok-tool="tab" data-blok-id="t1" data-blok-tab><h4 data-blok-tab-title>One</h4></section>'
        + '</div>'
      );
    });
  });

  /** The editor evicts non-`tab` children of `tabs` to the tabs block's own parent, right after the tabs block. */
  describe('stray children of tabs', () => {
    it('places strays after the tabs subtree, in editor save order', () => {
      const out = blocksToHtml(doc([
        { id: 'before', type: 'paragraph', data: { text: 'BEFORE' } },
        { id: 'tabs', type: 'tabs', data: {}, content: ['s1', 't1', 's2'] },
        { id: 's1', type: 'paragraph', data: { text: 'S1' }, parent: 'tabs', content: ['s1c'] },
        { id: 's1c', type: 'paragraph', data: { text: 'S1C' }, parent: 's1' },
        { id: 't1', type: 'tab', data: { title: 'Do' }, parent: 'tabs', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'one' }, parent: 't1' },
        { id: 's2', type: 'paragraph', data: { text: 'S2' }, parent: 'tabs' },
        { id: 'after', type: 'paragraph', data: { text: 'AFTER' } },
      ]));

      expect(out).toBe('<p>BEFORE</p><div data-blok-tabs><section data-blok-tab><h4 data-blok-tab-title>Do</h4><p>one</p></section></div><p>S1</p><p>S1C</p><p>S2</p><p>AFTER</p>');
    });

    it('keeps a tabs block holding only a stray, with the stray after it', () => {
      const out = blocksToHtml(doc([
        { id: 'tabs', type: 'tabs', data: {}, content: ['s1'] },
        { id: 's1', type: 'paragraph', data: { text: 'S1' }, parent: 'tabs' },
        { id: 'after', type: 'paragraph', data: { text: 'AFTER' } },
      ]));

      expect(out).toBe('<div data-blok-tabs></div><p>S1</p><p>AFTER</p>');
    });

    it('keeps a stray in the toggle holding the tabs, right after the tabs', () => {
      const out = blocksToHtml(doc([
        { id: 'c', type: 'toggle', data: { text: 'C' }, content: ['tabs', 'i2'] },
        { id: 'tabs', type: 'tabs', data: {}, parent: 'c', content: ['s1', 't1'] },
        { id: 's1', type: 'paragraph', data: { text: 'S1' }, parent: 'tabs' },
        { id: 't1', type: 'tab', data: { title: 'Do' }, parent: 'tabs', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'one' }, parent: 't1' },
        { id: 'i2', type: 'paragraph', data: { text: 'I2' }, parent: 'c' },
        { id: 'after', type: 'paragraph', data: { text: 'AFTER' } },
      ]));

      expect(out).toBe('<details><summary>C</summary><div data-blok-tabs><section data-blok-tab><h4 data-blok-tab-title>Do</h4><p>one</p></section></div><p>S1</p><p>I2</p></details><p>AFTER</p>');
    });

    it('renders nested tabs without strays as before', () => {
      const out = blocksToHtml(doc([
        { id: 'c', type: 'toggle', data: { text: 'C' }, content: ['tabs', 'i2'] },
        { id: 'tabs', type: 'tabs', data: {}, parent: 'c', content: ['t1'] },
        { id: 't1', type: 'tab', data: { title: 'Do' }, parent: 'tabs', content: ['p1'] },
        { id: 'p1', type: 'paragraph', data: { text: 'one' }, parent: 't1' },
        { id: 'i2', type: 'paragraph', data: { text: 'I2' }, parent: 'c' },
        { id: 'after', type: 'paragraph', data: { text: 'AFTER' } },
      ]));

      expect(out).toBe('<details><summary>C</summary><div data-blok-tabs><section data-blok-tab><h4 data-blok-tab-title>Do</h4><p>one</p></section></div><p>I2</p></details><p>AFTER</p>');
    });
  });

  describe('database', () => {
    it('renders each row as a section holding its body blocks', () => {
      const html = blocksToHtml(doc([
        { id: 'db', type: 'database', data: { schema: [], views: [], activeViewId: 'v1' } },
        { id: 'r1', type: 'database-row', parent: 'db', data: { properties: {}, position: 'a' } },
        { id: 'p1', type: 'paragraph', parent: 'r1', data: { text: 'R1' } },
        { id: 'r2', type: 'database-row', parent: 'db', data: { properties: {}, position: 'b' } },
        { id: 'p2', type: 'paragraph', parent: 'r2', data: { text: 'R2' } },
      ]));

      expect(html).toBe('<section data-blok-database><section data-blok-database-row><p>R1</p></section>'
        + '<section data-blok-database-row><p>R2</p></section></section>');
    });
  });

  describe('page', () => {
    const page = (data: Record<string, unknown>, extra: Partial<OutputBlockData> = {}): OutputBlockData =>
      ({ id: 'pg', type: 'page', data, ...extra });
    const ICON = `<span aria-hidden="true">${IconPage20.trim()}</span>`;
    const LOCK_ICON = `<span aria-hidden="true">${PAGE_LOCK_ICON.trim()}</span>`;

    it('renders a neutral, unlinked card instead of legacy cached metadata', () => {
      const pageHref = vi.fn((pageId: string) => `/pages/${pageId}`);
      const html = blocksToHtml(doc([
        page({ pageId: 'p1', cache: { title: 'Private roadmap', icon: { type: 'emoji', value: '🗺' } } }),
      ]), { pageHref });

      expect(html).toBe(`<div><span>${ICON}<span>Page</span></span></div>`);
      expect(html).not.toContain('Private roadmap');
      expect(html).not.toContain('🗺');
      expect(pageHref).not.toHaveBeenCalled();
    });

    it('renders authorized host metadata without a link when no pageHref is given', () => {
      const html = blocksToHtml(doc([page({ pageId: 'p1', cache: { title: 'Stale title' } })]), {
        pageInfo: () => ({ title: 'Roadmap', icon: { type: 'emoji', value: '🗺' } }),
      });

      expect(html).toBe('<div><span><span aria-hidden="true">🗺</span><span>Roadmap</span></span></div>');
      expect(html).not.toContain('Stale title');
    });

    it('links the card through pageHref only with authorized host metadata', () => {
      const pageHref = vi.fn((pageId: string) => `/pages/${pageId}`);
      const pageInfo = vi.fn(() => ({ title: 'Roadmap' }));
      const html = blocksToHtml(doc([page({ pageId: 'p1', cache: { title: 'Stale title' } })]), { pageHref, pageInfo });

      expect(html).toBe(`<div><a href="/pages/p1">${ICON}<span>Roadmap</span></a></div>`);
      expect(pageInfo).toHaveBeenCalledWith('p1');
      expect(pageHref).toHaveBeenCalledWith('p1');
    });

    it('uses the neutral label while unresolved and the placeholder for an authorized untitled page', () => {
      expect(blocksToHtml(doc([page({ pageId: 'p1' })]))).toBe(`<div><span>${ICON}<span>Page</span></span></div>`);
      expect(blocksToHtml(doc([page({ pageId: 'p1', cache: { title: 'Stale title' } })]), {
        pageInfo: () => ({ title: '' }),
      })).toBe(`<div><span>${ICON}<span>New page</span></span></div>`);
    });

    it('distinguishes missing and denied pages without leaking host metadata or links', () => {
      const pageHref = vi.fn(() => '/private');
      const cached = page({ pageId: 'p1', cache: { title: 'Cached title', icon: { type: 'emoji', value: '🗺' } } });
      const missing = blocksToHtml(doc([cached]), { pageInfo: () => null, pageHref });
      const denied = blocksToHtml(doc([cached]), {
        pageInfo: () => ({ access: 'none', title: 'Secret', icon: { type: 'emoji', value: '🔒' } }),
        pageHref,
      });

      expect(missing).toBe(`<div><span>${ICON}<span>Page not found</span></span></div>`);
      expect(denied).toBe(`<div><span>${LOCK_ICON}<span>No access</span></span></div>`);
      expect(missing + denied).not.toMatch(/Cached title|Secret|🗺|🔒|href=/);
      expect(pageHref).not.toHaveBeenCalled();
    });

    it('escapes the host title and emoji', () => {
      const html = blocksToHtml(doc([page({ pageId: 'p1' })]), {
        pageInfo: () => ({ title: '<img src=x onerror=alert(1)>', icon: { type: 'emoji', value: '<b>' } }),
      });

      expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
      expect(html).toContain('&lt;b&gt;');
      expect(html).not.toContain('<img');
      expect(html).not.toContain('<b>');
    });

    it('renders only a safe host image icon through the URL gate', () => {
      const block = page({ pageId: 'p1', cache: { icon: { type: 'image', url: 'https://private.test/icon' } } });
      const safe = blocksToHtml(doc([block]), {
        pageInfo: () => ({ title: 'T', icon: { type: 'image', url: 'https://cdn.x/i.png' } }),
      });
      const unsafe = blocksToHtml(doc([block]), {
        pageInfo: () => ({ title: 'T', icon: { type: 'image', url: 'javascript:alert(1)' } }),
      });

      expect(safe).toBe('<div><span><span aria-hidden="true"><img src="https://cdn.x/i.png" alt=""></span><span>T</span></span></div>');
      expect(unsafe).toBe(`<div><span>${ICON}<span>T</span></span></div>`);
      expect(safe + unsafe).not.toContain('private.test');
    });

    it('drops the link when pageHref returns an unsafe URL', () => {
      const html = blocksToHtml(doc([page({ pageId: 'p1' })]), {
        pageInfo: () => ({ title: 'T' }),
        pageHref: () => 'javascript:alert(1)',
      });

      expect(html).toBe(`<div><span>${ICON}<span>T</span></span></div>`);
    });

    it('treats a page block with no pageId as an unknown tool', () => {
      const pageHref = vi.fn(() => '/x');
      const html = blocksToHtml(doc([page({ cache: { title: 'T' } })]), { pageHref });

      expect(pageHref).not.toHaveBeenCalled();
      expect(html).toBe('');
    });

    it('routes an authorized href through transformUrl with blockType "page"', () => {
      const transformUrl = vi.fn((url: string) => `https://site.test${url}`);
      const html = blocksToHtml(doc([page({ pageId: 'p1' })]), {
        pageInfo: () => ({ title: 'T' }),
        pageHref: (id) => `/p/${id}`,
        transformUrl,
      });

      expect(html).toContain('href="https://site.test/p/p1"');
      expect(transformUrl).toHaveBeenCalledWith('/p/p1', { attr: 'href', blockType: 'page' });
    });

    it('never renders children, even from a malformed document', () => {
      const blocks: OutputBlockData[] = [
        page({ pageId: 'p1', cache: { title: 'T' } }, { content: ['c1'] }),
        { id: 'c1', type: 'paragraph', parent: 'pg', data: { text: 'Leaked body' } },
      ];

      expect(blocksToHtml(doc(blocks))).not.toContain('Leaked body');
      expect(blocksToHtml(doc(blocks), { onUnknownBlock: 'comment' })).not.toContain('Leaked body');
    });

    it('never renders a child claimed only through the page\'s content list', () => {
      const html = blocksToHtml(doc([
        page({ pageId: 'p1', cache: { title: 'Stale title' } }, { content: ['c1'] }),
        { id: 'c1', type: 'paragraph', data: { text: 'Leaked body' } },
      ]), { pageInfo: () => ({ title: 'T' }) });

      expect(html).toBe(`<div><span>${ICON}<span>T</span></span></div>`);
      expect(html).not.toContain('Leaked body');
      expect(html).not.toContain('Stale title');
    });

    it('carries the tool and id hooks on the card root', () => {
      const html = blocksToHtml(doc([page({ pageId: 'p1', cache: { title: 'Stale title' } })]), {
        pageInfo: () => ({ title: 'T' }),
        toolAttributes: true,
        blockIds: true,
      });

      expect(html).toBe(`<div data-blok-tool="page" data-blok-id="pg"><span>${ICON}<span>T</span></span></div>`);
    });

    it('shows the page glyph when authorized metadata has no icon', () => {
      expect(blocksToHtml(doc([page({ pageId: 'p1' })]), { pageInfo: () => ({ title: 'T' }) })).toContain(ICON);
    });

    /**
     * Inside the holder, `[&_a]:text-blue-text-link` and `[&_a]:underline` would paint the
     * card as a blue underlined link. The card carries the editor's neutral ink.
     */
    describe('with classes', () => {
      type El = { tag: string; attrs: Record<string, string>; children: Array<El | { text: string }> };

      const isEl = (node: El | { text: string }): node is El => 'tag' in node;

      /** The page block root: the element `toolAttributes` marks. */
      const findCard = (nodes: Array<El | { text: string }>): El | undefined => {
        for (const node of nodes.filter(isEl)) {
          const found = node.attrs['data-blok-tool'] === 'page' ? node : findCard(node.children);

          if (found !== undefined) {
            return found;
          }
        }

        return undefined;
      };

      const render = (data: Record<string, unknown>, info?: PageInfo, withHref = true): { root: El; card: El; icon: El; title: El } => {
        const nodes = blocksToViewNodes(doc([page(data)]), {
          classes: true,
          toolAttributes: true,
          pageInfo: () => info,
          ...(withHref ? { pageHref: (id: string) => `/p/${id}` } : {}),
        }) as Array<El | { text: string }>;
        const root = findCard(nodes);

        if (root === undefined) {
          throw new Error('no page root rendered');
        }

        const [card] = root.children.filter(isEl);
        const [icon, title] = card.children.filter(isEl);

        return { root, card, icon, title };
      };

      const classesOf = (el: El): string[] => (el.attrs.class ?? '').split(' ').filter(Boolean);

      it('paints an authorized link in neutral ink with no text underline', () => {
        const { card } = render({ pageId: 'p1' }, { title: 'T' });

        expect(card.tag).toBe('a');
        expect(card.attrs.class).not.toMatch(/text-link|blue/);
        expect(classesOf(card)).toEqual([...PAGE_LINK_CLASSES, ...PAGE_LINK_INK_CLASSES]);
      });

      it('gives the same ink to a card with no pageHref', () => {
        const { card } = render({ pageId: 'p1' }, { title: 'T' }, false);

        expect(card.tag).toBe('span');
        expect(classesOf(card)).toEqual([...PAGE_LINK_CLASSES, ...PAGE_LINK_INK_CLASSES]);
      });

      it('stamps the wrapper, icon slot and soft-underlined authorized title', () => {
        const { root, icon, title } = render({ pageId: 'p1' }, { title: 'T' });

        expect(classesOf(root)).toEqual([...PAGE_WRAPPER_CLASSES]);
        expect(classesOf(icon)).toEqual([...PAGE_ICON_CLASSES]);
        expect(classesOf(title)).toEqual([...PAGE_TITLE_CLASSES]);
      });

      it('mutes an unresolved page', () => {
        const { title } = render({ pageId: 'p1', cache: { title: 'Stale title' } });

        expect(title.children).toEqual([{ text: 'Page' }]);
        expect(classesOf(title)).toEqual([...PAGE_TITLE_CLASSES, ...PAGE_TITLE_MUTED_CLASSES]);
      });

      it('mutes an authorized untitled page', () => {
        const { title } = render({ pageId: 'p1' }, { title: '' });

        expect(title.children).toEqual([{ text: 'New page' }]);
        expect(classesOf(title)).toEqual([...PAGE_TITLE_CLASSES, ...PAGE_TITLE_MUTED_CLASSES]);
      });
    });

    it('lets a custom renderer win', () => {
      const html = blocksToHtml(doc([page({ pageId: 'p1' })]), { renderers: { page: () => '<i>mine</i>' } });

      expect(html).toBe('<i>mine</i>');
    });
  });

  describe('unknown blocks', () => {
    it('skips unknown tools by default', () => {
      const html = blocksToHtml(doc([
        { type: 'widget', data: { foo: 1 } },
        { type: 'paragraph', data: { text: 'After' } },
      ]));

      expect(html).toBe('<p>After</p>');
    });

    it('emits an HTML comment in comment mode with the tool name escaped', () => {
      const html = blocksToHtml(
        doc([{ type: 'widget-->', data: {} }]),
        { onUnknownBlock: 'comment' }
      );

      expect(html).not.toContain('widget-->');
      expect(html).toContain('<!--');
    });
  });

  describe('custom renderers', () => {
    it('wins over the built-in emitter', () => {
      const html = blocksToHtml(
        doc([{ type: 'paragraph', data: { text: 'Hi <b>there</b>' } }]),
        {
          renderers: {
            paragraph: (data, ctx) => `<article>${ctx.sanitizeInline(typeof data.text === 'string' ? data.text : '')}</article>`,
          },
        }
      );

      expect(html).toBe('<article>Hi <b>there</b></article>');
    });

    it('handles unknown tools and composes via ctx.renderChildren', () => {
      const html = blocksToHtml(
        doc([
          { id: 'w', type: 'widget', data: { label: 'Box' } },
          { id: 'c', type: 'paragraph', parent: 'w', data: { text: 'Inside' } },
        ]),
        {
          renderers: {
            widget: (data, ctx) => `<section>${ctx.plainText(typeof data.label === 'string' ? data.label : '')}${ctx.renderChildren()}</section>`,
          },
        }
      );

      expect(html).toBe('<section>Box<p>Inside</p></section>');
    });

    it('keeps the text of saved blocks handed to renderBlocks', () => {
      const saved = { type: 'paragraph', data: { text: [{ text: 'Hello ' }, { text: 'world', marks: { bold: true } }] } };
      const top = blocksToHtml(doc([saved]));

      expect(top).toContain('Hello ');
      expect(blocksToHtml(doc([{ type: 'widget', data: {} }]), {
        renderers: { widget: (_data, ctx) => ctx.renderBlocks([saved]) },
      })).toBe(top);
    });

    it('exposes renderBlocks for rendering arbitrary block arrays', () => {
      const html = blocksToHtml(
        doc([{ type: 'widget', data: {} }]),
        {
          renderers: {
            widget: (_data, ctx) => ctx.renderBlocks([{ type: 'paragraph', data: { text: 'Injected' } }]),
          },
        }
      );

      expect(html).toBe('<p>Injected</p>');
    });
  });

  describe('sanitization enforcement', () => {
    it('strips event handlers and disallowed tags from data.text', () => {
      const html = blocksToHtml(doc([
        { type: 'paragraph', data: { text: 'Hi <img src="x" onerror="alert(1)"><script>alert(2)</script>' } },
      ]));

      expect(html).toBe('<p>Hi </p>');
    });

    it('strips javascript: hrefs from inline links', () => {
      const html = blocksToHtml(doc([
        { type: 'paragraph', data: { text: '<a href="javascript:alert(1)">x</a>' } },
      ]));

      expect(html).toBe('<p><a>x</a></p>');
    });

    it('entity-escapes captions (plain text in the live editor), neutralizing markup payloads', () => {
      const html = blocksToHtml(doc([
        { type: 'image', data: { url: 'https://x.y/a.png', caption: '<img src=x onerror=alert(1)>cap' } },
      ]));

      expect(html).toBe('<figure><img src="https://x.y/a.png" alt=""><figcaption>&lt;img src=x onerror=alert(1)&gt;cap</figcaption></figure>');
    });
  });

  describe('schema option', () => {
    it('merges the schema baseSanitize over the default inline allowlist', () => {
      class KbdTool {
        public static isInline = true;
        public static sanitize = { kbd: {} };
        public render(): void {}
      }

      const { viewSchema } = defineBlokSchema({ tools: { kbd: KbdTool as never } });
      const blocks = doc([{ type: 'paragraph', data: { text: 'press <kbd>K</kbd> stays <b>bold</b>' } }]);

      expect(blocksToHtml(blocks, { schema: viewSchema })).toBe('<p>press <kbd>K</kbd> stays <b>bold</b></p>');
      expect(blocksToHtml(blocks)).toBe('<p>press K stays <b>bold</b></p>');
    });
  });

  describe('LooseOutputData tolerance', () => {
    it('returns empty string for missing blocks array', () => {
      expect(blocksToHtml({} as unknown as OutputData)).toBe('');
      expect(blocksToHtml(null)).toBe('');
      expect(blocksToHtml(undefined)).toBe('');
    });

    it('treats null block data as empty data', () => {
      const loose: LooseOutputData = { blocks: [{ id: null, type: 'paragraph', data: null }] };

      expect(blocksToHtml(loose)).toBe('<p></p>');
    });

    it('skips malformed block entries', () => {
      const loose = { blocks: [null, 42, { data: { text: 'no type' } }, { type: 'paragraph', data: { text: 'ok' } }] };

      expect(blocksToHtml(loose as unknown as LooseOutputData)).toBe('<p>ok</p>');
    });

    it('promotes children with dangling parents to top level', () => {
      const html = blocksToHtml(doc([
        { id: 'p1', type: 'paragraph', parent: 'gone', data: { text: 'Orphan' } },
      ]));

      expect(html).toBe('<p>Orphan</p>');
    });
  });

  describe('generic nesting', () => {
    it('renders children of non-container blocks after the parent element', () => {
      const html = blocksToHtml(doc([
        { id: 'p1', type: 'paragraph', data: { text: 'Parent' } },
        { id: 'p2', type: 'paragraph', parent: 'p1', data: { text: 'Child' } },
      ]));

      expect(html).toBe('<p>Parent</p><p>Child</p>');
    });
  });

  describe('toolAttributes option (data-blok-tool styling hooks)', () => {
    it('is off by default — output carries no data-blok-tool attributes', () => {
      const html = blocksToHtml(doc([
        { type: 'paragraph', data: { text: 'Hi' } },
        { type: 'header', data: { text: 'Title', level: 2 } },
      ]));

      expect(html).not.toContain('data-blok-tool');
      expect(html).toBe('<p>Hi</p><h2>Title</h2>');
    });

    it('stamps each block root with data-blok-tool when enabled', () => {
      const html = blocksToHtml(
        doc([
          { type: 'paragraph', data: { text: 'Hi' } },
          { type: 'header', data: { text: 'Title', level: 2 } },
          { type: 'quote', data: { text: 'Q' } },
        ]),
        { toolAttributes: true }
      );

      expect(html).toBe(
        '<p data-blok-tool="paragraph">Hi</p>'
        + '<h2 data-blok-tool="header">Title</h2>'
        + '<blockquote data-blok-tool="quote">Q</blockquote>'
      );
    });

    it('stamps the list run container', () => {
      const html = blocksToHtml(
        doc([{ type: 'list', data: { text: 'one', style: 'unordered' } }]),
        { toolAttributes: true }
      );

      expect(html).toBe('<ul data-blok-tool="list"><li>one</li></ul>');
    });

    it('does not mis-stamp a bare container (database) onto its child block', () => {
      const html = blocksToHtml(
        doc([
          { id: 'db', type: 'database', data: {} },
          { id: 'p', type: 'paragraph', parent: 'db', data: { text: 'row' } },
        ]),
        { toolAttributes: true }
      );

      // The child paragraph carries its OWN tool marker, never the parent's.
      expect(html).toBe('<section data-blok-database><p data-blok-tool="paragraph">row</p></section>');
      expect(html).not.toContain('data-blok-tool="database"');
    });
  });

  describe('blockIds option (data-blok-id deep-link anchors)', () => {
    it('is off by default — output carries no data-blok-id attributes', () => {
      const html = blocksToHtml(doc([{ id: 'p1', type: 'paragraph', data: { text: 'Hi' } }]));

      expect(html).not.toContain('data-blok-id');
      expect(html).toBe('<p>Hi</p>');
    });

    it('stamps each block root with data-blok-id when enabled', () => {
      const html = blocksToHtml(
        doc([
          { id: 'p1', type: 'paragraph', data: { text: 'Hi' } },
          { id: 'h1', type: 'header', data: { text: 'Title', level: 2 } },
        ]),
        { blockIds: true }
      );

      expect(html).toBe('<p data-blok-id="p1">Hi</p><h2 data-blok-id="h1">Title</h2>');
    });

    it('threads ids onto each <li> in a collapsed list run, not the <ul>', () => {
      const html = blocksToHtml(
        doc([
          { id: 'l1', type: 'list', data: { text: 'one', style: 'unordered' } },
          { id: 'l2', type: 'list', data: { text: 'two', style: 'unordered' } },
        ]),
        { blockIds: true }
      );

      expect(html).toBe('<ul><li data-blok-id="l1">one</li><li data-blok-id="l2">two</li></ul>');
    });

    it('composes with toolAttributes (tool marker first, then id)', () => {
      const html = blocksToHtml(
        doc([{ id: 'p1', type: 'paragraph', data: { text: 'Hi' } }]),
        { blockIds: true, toolAttributes: true }
      );

      expect(html).toBe('<p data-blok-tool="paragraph" data-blok-id="p1">Hi</p>');
    });

    it('skips a bare container (database) but stamps its child block', () => {
      const html = blocksToHtml(
        doc([
          { id: 'db', type: 'database', data: {} },
          { id: 'p', type: 'paragraph', parent: 'db', data: { text: 'row' } },
        ]),
        { blockIds: true }
      );

      expect(html).toBe('<section data-blok-database><p data-blok-id="p">row</p></section>');
    });

    it('leaves an id-less block unstamped', () => {
      const html = blocksToHtml(doc([{ type: 'paragraph', data: { text: 'Hi' } }]), { blockIds: true });

      expect(html).toBe('<p>Hi</p>');
    });

    it('entity-escapes the id value', () => {
      const html = blocksToHtml(doc([{ id: 'a"b', type: 'paragraph', data: { text: 'Hi' } }]), { blockIds: true });

      expect(html).toBe('<p data-blok-id="a&quot;b">Hi</p>');
    });
  });

  describe('transformUrl option (link + media rewrite hook)', () => {
    it('rewrites a media block src before it is emitted', () => {
      const html = blocksToHtml(
        doc([{ type: 'image', data: { url: '/pic.png', alt: 'x' } }]),
        { transformUrl: (url, ctx) => (ctx.attr === 'src' && ctx.blockType === 'image' ? `https://cdn.test${url}` : url) }
      );

      expect(html).toBe('<figure><img src="https://cdn.test/pic.png" alt="x"></figure>');
    });

    it('rewrites an inline anchor href (blockType undefined for inline)', () => {
      const seen: Array<{ url: string; blockType: string | undefined }> = [];
      const html = blocksToHtml(
        doc([{ type: 'paragraph', data: { text: 'see <a href="/a">link</a>' } }]),
        {
          transformUrl: (url, ctx) => {
            seen.push({ url, blockType: ctx.blockType });

            return `https://x.test${url}`;
          },
        }
      );

      expect(html).toBe('<p>see <a href="https://x.test/a">link</a></p>');
      expect(seen).toEqual([{ url: '/a', blockType: undefined }]);
    });

    it('rewrites an inline href once when the text also has something to remove', () => {
      const seen: string[] = [];
      const html = blocksToHtml(
        doc([{ type: 'paragraph', data: { text: '<a href="/a">link</a><!--c--><!--d-->' } }]),
        {
          transformUrl: (url) => {
            seen.push(url);

            return `https://x.test${url}`;
          },
        }
      );

      expect(html).toBe('<p><a href="https://x.test/a">link</a></p>');
      expect(seen).toEqual(['/a']);
    });

    it('runs the transform BEFORE the unsafe-scheme strip — a transform to javascript: is still dropped', () => {
      const html = blocksToHtml(
        doc([{ type: 'bookmark', data: { url: 'https://ok.test', title: 'T' } }]),
        { transformUrl: () => 'javascript:alert(1)' }
      );

      expect(html).toBe('<a>T</a>');
    });

    it('a transform returning empty string drops the URL attribute', () => {
      const html = blocksToHtml(
        doc([{ type: 'image', data: { url: '/pic.png', alt: 'x' } }]),
        { transformUrl: () => '' }
      );

      expect(html).toBe('<figure><img alt="x"></figure>');
    });

    it('is inert when not provided (URLs pass through unchanged)', () => {
      const html = blocksToHtml(doc([{ type: 'image', data: { url: '/pic.png', alt: 'x' } }]));

      expect(html).toBe('<figure><img src="/pic.png" alt="x"></figure>');
    });
  });

  /**
   * The isolation root exists for VISUAL PARITY with a read-only editor: the
   * scoped preflight (src/styles/preflight.css) applies its box-sizing, margin,
   * padding and border resets only under `[data-blok-interface]`, and the token
   * and colour layers key on the same bare attribute. Emitted classes do not
   * compute correctly outside it.
   *
   * It is OPT-IN here on purpose — defaulting it on would add a wrapper element
   * to every existing consumer's output, a breaking change to a published API.
   * `<BlokView>` stamps the attribute onto the wrapper it already renders, so
   * React consumers get parity without opting in.
   */
  describe('root wrapper', () => {
    it('emits no wrapper by default (published fragment contract is unchanged)', () => {
      const html = blocksToHtml(doc([{ type: 'paragraph', data: { text: 'hi' } }]));

      expect(html).toBe('<p>hi</p>');
    });

    it('wraps in a soft isolation root when opted in', () => {
      const html = blocksToHtml(doc([{ type: 'paragraph', data: { text: 'hi' } }]), { root: true });

      expect(html).toBe('<div data-blok-interface="view"><p>hi</p></div>');
    });

    it('never uses the editor isolation value, which would apply all:initial', () => {
      const html = blocksToHtml(doc([{ type: 'paragraph', data: { text: 'hi' } }]), { root: true });

      expect(html).not.toContain('data-blok-interface="blok"');
    });

    it('still wraps an empty document so the container is stable for styling', () => {
      expect(blocksToHtml(null, { root: true })).toBe('<div data-blok-interface="view"></div>');
    });
  });

  /**
   * Presentational classes come from `src/shared/tool-classes/*`, the single
   * source the editor's tools read too — that shared origin is what the golden
   * harness's class-parity guarantee enforces. Opt-in here so enabling parity
   * does not change existing consumers' markup.
   */
  describe('presentational classes', () => {
    it('stamps none by default (published fragment contract is unchanged)', () => {
      const html = blocksToHtml(doc([{ type: 'paragraph', data: { text: 'Hi' } }]));

      expect(html).toBe('<p>Hi</p>');
    });

    it('stamps the shared paragraph classes when opted in', () => {
      const html = blocksToHtml(doc([{ type: 'paragraph', data: { text: 'Hi' } }]), { classes: true });

      /**
       * Pins the FULL parity shape once: the core's holder → content
       * scaffolding (whose descendant selectors are what style inline links,
       * bold and italic) wrapping the tool's own element.
       */
      expect(html).toBe(
        '<div data-blok-element data-blok-component="paragraph" class="relative opacity-100 first:mt-0 last:mb-0 '
        + '[&amp;_a]:cursor-pointer [&amp;_a]:underline [&amp;_a]:text-blue-text-link [&amp;_b]:font-bold [&amp;_i]:italic">'
        + '<div data-blok-element-content class="relative mx-auto transition-colors duration-150 ease-out max-w-blok-content">'
        + '<p class="blok-block text-[length:var(--blok-paragraph-font-size,inherit)] leading-[1.5] [&amp;&gt;p:first-of-type]:mt-0 [&amp;&gt;p:last-of-type]:mb-0">Hi</p>'
        + '</div></div>'
      );
    });

    it('emits no scaffolding when classes are off', () => {
      const html = blocksToHtml(doc([{ type: 'paragraph', data: { text: 'Hi' } }]));

      expect(html).toBe('<p>Hi</p>');
      expect(html).not.toContain('data-blok-element');
    });

    it('entity-escapes arbitrary-variant classes so they survive reparsing', () => {
      const data = doc([{ type: 'paragraph', data: { text: 'Hi' } }]);
      const html = blocksToHtml(data, { classes: true });
      const nodes = blocksToViewNodes(data, { classes: true });

      /**
       * `&` and `>` are escaped in the serialized attribute, but must decode
       * back to the literal Tailwind selector — otherwise `[&>p...]` and
       * `[&_a]` variants would not match once a browser (or parse5, via
       * blocksToViewNodes) parses the markup.
       */
      expect(html).toContain('[&amp;&gt;p:first-of-type]:mt-0');

      const holder = nodes[0];
      const holderClass = 'tag' in holder ? holder.attrs.class : '';

      expect(holderClass).toContain('[&_a]:text-blue-text-link');

      const content = 'tag' in holder ? holder.children[0] : undefined;
      const paragraph = content !== undefined && 'tag' in content ? content.children[0] : undefined;

      expect(paragraph !== undefined && 'tag' in paragraph ? paragraph.attrs.class : '')
        .toContain('[&>p:first-of-type]:mt-0');
    });

    /**
     * REGRESSION: the dispatcher stamps the FIRST opening tag, so a toggleable
     * header — which emits `<details><summary><h2>` — had its heading
     * typography land on the `<details>`. `<h1>`-`<h6>` carry UA font-size and
     * font-weight, which override anything merely inherited from an ancestor, so
     * the heading rendered at the wrong size. The class-parity harness could not
     * catch it: it compares class SETS on paired roots and both sides had the
     * same set, just on structurally different elements.
     *
     * Wrapping emitters now place their own root attributes via env.rootAttrs().
     */
    it('puts a toggleable header\'s classes on the heading, not the details wrapper', () => {
      const html = blocksToHtml(
        doc([{ type: 'header', data: { text: 'T', level: 2, isToggleable: true } }]),
        { classes: true }
      );

      expect(html).toContain('<h2 class="');
      expect(html).toContain('text-2xl');
      expect(html).toContain('<details><summary><h2 class=');
      /** The details wrapper itself must carry no heading typography. */
      expect(html).not.toMatch(/<details[^>]*class=/);
    });

    // A view is read-only, where a toggle's title opens on click and shows a pointer.
    it('gives a toggleable header and a toggle title the read-only pointer', () => {
      const heading = blocksToHtml(doc([{ type: 'header', data: { text: 'T', level: 2, isToggleable: true } }]), { classes: true });
      const plain = blocksToHtml(doc([{ type: 'header', data: { text: 'T', level: 2 } }]), { classes: true });
      const toggle = blocksToHtml(doc([{ type: 'toggle', data: { text: 'T' } }]), { classes: true });

      const classOf = (html: string, tag: string): string[] => (new RegExp(`<${tag} class="([^"]*)"`).exec(html)?.[1] ?? '').split(' ');

      expect(classOf(heading, 'h2')).toContain('cursor-pointer');
      expect(classOf(plain, 'h2')).not.toContain('cursor-pointer');
      expect(classOf(toggle, 'summary')).toContain('cursor-pointer');
    });

    /**
     * `checklist.css` styles the checkbox entirely through
     * `[data-list-style="checklist"] input[type="checkbox"]`, and main.css
     * resolves the public `--blok-list-padding-start` token through
     * `[data-list-style] { --_blok-list-pad: … }`. Without the attribute on the
     * grouping element neither rule can ever match a view, so the checkbox
     * falls back to the native browser control and the padding token is inert
     * — a visual gap no class comparison can see.
     */
    it('stamps data-list-style on the list container under parity', () => {
      const html = blocksToHtml(
        doc([
          { type: 'list', data: { text: 'a', style: 'checklist', checked: true } },
        ]),
        { classes: true }
      );

      expect(html).toContain('<ul data-list-style="checklist">');
    });

    it('leaves the list container bare when classes are off', () => {
      const html = blocksToHtml(
        doc([{ type: 'list', data: { text: 'a', style: 'checklist' } }])
      );

      expect(html).not.toContain('data-list-style');
    });

    /**
     * These two attributes carry no behaviour in a view — they exist purely so
     * the editor's own stylesheets can reach it. `heading.css` keys every
     * host-overridable `--blok-heading-N-font-size` on the level attribute, and
     * main.css keys the nested-heading margin reset on the children container.
     * Both would otherwise be inert in a view while live in the editor, which is
     * exactly the drift a host retuning a token would hit.
     */
    it('stamps data-blok-heading-level so the per-level heading tokens apply', () => {
      const html = blocksToHtml(
        doc([{ type: 'header', data: { text: 'T', level: 4 } }]),
        { classes: true }
      );

      expect(html).toContain('data-blok-heading-level="4"');
    });

    it.each([
      ['toggle', { type: 'toggle', data: { text: 'T' } }],
      ['callout', { type: 'callout', data: { emoji: '💡' } }],
    ])('marks the %s children container so nested headings lose their root margin', (_tool, block) => {
      const html = blocksToHtml(doc([block]), { classes: true });

      expect(html).toContain('data-blok-toggle-children');
    });

    it('stamps neither hook when classes are off', () => {
      const html = blocksToHtml(doc([
        { type: 'header', data: { text: 'T', level: 4 } },
        { type: 'toggle', data: { text: 'T' } },
      ]));

      expect(html).not.toContain('data-blok-heading-level');
      expect(html).not.toContain('data-blok-toggle-children');
    });

    it('keeps the tool hook on the same element as the classes for wrapping emitters', () => {
      const html = blocksToHtml(
        doc([{ id: 'h1', type: 'header', data: { text: 'T', level: 2, isToggleable: true } }]),
        { classes: true, toolAttributes: true, blockIds: true }
      );

      /**
       * The hook must not drift onto the wrapper: the parity harness pairs on
       * data-blok-tool, so a hook on `<details>` would be compared against the
       * editor's `<h2>` and silently mask real drift.
       */
      expect(html).toContain('data-blok-tool="header"');
      expect(html).not.toContain('<details data-blok-tool');
      expect(html).toMatch(/<h2 class="[^"]*" data-blok-tool="header" data-blok-id="h1"/);
    });

    /**
     * The divider's spacing lives on a WRAPPER in the editor, with the border on
     * the `<hr>` inside it. Reproducing that needs an extra element, which is a
     * STRUCTURAL change to published output — so it appears only when parity was
     * explicitly asked for. Default output stays the bare semantic `<hr>`
     * existing consumers already receive.
     */
    it('emits the divider spacing wrapper only when classes are requested', () => {
      const bare = blocksToHtml(doc([{ type: 'divider', data: {} }]));
      const styled = blocksToHtml(doc([{ type: 'divider', data: {} }]), { classes: true });

      expect(bare).toBe('<hr>');
      expect(styled).toContain('<div class="py-1.5 px-0.5 leading-[1px]"><hr class="border-t');
    });

    it('still stamps the divider tool hook when classes are off', () => {
      const html = blocksToHtml(
        doc([{ id: 'd1', type: 'divider', data: {} }]),
        { toolAttributes: true, blockIds: true }
      );

      expect(html).toBe('<hr data-blok-tool="divider" data-blok-id="d1">');
    });

    /**
     * REGRESSION: a checked checklist item rendered as plain text in the view.
     * The editor strikes it through and fades it (`line-through opacity-70`) and
     * sets `data-checked`, which src/styles/checklist.css keys its dark-mode
     * rules on. Only the subtree assertion could catch this — the classes sit on
     * a content cell below the block root.
     */
    it('strikes through and fades a checked checklist item', () => {
      const html = blocksToHtml(
        doc([{ type: 'list', data: { style: 'checklist', text: 'Done', checked: true } }]),
        { classes: true }
      );

      expect(html).toContain('line-through');
      expect(html).toContain('opacity-70');
      expect(html).toContain('data-checked="true"');
    });

    it('leaves an unchecked checklist item unstruck', () => {
      const html = blocksToHtml(
        doc([{ type: 'list', data: { style: 'checklist', text: 'Todo', checked: false } }]),
        { classes: true }
      );

      expect(html).not.toContain('line-through');
      expect(html).toContain('data-checked="false"');
    });

    it('puts the tool hook on each list item, not the grouping list', () => {
      const html = blocksToHtml(
        doc([
          { id: 'a', type: 'list', data: { style: 'unordered', text: 'one' } },
          { id: 'b', type: 'list', data: { style: 'unordered', text: 'two' } },
        ]),
        { classes: true, toolAttributes: true }
      );

      /** Every list item IS a block; the <ul> is only a grouping container. */
      expect(html).not.toMatch(/<ul[^>]*data-blok-tool/);
      expect(html.match(/data-blok-tool="list"/g)).toHaveLength(2);
    });

    it('keeps the legacy run-level hook when parity is off', () => {
      const html = blocksToHtml(
        doc([{ id: 'a', type: 'list', data: { style: 'unordered', text: 'one' } }]),
        { toolAttributes: true }
      );

      expect(html).toContain('<ul data-blok-tool="list">');
    });

    it('does not stamp bare containers', () => {
      const html = blocksToHtml(
        doc([{ id: 'db', type: 'database', data: {} }]),
        { classes: true }
      );

      expect(html).toBe('<section data-blok-database></section>');
    });
  });
});

describe('media variants', () => {
  it('renders an image as a picture with better formats first', () => {
    const html = blocksToHtml(doc([{ type: 'image', data: { url: 'https://x/a.jpg', alt: 'A', variants: [
      { url: 'https://x/a.avif', mimeType: 'image/avif' },
      { url: 'https://x/a.jpg', mimeType: 'image/jpeg' },
    ] } }]));

    expect(html).toContain('<picture><source srcset="https://x/a.avif" type="image/avif"><img src="https://x/a.jpg" alt="A"></picture>');
  });

  it('renders video sources in stored order', () => {
    const html = blocksToHtml(doc([{ type: 'video', data: { url: 'https://x/a.mp4', variants: [
      { url: 'https://x/a.webm', mimeType: 'video/webm' },
      { url: 'https://x/a.mp4', mimeType: 'video/mp4' },
    ] } }]));

    expect(html).toContain('<video controls><source src="https://x/a.webm" type="video/webm"><source src="https://x/a.mp4" type="video/mp4"></video>');
  });

  it('drops a variant whose URL the policy rejects', () => {
    const html = blocksToHtml(doc([{ type: 'image', data: { url: 'https://x/a.jpg', variants: [{ url: 'javascript:alert(1)', mimeType: 'image/avif' }] } }]));

    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<picture>');
  });

  it('renders the url alone when it is not one of the variants', () => {
    const variants = [{ url: 'https://x/a.avif', mimeType: 'image/avif' }, { url: 'https://x/a.jpg', mimeType: 'image/jpeg' }];
    const image = blocksToHtml(doc([{ type: 'image', data: { url: 'https://x/NEW.jpg', variants } }]));
    const video = blocksToHtml(doc([{ type: 'video', data: { url: 'https://x/NEW.mp4', variants } }]));

    expect(image).not.toContain('<picture>');
    expect(image).toContain('src="https://x/NEW.jpg"');
    expect(video).toContain('<video src="https://x/NEW.mp4" controls></video>');
  });

  it('drops a variant the host transformUrl rejects', () => {
    const html = blocksToHtml(
      doc([{ type: 'image', data: { url: 'https://x/a.jpg', variants: [{ url: 'https://evil/a.avif', mimeType: 'image/avif' }, { url: 'https://x/a.jpg', mimeType: 'image/jpeg' }] } }]),
      { transformUrl: (url: string) => (url.includes('evil') ? '' : url) }
    );

    expect(html).not.toContain('evil');
    expect(html).not.toContain('<picture>');
  });
});


describe('blocksToHtml with title: true', () => {
  const body: OutputBlockData[] = [{ type: 'paragraph', data: { text: 'Body' } }];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes an emoji icon and the title as an h1 before the body', () => {
    const data: OutputData = { title: 'Plan', icon: { type: 'emoji', value: '🚀' }, blocks: body };

    expect(blocksToHtml(data, { title: true })).toBe('<h1><span aria-hidden="true">🚀</span> Plan</h1><p>Body</p>');
  });

  it('puts the h1 inside the root wrapper', () => {
    const data: OutputData = { title: 'Plan', blocks: body };

    expect(blocksToHtml(data, { title: true, root: true })).toBe('<div data-blok-interface="view"><h1>Plan</h1><p>Body</p></div>');
  });

  it('writes an image icon as a decorative img', () => {
    const data: OutputData = { title: 'Plan', icon: { type: 'image', url: 'https://x.com/i.png?a=1&b=2' }, blocks: [] };

    expect(blocksToHtml(data, { title: true })).toBe('<h1><img alt="" src="https://x.com/i.png?a=1&amp;b=2"> Plan</h1>');
  });

  it('passes the icon url through transformUrl and the unsafe-scheme strip', () => {
    const unsafe: OutputData = { title: 'Plan', icon: { type: 'image', url: 'javascript:alert(1)' }, blocks: [] };
    const routed: OutputData = { title: 'Plan', icon: { type: 'image', url: 'https://x.com/i.png' }, blocks: [] };

    expect(blocksToHtml(unsafe, { title: true })).toBe('<h1>Plan</h1>');
    expect(blocksToHtml(routed, { title: true, transformUrl: (url) => url.replace('x.com', 'cdn.x.com') }))
      .toBe('<h1><img alt="" src="https://cdn.x.com/i.png"> Plan</h1>');
  });

  it('escapes the title and the emoji', () => {
    const data: OutputData = { title: '<b>a</b> & "b"', icon: { type: 'emoji', value: '<i>' }, blocks: [] };

    expect(blocksToHtml(data, { title: true }))
      .toBe('<h1><span aria-hidden="true">&lt;i&gt;</span> &lt;b&gt;a&lt;/b&gt; &amp; &quot;b&quot;</h1>');
  });

  it('writes no h1 without a title', () => {
    expect(blocksToHtml({ blocks: body }, { title: true })).toBe('<p>Body</p>');
  });

  it('ignores the title without the option', () => {
    const data: OutputData = { title: 'Plan', icon: { type: 'emoji', value: '🚀' }, blocks: body };

    expect(blocksToHtml(data)).toBe('<p>Body</p>');
    expect(blocksToHtml(data, { root: true })).toBe('<div data-blok-interface="view"><p>Body</p></div>');
  });
});

describe('SVG data images (no-uploader SVG uploads)', () => {
  const SVG = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')}`;

  it('renders a saved SVG data: URL in <img>', () => {
    expect(blocksToHtml(doc([{ type: 'image', data: { url: SVG, caption: '' } }]))).toContain(`<img src="${SVG}" alt="">`);
  });

  it('reads the <img> back into an image block with the same URL', () => {
    const [block] = htmlToBlocks(blocksToHtml(doc([{ type: 'image', data: { url: SVG } }])));

    expect(block).toMatchObject({ type: 'image', data: { url: SVG } });
  });

  it('runs transformUrl first, then the image check', () => {
    const html = blocksToHtml(doc([{ type: 'image', data: { url: 'https://x/a.svg' } }]), { transformUrl: () => SVG });
    const unsafe = blocksToHtml(doc([{ type: 'image', data: { url: SVG } }]), { transformUrl: () => 'data:text/html,<b>' });

    expect(html).toContain(`<img src="${SVG}"`);
    expect(unsafe).toContain('<img alt="">');
  });

  it('shows an SVG data: page icon in a page block <img>', () => {
    const html = blocksToHtml(doc([{ type: 'page', data: { pageId: 'p1' } }]), {
      pageInfo: () => ({ title: 'P', icon: { type: 'image', url: SVG } }),
    });

    expect(html).toContain(`<img src="${SVG}" alt="">`);
  });

  it.each([
    ['video', { url: SVG }],
    ['audio', { url: SVG }],
    ['file', { url: SVG, fileName: 'a.svg' }],
    ['bookmark', { url: SVG }],
  ])('still refuses it outside an image: %s', (type, data) => {
    expect(blocksToHtml(doc([{ type, data }]))).not.toContain(`="${SVG}"`);
  });
});

describe('blocksToHtml — neighbour marks for the gap rules', () => {
  const doc = (blocks: OutputData['blocks']): OutputData => ({ blocks });

  it('marks a page link under a page link and a toggle under a toggle, as the editor does', () => {
    const html = blocksToHtml(doc([
      { type: 'page', data: { pageId: 'a', cache: { title: 'A' } } },
      { type: 'page', data: { pageId: 'b', cache: { title: 'B' } } },
      { type: 'toggle', data: { text: 'T1' } },
      { type: 'toggle', data: { text: 'T2' } },
      { type: 'paragraph', data: { text: 'P' } },
    ]), { classes: true });

    const holders = [...html.matchAll(/<div [^>]*data-blok-element [^>]*>/g)].map((match) => match[0]);

    expect(holders.map((tag) => `${/data-blok-component="([a-z_]+)"/.exec(tag)?.[1]}:${/data-blok-follows="([a-z-]+)"/.exec(tag)?.[1] ?? '-'}`))
      .toEqual(['page:-', 'page:page', 'toggle:-', 'toggle:list', 'paragraph:-']);
  });
});

describe('blocksToHtml: very long lists', () => {
  const item = (id: number, style: string): OutputBlockData => ({ id: String(id), type: 'list', data: { text: 'a', style } });

  it('renders 20,000 items of one list', () => {
    const html = blocksToHtml(doc(Array.from({ length: 20_000 }, (_, i) => item(i, 'unordered'))));

    expect(html).toBe(`<ul>${'<li>a</li>'.repeat(20_000)}</ul>`);
  });

  it('renders 20,000 lists of alternating styles', () => {
    const html = blocksToHtml(doc(Array.from({ length: 20_000 }, (_, i) => item(i, i % 2 === 0 ? 'unordered' : 'ordered'))));

    expect(html).toBe('<ul><li>a</li></ul><ol><li>a</li></ol>'.repeat(10_000));
  });
});
