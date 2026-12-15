import { describe, it, expect, vi } from 'vitest';
import { PLACEHOLDER_CLASSES, PLACEHOLDER_FOCUS_ONLY_CLASSES } from '../../../../src/components/utils/placeholder';
import {
  buildListItem,
  buildWrapper,
  buildStandardContent,
  buildChecklistContent,
  buildSemanticListHtml,
  createMarker,
  getBulletCharacter,
  LIST_TEST_IDS,
  type DOMBuilderContext,
} from '../../../../src/tools/list/dom-builder';

const createContext = (overrides: Partial<DOMBuilderContext> = {}): DOMBuilderContext => ({
  data: { text: 'Test', style: 'unordered', checked: false, depth: 0 },
  readOnly: false,
  placeholder: 'List item',
  ...overrides,
});

describe('dom-builder', () => {
  describe('buildWrapper', () => {
    it('creates wrapper with correct attributes', () => {
      const context = createContext({
        data: { text: '', style: 'ordered', depth: 1 },
      });

      const wrapper = buildWrapper(context);

      expect(wrapper).toHaveAttribute('data-blok-tool', 'list');
      expect(wrapper).toHaveAttribute('data-list-style', 'ordered');
      expect(wrapper).toHaveAttribute('data-list-depth', '1');
    });

    it('stores start value when not default', () => {
      const context = createContext({
        data: { text: '', style: 'ordered', depth: 0, start: 5 },
      });

      const wrapper = buildWrapper(context);

      expect(wrapper).toHaveAttribute('data-list-start', '5');
    });

    it('does not store start value when default is 1', () => {
      const context = createContext({
        data: { text: '', style: 'ordered', depth: 0, start: 1 },
      });

      const wrapper = buildWrapper(context);

      expect(wrapper).not.toHaveAttribute('data-list-start');
    });

    it('handles unordered list style', () => {
      const context = createContext({
        data: { text: '', style: 'unordered', depth: 0 },
      });

      const wrapper = buildWrapper(context);

      expect(wrapper).toHaveAttribute('data-list-style', 'unordered');
    });

    it('handles checklist style', () => {
      const context = createContext({
        data: { text: '', style: 'checklist', depth: 0 },
      });

      const wrapper = buildWrapper(context);

      expect(wrapper).toHaveAttribute('data-list-style', 'checklist');
    });
  });

  describe('buildStandardContent', () => {
    it('creates standard list item structure', () => {
      const context = createContext({
        data: { text: 'Hello world', style: 'unordered', depth: 0 },
      });

      const content = buildStandardContent(context);

      expect(content).toHaveAttribute('role', 'listitem');
      // Verify content container exists via data-testid
      expect(content.querySelector(`[data-blok-testid="${LIST_TEST_IDS.contentContainer}"]`)).toBeInstanceOf(HTMLElement);
    });

    it('creates marker element', () => {
      const context = createContext({
        data: { text: '', style: 'unordered', depth: 0 },
      });

      const content = buildStandardContent(context);
      const marker = content.querySelector('[data-list-marker]');

      expect(marker).toBeInstanceOf(HTMLElement);
      expect(marker?.getAttribute('data-list-marker')).toBe('true');
      expect(marker?.getAttribute('data-blok-mutation-free')).toBe('true');
    });

    it('creates editable content container', () => {
      const context = createContext({
        data: { text: 'Some text', style: 'unordered', depth: 0 },
      });

      const content = buildStandardContent(context);
      const contentContainer = content.querySelector(`[data-blok-testid="${LIST_TEST_IDS.contentContainer}"]`) as HTMLElement;

      expect(contentContainer).toBeInstanceOf(HTMLElement);
      expect(contentContainer.contentEditable).toBe('true');
      expect(contentContainer.innerHTML).toBe('Some text');
    });

    it('applies indentation for nested unordered items (32px per level)', () => {
      const context = createContext({
        data: { text: '', style: 'unordered', depth: 2 },
      });

      const content = buildStandardContent(context);

      expect(content.style.marginInlineStart).toBe('64px'); // 2 * 32px
    });

    it('applies the same 32px step to nested ordered items, as Notion does', () => {
      const context = createContext({
        data: { text: '', style: 'ordered', depth: 2 },
      });

      const content = buildStandardContent(context);

      expect(content.style.marginInlineStart).toBe('64px'); // 2 * 32px
    });

    it('applies custom color when configured', () => {
      const context = createContext({
        data: { text: '', style: 'unordered', depth: 0 },
        itemColor: '#ff0000',
      });

      const content = buildStandardContent(context);

      // Browser converts hex to rgb
      expect(content.style.color).toBe('rgb(255, 0, 0)');
    });

    it('applies custom font size when configured', () => {
      const context = createContext({
        data: { text: '', style: 'unordered', depth: 0 },
        itemSize: '18px',
      });

      const content = buildStandardContent(context);

      expect(content.style.fontSize).toBe('18px');
    });

    it('stores placeholder on content element', () => {
      const context = createContext({
        data: { text: '', style: 'unordered', depth: 0 },
        placeholder: 'Type something...',
      });

      const content = buildStandardContent(context);
      const contentContainer = content.querySelector(`[data-blok-testid="${LIST_TEST_IDS.contentContainer}"]`) as HTMLElement & { getPlaceholder(): string | undefined };

      expect(contentContainer?.getPlaceholder()).toBe('Type something...');
    });

    it('makes content non-editable in read-only mode', () => {
      const context = createContext({
        data: { text: '', style: 'unordered', depth: 0 },
        readOnly: true,
      });

      const content = buildStandardContent(context);
      const contentContainer = content.querySelector(`[data-blok-testid="${LIST_TEST_IDS.contentContainer}"]`) as HTMLElement;

      expect(contentContainer?.contentEditable).toBe('false');
    });

    it('uses items-start so marker top aligns with content top regardless of font-size difference', () => {
      for (const style of ['unordered', 'ordered'] as const) {
        const context = createContext({ data: { text: '', style, depth: 0 } });
        const content = buildStandardContent(context);

        expect(content.classList.contains('items-start')).toBe(true);
        expect(content.classList.contains('items-center')).toBe(false);
        expect(content.classList.contains('items-baseline')).toBe(false);
      }
    });
  });

  describe('buildChecklistContent', () => {
    it('shows an empty to-do placeholder only while it is focused, as Notion does', () => {
      const context = createContext({
        data: { text: '', style: 'checklist', checked: false, depth: 0 },
      });

      const text = buildChecklistContent(context).querySelector<HTMLElement>('[data-blok-testid="list-checklist-content"]');

      expect(text?.className.split(' ')).toEqual(expect.arrayContaining(PLACEHOLDER_FOCUS_ONLY_CLASSES));
      expect(PLACEHOLDER_CLASSES.filter(cls => !PLACEHOLDER_FOCUS_ONLY_CLASSES.includes(cls)).some(cls => text?.classList.contains(cls))).toBe(false);
    });

    it('creates checkbox input', () => {
      const context = createContext({
        data: { text: '', style: 'checklist', checked: false, depth: 0 },
      });

      const content = buildChecklistContent(context);
      const checkbox = content.querySelector('input[type="checkbox"]') as HTMLInputElement;

      expect(checkbox).toBeInstanceOf(HTMLInputElement);
      expect(checkbox.checked).toBe(false);
    });

    it('creates checked checkbox when data.checked is true', () => {
      const context = createContext({
        data: { text: '', style: 'checklist', checked: true, depth: 0 },
      });

      const content = buildChecklistContent(context);
      const checkbox = content.querySelector('input[type="checkbox"]') as HTMLInputElement;

      expect(checkbox?.checked).toBe(true);
    });

    it('applies strikethrough style when checked', () => {
      const context = createContext({
        data: { text: 'Done', style: 'checklist', checked: true, depth: 0 },
      });

      const content = buildChecklistContent(context);
      const textContent = content.querySelector(`[data-blok-testid="${LIST_TEST_IDS.checklistContent}"]`) as HTMLElement;

      // Verify checked state via data attribute rather than class names
      expect(textContent).toBeInstanceOf(HTMLElement);
      expect(textContent?.getAttribute('data-checked')).toBe('true');
    });

    it('gives the checkbox an accessible name via aria-labelledby pointing at the content', () => {
      const context = createContext({
        data: { text: 'Buy milk', style: 'checklist', checked: false, depth: 0 },
      });

      const content = buildChecklistContent(context);
      const checkbox = content.querySelector('input[type="checkbox"]') as HTMLInputElement;
      const textContent = content.querySelector(`[data-blok-testid="${LIST_TEST_IDS.checklistContent}"]`) as HTMLElement;

      const labelledBy = checkbox.getAttribute('aria-labelledby');
      expect(labelledBy).toBeTruthy();
      expect(textContent.id).toBe(labelledBy);
    });

    it('stamps data-state on the checkbox control reflecting checked state', () => {
      const unchecked = buildChecklistContent(createContext({
        data: { text: '', style: 'checklist', checked: false, depth: 0 },
      }));
      const checked = buildChecklistContent(createContext({
        data: { text: '', style: 'checklist', checked: true, depth: 0 },
      }));

      expect((unchecked.querySelector('input[type="checkbox"]') as HTMLInputElement).getAttribute('data-state')).toBe('unchecked');
      expect((checked.querySelector('input[type="checkbox"]') as HTMLInputElement).getAttribute('data-state')).toBe('checked');
    });

    it('disables checkbox in read-only mode', () => {
      const context = createContext({
        data: { text: '', style: 'checklist', checked: false, depth: 0 },
        readOnly: true,
      });

      const content = buildChecklistContent(context);
      const checkbox = content.querySelector('input[type="checkbox"]') as HTMLInputElement;

      expect(checkbox?.disabled).toBe(true);
    });

    it('applies indentation for nested checklist items', () => {
      const context = createContext({
        data: { text: '', style: 'checklist', checked: false, depth: 1 },
      });

      const content = buildChecklistContent(context);
      const indent = content.style.marginInlineStart;

      expect(indent).toBe('32px');
    });

    it('creates editable content div', () => {
      const context = createContext({
        data: { text: 'Task item', style: 'checklist', checked: false, depth: 0 },
      });

      const content = buildChecklistContent(context);
      const textContent = content.querySelector(`[data-blok-testid="${LIST_TEST_IDS.checklistContent}"]`) as HTMLElement;

      expect(textContent).toBeInstanceOf(HTMLElement);
      expect(textContent?.contentEditable).toBe('true');
      expect(textContent?.innerHTML).toBe('Task item');
    });
  });

  describe('createMarker', () => {
    it('creates bullet marker for unordered list', () => {
      const marker = createMarker('unordered', 0);

      expect(marker).toHaveTextContent('•');
      expect(marker).toHaveAttribute('aria-hidden', 'true');
      expect(marker.contentEditable).toBe('false');
    });

    it('creates number placeholder for ordered list', () => {
      const marker = createMarker('ordered', 0);

      expect(marker).toHaveTextContent('1.');
      expect(marker).toHaveAttribute('aria-hidden', 'true');
      expect(marker.style.paddingInlineEnd).toBe('0.6875em');
      expect(marker.style.width).toBe('1.875em');
    });

    it('uses different bullets at different depths', () => {
      const depth0 = createMarker('unordered', 0);
      const depth1 = createMarker('unordered', 1);
      const depth2 = createMarker('unordered', 2);

      expect(depth0).toHaveTextContent('•');
      expect(depth1).toHaveTextContent('◦');
      expect(depth2).toHaveTextContent('▪');
    });

    it('cycles bullets at depth 3', () => {
      const depth3 = createMarker('unordered', 3);

      expect(depth3).toHaveTextContent('•'); // Back to first bullet
    });

    it('uses markerDepth from context for bullet when provided', () => {
      // Simulates a first-in-group item at actual depth 1 whose visual depth is 0
      const context = createContext({
        data: { text: 'Test', style: 'unordered', depth: 1 },
        markerDepth: 0,
      });

      const item = buildStandardContent(context);
      const marker = item.querySelector('[data-list-marker]');

      // Should use markerDepth (0) not data.depth (1), so bullet is '•' not '◦'
      expect(marker).toHaveTextContent('•');
    });

    it('falls back to data.depth when markerDepth is not provided', () => {
      const context = createContext({
        data: { text: 'Test', style: 'unordered', depth: 1 },
      });

      const item = buildStandardContent(context);
      const marker = item.querySelector('[data-list-marker]');

      expect(marker).toHaveTextContent('◦');
    });

    it('applies ordered list marker styles', () => {
      const marker = createMarker('ordered', 0);

      // 0.6875em is the historical 11px gutter, expressed against the item's
      // font size so it stays 11px at the default and grows with the text.
      expect(marker.style.paddingInlineEnd).toBe('0.6875em');
      // 1.875em = 30px at a 16px item, where Notion starts the text, for every number:
      // the width is fixed, and a long number hangs out to the left.
      expect(marker.style.width).toBe('1.875em');
      expect(marker.style.minWidth).toBe('');
      expect(marker.style.boxSizing).toBe('border-box');
      expect(marker).toHaveClass('justify-end');
    });

    it('applies unordered list marker styles', () => {
      const marker = createMarker('unordered', 0);

      /**
       * Every metric is em-relative so the bullet column scales with the item's
       * font size, and each one still resolves to its historical pixel value at
       * the default 16px item: a 24px glyph with 1px/13px of gutter.
       */
      const emsOf = (value: string): number => Number(/-?[\d.]+em/.exec(value)?.[0].replace('em', ''));
      /** The marker's own font, against which its paddings resolve. */
      const markerPx = emsOf(marker.style.fontSize) * 16;

      expect(markerPx).toBe(24);
      expect(emsOf(marker.style.paddingInlineStart) * markerPx).toBeCloseTo(1, 3);
      expect(emsOf(marker.style.paddingInlineEnd) * markerPx).toBeCloseTo(13, 3);
      expect(marker.style.fontFamily).toBe('Arial');
    });

    it('sizes the unordered marker with no absolute unit, so it scales with the item font', () => {
      const marker = createMarker('unordered', 0);
      const metrics = [marker.style.fontSize, marker.style.lineHeight, marker.style.paddingInlineStart, marker.style.paddingInlineEnd];

      // A px/rem metric here pins the bullet to one font size: the glyph stayed
      // 24px while host-scaled text grew past it, dropping the bullet 6px off
      // the centre of its own text line at 1.5x.
      expect(metrics.some(value => /\d(px|rem)\b/.test(value))).toBe(false);
    });

    it('sets line-height on unordered marker to match content line box so bullet aligns with text', () => {
      const marker = createMarker('unordered', 0);

      // The marker's font is 1.5em of the item, so line-height 1 makes its line
      // box exactly 1.5em of the ITEM font — the same box the content gets from
      // `leading-[1.5]`, at every font size. A fixed 1.5rem only matched while
      // the item resolved to 16px.
      expect(marker.style.lineHeight).toBe('1');
    });
  });

  describe('getBulletCharacter', () => {
    it('returns bullet at depth 0', () => {
      expect(getBulletCharacter(0)).toBe('•');
    });

    it('returns white bullet at depth 1', () => {
      expect(getBulletCharacter(1)).toBe('◦');
    });

    it('returns square at depth 2', () => {
      expect(getBulletCharacter(2)).toBe('▪');
    });

    it('cycles back to bullet at depth 3', () => {
      expect(getBulletCharacter(3)).toBe('•');
    });

    it('cycles correctly for deeper depths', () => {
      expect(getBulletCharacter(4)).toBe('◦');
      expect(getBulletCharacter(5)).toBe('▪');
      expect(getBulletCharacter(6)).toBe('•');
    });
  });

  describe('buildListItem integration', () => {
    it('builds complete unordered list item', () => {
      const keydownHandler = vi.fn();
      const context = createContext({
        data: { text: 'Item text', style: 'unordered', depth: 0 },
        keydownHandler,
      });

      const result = buildListItem(context);

      expect(result.wrapper).toBeInstanceOf(HTMLElement);
      expect(result.contentElement).toBeInstanceOf(HTMLElement);
      expect(result.markerElement).toBeInstanceOf(HTMLElement);
      expect(result.checkboxElement).toBeNull();

      // Verify keydown handler is attached
      const event = new KeyboardEvent('keydown', { key: 'Enter' });
      result.wrapper.dispatchEvent(event);
      expect(keydownHandler).toHaveBeenCalledWith(event);
    });

    it('builds complete ordered list item', () => {
      const context = createContext({
        data: { text: 'Numbered item', style: 'ordered', depth: 0 },
      });

      const result = buildListItem(context);

      expect(result.markerElement?.textContent).toBe('1.');
    });

    it('builds complete checklist item', () => {
      const context = createContext({
        data: { text: 'Task', style: 'checklist', checked: true, depth: 0 },
      });

      const result = buildListItem(context);

      expect(result.checkboxElement).toBeInstanceOf(HTMLInputElement);
      expect(result.checkboxElement?.checked).toBe(true);
      expect(result.markerElement).toBeNull(); // Checklist doesn't have marker
    });

    it('does not attach keydown handler in read-only mode', () => {
      const keydownHandler = vi.fn();
      const context = createContext({
        data: { text: '', style: 'unordered', depth: 0 },
        readOnly: true,
        keydownHandler,
      });

      const result = buildListItem(context);

      const event = new KeyboardEvent('keydown', { key: 'Enter' });
      result.wrapper.dispatchEvent(event);
      expect(keydownHandler).not.toHaveBeenCalled();
    });
  });

  describe('buildSemanticListHtml (BUG 1 — text/html clipboard export)', () => {
    it('emits a real <ul> with <li> items for a flat unordered list', () => {
      const container = buildSemanticListHtml([
        { text: 'Buy milk', style: 'unordered' },
        { text: 'Buy eggs', style: 'unordered' },
      ]);

      const ul = container.querySelector('ul');

      expect(ul).not.toBeNull();
      expect(container.querySelector('ol')).toBeNull();
      const items = ul?.querySelectorAll(':scope > li') ?? [];
      expect(items).toHaveLength(2);
      expect(items[0].textContent).toBe('Buy milk');
      expect(items[1].textContent).toBe('Buy eggs');
    });

    it('emits an <ol> for an ordered list', () => {
      const container = buildSemanticListHtml([
        { text: 'First', style: 'ordered' },
        { text: 'Second', style: 'ordered' },
      ]);

      const ol = container.querySelector('ol');

      expect(ol).not.toBeNull();
      expect(ol?.querySelectorAll(':scope > li')).toHaveLength(2);
    });

    it('does NOT leak the bullet marker glyph as literal text', () => {
      const container = buildSemanticListHtml([
        { text: 'Item', style: 'unordered' },
      ]);

      expect(container.textContent).toBe('Item');
      expect(container.textContent).not.toContain('•');
    });

    it('emits checkbox <li>s for a checklist, reflecting checked state', () => {
      const container = buildSemanticListHtml([
        { text: 'Done', style: 'checklist', checked: true },
        { text: 'Open', style: 'checklist', checked: false },
      ]);

      const checkboxes = container.querySelectorAll('input[type="checkbox"]');

      expect(checkboxes).toHaveLength(2);
      expect((checkboxes[0] as HTMLInputElement).checked).toBe(true);
      expect((checkboxes[1] as HTMLInputElement).checked).toBe(false);
    });

    it('writes the checked state into the serialized html, so a paste reads it back', () => {
      const container = buildSemanticListHtml([
        { text: 'Done', style: 'checklist', checked: true },
        { text: 'Open', style: 'checklist', checked: false },
      ]);

      const reparsed = document.createElement('div');

      reparsed.innerHTML = container.innerHTML;

      const checkboxes = reparsed.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');

      expect(Array.from(checkboxes, (box) => box.checked)).toStrictEqual([ true, false ]);
    });

    it('nests items relative to the shallowest one, so a run copied from inside a list keeps its shape', () => {
      const container = buildSemanticListHtml([
        { text: 'first', style: 'ordered', depth: 1 },
        { text: 'nested', style: 'ordered', depth: 2 },
        { text: 'done', style: 'checklist', checked: true, depth: 1 },
      ]);

      expect(container.innerHTML).toBe(
        '<ol><li>first<ol><li>nested</li></ol></li></ol><ul><li><label><input type="checkbox" checked=""><span>done</span></label></li></ul>'
      );
    });

    it('writes an ordered list\'s start number on its <ol>', () => {
      const container = buildSemanticListHtml([
        { text: 'Five', style: 'ordered', start: 5 },
        { text: 'Six', style: 'ordered' },
        { text: 'a', style: 'ordered', depth: 1, start: 3 },
      ]);

      expect(container.innerHTML).toBe('<ol start="5"><li>Five</li><li>Six<ol start="3"><li>a</li></ol></li></ol>');
    });

    it('writes no start on an <ol> that starts at 1', () => {
      const container = buildSemanticListHtml([
        { text: 'One', style: 'ordered' },
      ]);

      expect(container.innerHTML).toBe('<ol><li>One</li></ol>');
    });

    it('nests deeper items inside the parent <li> as a child list', () => {
      const container = buildSemanticListHtml([
        { text: 'a', style: 'unordered', depth: 0 },
        { text: 'b', style: 'unordered', depth: 1 },
        { text: 'c', style: 'unordered', depth: 2 },
      ]);

      const rootUl = container.querySelector(':scope > ul');
      const rootItems = rootUl?.querySelectorAll(':scope > li') ?? [];

      expect(rootItems).toHaveLength(1);

      const nestedUl = rootItems[0].querySelector(':scope > ul');
      const nestedItems = nestedUl?.querySelectorAll(':scope > li') ?? [];

      expect(nestedItems).toHaveLength(1);
      expect(nestedItems[0].textContent).toContain('b');

      const deepUl = nestedItems[0].querySelector(':scope > ul');

      expect(deepUl?.querySelector(':scope > li')?.textContent).toBe('c');
    });

    it('preserves inline HTML markup in item text', () => {
      const container = buildSemanticListHtml([
        { text: 'Text with <b>bold</b>', style: 'unordered' },
      ]);

      expect(container.querySelector('li b')?.textContent).toBe('bold');
    });
  });
});
