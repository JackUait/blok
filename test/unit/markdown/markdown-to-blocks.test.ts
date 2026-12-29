import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markdownToBlocks as markdownToSegmentBlocks, markdownToBlocksWithReport as markdownToSegmentBlocksWithReport } from '../../../src/markdown/index';
import type { MarkdownImportConfig, MarkdownImportResult } from '../../../src/markdown/index';
import type { InternalMarkdownImportConfig } from '../../../src/markdown/types';
import type { OutputBlockData, OutputData } from '../../../types';
import { blocksToMarkdown } from '../../../src/view';
import { richTextAsHtml } from '../helpers/rich-text-as-html';

/** Rich fields read back as HTML; markdown-to-blocks-segments.test.ts pins the segments. */
const markdownToBlocks = async (md: string, config?: MarkdownImportConfig): Promise<OutputBlockData[]> =>
  richTextAsHtml(await markdownToSegmentBlocks(md, config));

const markdownToBlocksWithReport = async (md: string, config?: MarkdownImportConfig): Promise<MarkdownImportResult> => {
  const result = await markdownToSegmentBlocksWithReport(md, config);

  return { ...result, blocks: richTextAsHtml(result.blocks) };
};

describe('markdownToBlocks', () => {
  it('returns paragraph text as segments', async () => {
    const blocks = await markdownToSegmentBlocks('a **b**');

    expect(blocks).toMatchObject([{ type: 'paragraph', data: { text: [{ text: 'a ' }, { text: 'b', marks: { bold: true } }] } }]);
  });

  it('converts a full markdown document to blocks', async () => {
    const md = `# Hello World

This is a paragraph with **bold** and *italic*.

- Item one
- Item two

---

> A blockquote
`;

    const blocks = await markdownToBlocks(md);

    expect(blocks[0]).toMatchObject({ type: 'header', data: { text: 'Hello World', level: 1 } });
    expect(blocks[1]).toMatchObject({ type: 'paragraph', data: { text: 'This is a paragraph with <strong>bold</strong> and <i>italic</i>.' } });
    expect(blocks[2]).toMatchObject({ type: 'list', data: { text: 'Item one', style: 'unordered' } });
    expect(blocks[3]).toMatchObject({ type: 'list', data: { text: 'Item two', style: 'unordered' } });
    expect(blocks[4]).toMatchObject({ type: 'divider', data: {} });
    expect(blocks[5]).toMatchObject({ type: 'quote', data: { text: 'A blockquote' } });
  });

  it('converts GFM tables by default', async () => {
    const md = `| A | B |
| --- | --- |
| 1 | 2 |`;

    const blocks = await markdownToBlocks(md);
    const tableBlock = blocks.find(b => b.type === 'table');

    expect(tableBlock).toBeDefined();
    expect(tableBlock!.data.content).toHaveLength(2);
  });

  it('converts GFM task lists by default', async () => {
    const md = `- [x] Done
- [ ] Todo`;

    const blocks = await markdownToBlocks(md);

    expect(blocks[0]).toMatchObject({ type: 'list', data: { style: 'checklist', checked: true } });
    expect(blocks[1]).toMatchObject({ type: 'list', data: { style: 'checklist', checked: false } });
  });

  it('converts GFM strikethrough by default', async () => {
    const md = `This has ~~deleted~~ text.`;

    const blocks = await markdownToBlocks(md);

    expect(blocks[0].data.text).toBe('This has <s>deleted</s> text.');
  });

  it('disables GFM when gfm: false', async () => {
    const md = `~~not strikethrough~~`;

    const blocks = await markdownToBlocks(md, { gfm: false });

    // Without GFM, ~~ is literal text
    expect(blocks[0].data.text).not.toContain('<s>');
  });

  it('returns empty array for empty string', async () => {
    expect(await markdownToBlocks('')).toEqual([]);
  });

  it('returns empty array for whitespace-only string', async () => {
    expect(await markdownToBlocks('   \n\n  ')).toEqual([]);
  });

  it('passes config through to mdastToBlocks', async () => {
    const md = '```js\nconsole.log("hi")\n```';

    const blocks = await markdownToBlocks(md, {
      toolMap: {
        code: {
          tool: 'codeBlock',
          data: (node) => ({ code: 'value' in node ? node.value : '', language: 'lang' in node ? node.lang : '' }),
        },
      },
    });

    expect(blocks[0].type).toBe('codeBlock');
    expect(blocks[0].data.code).toBe('console.log("hi")');
  });

  it('converts block math ($$) to a Block equation when the caller asks for one', async () => {
    const md = '$$\nE = mc^2\n$$';
    const config: InternalMarkdownImportConfig = { mathBlock: true };
    const blocks = await markdownToBlocks(md, config);

    expect(blocks[0]).toMatchObject({ type: 'math', data: { latex: 'E = mc^2' } });
  });

  it('converts block math ($$) to code blocks with latex language', async () => {
    const md = '$$E = mc^2$$';

    const blocks = await markdownToBlocks(md);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ type: 'code', data: { code: 'E = mc^2', language: 'latex' } });
  });

  it('converts inline math ($) within paragraph to separate blocks', async () => {
    const md = 'The equation $E = mc^2$ is famous.';

    const blocks = await markdownToBlocks(md);

    expect(blocks.length).toBeGreaterThanOrEqual(3);
    expect(blocks[0]).toMatchObject({ type: 'paragraph' });
    expect(blocks[0].data.text).toContain('The equation');
    expect(blocks[1]).toMatchObject({ type: 'code', data: { code: 'E = mc^2', language: 'latex' } });
    expect(blocks[2]).toMatchObject({ type: 'paragraph' });
    expect(blocks[2].data.text).toContain('is famous.');
  });

  it('converts multiple math blocks in a document', async () => {
    const md = `# Math

$$\\sum_{i=1}^n i$$

Some text

$$e^{i\\pi} + 1 = 0$$`;

    const blocks = await markdownToBlocks(md);

    const codeBlocks = blocks.filter(b => b.type === 'code');

    expect(codeBlocks).toHaveLength(2);
    expect(codeBlocks[0].data.language).toBe('latex');
    expect(codeBlocks[1].data.language).toBe('latex');
  });

  describe('images', () => {
    // toolMap children may hand convert() nodes the caller built, where mdast
    // leaves alt and an inline math value optional.
    it.each(['html', 'segments'] as const)('keeps a block whose caller-built image has no alt (%s)', async (mode) => {
      const nodes = [{ type: 'paragraph', children: [
        { type: 'text', value: 'see ' },
        { type: 'image', url: 'https://x.test/a.png' },
        { type: 'inlineMath', value: undefined },
      ] }];
      const config: MarkdownImportConfig = {
        toolMap: {
          blockquote: {
            tool: 'callout',
            data: () => ({}),
            children: (_node, convert) => convert(nodes as unknown as Parameters<typeof convert>[0]),
          },
        },
      };
      const read = mode === 'html' ? markdownToBlocks : markdownToSegmentBlocks;
      const blocks = await read('> q', config);

      const image = '<img src="https://x.test/a.png" alt="">';
      const text = mode === 'html' ? `see ${image}` : [{ text: 'see ' }, { embed: { html: image } }];

      expect(blocks.map((block) => [block.type, block.data])).toStrictEqual([
        ['callout', {}],
        ['paragraph', { text }],
        ['code', { code: '', language: 'latex' }],
      ]);
    });

    it('imports a standalone image line as an image block', async () => {
      const blocks = await markdownToBlocks('![a picture](https://img.com/pic.png)');

      expect(blocks).toHaveLength(1);
      expect(blocks[0].type).toBe('image');
      expect(blocks[0].data).toEqual({ url: 'https://img.com/pic.png', alt: 'a picture' });
    });

    it('keeps Markdown-decoded characters verbatim in the alt', async () => {
      const blocks = await markdownToBlocks('![a &amp; b](https://img.com/pic.png)');

      expect(blocks[0].data).toEqual({ url: 'https://img.com/pic.png', alt: 'a & b' });
    });

    it('leaves an image mixed with text as a paragraph', async () => {
      const blocks = await markdownToBlocks('before ![pic](https://img.com/pic.png) after');

      expect(blocks).toHaveLength(1);
      expect(blocks[0].type).toBe('paragraph');
      expect(blocks[0].data.text).toBe('before <img src="https://img.com/pic.png" alt="pic"> after');
    });

    it('imports a reference-style image line as an image block', async () => {
      const md = '![a picture][shot]\n\n[shot]: https://img.com/pic.png';

      const blocks = await markdownToBlocks(md);

      expect(blocks).toHaveLength(1);
      expect(blocks[0].type).toBe('image');
      expect(blocks[0].data).toEqual({ url: 'https://img.com/pic.png', alt: 'a picture' });
    });
  });

  describe('reference-style links', () => {
    it('resolves a reference link against its definition', async () => {
      const md = 'Read [the docs][site] today.\n\n[site]: https://example.com/docs';

      const blocks = await markdownToSegmentBlocks(md);

      expect(blocks).toHaveLength(1);
      expect(blocks[0].data.text).toEqual([
        { text: 'Read ' },
        { text: 'the docs', marks: { link: { href: 'https://example.com/docs', target: '_blank', rel: 'noopener noreferrer nofollow' } } },
        { text: ' today.' },
      ]);
    });

    it('resolves a definition that appears before the reference', async () => {
      const md = '[site]: https://example.com/docs\n\nRead [the docs][site].';

      const blocks = await markdownToBlocks(md);

      expect(blocks[0].data.text).toContain('href="https://example.com/docs"');
    });

    it('resolves a shortcut reference', async () => {
      const md = 'Read [site] today.\n\n[site]: https://example.com/docs';

      const blocks = await markdownToBlocks(md);

      expect(blocks[0].data.text).toContain('href="https://example.com/docs"');
    });

    it('drops the definition line itself rather than emitting a block for it', async () => {
      const blocks = await markdownToBlocks('Text.\n\n[site]: https://example.com/docs');

      expect(blocks).toHaveLength(1);
      expect(blocks[0].data.text).toBe('Text.');
    });

    /**
     * The parser resolves references during the block pass, so a reference with
     * no definition never reaches mdast as `linkReference` — it arrives as a
     * plain text node holding the literal source. Nothing is lost, so there is
     * nothing for the degradation report to say.
     */
    it('keeps an unresolvable reference as its literal source, with no warning', async () => {
      const { blocks, warnings } = await markdownToBlocksWithReport('[the docs][missing]');

      expect(blocks).toHaveLength(1);
      expect(blocks[0].type).toBe('paragraph');
      expect(blocks[0].data.text).toBe('[the docs][missing]');
      expect(warnings).toEqual([]);
    });
  });
});

describe('markdownToBlocksWithReport', () => {
  it('returns the same blocks as markdownToBlocks', async () => {
    const md = '# Title\n\nBody with **bold**.';
    /** Ids are minted from the clock, so two runs never share them. */
    const withoutIds = (blocks: OutputBlockData[]): unknown[] =>
      blocks.map(({ id: _id, ...rest }) => rest);

    const { blocks } = await markdownToBlocksWithReport(md);

    expect(withoutIds(blocks)).toEqual(withoutIds(await markdownToBlocks(md)));
  });

  it('reports nothing for Markdown that imports losslessly', async () => {
    const { warnings } = await markdownToBlocksWithReport('# Title\n\n- one\n- two');

    expect(warnings).toEqual([]);
  });

  /**
   * Blok has no raw-HTML block, so markup written into Markdown is escaped and
   * stored as literal text. That is the right fallback — it never executes —
   * but it is silent, and a client that round-trips through Markdown would
   * otherwise not learn its `<div>` became visible characters.
   */
  it('reports block-level HTML escaped into a paragraph', async () => {
    const { blocks, warnings } = await markdownToSegmentBlocksWithReport('<div class="note">hi</div>');

    expect(blocks[0].type).toBe('paragraph');
    expect(blocks[0].data.text).toEqual([{ text: '<div class="note">hi</div>' }]);
    expect(warnings).toEqual([
      { construct: 'html', action: 'degraded', detail: expect.stringContaining('escaped') },
    ]);
  });

  it('reports inline HTML too, once per run of markup', async () => {
    const { warnings } = await markdownToBlocksWithReport('Text with <b>inline</b> markup.');

    expect(warnings).toHaveLength(2);
    expect(warnings.every((warning) => warning.construct === 'html')).toBe(true);
  });
});

/**
 * The math extensions are loaded only when the source looks like it carries
 * math. A price range trips a naive `$...$` gate, and once the extension is on,
 * `$5-$10` parses as inline math and the paragraph is torn into a latex code
 * block plus two paragraph fragments — silently, at full fidelity.
 */
describe('markdownToBlocks — currency is not math', () => {
  it.each([
    ['цена $5-$10 за штуку'],
    ['цена $5 - $10 за штуку'],
    ['from $1,000-$2,000 per unit'],
    ['Cost: $5 to $10'],
    ['I have $50 and $30'],
    ['costs $5'],
    ['$5,$6 each'],
    ['Plans: $5/$month'],
    ['$5-$10'],
    ['$5 and $10'],
    ['$5,$6'],
    ['from $5k-$10k a year'],
  ])('keeps %s as one plain paragraph', async (md) => {
    const { blocks, warnings } = await markdownToBlocksWithReport(md);

    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe('paragraph');
    expect(blocks[0].data.text).toBe(md);
    expect(warnings).toEqual([]);
  });

  it('keeps prices as text in a document that also holds real math', async () => {
    const blocks = await markdownToBlocks('Plans: $5/$month or $5 and $10.\n\nArea $x^2$ here.');

    expect(blocks[0]).toMatchObject({ type: 'paragraph', data: { text: 'Plans: $5/$month or $5 and $10.' } });
    expect(blocks.filter(b => b.type === 'code').map(b => b.data.code)).toEqual(['x^2']);
  });

  it('finds the real math after a price in the same paragraph', async () => {
    const blocks = await markdownToBlocks('costs $5 and later $x^2$');

    expect(blocks.map(b => [b.type, b.data.text ?? b.data.code])).toEqual([
      ['paragraph', 'costs $5 and later'],
      ['code', 'x^2'],
    ]);
  });

  it('reads a padded $ x $ as text, not math', async () => {
    const blocks = await markdownToBlocks('Area $x^2$ and $ y $ here.');

    expect(blocks.filter(b => b.type === 'code').map(b => b.data.code)).toEqual(['x^2']);
  });

  it('still parses genuine inline math', async () => {
    const blocks = await markdownToBlocks('The equation $E = mc^2$ is famous.');

    expect(blocks.map(b => b.type)).toEqual(['paragraph', 'code', 'paragraph']);
    expect(blocks[1].data).toMatchObject({ code: 'E = mc^2', language: 'latex' });
  });

  it('parses inline math that opens on a digit', async () => {
    const blocks = await markdownToBlocks('Area $2x$ here.');

    expect(blocks[1]).toMatchObject({ type: 'code', data: { code: '2x', language: 'latex' } });
  });

  it('still parses a short inline math span', async () => {
    const blocks = await markdownToBlocks('Index $x_i$ here.');

    expect(blocks[1]).toMatchObject({ type: 'code', data: { code: 'x_i', language: 'latex' } });
  });

  it('still parses display math', async () => {
    const blocks = await markdownToBlocks('$$\\int_0^1 x\\,dx$$');

    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ type: 'code', data: { language: 'latex' } });
  });

  it('reports the paragraph split when inline math does fire', async () => {
    const { warnings } = await markdownToBlocksWithReport('The equation $E = mc^2$ is famous.');

    expect(warnings).toEqual([
      { construct: 'inlineMath', action: 'degraded', detail: expect.stringContaining('paragraph') },
    ]);
  });

  it.each([
    ['a list item', '- a $x$ b', 'list'],
    ['a nested list item', '- a\n  - b $x$ c', 'list'],
    ['a quote', '> a $x$ b', 'quote'],
    ['emphasis', 'a *b $x$* c', 'paragraph'],
    ['a link', '[l $x$](https://e.test)', 'paragraph'],
  ])('keeps math inline in %s and reports nothing', async (_where, md, type) => {
    const { blocks, warnings } = await markdownToSegmentBlocksWithReport(md);

    expect(warnings).toEqual([]);
    expect(blocks.find(b => b.type === type && JSON.stringify(b.data.text).includes('equation'))).toBeDefined();
  });

  it.each([
    ['a list item\'s second paragraph', '- a\n\n  b $x$ c'],
    ['an alert', '> [!NOTE]\n> a $x$ b'],
  ])('still reports the split in %s, where the paragraph does split', async (_where, md) => {
    const { blocks, warnings } = await markdownToSegmentBlocksWithReport(md);

    expect(blocks.some(b => b.type === 'code' && b.data.language === 'latex')).toBe(true);
    expect(warnings).toEqual([
      { construct: 'inlineMath', action: 'degraded', detail: expect.stringContaining('paragraph') },
    ]);
  });
});

describe('markdownToBlocks — inline math in a table cell', () => {
  it('becomes an equation mark holding the escaped source', async () => {
    const blocks = await markdownToSegmentBlocks('| a |\n| --- |\n| $a<b & "c"$ |');
    const cells = blocks.filter(b => b.type === 'paragraph');

    expect(cells[1]?.data.text).toEqual([{ embed: { equation: { expression: 'a<b & "c"' } } }]);
  });

  it('is not reported as degraded', async () => {
    const { warnings } = await markdownToBlocksWithReport('| a |\n| --- |\n| $x^2$ |');

    expect(warnings).toEqual([]);
  });
});

describe('markdownToBlocks — table column alignment', () => {
  it('sets each cell\'s placement from its column, header row included', async () => {
    const blocks = await markdownToBlocks('| a | b | c | d |\n| :--- | :---: | ---: | --- |\n| 1 | 2 | 3 | 4 | 5 |');
    const content = blocks.find(b => b.type === 'table')?.data.content as Array<Array<{ placement?: string }>>;

    expect(content.map(row => row.map(cell => cell.placement))).toEqual([
      [undefined, 'top-center', 'top-right', undefined],
      [undefined, 'top-center', 'top-right', undefined, undefined],
    ]);
  });
});

/**
 * GFM footnotes have no Blok block. The reference serializes to an empty string
 * and the definition has no handler, so both vanish — and the import still
 * reported full fidelity, which a caller gating on `warnings` reads as "safe to
 * overwrite".
 */
describe('markdownToBlocks — footnotes', () => {
  it('reports the dropped reference and definition', async () => {
    const { warnings } = await markdownToBlocksWithReport('Text[^1] here.\n\n[^1]: The note body.');

    expect(warnings).toEqual([
      { construct: 'footnoteReference', action: 'dropped', detail: expect.any(String) },
      { construct: 'footnoteDefinition', action: 'dropped', detail: expect.any(String) },
    ]);
  });
});

/**
 * The sanitizer refuses a script-capable scheme, which is right — but it did it
 * silently, so an import that lost an image or a link's target still reported
 * full fidelity.
 */
describe('markdownToBlocks — unsafe URL schemes', () => {
  it('reports an image dropped for its scheme', async () => {
    const { blocks, warnings } = await markdownToBlocksWithReport('![evil](javascript:alert(1))');

    expect(blocks[0]).toMatchObject({ type: 'paragraph', data: { text: '' } });
    expect(warnings).toEqual([
      { construct: 'image',
        action: 'dropped',
        detail: 'javascript: is not an allowed scheme; the image was removed' },
    ]);
  });

  it('reports a link whose target was dropped for its scheme', async () => {
    const { blocks, warnings } = await markdownToBlocksWithReport('[evil](javascript:alert(1))');

    expect(blocks[0]).toMatchObject({ type: 'paragraph', data: { text: 'evil' } });
    expect(warnings).toEqual([
      { construct: 'link',
        action: 'degraded',
        detail: 'javascript: is not an allowed scheme; the link target was removed' },
    ]);
  });

  it('reports an image dropped for an executable data: media type', async () => {
    const { warnings } = await markdownToBlocksWithReport('![x](data:text/xml,<svg/>)');

    expect(warnings).toEqual([
      { construct: 'image', action: 'dropped', detail: expect.stringContaining('data:') },
    ]);
  });

  it('stays silent on safe URLs', async () => {
    const { warnings } = await markdownToBlocksWithReport(
      '[ok](https://a.b) ![i](https://a.b/i.png)\n\n[rel](./page.md) ![d](data:image/png;base64,AA==)\n\n[anchor](#here) [mail](mailto:a@b.c)'
    );

    expect(warnings).toEqual([]);
  });
});

describe('markdownToBlocks with title: true', () => {
  it('lifts a leading # heading into title and an emoji icon', async () => {
    const result = await markdownToSegmentBlocksWithReport('# 🚀 Plan\n\nBody', { title: true });

    expect(result.title).toBe('Plan');
    expect(result.icon).toEqual({ type: 'emoji', value: '🚀' });
    expect(result.blocks.map((block) => block.type)).toEqual(['paragraph']);
    expect(result.warnings).toEqual([]);
  });

  it('lifts a title with no icon', async () => {
    const result = await markdownToSegmentBlocksWithReport('# Plan *now*\n\nBody', { title: true });

    expect(result.title).toBe('Plan now');
    expect(result).not.toHaveProperty('icon');
  });

  it('reports the marks a lifted title loses', async () => {
    const marked = await markdownToSegmentBlocksWithReport('# **Plan**\n\nBody', { title: true });
    const plain = await markdownToSegmentBlocksWithReport('# 🚀 Plan\n\nBody', { title: true });

    expect(marked.title).toBe('Plan');
    expect(marked.warnings).toEqual([{
      construct: 'heading',
      action: 'degraded',
      detail: 'The page title is plain text, so the formatting in the leading heading is dropped',
    }]);
    expect(plain.warnings).toEqual([]);
  });

  it('counts only a leading emoji followed by a space as the icon', async () => {
    const glued = await markdownToSegmentBlocksWithReport('# 🚀Plan', { title: true });
    const word = await markdownToSegmentBlocksWithReport('# Go 🚀 now', { title: true });
    const flag = await markdownToSegmentBlocksWithReport('# 🇫🇷 Paris', { title: true });
    const family = await markdownToSegmentBlocksWithReport('# 👨‍👩‍👧 Home', { title: true });
    const copyright = await markdownToSegmentBlocksWithReport('# © 2026 Report', { title: true });

    expect(glued).toMatchObject({ title: '🚀Plan' });
    expect(glued).not.toHaveProperty('icon');
    expect(word).toMatchObject({ title: 'Go 🚀 now' });
    expect(word).not.toHaveProperty('icon');
    expect(flag).toMatchObject({ title: 'Paris', icon: { type: 'emoji', value: '🇫🇷' } });
    expect(family).toMatchObject({ title: 'Home', icon: { type: 'emoji', value: '👨‍👩‍👧' } });
    expect(copyright).toMatchObject({ title: '© 2026 Report' });
    expect(copyright).not.toHaveProperty('icon');
  });

  it('drops the lifted heading from the plain variant', async () => {
    const blocks = await markdownToSegmentBlocks('# 🚀 Plan\n\nBody', { title: true });

    expect(blocks.map((block) => block.type)).toEqual(['paragraph']);
  });

  it('does not lift a non-leading # or a leading ##', async () => {
    const later = await markdownToSegmentBlocksWithReport('Intro\n\n# Plan', { title: true });
    const second = await markdownToSegmentBlocksWithReport('## Plan\n\nBody', { title: true });

    expect(later).not.toHaveProperty('title');
    expect(later.blocks.map((block) => block.type)).toEqual(['paragraph', 'header']);
    expect(second).not.toHaveProperty('title');
    expect(second.blocks.map((block) => block.type)).toEqual(['header', 'paragraph']);
  });

  it('leaves every result unchanged without the option', async () => {
    const md = '# 🚀 Plan\n\nBody';
    const result = await markdownToSegmentBlocksWithReport(md);

    expect(Object.keys(result).sort()).toEqual(['blocks', 'warnings']);
    expect(result.blocks.map((block) => block.type)).toEqual(['header', 'paragraph']);
    const off = await markdownToSegmentBlocksWithReport(md, { title: false });

    expect(Object.keys(off).sort()).toEqual(['blocks', 'warnings']);
    expect(off.blocks.map(({ id: _id, ...block }) => block)).toEqual(result.blocks.map(({ id: _id, ...block }) => block));
  });

  it('round-trips the title through blocksToMarkdown', async () => {
    const data: OutputData = {
      title: 'Plan *x* #',
      icon: { type: 'emoji', value: '🚀' },
      blocks: [
        { type: 'paragraph', data: { text: 'Body' } },
        { type: 'header', data: { text: 'Part', level: 2 } },
      ],
    };
    const result = await markdownToSegmentBlocksWithReport(blocksToMarkdown(data, { title: true }), { title: true });

    expect(result.title).toBe('Plan *x* #');
    expect(result.icon).toEqual({ type: 'emoji', value: '🚀' });
    expect(result.blocks).toHaveLength(2);
  });
});

describe('markdownToBlocks with large input', () => {
  // The paste path splits each soft line into its own node; spreading ~400k
  // of them into one call overflows the stack.
  it('reads a paragraph of 200k soft lines on the paste path', async () => {
    const config: InternalMarkdownImportConfig = { softBreaks: true };
    const blocks = await markdownToSegmentBlocks('a\n'.repeat(200_000), config);

    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe('paragraph');
  }, 60_000);
});


describe('SVG data: images', () => {
  it('keeps a data:image/svg+xml image as an image block', async () => {
    const url = 'data:image/svg+xml;base64,PHN2Zy8+';
    const { blocks, warnings } = await markdownToBlocksWithReport(`![x](${url})`);

    expect(warnings).toEqual([]);
    expect(JSON.stringify(blocks)).toContain(url);
  });
});

describe('image round trip through Markdown', () => {
  /** The `![…]` slot is alt text, so it must not come back as a visible caption. */
  it('brings an alt-only image back with no caption', async () => {
    const markdown = blocksToMarkdown({ blocks: [{ type: 'image', data: { url: 'https://img.com/pic.png', alt: 'A cat' } }] });
    const blocks = await markdownToBlocks(markdown);

    expect(blocks[0].data).toEqual({ url: 'https://img.com/pic.png', alt: 'A cat' });
  });

  it('does not turn the alt into the caption of an image that had another caption', async () => {
    const markdown = blocksToMarkdown({ blocks: [{ type: 'image', data: { url: 'https://img.com/pic.png', alt: 'A cat', caption: 'My cat' } }] });
    const blocks = await markdownToBlocks(markdown);

    expect(blocks[0].data).not.toHaveProperty('caption');
    expect(blocks[0].data).toMatchObject({ alt: 'A cat' });
  });
});

describe('markdownToBlocks with pageIdFromHref', () => {
  const config: InternalMarkdownImportConfig = {
    htmlText: true,
    pageIdFromHref: (url, text) => (url === 'https://workspace.test/pages/roadmap' && text === 'Roadmap' ? 'roadmap' : undefined),
  };

  it('writes a link the callback names as its mention, inline and by reference', async () => {
    const md = '**[Roadmap](https://workspace.test/pages/roadmap)** and [Roadmap][r] and [ref][r] and [other](https://other.test/)\n\n[r]: https://workspace.test/pages/roadmap';
    const blocks = await markdownToSegmentBlocks(md, config);

    expect(blocks.map((block) => block.data.text)).toEqual([
      '<strong><a data-blok-page-id="roadmap">Page</a></strong> and <a data-blok-page-id="roadmap">Page</a> and <a href="https://workspace.test/pages/roadmap" target="_blank" rel="noopener noreferrer nofollow">ref</a> and <a href="https://other.test/" target="_blank" rel="noopener noreferrer nofollow">other</a>',
    ]);
  });

  it('hands the callback a soft line break in link text as a space', async () => {
    const seen: string[] = [];
    const collect: InternalMarkdownImportConfig = {
      htmlText: true,
      softBreaks: true,
      pageIdFromHref: (_url, text) => {
        seen.push(text);

        return undefined;
      },
    };

    await markdownToSegmentBlocks('[Road\nmap](https://workspace.test/pages/roadmap)', collect);

    expect(seen).toEqual(['Road map']);
  });

  it('hands the callback the link\'s plain text, marks dropped', async () => {
    const seen: Array<[string, string]> = [];

    const collect: InternalMarkdownImportConfig = {
      htmlText: true,
      pageIdFromHref: (url, text) => {
        seen.push([url, text]);

        return undefined;
      },
    };

    await markdownToSegmentBlocks('[**Road**map](https://workspace.test/pages/roadmap) and <https://workspace.test/pages/x>', collect);

    expect(seen).toEqual([
      ['https://workspace.test/pages/roadmap', 'Roadmap'],
      ['https://workspace.test/pages/x', 'https://workspace.test/pages/x'],
    ]);
  });
});

describe('markdownToBlocks — nested lists are a tree', () => {
  const shape = (blocks: OutputBlockData[]): Array<{ text: unknown; parent?: string; content?: string[] }> => {
    const index = new Map(blocks.map((block, i) => [block.id, i]));

    return blocks.map((block) => ({
      text: block.data.text ?? block.data.code,
      ...(block.parent !== undefined && { parent: `#${index.get(block.parent)}` }),
      ...(block.content !== undefined && { content: block.content.map((id) => `#${index.get(id)}`) }),
    }));
  };

  it('hangs each nested item under its parent item, and the parent lists it in content', async () => {
    const blocks = await markdownToBlocks('- a\n  - b\n    - c\n  - d\n- e');

    expect(shape(blocks)).toStrictEqual([
      { text: 'a', content: ['#1', '#3'] },
      { text: 'b', parent: '#0', content: ['#2'] },
      { text: 'c', parent: '#1' },
      { text: 'd', parent: '#0' },
      { text: 'e' },
    ]);
    expect(blocks.map((block) => block.data.depth)).toStrictEqual([0, 1, 2, 1, 0]);
  });

  it('hangs a code block and a second paragraph in an item under that item, before its nested list', async () => {
    const blocks = await markdownToBlocks('- a\n\n  more\n\n  ```\n  x\n  ```\n\n  - b');

    expect(shape(blocks)).toStrictEqual([
      { text: 'a', content: ['#1', '#2', '#3'] },
      { text: 'more', parent: '#0' },
      { text: 'x', parent: '#0' },
      { text: 'b', parent: '#0' },
    ]);
  });

  it('keeps a callout body under the callout when the callout sits in an item', async () => {
    const blocks = await markdownToBlocks('- a\n\n  > [!NOTE]\n  > inside');

    expect(blocks.map((block) => block.type)).toStrictEqual(['list', 'callout', 'paragraph']);
    expect(blocks[1].parent).toBe(blocks[0].id);
    expect(blocks[0].content).toStrictEqual([blocks[1].id]);
    expect(blocks[2].parent).toBe(blocks[1].id);
  });

  it('gives a list inside a quote inside an item the depth of its place in the tree', async () => {
    const blocks = await markdownToBlocks('- a\n\n  > q\n  >\n  > - b');
    const b = blocks.find((block) => block.data.text === 'b');

    expect(b?.parent).toBe(blocks[0].id);
    expect(b?.data.depth).toBe(1);
  });
});

describe('block ids', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('differ between two conversions made at the same moment', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1);
    const both = [...await markdownToBlocks('# one\n\ntwo'), ...await markdownToBlocks('# one\n\ntwo')];

    expect(new Set(both.map(({ id }) => id)).size).toBe(4);
  });
});
