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
  const onAction = vi.fn();
  const onAdd = vi.fn(() => true);
  const onDragStart = vi.fn();
  const onDragEnd = vi.fn();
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
      new TableRowColControls({ grid, getColumnCount: () => 1, getRowCount: () => 1, isHeadingRow: () => false, isHeadingColumn: () => false, onAction, onClearContents: noop, onColorChange: noop, i18n }),
      new TableAddControls({ wrapper, grid, i18n, onAddRow: onAdd, onAddColumn: onAdd, onDragStart, onDragAddRow: onAdd, onDragRemoveRow: () => true, onDragAddCol: onAdd, onDragRemoveCol: () => true, onDragEnd, getTableSize: () => size }),
      new TableCornerDrag({ wrapper, gridEl: grid, i18n, onAddRow: onAdd, onAddColumn: onAdd, onRemoveLastRow: noop, onRemoveLastColumn: noop, onDragStart, onDragEnd, getTableSize: () => size, canRemoveLastRow: () => false, canRemoveLastColumn: () => false }),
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

  /** Pointer and touch events of one finger, in the browser's order. */
  const finger = (target: Element) => {
    const send = (type: string, x: number, y: number, points = [{ clientX: x, clientY: y, identifier: 0, target }]): Event => {
      const event = new Event(type, { bubbles: true, cancelable: true });

      Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : points });
      Object.defineProperty(event, 'changedTouches', { value: points });
      target.dispatchEvent(event);

      return event;
    };
    const point = (type: string, x: number, y: number): void => {
      target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', bubbles: true }));
    };

    return {
      down: (): void => {
        point('pointerdown', 0, 0);
        send('touchstart', 0, 0);
      },
      hold: (): void => {
        vi.advanceTimersByTime(600);
      },
      move: (x: number, y: number): Event => {
        point('pointermove', x, y);

        return send('touchmove', x, y);
      },
      second: (): void => {
        send('touchstart', 0, 0, [{ clientX: 0, clientY: 0, identifier: 0, target }, { clientX: 60, clientY: 60, identifier: 1, target }]);
      },
      taken: (): void => {
        point('pointercancel', 0, 0);
      },
      up: (x: number, y: number): void => {
        point('pointerup', x, y);
        send('touchend', x, y);
      },
    };
  };
  const find = (selector: string): HTMLElement => {
    const part = wrapper.querySelector<HTMLElement>(selector);

    if (part === null) {
      throw new Error(`no ${selector}`);
    }

    return Object.assign(part, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() });
  };
  const ghosts = (): number => document.querySelectorAll('[data-blok-table-drag-ghost]').length;
  const grips = ['[data-blok-table-grip-row]', '[data-blok-table-grip-col]'];
  const adders = ['[data-blok-table-add-row]', '[data-blok-table-add-col]', '[data-blok-table-corner-drag]'];

  it.each(grips)('scrolls when it moves first, and drags once held: %s', (selector) => {
    const swipe = finger(find(selector));

    swipe.down();
    expect(swipe.move(0, 90).defaultPrevented).toBe(false);
    expect(ghosts()).toBe(0);
    swipe.taken();

    const held = finger(find(selector));

    held.down();
    held.hold();
    expect(held.move(0, 90).defaultPrevented).toBe(true);
    expect(ghosts()).toBe(1);
    held.up(0, 90);
    expect(ghosts()).toBe(0);
  });

  it.each(grips)('opens no menu after a swipe from %s', async (selector) => {
    const swipe = finger(find(selector));

    swipe.down();
    swipe.move(0, 90);
    swipe.taken();
    await vi.advanceTimersByTimeAsync(0);

    expect(document.querySelector('[data-blok-popover]')).toBeNull();
  });

  it.each(adders)('scrolls when it moves first, and adds once held: %s', (selector) => {
    const swipe = finger(find(selector));

    swipe.down();
    expect(swipe.move(120, 120).defaultPrevented).toBe(false);
    swipe.taken();
    expect(onDragStart).not.toHaveBeenCalled();
    expect(onAdd).not.toHaveBeenCalled();

    const held = finger(find(selector));

    held.down();
    held.hold();
    expect(held.move(120, 120).defaultPrevented).toBe(true);
    expect(onDragStart).toHaveBeenCalledTimes(1);
    held.up(120, 120);
    expect(onDragEnd).toHaveBeenCalledTimes(1);
  });

  it.each(grips)('ends the drag, with no move and no menu, when a second one lands: %s', async (selector) => {
    const held = finger(find(selector));

    held.down();
    held.hold();
    held.move(0, 90);
    expect(ghosts()).toBe(1);
    held.second();
    expect(ghosts()).toBe(0);
    held.move(0, 120);
    held.up(0, 120);
    await vi.advanceTimersByTimeAsync(0);

    expect(ghosts()).toBe(0);
    expect(onAction).not.toHaveBeenCalled();
    expect(document.querySelector('[data-blok-popover]')).toBeNull();
  });

  it.each(adders)('stops adding when a second one lands: %s', (selector) => {
    const held = finger(find(selector));

    held.down();
    held.hold();
    held.move(120, 120);
    held.second();
    expect(onDragEnd).toHaveBeenCalledTimes(1);

    const added = onAdd.mock.calls.length;

    held.move(300, 300);
    held.up(300, 300);
    expect(onAdd).toHaveBeenCalledTimes(added);
    expect(onDragEnd).toHaveBeenCalledTimes(1);
  });

  it('leaves the scroll of a swipe to the browser', () => {
    const css = readFileSync(resolve(__dirname, '../../../../src/styles/tables.css'), 'utf8');

    expect(css).not.toMatch(/data-blok-table-(?:grip|add-row|add-col|corner-drag)[^{}]*\{[^}]*touch-action:\s*none/);
  });
});
