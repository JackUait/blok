import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TouchHold } from '../../../../src/components/utils/touch-hold';
import { TableAddControls } from '../../../../src/tools/table/table-add-controls';
import { TableCornerDrag } from '../../../../src/tools/table/table-corner-drag';
import { TableRowColControls } from '../../../../src/tools/table/table-row-col-controls';

const i18n = { t: (key: string) => key, has: () => false, getEnglishTranslation: (key: string) => key, getLocale: () => 'en' };
const size = { rows: 1, cols: 1 };

/** The block drag watches touches from the document, and a grip starts its own drag on the press. */
describe('a finger on a table control', () => {
  const onHold = vi.fn();
  const blockHold = new TouchHold();
  const blockDrag = (event: TouchEvent): void => blockHold.begin(event, { onHold, onMove: vi.fn(), onRelease: vi.fn(), onCancel: vi.fn() });
  let wrapper: HTMLElement;
  let parts: Array<{ destroy: () => void }>;

  const touch = (target: Element): void => {
    const event = new Event('touchstart', { bubbles: true, cancelable: true });

    Object.defineProperty(event, 'touches', { value: [{ clientX: 1, clientY: 1, identifier: 0, target }] });
    target.dispatchEvent(event);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    wrapper = document.createElement('div');
    wrapper.innerHTML = '<div><div data-blok-table-row><div data-blok-table-cell data-blok-table-cell-row="0" data-blok-table-cell-col="0"></div></div></div>';
    document.body.appendChild(wrapper);

    const grid = wrapper.firstElementChild as HTMLElement;
    const noop = vi.fn();

    parts = [
      new TableRowColControls({ grid, getColumnCount: () => 1, getRowCount: () => 1, isHeadingRow: () => false, isHeadingColumn: () => false, onAction: noop, onClearContents: noop, onColorChange: noop, i18n }),
      new TableAddControls({ wrapper, grid, i18n, onAddRow: noop, onAddColumn: noop, onDragStart: noop, onDragAddRow: () => true, onDragRemoveRow: () => true, onDragAddCol: () => true, onDragRemoveCol: () => true, onDragEnd: noop, getTableSize: () => size }),
      new TableCornerDrag({ wrapper, gridEl: grid, i18n, onAddRow: noop, onAddColumn: noop, onRemoveLastRow: noop, onRemoveLastColumn: noop, onDragStart: noop, onDragEnd: noop, getTableSize: () => size, canRemoveLastRow: () => false, canRemoveLastColumn: () => false }),
    ];
    document.addEventListener('touchstart', blockDrag);
  });

  afterEach(() => {
    document.removeEventListener('touchstart', blockDrag);
    blockHold.cancel();
    parts.forEach(part => part.destroy());
    wrapper.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const controls = ['[data-blok-table-grip-row]', '[data-blok-table-grip-col]', '[data-blok-table-add-row]', '[data-blok-table-add-col]', '[data-blok-table-corner-drag]'];

  it.each(controls)('never also picks up the table block: %s', (selector) => {
    const part = wrapper.querySelector(selector);

    if (part === null) {
      throw new Error(`no ${selector}`);
    }
    touch(part);
    vi.advanceTimersByTime(600);

    expect(onHold).not.toHaveBeenCalled();
  });

  it('still picks up the block from a cell', () => {
    touch(wrapper.querySelector('[data-blok-table-cell]') as Element);
    vi.advanceTimersByTime(600);

    expect(onHold).toHaveBeenCalledTimes(1);
  });

  it('drags instead of scrolling, so the browser does not cancel the pointer', () => {
    const css = readFileSync(resolve(__dirname, '../../../../src/styles/tables.css'), 'utf8');

    expect(css).toMatch(/:is\(\[data-blok-table-grip\], \[data-blok-table-add-row\], \[data-blok-table-add-col\], \[data-blok-table-corner-drag\]\) \{[^}]*touch-action: none/);
  });
});
