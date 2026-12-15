// @vitest-environment node
import { readFile } from 'fs/promises';

import { describe, expect, it } from 'vitest';

import { ALL_STATIC_CLASSES, classesFor } from '../../../src/shared/tool-classes';
import { HEADER_READ_ONLY_TOGGLE_CLASS, headerClasses } from '../../../src/shared/tool-classes/header';
import {
  LIST_CHECKBOX_CLASSES,
  LIST_CHECKED_CLASSES,
  LIST_CHECKLIST_CONTENT_CLASSES,
  LIST_INDENT_PER_LEVEL,
  LIST_ITEM_CLASSES,
} from '../../../src/shared/tool-classes/list';
import {
  PAGE_FALLBACK_ICON,
  PAGE_LOCK_ICON,
  PAGE_ICON_CLASSES,
  PAGE_LINK_CLASSES,
  PAGE_LINK_INK_CLASSES,
  PAGE_TITLE_CLASSES,
  PAGE_TITLE_MUTED_CLASSES,
  PAGE_WRAPPER_CLASSES,
} from '../../../src/shared/tool-classes/page';
import { PARAGRAPH_CLASSES } from '../../../src/shared/tool-classes/paragraph';
import { quoteClasses } from '../../../src/shared/tool-classes/quote';
import { isInstrumented } from '../helpers/instrumented';

/**
 * These modules are the single source of truth for the presentational classes
 * that both the editor's tools and the view's emitters stamp. The node
 * environment is deliberate: they must be importable without a DOM, since the
 * view renders server-side.
 */
describe('shared tool classes', () => {
  describe('paragraph', () => {
    it('carries the base block class and its typography', () => {
      expect(PARAGRAPH_CLASSES).toContain('blok-block');
      expect(PARAGRAPH_CLASSES).toContain('leading-[1.5]');
    });

    it('omits edit-only placeholder and focus-ring classes', () => {
      expect(PARAGRAPH_CLASSES).not.toContain('outline-hidden');
      expect(PARAGRAPH_CLASSES.some((cls) => cls.includes('placeholder'))).toBe(false);
    });
  });

  describe('header', () => {
    it('routes padding through the public block-padding tokens', () => {
      expect(headerClasses(1)).toContain('pt-[var(--blok-block-padding-top,7px)]');
    });

    it('varies typography by level', () => {
      expect(headerClasses(1)).not.toEqual(headerClasses(3));
      expect(headerClasses(1)).toContain('text-3xl');
      expect(headerClasses(3)).toContain('text-xl');
    });

    it('falls back to level 1 typography for an out-of-range level', () => {
      expect(headerClasses(99)).toEqual(headerClasses(1));
      expect(headerClasses(0)).toEqual(headerClasses(1));
    });

    it('reserves arrow room only for toggleable headings', () => {
      expect(headerClasses(2, true)).toContain('ps-7');
      expect(headerClasses(2, false)).not.toContain('ps-7');
    });

    it.skipIf(isInstrumented())('is the single source for the tool level config', async () => {
      /**
       * Header.DEFAULT_LEVELS builds its `styles` strings from
       * HEADER_LEVEL_CLASSES. If someone reintroduces literals there, the
       * editor and the view can disagree about what an H3 looks like.
       */
      const source = await readFile(
        new URL('../../../src/tools/header/index.ts', import.meta.url),
        'utf-8'
      );

      expect(source).not.toMatch(/styles: 'text-(?:xs|sm|base|lg|xl|\dxl)/);
      expect(source).toContain('HEADER_LEVEL_CLASSES[1].join(\' \')');
    });
  });

  describe('quote', () => {
    it('adds the large modifier only for size large', () => {
      // The bare `text-[1.2em]` became a host font-size hook keeping 1.2em as
      // its fallback; block-font-size-tokens.test.ts pins the token itself.
      const largeSize = 'text-[length:var(--blok-quote-large-font-size,1.2em)]';

      expect(quoteClasses('large')).toContain(largeSize);
      expect(quoteClasses('default')).not.toContain(largeSize);
    });

    it('keeps blok-block first so its padding overrides win by source order', () => {
      expect(quoteClasses('default')[0]).toBe('blok-block');
    });
  });

  describe('relocated tool constants', () => {
    it.each([
      ['code'],
      ['callout'],
      ['toggle'],
      ['divider'],
      ['spacer'],
    ])('%s resolves a non-empty class list', (tool) => {
      expect(classesFor(tool, {}).length).toBeGreaterThan(0);
    });

    it('excludes Tailwind group markers, which only drive edit-chrome hover rules', () => {
      expect(classesFor('code', {})).not.toContain('group/code');
      expect(classesFor('spacer', {})).not.toContain('group/spacer');
    });

    it('excludes the toggle focus-ring suppression', () => {
      expect(classesFor('toggle', {})).not.toContain('outline-hidden');
    });

    /**
     * The tools' own `*_STYLES` constants must DERIVE from the shared arrays.
     * A second literal copy would drift silently — the class-parity harness only
     * catches divergence once a fixture exercises it.
     */
    it('keeps the tool constants derived from the shared source, not copied', async () => {
      const [codeShared, codeTool] = await Promise.all([
        import('../../../src/shared/tool-classes/code'),
        import('../../../src/tools/code/constants'),
      ]);

      expect(codeTool.CARD_STYLES).toBe([...codeShared.CODE_CARD_CLASSES, 'rounded-ss-none'].join(' '));

      const [calloutShared, calloutTool] = await Promise.all([
        import('../../../src/shared/tool-classes/callout'),
        import('../../../src/tools/callout/constants'),
      ]);

      expect(calloutTool.WRAPPER_STYLES).toBe(calloutShared.CALLOUT_WRAPPER_CLASSES.join(' '));
      expect(calloutTool.CHILDREN_STYLES).toBe(calloutShared.CALLOUT_CHILDREN_CLASSES.join(' '));

      const [toggleShared, toggleTool] = await Promise.all([
        import('../../../src/shared/tool-classes/toggle'),
        import('../../../src/tools/toggle/constants'),
      ]);

      expect(toggleTool.BASE_STYLES).toBe(['outline-hidden', ...toggleShared.TOGGLE_WRAPPER_CLASSES].join(' '));
    });
  });

  describe('list', () => {
    it('puts the block classes on the item, since each item IS a block', () => {
      expect(classesFor('list', {})).toEqual(LIST_ITEM_CLASSES);
      expect(LIST_ITEM_CLASSES).toContain('ps-[var(--_blok-list-pad,0px)]');
    });

    it('does not vary classes by depth — indentation is not class-driven', () => {
      /**
       * The editor indents with an inline `margin-left: depth * 32px`; the view
       * nests `<ul>`/`<ol>`. Neither uses a depth class, so a depth-varying class
       * factory would be fiction. LIST_INDENT_PER_LEVEL exists so the generated
       * stylesheet can give the nested lists the SAME step.
       */
      expect(classesFor('list', { depth: 0 })).toEqual(classesFor('list', { depth: 3 }));
      expect(LIST_INDENT_PER_LEVEL).toBe(32);
    });

    it('gives checklists their own content classes, without min-w-0', () => {
      expect(LIST_CHECKLIST_CONTENT_CLASSES).not.toContain('min-w-0');
      expect(LIST_CHECKLIST_CONTENT_CLASSES).toContain('leading-[1.5]');
    });

    it('keeps an empty to-do one line tall when it cannot be edited, as Notion does', () => {
      expect(LIST_CHECKLIST_CONTENT_CLASSES).toContain('min-h-[1.5em]');
    });

    it('fades a checked item to 0.7, as Notion does in both themes', () => {
      expect(LIST_CHECKED_CLASSES).toEqual(['line-through', 'opacity-70']);
    });

    it('draws a 16px box, 4px past the paragraph edge, with the text still 30px in', () => {
      expect(LIST_CHECKBOX_CLASSES).toEqual(expect.arrayContaining(['w-4', 'h-4', 'ms-1', 'me-2.5']));
      expect(LIST_CHECKBOX_CLASSES).not.toContain('w-5');
      expect(LIST_CHECKBOX_CLASSES).not.toContain('h-5');
    });

    /**
     * REGRESSION: the checkbox carried a hardcoded `mt-0.5` (2px), which only
     * centres the 20px box on a 24px line box — i.e. at font-size 16px alone.
     * The row's font size is host-settable (the list tool's `itemSize` config
     * writes it inline), so at any other size the checkbox drifted off the
     * text's centre — 9px at itemSize 28px.
     */
    it('centres the checkbox with a formula, not an offset tuned for one font size', () => {
      const topMargin = LIST_CHECKBOX_CLASSES.find(cls => cls.startsWith('mt-'));

      expect(topMargin).toBe('mt-[calc((1.5em_-_1rem)/2)]');
      /** 1.5em is the content cell's line box; 1rem is the checkbox's own h-4 (Notion's 16px box). */
      expect(LIST_CHECKLIST_CONTENT_CLASSES).toContain('leading-[1.5]');
      expect(LIST_CHECKBOX_CLASSES).toContain('h-4');
      expect(LIST_CHECKBOX_CLASSES).toContain('w-4');
    });

    it('is the single source for the tool indent constants', async () => {
      const listTool = await import('../../../src/tools/list/constants');

      expect(listTool.INDENT_PER_LEVEL).toBe(LIST_INDENT_PER_LEVEL);
      expect(listTool.CHECKBOX_STYLES).toBe(LIST_CHECKBOX_CLASSES.join(' '));
    });
  });

  /**
   * The card is an `<a>` inside the block holder, whose `[&_a]:text-link` and
   * `[&_a]:underline` (a class plus a type selector) outrank any plain utility
   * on the anchor. Only `!important` lets the card keep neutral ink.
   */
  describe('page', () => {
    it('stamps the wrapper spacing on the block root', () => {
      expect(classesFor('page', {})).toEqual(PAGE_WRAPPER_CLASSES);
    });

    it('overrides the holder link colour and underline with important utilities', () => {
      expect(PAGE_LINK_CLASSES).toContain('no-underline!');
      expect(PAGE_LINK_INK_CLASSES).toEqual(['text-text-primary!']);
    });

    it('never paints the card as a blue link', () => {
      const all = [...PAGE_WRAPPER_CLASSES, ...PAGE_LINK_CLASSES, ...PAGE_LINK_INK_CLASSES, ...PAGE_ICON_CLASSES, ...PAGE_TITLE_CLASSES, ...PAGE_TITLE_MUTED_CLASSES];

      expect(all.filter((cls) => /link|blue/.test(cls))).toEqual([]);
    });

    it('keeps the soft underline on the title', () => {
      expect(PAGE_TITLE_CLASSES).toEqual(expect.arrayContaining(['border-b', '[border-color:var(--blok-border-primary)]']));
    });

    it('reaches the generated stylesheet input', () => {
      const all = [...PAGE_WRAPPER_CLASSES, ...PAGE_LINK_CLASSES, ...PAGE_LINK_INK_CLASSES, ...PAGE_ICON_CLASSES, ...PAGE_TITLE_CLASSES, ...PAGE_TITLE_MUTED_CLASSES];

      expect(all.filter((cls) => !ALL_STATIC_CLASSES.includes(cls))).toEqual([]);
    });

    it('keeps the tool constants derived from the shared source, not copied', async () => {
      const tool = await import('../../../src/tools/page/constants');
      const words = (value: string): string[] => value.split(' ');

      expect(tool.PAGE_WRAPPER_CLASSES).toBe(PAGE_WRAPPER_CLASSES.join(' '));
      expect(words(tool.PAGE_LINK_CLASSES)).toEqual(expect.arrayContaining([...PAGE_LINK_CLASSES]));
      expect(words(tool.PAGE_LINK_ENABLED_CLASSES)).toEqual(expect.arrayContaining([...PAGE_LINK_INK_CLASSES]));
      expect(tool.PAGE_ICON_CLASSES).toBe(PAGE_ICON_CLASSES.join(' '));
      expect(tool.PAGE_TITLE_CLASSES).toBe(PAGE_TITLE_CLASSES.join(' '));
      expect(tool.PAGE_TITLE_MUTED_CLASSES).toBe(PAGE_TITLE_MUTED_CLASSES.join(' '));
    });

    // The icon README's one exception (USER, 2026-12-16): Notion's page sheet is 19.8px in its
    // 24px icon box, so this svg alone takes a size between the true sizes.
    it('shows the page sheet at Notion\'s 19.8px, its one named size exception', () => {
      expect(PAGE_ICON_CLASSES).toContain('[&>[data-blok-page-sheet]]:size-[19.8px]');
      expect(PAGE_ICON_CLASSES).toContain('[&>svg]:size-6');
      expect(PAGE_ICON_CLASSES.filter((name) => name.startsWith('[&>svg]:size-'))).toHaveLength(1);
    });

    it('falls back to the same drawing as the editor\'s IconPage20', async () => {
      const { IconPage20 } = await import('../../../src/components/icons');

      expect(PAGE_FALLBACK_ICON).toBe(IconPage20);
    });

    it('draws a locked page with the same lock as the editor\'s IconLock20', async () => {
      const { IconLock20 } = await import('../../../src/components/icons');

      expect(PAGE_LOCK_ICON).toBe(IconLock20);
    });

    it('keeps a missing page muted in the editor, not link blue', async () => {
      const tool = await import('../../../src/tools/page/constants');

      expect(tool.PAGE_LINK_DISABLED_CLASSES.split(' ')).toContain('text-text-secondary!');
    });
  });

  describe('classesFor', () => {
    it('resolves classes by tool type', () => {
      expect(classesFor('paragraph', {})).toEqual(PARAGRAPH_CLASSES);
    });

    it('returns an empty list for an unknown tool rather than throwing', () => {
      expect(classesFor('not-a-tool', {})).toEqual([]);
    });

    it('dispatches data-dependent tools through their factory', () => {
      expect(classesFor('header', { level: 2 })).toEqual(headerClasses(2));
      // A view is read-only, where a toggle heading shows the pointer.
      expect(classesFor('header', { level: 2, isToggleable: true })).toEqual([...headerClasses(2, true), HEADER_READ_ONLY_TOGGLE_CLASS]);
      expect(classesFor('quote', { size: 'large' })).toEqual(quoteClasses('large'));
    });

    it('tolerates missing or wrongly-typed data fields', () => {
      /** Saved documents are wire data; a viewer must never throw on a malformed block. */
      expect(classesFor('header', {})).toEqual(headerClasses(1));
      expect(classesFor('header', { level: 'two' })).toEqual(headerClasses(1));
      expect(classesFor('quote', {})).toEqual(quoteClasses('default'));
      expect(classesFor('quote', { size: 42 })).toEqual(quoteClasses('default'));
    });
  });

  describe('ALL_STATIC_CLASSES', () => {
    it('is deduped and sorted so generated output is stable', () => {
      expect(ALL_STATIC_CLASSES).toEqual([...new Set(ALL_STATIC_CLASSES)].sort());
    });

    it('reaches every tool module', () => {
      expect(ALL_STATIC_CLASSES).toContain('blok-block');
    });

    it('contains no edit-only classes, which would bloat the generated stylesheet', () => {
      expect(ALL_STATIC_CLASSES.some((cls) => cls.includes(':before:'))).toBe(false);
      expect(ALL_STATIC_CLASSES).not.toContain('outline-hidden');
    });
  });
});
