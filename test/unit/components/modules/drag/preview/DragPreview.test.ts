/**
 * Tests for DragPreview
 */

import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { DragPreview } from '../../../../../../src/components/modules/drag/preview/DragPreview';
import type { Block } from '../../../../../../src/components/block';
import { DATA_ATTR } from '../../../../../../src/components/constants/data-attributes';

describe('DragPreview', () => {
  let dragPreview: DragPreview;
  let container: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    dragPreview = new DragPreview();
    container = document.createElement('div');
    container.id = 'test-container';
    document.body.appendChild(container);
  });

  afterEach(() => {
    dragPreview.destroy();
    document.body.removeChild(container);
  });

  describe('createSingle', () => {
    it('should create a preview element from content element', () => {
      const contentElement = document.createElement('div');
      contentElement.innerHTML = '<p>Test content</p>';

      const preview = dragPreview.createSingle(contentElement, false);

      expect(preview).toBeInstanceOf(HTMLElement);
      // Check that the preview contains a clone (has a child with the same content)
      const clone = preview.firstElementChild;
      expect(clone).toBeInstanceOf(HTMLElement);
      expect(clone?.innerHTML).toContain('Test content');
    });

    it('should set element property', () => {
      const contentElement = document.createElement('div');

      dragPreview.createSingle(contentElement, false);

      expect(dragPreview.exists()).toBe(true);
    });

    /**
     * The preview is appended to document.body, outside the editor root.
     * Compiled Tailwind utilities (including the preview's own `fixed
     * pointer-events-none opacity-40` base and the cloned block content's
     * typography) are scoped to `[data-blok-interface]`/`[data-blok-popover]`
     * roots, so without a bare scope attribute the preview renders unstyled
     * and unpositioned in consumer apps. See body-mount-scope-law.test.ts.
     */
    it('carries a bare scope attribute so scoped utilities apply outside the editor', () => {
      const preview = dragPreview.createSingle(document.createElement('div'), false);

      expect(preview.matches('[data-blok-interface], [data-blok-popover]')).toBe(true);
    });

    it('should not override fixed positioning when block has children', () => {
      const contentElement = document.createElement('div');
      const block = {
        id: 'toggle-1',
        holder: document.createElement('div'),
        name: 'toggle',
        stretched: false,
        contentIds: ['child-1', 'child-2'],
      } as unknown as Block;

      const preview = dragPreview.createSingle(contentElement, false, block);

      // preview.style.position must remain empty so the fixed CSS class takes effect
      expect(preview.style.position).toBe('');
    });

    it('should show child count badge when dragging a block with children', () => {
      const contentElement = document.createElement('div');
      contentElement.innerHTML = '<p>Toggle title</p>';

      const block = {
        id: 'toggle-1',
        holder: document.createElement('div'),
        name: 'toggle',
        stretched: false,
        contentIds: ['child-1', 'child-2', 'child-3'],
      } as unknown as Block;

      const preview = dragPreview.createSingle(contentElement, false, block);

      // Badge element with child count should be present in the preview
      const badge = preview.querySelector('[data-blok-children-badge]');
      expect(badge).not.toBeNull();
      expect(badge?.textContent).toContain('3');
    });

    it('should not show badge when block has no children', () => {
      const contentElement = document.createElement('div');
      contentElement.innerHTML = '<p>Paragraph</p>';

      const block = {
        id: 'para-1',
        holder: document.createElement('div'),
        name: 'paragraph',
        stretched: false,
        contentIds: [],
      } as unknown as Block;

      const preview = dragPreview.createSingle(contentElement, false, block);

      const badge = preview.querySelector('[data-blok-children-badge]');
      expect(badge).toBeNull();
    });

    it('should not show badge when block parameter is omitted', () => {
      const contentElement = document.createElement('div');

      const preview = dragPreview.createSingle(contentElement, false);

      const badge = preview.querySelector('[data-blok-children-badge]');
      expect(badge).toBeNull();
    });

    it('keeps a container\'s children in a single ghost: Notion clones the whole block, a callout\'s lines included', () => {
      const contentElement = document.createElement('div');
      const toolWrapper = document.createElement('div');
      toolWrapper.innerHTML = '<div>Callout icon</div>';
      const children = document.createElement('div');
      children.setAttribute('data-blok-toggle-children', '');
      children.innerHTML = '<div>Callout row</div>';
      toolWrapper.appendChild(children);
      contentElement.appendChild(toolWrapper);

      const preview = dragPreview.createSingle(contentElement, false);

      expect(preview.textContent).toContain('Callout row');
    });

    it('should hide the preview clone from assistive tech via aria-hidden and inert', () => {
      const contentElement = document.createElement('div');
      contentElement.innerHTML = '<p>Test content</p>';

      const preview = dragPreview.createSingle(contentElement, false);

      // The clone duplicates block content already present in the DOM, so the
      // preview root must be removed from the accessibility tree.
      expect(preview.getAttribute('aria-hidden')).toBe('true');
      expect(preview.hasAttribute('inert')).toBe(true);
    });

    it('should set explicit width on clone to preserve percentage-based layouts', () => {
      const contentElement = document.createElement('div');

      // Content element has NO inline width — width comes from CSS class (max-w-content)
      contentElement.innerHTML = '<div><div style="display:flex"><div style="width:50%">A</div><div style="width:50%">B</div></div></div>';

      // Mock getBoundingClientRect to simulate the computed width from CSS
      vi.spyOn(contentElement, 'getBoundingClientRect').mockReturnValue({
        width: 650, height: 100, left: 0, top: 0, right: 650, bottom: 100, x: 0, y: 0, toJSON: () => ({}),
      });

      const preview = dragPreview.createSingle(contentElement, false);
      const clone = preview.firstElementChild as HTMLElement;

      // Clone must have an explicit width so percentage-based children have a sizing reference
      // inside the position:fixed preview container
      expect(clone.style.width).toBe('650px');
    });
  });

  describe('createMulti', () => {
    /**
     * Helper to mock getBoundingClientRect for both holder and content element
     */
    const mockBlockRects = (
      block: Block,
      holderRect: DOMRect,
      contentRect: DOMRect
    ): void => {
      vi.spyOn(block.holder, 'getBoundingClientRect').mockReturnValue(holderRect);
      const contentElement = block.holder.querySelector('[data-blok-element-content]') as HTMLElement;
      if (contentElement) {
        vi.spyOn(contentElement, 'getBoundingClientRect').mockReturnValue(contentRect);
      }
    };

    it('keeps the rows where they sit on the page, list rows that overlap included', () => {
      const block1 = createMockBlock('block-1', 100, 50, false);
      const block2 = createMockBlock('block-2', 100, 50, false);

      // List rows: 40px holders that overlap by 10, so the text rows are 30 apart.
      mockBlockRects(block1, new DOMRect(0, 0, 100, 40), new DOMRect(0, 1, 100, 38));
      mockBlockRects(block2, new DOMRect(0, 30, 100, 40), new DOMRect(0, 31, 100, 38));

      const preview = dragPreview.createMulti([block1, block2]);
      const clones = Array.from(preview.children) as HTMLElement[];

      expect(clones[1].style.top).toBe('30px');
      expect(preview.style.height).toBe('68px');
    });

    it('should create stacked preview for multiple blocks', () => {
      const block1 = createMockBlock('block-1', 100, 50, false);
      const block2 = createMockBlock('block-2', 100, 50, false);

      mockBlockRects(block1, {
        left: 0, top: 0, width: 100, height: 60, right: 100, bottom: 60, x: 0, y: 0, toJSON: () => ({}) },
        { left: 0, top: 0, width: 100, height: 50, right: 100, bottom: 50, x: 0, y: 0, toJSON: () => ({}) });
      mockBlockRects(block2, {
        left: 0, top: 60, width: 100, height: 60, right: 100, bottom: 120, x: 0, y: 60, toJSON: () => ({}) },
        { left: 0, top: 60, width: 100, height: 50, right: 100, bottom: 110, x: 0, y: 60, toJSON: () => ({}) });

      const preview = dragPreview.createMulti([block1, block2]);

      expect(preview.style.width).toBe('112px');
      expect(preview.style.height).toBe('110px'); // 50 + 60 (second block's top offset)
      expect(dragPreview.exists()).toBe(true);
    });

    /**
     * Same scope requirement as createSingle — see body-mount-scope-law.test.ts.
     */
    it('carries a bare scope attribute so scoped utilities apply outside the editor', () => {
      const block = createMockBlock('block-1', 100, 50, false);

      mockBlockRects(block, {
        left: 0, top: 0, width: 100, height: 60, right: 100, bottom: 60, x: 0, y: 0, toJSON: () => ({}) },
        { left: 0, top: 0, width: 100, height: 50, right: 100, bottom: 50, x: 0, y: 0, toJSON: () => ({}) });

      const preview = dragPreview.createMulti([block]);

      expect(preview.matches('[data-blok-interface], [data-blok-popover]')).toBe(true);
    });

    it('should position blocks with correct offsets', () => {
      const block1 = createMockBlock('block-1', 100, 50, false);
      const block2 = createMockBlock('block-2', 100, 50, false);

      mockBlockRects(block1, {
        left: 0, top: 0, width: 100, height: 60, right: 100, bottom: 60, x: 0, y: 0, toJSON: () => ({}) },
        { left: 0, top: 0, width: 100, height: 50, right: 100, bottom: 50, x: 0, y: 0, toJSON: () => ({}) });
      mockBlockRects(block2, {
        left: 0, top: 60, width: 100, height: 60, right: 100, bottom: 120, x: 0, y: 60, toJSON: () => ({}) },
        { left: 0, top: 60, width: 100, height: 50, right: 100, bottom: 110, x: 0, y: 60, toJSON: () => ({}) });

      dragPreview.createMulti([block1, block2]);

      const preview = dragPreview.getElement();
      const clones = preview?.children;

      expect(clones?.length).toBe(2);

      const firstClone = clones?.[0] as HTMLElement;
      const secondClone = clones?.[1] as HTMLElement;

      expect(firstClone.style.top).toBe('0px');
      expect(secondClone.style.top).toBe('60px');
    });

    it('should set z-index for stacking order', () => {
      const block1 = createMockBlock('block-1', 100, 50, false);
      const block2 = createMockBlock('block-2', 100, 50, false);
      const block3 = createMockBlock('block-3', 100, 50, false);

      mockBlockRects(block1, {
        left: 0, top: 0, width: 100, height: 60, right: 100, bottom: 60, x: 0, y: 0, toJSON: () => ({}) },
        { left: 0, top: 0, width: 100, height: 50, right: 100, bottom: 50, x: 0, y: 0, toJSON: () => ({}) });
      mockBlockRects(block2, {
        left: 0, top: 60, width: 100, height: 60, right: 100, bottom: 120, x: 0, y: 60, toJSON: () => ({}) },
        { left: 0, top: 60, width: 100, height: 50, right: 100, bottom: 110, x: 0, y: 60, toJSON: () => ({}) });
      mockBlockRects(block3, {
        left: 0, top: 120, width: 100, height: 60, right: 100, bottom: 180, x: 0, y: 120, toJSON: () => ({}) },
        { left: 0, top: 120, width: 100, height: 50, right: 100, bottom: 170, x: 0, y: 120, toJSON: () => ({}) });

      dragPreview.createMulti([block1, block2, block3]);

      const preview = dragPreview.getElement();
      const clones = preview?.children;

      const firstClone = clones?.[0] as HTMLElement;
      const secondClone = clones?.[1] as HTMLElement;
      const thirdClone = clones?.[2] as HTMLElement;

      // First block should be on top (highest z-index)
      expect(firstClone.style.zIndex).toBe('3');
      expect(secondClone.style.zIndex).toBe('2');
      expect(thirdClone.style.zIndex).toBe('1');
    });

    it('should handle stretched blocks in multi-block preview', () => {
      const block1 = createMockBlock('block-1', 100, 50, true);
      const block2 = createMockBlock('block-2', 100, 50, false);

      mockBlockRects(block1, {
        left: 0, top: 0, width: 100, height: 60, right: 100, bottom: 60, x: 0, y: 0, toJSON: () => ({}) },
        { left: 0, top: 0, width: 100, height: 50, right: 100, bottom: 50, x: 0, y: 0, toJSON: () => ({}) });
      mockBlockRects(block2, {
        left: 0, top: 60, width: 100, height: 60, right: 100, bottom: 120, x: 0, y: 60, toJSON: () => ({}) },
        { left: 0, top: 60, width: 100, height: 50, right: 100, bottom: 110, x: 0, y: 60, toJSON: () => ({}) });

      dragPreview.createMulti([block1, block2]);

      const preview = dragPreview.getElement();
      // Both blocks should be included
      expect(preview?.children.length).toBe(2);
    });

    it('should strip toggle children container from each block clone', () => {
      const block = createMockBlock('toggle-1', 100, 50, false);
      // Add a [data-blok-toggle-children] inside the content element
      const contentElement = block.holder.querySelector('[data-blok-element-content]') as HTMLElement;
      const toggleChildren = document.createElement('div');
      toggleChildren.setAttribute('data-blok-toggle-children', '');
      toggleChildren.innerHTML = '<div>Child Block</div>';
      contentElement.appendChild(toggleChildren);

      mockBlockRects(block, {
        left: 0, top: 0, width: 100, height: 60, right: 100, bottom: 60, x: 0, y: 0, toJSON: () => ({}) },
        { left: 0, top: 0, width: 100, height: 50, right: 100, bottom: 50, x: 0, y: 0, toJSON: () => ({}) });

      const preview = dragPreview.createMulti([block]);

      expect(preview.querySelector('[data-blok-toggle-children]')).toBeNull();
    });

    it('should hide the multi-block preview from assistive tech via aria-hidden and inert', () => {
      const block = createMockBlock('block-1', 100, 50, false);

      mockBlockRects(block, {
        left: 0, top: 0, width: 100, height: 60, right: 100, bottom: 60, x: 0, y: 0, toJSON: () => ({}) },
        { left: 0, top: 0, width: 100, height: 50, right: 100, bottom: 50, x: 0, y: 0, toJSON: () => ({}) });

      const preview = dragPreview.createMulti([block]);

      expect(preview.getAttribute('aria-hidden')).toBe('true');
      expect(preview.hasAttribute('inert')).toBe(true);
    });

    it('should skip blocks without content element', () => {
      const block1 = createMockBlock('block-1', 100, 50, false);
      const block2 = {
        id: 'block-2',
        holder: document.createElement('div'),
        name: 'paragraph',
        stretched: false,
      } as Block;

      mockBlockRects(block1, {
        left: 0, top: 0, width: 100, height: 60, right: 100, bottom: 60, x: 0, y: 0, toJSON: () => ({}) },
        { left: 0, top: 0, width: 100, height: 50, right: 100, bottom: 50, x: 0, y: 0, toJSON: () => ({}) });

      const preview = dragPreview.createMulti([block1, block2]);

      // Should only have one child (block1)
      const clones = preview?.children;
      expect(clones?.length).toBe(1);
    });
  });

  describe('updatePosition', () => {
    it('keeps the grabbed spot of the block under the pointer', () => {
      const contentElement = document.createElement('div');
      dragPreview.createSingle(contentElement, false);
      dragPreview.setGrabOffset(30, 12);

      dragPreview.updatePosition(100, 200);

      const preview = dragPreview.getElement();

      // The ghost is Notion's block box: 6px past the content on each side.
      expect(preview?.style.left).toBe('64px');
      expect(preview?.style.top).toBe('188px');
      expect(preview?.style.paddingLeft).toBe('6px');
      expect(preview?.style.paddingRight).toBe('6px');
    });

    it('shifts the placed ghost with the pointer and leaves its left and top, which would lay out the page', () => {
      dragPreview.createSingle(document.createElement('div'), false);
      dragPreview.updatePosition(100, 200);
      dragPreview.updatePosition(130, 190);

      const preview = dragPreview.getElement();

      expect(preview?.style.left).toBe('94px');
      expect(preview?.style.top).toBe('200px');
      expect(preview?.style.transform).toBe('translate(30px, -10px)');
    });

    it('places a new ghost anew', () => {
      dragPreview.createSingle(document.createElement('div'), false);
      dragPreview.updatePosition(100, 200);
      dragPreview.createSingle(document.createElement('div'), false);
      dragPreview.updatePosition(300, 400);

      expect(dragPreview.getElement()?.style.left).toBe('294px');
      expect(dragPreview.getElement()?.style.transform).toBe('');
    });

    it('puts the ghost at the pointer when no grab offset is set', () => {
      dragPreview.createSingle(document.createElement('div'), false);

      dragPreview.updatePosition(100, 200);

      const preview = dragPreview.getElement();

      expect(preview?.style.left).toBe('94px');
      expect(preview?.style.top).toBe('200px');
    });

    it('is the block box: a stretched block (a database) already spans it, so no extra 6px', () => {
      const holder = document.createElement('div');
      const contentElement = document.createElement('div');

      holder.appendChild(contentElement);
      dragPreview.createSingle(contentElement, true, { id: 'db', holder, name: 'database', stretched: true, contentIds: [] } as unknown as Block);
      dragPreview.setGrabOffset(30, 12);

      dragPreview.updatePosition(100, 200);

      const preview = dragPreview.getElement();

      expect(preview?.style.paddingLeft).toBe('0px');
      expect(preview?.style.left).toBe('70px');
    });

    it('is a table\'s grid alone, its border included, and keeps Blok\'s children badge (USER rule)', () => {
      const holder = document.createElement('div');
      const contentElement = document.createElement('div');
      const table = document.createElement('table');
      const rows = [0, 1].map(() => {
        const row = document.createElement('tr');

        row.setAttribute('data-blok-table-row', '');
        table.appendChild(row);

        return row;
      });

      contentElement.appendChild(table);
      // The table draws the outer border, 1px outside its rows.
      vi.spyOn(table, 'getBoundingClientRect').mockReturnValue(new DOMRect(381, 116, 688, 72));

      holder.appendChild(contentElement);
      vi.spyOn(holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(375, 100, 720, 154));
      vi.spyOn(contentElement, 'getBoundingClientRect').mockReturnValue(new DOMRect(381, 116, 708, 106));
      vi.spyOn(rows[0], 'getBoundingClientRect').mockReturnValue(new DOMRect(382, 117, 687, 35));
      vi.spyOn(rows[1], 'getBoundingClientRect').mockReturnValue(new DOMRect(382, 152, 687, 35));
      dragPreview.createSingle(contentElement, false, { id: 'tb', holder, name: 'table', stretched: false, contentIds: ['a', 'b'] } as unknown as Block);
      dragPreview.setGrabOffset(30, 12);

      dragPreview.updatePosition(100, 200);

      const preview = dragPreview.getElement();

      expect(preview?.querySelector('[data-blok-children-badge]')?.textContent).toBe('+2');
      expect(preview?.style.width).toBe('688px');
      expect(preview?.style.height).toBe('72px');
      expect(preview?.style.left).toBe('70px');
      expect(preview?.style.top).toBe('188px');
    });

    it('is the part a block marks as its ghost (a database\'s view), with the grabbed spot kept and the badge (USER rule)', () => {
      const holder = document.createElement('div');
      const contentElement = document.createElement('div');
      const title = document.createElement('div');
      const view = document.createElement('div');

      view.setAttribute(DATA_ATTR.dragGhost, '');
      contentElement.append(title, view);
      holder.appendChild(contentElement);
      vi.spyOn(contentElement, 'getBoundingClientRect').mockReturnValue(new DOMRect(375, 100, 720, 239));
      vi.spyOn(view, 'getBoundingClientRect').mockReturnValue(new DOMRect(381, 146, 708, 184));
      dragPreview.createSingle(contentElement, true, { id: 'db', holder, name: 'database', stretched: true, contentIds: ['r1', 'r2', 'r3'] } as unknown as Block);
      dragPreview.setGrabOffset(30, 12);

      dragPreview.updatePosition(100, 200);

      const preview = dragPreview.getElement();

      expect(preview?.style.width).toBe('708px');
      expect(preview?.style.height).toBe('184px');
      expect(preview?.style.left).toBe('76px');
      expect(preview?.style.top).toBe('234px');
      expect(preview?.querySelector('[data-blok-children-badge]')?.textContent).toBe('+3');
    });

    it('should not throw when preview does not exist', () => {
      expect(() => {
        dragPreview.updatePosition(100, 200);
      }).not.toThrow();
    });
  });

  describe('show and hide', () => {
    it('should show the preview', () => {
      const contentElement = document.createElement('div');
      dragPreview.createSingle(contentElement, false);
      dragPreview.hide(); // Start hidden

      dragPreview.show();

      const preview = dragPreview.getElement();
      expect(preview?.style.display).toBe('block');
    });

    it('should hide the preview', () => {
      const contentElement = document.createElement('div');
      dragPreview.createSingle(contentElement, false);

      dragPreview.hide();

      const preview = dragPreview.getElement();
      expect(preview?.style.display).toBe('none');
    });

    it('should not throw when showing non-existent preview', () => {
      expect(() => dragPreview.show()).not.toThrow();
    });

    it('should not throw when hiding non-existent preview', () => {
      expect(() => dragPreview.hide()).not.toThrow();
    });
  });

  describe('getElement', () => {
    it('should return null when no preview created', () => {
      expect(dragPreview.getElement()).toBeNull();
    });

    it('should return preview element after creation', () => {
      const contentElement = document.createElement('div');
      dragPreview.createSingle(contentElement, false);

      expect(dragPreview.getElement()).toBeInstanceOf(HTMLElement);
    });
  });

  describe('exists', () => {
    it('should return false when no preview created', () => {
      expect(dragPreview.exists()).toBe(false);
    });

    it('should return true after preview creation', () => {
      const contentElement = document.createElement('div');
      dragPreview.createSingle(contentElement, false);

      expect(dragPreview.exists()).toBe(true);
    });
  });

  describe('destroy', () => {
    it('should remove preview from DOM', () => {
      const contentElement = document.createElement('div');
      const preview = dragPreview.createSingle(contentElement, false);
      document.body.appendChild(preview);

      dragPreview.destroy();

      expect(document.body.contains(preview)).toBe(false);
    });

    it('should set element to null', () => {
      const contentElement = document.createElement('div');
      dragPreview.createSingle(contentElement, false);

      dragPreview.destroy();

      expect(dragPreview.getElement()).toBeNull();
      expect(dragPreview.exists()).toBe(false);
    });

    it('should be safe to call multiple times', () => {
      const contentElement = document.createElement('div');
      dragPreview.createSingle(contentElement, false);

      expect(() => {
        dragPreview.destroy();
        dragPreview.destroy();
      }).not.toThrow();
    });

    it('should be safe to call when no preview exists', () => {
      expect(() => dragPreview.destroy()).not.toThrow();
    });
  });

  describe('integration', () => {
    it('should work through full lifecycle', () => {
      const contentElement = document.createElement('div');
      contentElement.innerHTML = '<p>Test</p>';

      // Create
      const preview = dragPreview.createSingle(contentElement, false);
      document.body.appendChild(preview);

      expect(dragPreview.exists()).toBe(true);

      // Hide initially
      dragPreview.hide();
      expect(preview.style.display).toBe('none');

      // Update position
      dragPreview.updatePosition(50, 100);
      expect(preview.style.left).toBe('44px');
      expect(preview.style.top).toBe('100px');

      // Show
      dragPreview.show();
      expect(preview.style.display).toBe('block');

      // Destroy
      dragPreview.destroy();
      expect(dragPreview.exists()).toBe(false);
      expect(document.body.contains(preview)).toBe(false);
    });
  });
});

/**
 * Helper to create a mock block
 */
const createMockBlock = (
  id: string,
  contentWidth: number,
  contentHeight: number,
  stretched: boolean
): Block => {
  const holder = document.createElement('div');
  holder.setAttribute('data-blok-element', 'block');

  const contentElement = document.createElement('div');
  contentElement.setAttribute('data-blok-element-content', '');
  contentElement.style.width = `${contentWidth}px`;
  contentElement.style.height = `${contentHeight}px`;

  holder.appendChild(contentElement);

  const block = {
    id,
    holder,
    name: 'paragraph',
    stretched,
  };
  return block as unknown as Block;
};
