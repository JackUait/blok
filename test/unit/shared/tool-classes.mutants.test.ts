import { describe, it, expect } from 'vitest';

import { CALLOUT_CHILDREN_CLASSES, CALLOUT_WRAPPER_CLASSES } from '../../../src/shared/tool-classes/callout';
import { CODE_AREA_CLASSES, CODE_CAPTIONED_AREA_CLASSES, CODE_CARD_CLASSES, CODE_FILENAME_CLASSES, CODE_HEADER_CLASSES, CODE_WRAPPER_CLASSES } from '../../../src/shared/tool-classes/code';
import { DIVIDER_WRAPPER_CLASSES, DIVIDER_RULE_CLASSES } from '../../../src/shared/tool-classes/divider';
import { SPACER_WRAPPER_CLASSES } from '../../../src/shared/tool-classes/spacer';
import {
  TOGGLE_WRAPPER_CLASSES,
  TOGGLE_HEADER_ROW_CLASSES,
  TOGGLE_CONTENT_CLASSES,
  TOGGLE_CHILDREN_CLASSES,
} from '../../../src/shared/tool-classes/toggle';

const lists = {
  CALLOUT_WRAPPER_CLASSES,
  CALLOUT_CHILDREN_CLASSES,
  CODE_AREA_CLASSES,
  CODE_WRAPPER_CLASSES,
  DIVIDER_WRAPPER_CLASSES,
  DIVIDER_RULE_CLASSES,
  SPACER_WRAPPER_CLASSES,
  TOGGLE_WRAPPER_CLASSES,
  TOGGLE_HEADER_ROW_CLASSES,
  TOGGLE_CONTENT_CLASSES,
  TOGGLE_CHILDREN_CLASSES,
};

describe('shared tool classes mutants', () => {
  describe('every list', () => {
    it.each(Object.entries(lists))('%s holds only non-empty, unique class names', (_name, classes) => {
      expect(classes.length).toBeGreaterThan(0);
      expect(new Set(classes).size).toBe(classes.length);

      for (const className of classes) {
        expect(className).not.toBe('');
        expect(className).not.toMatch(/\s/);
      }
    });
  });

  describe('callout', () => {
    it('gives the wrapper its full set', () => {
      expect(CALLOUT_WRAPPER_CLASSES).toStrictEqual([
        'text-[length:var(--blok-callout-font-size,var(--blok-paragraph-font-size,inherit))]',
        'rounded-(--blok-radius-block)',
        'mx-[var(--blok-block-padding-inline,2px)]',
        'px-3',
        'pt-[var(--blok-callout-padding-block,12px)]',
        'pb-[var(--blok-callout-padding-block,12px)]',
        'flex',
        'items-start',
        'gap-1.5',
        'relative',
      ]);
    });

    it('gives the children container its full set', () => {
      expect(CALLOUT_CHILDREN_CLASSES).toStrictEqual(['flex-1', 'min-w-0', 'pe-1.5']);
    });

    // The wrapper is the only place the callout scale may be applied: the child
    // paragraph re-declaring it squared any relative value.
    it('declares the callout font-size hook once, falling back to the paragraph one', () => {
      expect(CALLOUT_WRAPPER_CLASSES.filter((name) => name.startsWith('text-[length:'))).toStrictEqual([
        'text-[length:var(--blok-callout-font-size,var(--blok-paragraph-font-size,inherit))]',
      ]);
    });

    // The panel inset is deliberately its own token, not the block rhythm one,
    // so a compact read-only render cannot collapse the card onto its text.
    it('keeps its own padding token rather than the block rhythm one', () => {
      expect(CALLOUT_WRAPPER_CLASSES.filter((name) => /^p[tb]-/.test(name))).toStrictEqual([
        'pt-[var(--blok-callout-padding-block,12px)]',
        'pb-[var(--blok-callout-padding-block,12px)]',
      ]);
    });

    // The card's side inset follows the paragraph's text inset, so the card
    // starts where page text starts, like Notion's.
    it('insets the card by the paragraph text inset', () => {
      expect(CALLOUT_WRAPPER_CLASSES).toContain('mx-[var(--blok-block-padding-inline,2px)]');
    });
  });

  describe('code block', () => {
    it('gives the code area its full set', () => {
      expect(CODE_AREA_CLASSES).toStrictEqual([
        'block',
        'px-4',
        'py-3',
        'font-mono',
        'text-[length:var(--blok-code-font-size,0.875rem)]',
        'leading-relaxed',
        'whitespace-pre-wrap',
        '[tab-size:2]',
        'overflow-x-auto',
        'min-h-[1.5em]',
      ]);
    });

    it('gives the wrapper only the block layout, and the card the box', () => {
      expect(CODE_WRAPPER_CLASSES).toStrictEqual(['flex', 'flex-col', 'mx-(--blok-frame-inset)']);
      expect(CODE_CARD_CLASSES).toStrictEqual([
        'flex',
        'flex-col',
        'rounded-(--blok-radius-block)',
        'border',
        'border-line-code',
        'bg-fill-code',
        'overflow-hidden',
      ]);
    });

    it('separates the view caption from the code with a hairline on the code edge', () => {
      expect(CODE_HEADER_CLASSES).toContain('py-3');
      expect(CODE_CAPTIONED_AREA_CLASSES).toStrictEqual(['border-t', 'border-line-code']);
    });

    it('sets the filename in the code font so it reads as a path', () => {
      expect(CODE_FILENAME_CLASSES).toContain('font-mono');
    });

    it('reads its font size from the host hook, so per-block sizing reaches it', () => {
      expect(CODE_AREA_CLASSES).toContain('text-[length:var(--blok-code-font-size,0.875rem)]');
    });

    it('keeps the monospace font and the wrap behaviour a static render would lose', () => {
      expect(CODE_AREA_CLASSES).toContain('font-mono');
      expect(CODE_AREA_CLASSES).toContain('whitespace-pre-wrap');
      expect(CODE_AREA_CLASSES).toContain('overflow-x-auto');
    });

    it('leaves the editor-only group hook at the call site', () => {
      expect(CODE_WRAPPER_CLASSES).not.toContain('group/code');
      expect(CODE_AREA_CLASSES).not.toContain('outline-hidden');
      expect(CODE_AREA_CLASSES).not.toContain('caret-text-primary');
    });
  });

  describe('divider', () => {
    it('puts the spacing and line box on the wrapper, not the rule', () => {
      expect(DIVIDER_WRAPPER_CLASSES).toStrictEqual(['py-1.5', 'px-0.5', 'leading-[1px]']);
      expect(DIVIDER_RULE_CLASSES).not.toContain('py-1.5');
      expect(DIVIDER_RULE_CLASSES).not.toContain('px-0.5');
    });

    it('draws only a top border, and names the theme variable directly', () => {
      expect(DIVIDER_RULE_CLASSES).toStrictEqual([
        'border-t',
        'border-(--blok-line-overlay)',
        'border-b-0',
        'border-l-0',
        'border-r-0',
      ]);
      expect(DIVIDER_RULE_CLASSES).not.toContain('border-line-overlay');
    });
  });

  describe('spacer', () => {
    it('carries no height, because the size is an inline style', () => {
      expect(SPACER_WRAPPER_CLASSES).toStrictEqual(['relative', 'rounded-(--blok-radius-control-lg)']);

      for (const className of SPACER_WRAPPER_CLASSES) {
        expect(className).not.toMatch(/^h-|^min-h-|^max-h-/);
      }
    });

    it('leaves the editor-only group hook at the call site', () => {
      expect(SPACER_WRAPPER_CLASSES).not.toContain('group/spacer');
    });
  });

  describe('toggle', () => {
    // No vertical margin: the holder carries the gap between blocks (block-gaps.css).
    it('gives the wrapper its block padding hooks and no vertical margin', () => {
      expect(TOGGLE_WRAPPER_CLASSES).toStrictEqual([
        'pt-[var(--blok-block-padding-top,7px)]',
        'pb-[var(--blok-block-padding-bottom,7px)]',
      ]);
    });

    it('aligns the arrow to the first line of a wrapping title', () => {
      expect(TOGGLE_HEADER_ROW_CLASSES).toStrictEqual(['flex', 'items-start']);
      expect(TOGGLE_HEADER_ROW_CLASSES).not.toContain('items-center');
    });

    it('lets the title fill the row so the arrow keeps its own column', () => {
      expect(TOGGLE_CONTENT_CLASSES).toStrictEqual([
        'text-[length:var(--blok-toggle-font-size,inherit)]',
        'ps-0.5',
        'leading-[1.5]',
        'flex-1',
        'min-w-0',
      ]);
    });

    it('indents the children container 32px, 2px past the title text, and ends it 6px in', () => {
      expect(TOGGLE_CHILDREN_CLASSES).toStrictEqual(['ps-8', 'pe-1.5']);
    });

    it('leaves the contenteditable focus-ring suppression at the call site', () => {
      expect(TOGGLE_WRAPPER_CLASSES).not.toContain('outline-hidden');
      expect(TOGGLE_CONTENT_CLASSES).not.toContain('outline-hidden');
    });
  });
});
