import { describe, it, expect } from 'vitest';
import { CALLOUT_EMOJI_ATTR } from '../../../../../src/components/modules/paste/callout-emoji-attr';
import { preprocessNotionHtml } from '../../../../../src/components/modules/paste/notion-preprocessor';

describe('preprocessNotionHtml', () => {
  /** Wraps inline HTML in a minimal Notion signature container (bulleted list). */
  const notion = (html: string): string => `<ul class="bulleted-list"><li>${html}</li></ul>`;

  describe('signature detection (no-op safety)', () => {
    it('should return non-Notion HTML unchanged', () => {
      const html = '<p>just a paragraph</p>';

      expect(preprocessNotionHtml(html)).toBe(html);
    });

    it('should return browser-clipboard span HTML unchanged (no Notion signature)', () => {
      /**
       * A bare browser-copied span carries no Notion class signature and must
       * pass through untouched so other paste sources never regress.
       */
      const html = '<span style="color: rgb(0, 0, 0); background-color: rgb(255, 255, 255);">text</span>';

      expect(preprocessNotionHtml(html)).toBe(html);
    });

    it('should rewrite content when a Notion signature is present', () => {
      const html = notion('<del>gone</del>');

      expect(preprocessNotionHtml(html)).not.toBe(html);
    });
  });

  describe('inline marks', () => {
    it('should rewrite <del> to <s> (Blok sanitize allows <s>, strips <del>)', () => {
      const result = preprocessNotionHtml(notion('<del>gone</del>'));

      expect(result).toContain('<s>gone</s>');
      expect(result).not.toContain('<del>');
    });

    it('should rewrite <strike> to <s>', () => {
      const result = preprocessNotionHtml(notion('<strike>gone</strike>'));

      expect(result).toContain('<s>gone</s>');
      expect(result).not.toContain('<strike>');
    });

    it('should preserve the surrounding Notion list markup while rewriting marks', () => {
      const result = preprocessNotionHtml(notion('keep <del>cut</del>'));

      expect(result).toContain('class="bulleted-list"');
      expect(result).toContain('keep <s>cut</s>');
    });
  });

  describe('callouts in the Markdown-like HTML fallback', () => {
    // Notion's current fallback writes a callout as escaped <aside> lines and marks the copy with a notionvc comment.
    const fallback = (body: string): string => `${body}\n<!-- notionvc: 00000000-0000-4000-8000-000000000001 -->`;
    const parse = (html: string): HTMLElement => {
      const host = document.createElement('div');

      host.innerHTML = html;

      return host;
    };

    it('finds the end of a callout with more lines than nested calls fit', () => {
      const html = fallback(`<p>&lt;aside&gt;<br>💡 First</p>${'<p>x</p>'.repeat(15_000)}<p>&lt;/aside&gt;</p>`);

      expect(parse(preprocessNotionHtml(html)).querySelector('aside')?.children).toHaveLength(15_001);
    });

    it('turns the escaped aside run into an aside with the icon and its lines as paragraphs', () => {
      const html = fallback('<p>&lt;aside&gt;<br>\n💡 Callout <strong>box</strong></p>\n<p><a href="https://x.test/p">Leaf</a></p>\n<p>&lt;/aside&gt;</p>');
      const aside = parse(preprocessNotionHtml(html)).querySelector('aside');

      expect(aside?.getAttribute(CALLOUT_EMOJI_ATTR)).toBe('💡');
      expect(aside?.hasAttribute('style')).toBe(false);
      expect(Array.from(aside?.children ?? []).map((child) => child.outerHTML)).toEqual([
        '<p>Callout <strong>box</strong></p>',
        '<p><a href="https://x.test/p">Leaf</a></p>',
      ]);
    });

    it('keeps text around the callout outside it', () => {
      const html = fallback('<p>before</p><p>&lt;aside&gt;<br>🚀 Go</p><p>&lt;/aside&gt;</p><p>after</p>');
      const root = parse(preprocessNotionHtml(html));

      expect(Array.from(root.children).map((child) => child.tagName)).toEqual(['P', 'ASIDE', 'P']);
      expect(root.querySelector('aside')?.getAttribute(CALLOUT_EMOJI_ATTR)).toBe('🚀');
    });

    it('nests a callout inside a callout', () => {
      const html = fallback('<p>&lt;aside&gt;<br>💡 Outer</p><p>&lt;aside&gt;<br>💡 Inner</p><p>&lt;/aside&gt;</p><p>&lt;/aside&gt;</p>');
      const root = parse(preprocessNotionHtml(html));

      expect(root.querySelector('aside > aside > p')?.textContent).toBe('Inner');
      expect(root.querySelector(':scope > aside > p')?.textContent).toBe('Outer');
    });

    it('leaves an unclosed aside line as text', () => {
      const html = fallback('<p>&lt;aside&gt;<br>💡 Never closed</p>');

      expect(parse(preprocessNotionHtml(html)).querySelector('aside')).toBeNull();
    });

    it('leaves escaped aside text alone when the copy is not from Notion', () => {
      const html = '<p>&lt;aside&gt;<br>💡 Text</p><p>&lt;/aside&gt;</p>';

      expect(preprocessNotionHtml(html)).toBe(html);
    });
  });
});

