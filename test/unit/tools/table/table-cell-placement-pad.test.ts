import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { createCellPlacementPad, nearestSpot } from '../../../../src/tools/table/table-cell-placement-pad';
import type { CellPlacementPad } from '../../../../src/tools/table/table-cell-placement-pad';
import type { I18n } from '../../../../types/api';

const PAD = '[data-blok-table-placement-pad]';
const SHEET = '[data-blok-table-placement-sheet]';
const BAR = '[data-blok-table-placement-bar]';
const NAME = '[data-blok-table-placement-name]';

/** The pad sits at (100, 200) on screen. */
const PAD_LEFT = 100;
const PAD_TOP = 200;

const i18n = { t: (key: string) => key, has: () => true } as unknown as I18n;

const pointer = (type: string, clientX: number, clientY: number): PointerEvent =>
  new PointerEvent(type, { clientX, clientY, bubbles: true, pointerId: 1, button: 0 });

describe('cell placement pad', () => {
  let pad: CellPlacementPad;
  let onPreview: ReturnType<typeof vi.fn<(placement: string | null) => void>>;
  let onCommit: ReturnType<typeof vi.fn<(placement: string) => void>>;

  const mount = (placement: Parameters<typeof createCellPlacementPad>[0]['placement'], vertical = true): void => {
    pad = createCellPlacementPad({ i18n, placement, vertical, onPreview, onCommit });
    document.body.appendChild(pad.element);

    const area = pad.element.querySelector<HTMLElement>(PAD);

    if (area === null) {
      throw new Error('no pad');
    }

    vi.spyOn(area, 'getBoundingClientRect').mockReturnValue(new DOMRect(PAD_LEFT, PAD_TOP, 216, vertical ? 132 : 57));
    area.setPointerCapture = vi.fn();
    area.releasePointerCapture = vi.fn();
  };

  const area = (): HTMLElement => pad.element.querySelector<HTMLElement>(PAD) as HTMLElement;
  const sheet = (): HTMLElement => pad.element.querySelector<HTMLElement>(SHEET) as HTMLElement;
  const name = (): string => pad.element.querySelector(NAME)?.textContent ?? '';

  beforeEach(() => {
    vi.clearAllMocks();
    onPreview = vi.fn<(placement: string | null) => void>();
    onCommit = vi.fn<(placement: string) => void>();
  });

  afterEach(() => {
    pad?.destroy();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('nearestSpot', () => {
    it('lands on the edge only inside the outer quarter', () => {
      expect(nearestSpot(0.24)).toBe(0);
      expect(nearestSpot(0.25)).toBe(1);
      expect(nearestSpot(0.75)).toBe(1);
      expect(nearestSpot(0.76)).toBe(2);
    });
  });

  describe('at rest', () => {
    it('shows a sheet with three bars and names the current spot', () => {
      mount('middle-right');

      expect(sheet().querySelectorAll(BAR)).toHaveLength(3);
      expect(area().getAttribute('data-blok-table-placement-value')).toBe('middle-right');
      expect(name()).toBe('tools.table.placementMiddleRight');
      expect(area().style.getPropertyValue('--_blok-pad-x')).toBe('1');
      expect(area().style.getPropertyValue('--_blok-pad-y')).toBe('0.5');
    });

    it('is one focusable group named Alignment', () => {
      mount('top-left');

      expect(area().tabIndex).toBe(0);
      expect(area().getAttribute('role')).toBe('group');
      expect(area().getAttribute('aria-label')).toBe('tools.table.placement');
      // Without it Blok's own arrow handling moves the caret out of the table and the menu closes.
      expect(area().hasAttribute('data-blok-keyboard-owner')).toBe(true);
      expect(area().hasAttribute('data-blok-dragging')).toBe(false);
    });

    it('offers both axes when the content can move up and down', () => {
      mount('top-left', true);

      expect(area().getAttribute('data-blok-table-placement-axes')).toBe('both');
    });

    it('offers only left, center and right when it cannot, and names the side alone', () => {
      mount('bottom-center', false);

      expect(area().getAttribute('data-blok-table-placement-axes')).toBe('horizontal');
      expect(name()).toBe('tools.image.alignmentCenter');
      expect(area().style.getPropertyValue('--_blok-pad-y')).toBe('0');
    });
  });

  describe('dragging the sheet', () => {
    // Rest spot middle-right: the sheet's box starts at pad + 1 border + 6 inset + 126 range.
    const SHEET_X = PAD_LEFT + 1 + 6 + 126;
    const SHEET_Y = PAD_TOP + 1 + 6 + 37.5;

    it('previews the nearest spot while held and saves it on release', () => {
      mount('middle-right');

      area().dispatchEvent(pointer('pointerdown', SHEET_X + 10, SHEET_Y + 10));
      sheet().dispatchEvent(pointer('pointermove', SHEET_X + 10, SHEET_Y + 10));

      expect(area().hasAttribute('data-blok-dragging')).toBe(true);

      // Far past the top-left corner: the sheet stops at the edge.
      area().dispatchEvent(pointer('pointermove', PAD_LEFT - 50, PAD_TOP - 50));

      expect(onPreview).toHaveBeenLastCalledWith('top-left');
      expect(name()).toBe('tools.table.placementTopLeft');
      expect(area().style.getPropertyValue('--_blok-pad-x')).toBe('0');
      expect(area().style.getPropertyValue('--_blok-pad-y')).toBe('0');
      expect(onCommit).not.toHaveBeenCalled();

      area().dispatchEvent(pointer('pointerup', PAD_LEFT - 50, PAD_TOP - 50));

      expect(onCommit).toHaveBeenCalledTimes(1);
      expect(onCommit).toHaveBeenCalledWith('top-left');
      expect(area().hasAttribute('data-blok-dragging')).toBe(false);
      expect(area().getAttribute('data-blok-table-placement-value')).toBe('top-left');
    });

    it('follows the pointer between spots, then lands on the nearest one', () => {
      mount('middle-right');

      area().dispatchEvent(pointer('pointerdown', SHEET_X + 10, SHEET_Y + 10));
      // 63px left of rest is half the 126px range.
      area().dispatchEvent(pointer('pointermove', SHEET_X + 10 - 50, SHEET_Y + 10));

      expect(Number(area().style.getPropertyValue('--_blok-pad-x'))).toBeCloseTo(1 - 50 / 126, 5);
      expect(onPreview).toHaveBeenLastCalledWith('middle-center');

      area().dispatchEvent(pointer('pointerup', SHEET_X + 10 - 50, SHEET_Y + 10));

      expect(area().style.getPropertyValue('--_blok-pad-x')).toBe('0.5');
      expect(onCommit).toHaveBeenCalledWith('middle-center');
    });

    it('does not save when the sheet is dropped where it was', () => {
      mount('middle-right');

      area().dispatchEvent(pointer('pointerdown', SHEET_X + 10, SHEET_Y + 10));
      area().dispatchEvent(pointer('pointerup', SHEET_X + 10, SHEET_Y + 10));

      expect(onCommit).not.toHaveBeenCalled();
      expect(onPreview).toHaveBeenLastCalledWith(null);
    });

    it('a press on the empty pad brings the sheet under the pointer', () => {
      mount('middle-right');

      // Bottom-left corner of the pad.
      area().dispatchEvent(pointer('pointerdown', PAD_LEFT + 10, PAD_TOP + 125));

      expect(onPreview).toHaveBeenLastCalledWith('bottom-left');

      area().dispatchEvent(pointer('pointerup', PAD_LEFT + 10, PAD_TOP + 125));

      expect(onCommit).toHaveBeenCalledWith('bottom-left');
    });

    it('goes back to the saved spot when the drag is cancelled', () => {
      mount('middle-right');

      area().dispatchEvent(pointer('pointerdown', SHEET_X + 10, SHEET_Y + 10));
      area().dispatchEvent(pointer('pointermove', PAD_LEFT, PAD_TOP));
      area().dispatchEvent(pointer('pointercancel', PAD_LEFT, PAD_TOP));

      expect(onCommit).not.toHaveBeenCalled();
      expect(onPreview).toHaveBeenLastCalledWith(null);
      expect(area().hasAttribute('data-blok-dragging')).toBe(false);
      expect(area().style.getPropertyValue('--_blok-pad-x')).toBe('1');
      expect(name()).toBe('tools.table.placementMiddleRight');
    });

    it('drops the preview when destroyed mid-drag', () => {
      mount('middle-right');

      area().dispatchEvent(pointer('pointerdown', SHEET_X + 10, SHEET_Y + 10));
      area().dispatchEvent(pointer('pointermove', PAD_LEFT, PAD_TOP));
      onPreview.mockClear();
      pad.destroy();

      expect(onPreview).toHaveBeenCalledWith(null);
      expect(onCommit).not.toHaveBeenCalled();
    });

    it('slides only sideways and keeps the saved row when up and down do nothing', () => {
      mount('bottom-right', false);

      area().dispatchEvent(pointer('pointerdown', SHEET_X + 10, PAD_TOP + 20));
      area().dispatchEvent(pointer('pointermove', PAD_LEFT - 50, PAD_TOP - 300));

      expect(onPreview).toHaveBeenLastCalledWith('bottom-left');
      expect(area().style.getPropertyValue('--_blok-pad-y')).toBe('0');
      expect(name()).toBe('tools.image.alignmentLeft');

      area().dispatchEvent(pointer('pointerup', PAD_LEFT - 50, PAD_TOP - 300));

      expect(onCommit).toHaveBeenCalledWith('bottom-left');
    });

    it('ignores a second button', () => {
      mount('middle-right');

      area().dispatchEvent(new PointerEvent('pointerdown', { clientX: PAD_LEFT, clientY: PAD_TOP, bubbles: true, button: 2 }));

      expect(area().hasAttribute('data-blok-dragging')).toBe(false);
      expect(onPreview).not.toHaveBeenCalled();
    });
  });

  describe('arrow keys', () => {
    const press = (key: string): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });

      area().dispatchEvent(event);

      return event;
    };

    it('move the sheet one spot and save it', () => {
      mount('middle-center');

      const event = press('ArrowLeft');

      expect(onCommit).toHaveBeenLastCalledWith('middle-left');
      expect(event.defaultPrevented).toBe(true);

      press('ArrowUp');
      expect(onCommit).toHaveBeenLastCalledWith('top-left');

      press('ArrowRight');
      expect(onCommit).toHaveBeenLastCalledWith('top-center');

      press('ArrowDown');
      expect(onCommit).toHaveBeenLastCalledWith('middle-center');
      expect(name()).toBe('tools.table.placementMiddleCenter');
    });

    it('stop at the edge without saving again', () => {
      mount('top-left');

      const event = press('ArrowLeft');

      press('ArrowUp');

      expect(onCommit).not.toHaveBeenCalled();
      // The key still belongs to the pad: the menu must not move its focus.
      expect(event.defaultPrevented).toBe(true);
    });

    it('do not reach the menu around the pad', () => {
      mount('middle-center');

      const outer = vi.fn();

      document.body.addEventListener('keydown', outer);
      press('ArrowRight');
      document.body.removeEventListener('keydown', outer);

      expect(outer).not.toHaveBeenCalled();
    });

    it('leave other keys alone', () => {
      mount('middle-center');

      const event = press('Escape');

      expect(event.defaultPrevented).toBe(false);
      expect(onCommit).not.toHaveBeenCalled();
    });

    it('move only sideways when up and down do nothing', () => {
      mount('bottom-center', false);

      press('ArrowUp');
      press('ArrowDown');

      expect(onCommit).not.toHaveBeenCalled();

      press('ArrowRight');

      expect(onCommit).toHaveBeenLastCalledWith('bottom-right');
      expect(name()).toBe('tools.image.alignmentRight');
    });
  });
});
