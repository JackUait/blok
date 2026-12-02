import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Table } from '../../../../src/tools/table';
import type { TableData, TableConfig } from '../../../../src/tools/table/types';
import type { API, BlockToolConstructorOptions } from '../../../../types';

const createMockBlock = (): { id: string; holder: HTMLElement } => {
  const holder = document.createElement('div');

  holder.setAttribute('data-blok-id', `mock-${Math.random().toString(36).slice(2, 8)}`);

  return { id: `mock-${Math.random().toString(36).slice(2, 8)}`, holder };
};

const createMockAPI = (): API => {
  return {
    styles: {
      block: 'blok-block',
      inlineToolbar: 'blok-inline-toolbar',
      inlineToolButton: 'blok-inline-tool-button',
      inlineToolButtonActive: 'blok-inline-tool-button--active',
      input: 'blok-input',
      loader: 'blok-loader',
      button: 'blok-button',
      settingsButton: 'blok-settings-button',
      settingsButtonActive: 'blok-settings-button--active',
    },
    i18n: {
      t: (key: string) => key,
    },
    blocks: {
      delete: () => {},
      insert: createMockBlock,
      insertMany: (specs: unknown[]) => specs.map(createMockBlock),
      getCurrentBlockIndex: () => 0,
      getBlocksCount: () => 0,
      getBlockIndex: () => undefined,
      setBlockParent: vi.fn(),
    },
    events: {
      on: vi.fn(),
      off: vi.fn(),
    },
  } as unknown as API;
};

const createTableOptions = (
  data: Partial<TableData> = {},
  config: TableConfig = {}
): BlockToolConstructorOptions<TableData, TableConfig> => ({
  data: { withHeadings: false, withHeadingColumn: false, content: [], ...data },
  config,
  api: createMockAPI(),
  readOnly: false,
  block: {} as never,
});

describe('Table scroll container', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('with colWidths', () => {
    it('wrapper does NOT have a scroll container attribute', () => {
      const options = createTableOptions({
        content: [['A', 'B'], ['C', 'D']],
        colWidths: [200, 200],
      });
      const table = new Table(options);
      const element = table.render();

      expect(element.hasAttribute('data-blok-table-scroll')).toBe(false);
    });

    it('inserts a scroll container between wrapper and grid', () => {
      const options = createTableOptions({
        content: [['A', 'B'], ['C', 'D']],
        colWidths: [200, 200],
      });
      const table = new Table(options);
      const element = table.render();

      const scrollContainer = element.querySelector('[data-blok-table-scroll]');

      expect(scrollContainer).not.toBeNull();

      // The scroll container should contain the grid (which has rows)
      const rows = scrollContainer?.querySelectorAll('[data-blok-table-row]');

      expect(rows?.length).toBe(2);
    });

    it('makes the scroll container keyboard-focusable', () => {
      const options = createTableOptions({
        content: [['A', 'B'], ['C', 'D']],
        colWidths: [200, 200],
      });
      const table = new Table(options);
      const element = table.render();
      const scrollContainer = element.querySelector('[data-blok-table-scroll]');

      expect(scrollContainer?.getAttribute('tabindex')).toBe('0');
    });

    it('scroll container is a direct child of the wrapper', () => {
      const options = createTableOptions({
        content: [['A', 'B'], ['C', 'D']],
        colWidths: [200, 200],
      });
      const table = new Table(options);
      const element = table.render();

      const scrollContainer = element.querySelector('[data-blok-table-scroll]');

      expect(scrollContainer?.parentElement).toBe(element);
    });

    it('add-row button is a direct child of wrapper, not inside the scroll container', () => {
      const options = createTableOptions({
        content: [['A', 'B'], ['C', 'D']],
        colWidths: [200, 200],
      });
      const table = new Table(options);
      const element = table.render();

      document.body.appendChild(element);
      table.rendered();

      const addRowBtn = element.querySelector('[data-blok-table-add-row]') as HTMLElement;

      expect(addRowBtn).not.toBeNull();
      // The add-row button should be a direct child of the wrapper
      expect(addRowBtn.parentElement).toBe(element);

      // NOT inside the scroll container
      const scrollContainer = element.querySelector('[data-blok-table-scroll]');

      expect(scrollContainer?.contains(addRowBtn)).toBe(false);

      document.body.removeChild(element);
    });
  });

  describe('without colWidths (editable)', () => {
    it('creates scroll container without padding classes (grips are in overlay)', () => {
      const options = createTableOptions({
        content: [['A', 'B'], ['C', 'D']],
      });
      const table = new Table(options);
      const element = table.render();

      const scrollContainer = element.querySelector('[data-blok-table-scroll]');

      expect(scrollContainer).not.toBeNull();
      expect(scrollContainer?.classList.contains('pt-[9px]')).toBe(false);
      expect(scrollContainer?.classList.contains('pl-[9px]')).toBe(false);

      const rows = scrollContainer?.querySelectorAll('[data-blok-table-row]');

      expect(rows?.length).toBe(2);
    });

    it('scroll container HAS the overflow classes in percent mode', () => {
      // A percent table is not immune to overflow: its columns have a min-width
      // floor, so a wide (e.g. pasted 20-column) table scrolls rather than
      // collapsing. The class is a no-op while the table fits its container.
      const options = createTableOptions({
        content: [['A', 'B'], ['C', 'D']],
      });
      const table = new Table(options);
      const element = table.render();

      const scrollContainer = element.querySelector('[data-blok-table-scroll]');

      expect(scrollContainer).not.toBeNull();
      expect(scrollContainer?.classList.contains('overflow-x-auto')).toBe(true);
      expect(scrollContainer?.classList.contains('overflow-y-hidden')).toBe(true);
    });

    it('add-col button is NOT inside the scroll container (prevents unwanted horizontal scroll)', () => {
      const options = createTableOptions({
        content: [['A', 'B'], ['C', 'D']],
      });
      const table = new Table(options);
      const element = table.render();

      document.body.appendChild(element);
      table.rendered();

      const addColBtn = element.querySelector('[data-blok-table-add-col]') as HTMLElement;
      const scrollContainer = element.querySelector('[data-blok-table-scroll]');

      expect(addColBtn).not.toBeNull();
      expect(scrollContainer?.contains(addColBtn)).toBe(false);
      expect(addColBtn.parentElement).toBe(element);

      document.body.removeChild(element);
    });
  });

  describe('scroll overflow classes', () => {
    it('scroll container has overflow classes when colWidths are present', () => {
      const options = createTableOptions({
        content: [['A', 'B'], ['C', 'D']],
        colWidths: [200, 200],
      });
      const table = new Table(options);
      const element = table.render();

      const scrollContainer = element.querySelector('[data-blok-table-scroll]');

      expect(scrollContainer?.classList.contains('overflow-x-auto')).toBe(true);
      expect(scrollContainer?.classList.contains('overflow-y-hidden')).toBe(true);
    });
  });

  describe('scroll thumb', () => {
    it('hides the native scrollbar from the first render: the thumb under the table replaces it', () => {
      const table = new Table(createTableOptions({ content: [['A', 'B'], ['C', 'D']] }));
      const element = table.render();

      // Set at render: a later write on the scroller would count as an edit.
      expect(element.querySelector('[data-blok-table-scroll]')).toHaveAttribute('data-blok-thumb-scroller');
    });

    it('puts the thumb rail right under the scroller after rendered()', () => {
      const table = new Table(createTableOptions({ content: [['A', 'B'], ['C', 'D']], colWidths: [200, 200] }));
      const element = table.render();

      document.body.appendChild(element);
      table.rendered();

      const scroller = element.querySelector('[data-blok-table-scroll]');

      expect(scroller?.nextElementSibling).toHaveAttribute('data-blok-table-thumb-rail');
      expect(element.querySelectorAll('[data-blok-table-thumb-rail]')).toHaveLength(1);

      document.body.removeChild(element);
    });

    it('a read-only table gets the thumb too: it is the only scrollbar', () => {
      const table = new Table({
        ...createTableOptions({ content: [['A', 'B'], ['C', 'D']], colWidths: [200, 200] }),
        readOnly: true,
      });
      const element = table.render();

      document.body.appendChild(element);
      table.rendered();

      expect(element.querySelector('[data-blok-table-scroll]')?.nextElementSibling).toHaveAttribute('data-blok-table-thumb-rail');

      document.body.removeChild(element);
    });

    it('keeps one rail when the table is set up again', () => {
      const table = new Table(createTableOptions({ content: [['A', 'B'], ['C', 'D']], colWidths: [200, 200] }));
      const element = table.render();

      document.body.appendChild(element);
      table.rendered();
      table.rendered();

      expect(element.querySelectorAll('[data-blok-table-thumb-rail]')).toHaveLength(1);

      document.body.removeChild(element);
    });
  });

  describe('with colWidths (readOnly)', () => {
    it('initializes scroll haze overlays after rendered()', () => {
      const options: BlockToolConstructorOptions<TableData, TableConfig> = {
        ...createTableOptions({
          content: [['A', 'B'], ['C', 'D']],
          colWidths: [200, 200],
        }),
        readOnly: true,
      };
      const table = new Table(options);
      const element = table.render();

      document.body.appendChild(element);
      table.rendered();

      const leftHaze = element.querySelector('[data-blok-table-haze="left"]');
      const rightHaze = element.querySelector('[data-blok-table-haze="right"]');

      expect(leftHaze).not.toBeNull();
      expect(rightHaze).not.toBeNull();

      document.body.removeChild(element);
    });
  });

  describe('without colWidths (readOnly)', () => {
    it('still gets a scroll container so a wide fluid table can scroll', () => {
      // Regression: read-only percent tables (every published article with a
      // pasted table — onPaste clears colWidths) got NO scroll container at all,
      // because the container was gated on colWidths.
      const options: BlockToolConstructorOptions<TableData, TableConfig> = {
        ...createTableOptions({ content: [['A', 'B'], ['C', 'D']] }),
        readOnly: true,
      };
      const table = new Table(options);
      const element = table.render();

      const scrollContainer = element.querySelector('[data-blok-table-scroll]');

      expect(scrollContainer).not.toBeNull();
      expect(scrollContainer?.classList.contains('overflow-x-auto')).toBe(true);

      const rows = scrollContainer?.querySelectorAll('[data-blok-table-row]');

      expect(rows?.length).toBe(2);
    });
  });

  describe('corner drag enables scroll overflow', () => {
    it('scroll container gets overflow classes when corner drag adds a column', () => {
      // Regression: corner drag's onAddColumn did not call enableScrollOverflow,
      // causing the grid to overflow unclipped during drag.
      const options = createTableOptions({
        content: [['A', 'B'], ['C', 'D']],
      });
      const table = new Table(options);
      const element = table.render();

      document.body.appendChild(element);
      table.rendered();

      const scrollContainer = element.querySelector('[data-blok-table-scroll]') as HTMLElement;

      expect(scrollContainer).not.toBeNull();

      // Stub pointer capture APIs not available in jsdom
      HTMLElement.prototype.setPointerCapture = vi.fn();
      HTMLElement.prototype.releasePointerCapture = vi.fn();

      /*
       * The drag resizes against live layout, which jsdom does not compute: a
       * grid reporting an empty box is treated as pre-layout and left alone.
       * A fixed non-zero box lets exactly one column through (the grid never
       * appears to widen, which stops the loop).
       */
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        width: 300,
        height: 60,
        right: 300,
        bottom: 60,
        toJSON: () => ({}),
      });

      // Simulate corner drag: pointerdown then pointermove past the threshold
      const hitZone = element.querySelector('[data-blok-table-corner-drag]') as HTMLElement;

      expect(hitZone).not.toBeNull();

      hitZone.dispatchEvent(new PointerEvent('pointerdown', {
        clientX: 100,
        clientY: 100,
        pointerId: 1,
        bubbles: true,
      }));

      // Move right by 110px: past the threshold and past the grid's right edge
      hitZone.dispatchEvent(new PointerEvent('pointermove', {
        clientX: 210,
        clientY: 100,
        pointerId: 1,
        bubbles: true,
      }));

      // After one column was added via drag, scroll container must have overflow
      expect(scrollContainer.classList.contains('overflow-x-auto')).toBe(true);
      expect(scrollContainer.classList.contains('overflow-y-hidden')).toBe(true);

      // Clean up — release drag
      hitZone.dispatchEvent(new PointerEvent('pointerup', {
        clientX: 210,
        clientY: 100,
        pointerId: 1,
        bubbles: true,
      }));

      document.body.removeChild(element);
    });
  });

  describe('resize preserves scroll container', () => {
    it('scroll container exists before and after resize — no mid-drag reparenting', () => {
      const options = createTableOptions({
        content: [['A', 'B']],
      });
      const table = new Table(options);
      const element = table.render();

      document.body.appendChild(element);
      table.rendered();

      // Scroll container exists from initial render
      const scrollBefore = element.querySelector('[data-blok-table-scroll]');

      expect(scrollBefore).not.toBeNull();

      // Simulate a resize drag
      const handle = element.querySelector('[data-blok-table-resize]') as HTMLElement;

      expect(handle).not.toBeNull();

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 100, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 200 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      // Same scroll container still exists (not recreated)
      const scrollAfter = element.querySelector('[data-blok-table-scroll]');

      expect(scrollAfter).toBe(scrollBefore);

      // Grid still inside the scroll container
      const rows = scrollAfter?.querySelectorAll('[data-blok-table-row]');

      expect(rows?.length).toBe(1);

      document.body.removeChild(element);
    });
  });
});
