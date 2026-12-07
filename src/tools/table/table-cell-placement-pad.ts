import type { I18n } from '../../../types/api';
import { isKeyboardModality } from '../../components/utils/input-modality';

import type { CellPlacement } from './types';

const ROWS = ['top', 'middle', 'bottom'] as const;
const COLS = ['left', 'center', 'right'] as const;

/** Sizes in px. They must match the placement pad rules in tables.css. */
const BORDER = 1;
const INSET = 6;
const SHEET_WIDTH = 76;
const SHEET_HEIGHT = 43;
const RANGE_X = 126;
const RANGE_Y = 75;

const NINE_NAMES: Record<CellPlacement, string> = {
  'top-left': 'tools.table.placementTopLeft',
  'top-center': 'tools.table.placementTopCenter',
  'top-right': 'tools.table.placementTopRight',
  'middle-left': 'tools.table.placementMiddleLeft',
  'middle-center': 'tools.table.placementMiddleCenter',
  'middle-right': 'tools.table.placementMiddleRight',
  'bottom-left': 'tools.table.placementBottomLeft',
  'bottom-center': 'tools.table.placementBottomCenter',
  'bottom-right': 'tools.table.placementBottomRight',
};

/** The image tool already has "Left", "Center" and "Right" in every locale. */
const SIDE_NAMES = ['tools.image.alignmentLeft', 'tools.image.alignmentCenter', 'tools.image.alignmentRight'];

interface CellPlacementPadOptions {
  i18n: I18n;
  /** The saved spot, named by the side it shows on. */
  placement: CellPlacement;
  /** False when the content has no room to move up or down: only left, center and right are offered. */
  vertical: boolean;
  /** A spot to show without saving it; null ends the preview. */
  onPreview: (placement: CellPlacement | null) => void;
  onCommit: (placement: CellPlacement) => void;
}

export interface CellPlacementPad {
  element: HTMLElement;
  /** Focuses the pad after a keyboard open. */
  focus: () => void;
  destroy: () => void;
}

/** Which of three spots a 0..1 position lands on. Only the outer quarter goes to an edge. */
export const nearestSpot = (fraction: number): 0 | 1 | 2 => {
  if (fraction < 0.25) {
    return 0;
  }

  return fraction > 0.75 ? 2 : 1;
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const indexesOf = (placement: CellPlacement): { row: number; col: number } => {
  const [row, col] = placement.split('-');

  return {
    row: ROWS.indexOf(row as typeof ROWS[number]),
    col: COLS.indexOf(col as typeof COLS[number]),
  };
};

const placementAt = (row: number, col: number): CellPlacement => `${ROWS[row]}-${COLS[col]}`;

/**
 * The cell menu's Alignment control: a small cell with a sheet in it.
 * Drag the sheet, press a spot, or use the arrow keys.
 */
export const createCellPlacementPad = (options: CellPlacementPadOptions): CellPlacementPad => {
  const { i18n, vertical, onPreview, onCommit } = options;
  const state: {
    saved: CellPlacement;
    shown: CellPlacement;
    drag: { rect: DOMRect; dx: number; dy: number } | null;
  } = { saved: options.placement, shown: options.placement, drag: null };

  const element = document.createElement('div');
  const pad = document.createElement('div');
  const sheet = document.createElement('div');
  const name = document.createElement('div');
  const nameText = document.createElement('span');

  element.setAttribute('data-blok-table-placement', '');
  element.setAttribute('data-blok-testid', 'cell-placement');

  pad.setAttribute('data-blok-table-placement-pad', '');
  pad.setAttribute('data-blok-table-placement-axes', vertical ? 'both' : 'horizontal');
  pad.setAttribute('role', 'group');
  pad.setAttribute('aria-label', i18n.t('tools.table.placement'));
  pad.tabIndex = 0;
  // The arrows move the sheet: Blok's own arrow handling must not also move the caret.
  pad.setAttribute('data-blok-keyboard-owner', '');

  sheet.setAttribute('data-blok-table-placement-sheet', '');
  sheet.setAttribute('aria-hidden', 'true');

  Array.from({ length: 3 }).forEach(() => {
    const bar = document.createElement('span');

    bar.setAttribute('data-blok-table-placement-bar', '');
    sheet.appendChild(bar);
  });

  name.setAttribute('data-blok-table-placement-name', '');
  name.setAttribute('aria-live', 'polite');
  name.appendChild(nameText);

  pad.appendChild(sheet);
  element.append(pad, name);

  /** Moves the sheet to a 0..1 position on each axis. */
  const moveSheet = (x: number, y: number): void => {
    pad.style.setProperty('--_blok-pad-x', String(x));
    pad.style.setProperty('--_blok-pad-y', String(vertical ? y : 0));
  };

  const show = (placement: CellPlacement): void => {
    const { col } = indexesOf(placement);

    state.shown = placement;
    pad.setAttribute('data-blok-table-placement-value', placement);
    nameText.textContent = i18n.t(vertical ? NINE_NAMES[placement] : SIDE_NAMES[col]);
  };

  const rest = (placement: CellPlacement): void => {
    const { row, col } = indexesOf(placement);

    show(placement);
    moveSheet(col / 2, row / 2);
  };

  const follow = (event: PointerEvent): void => {
    if (state.drag === null) {
      return;
    }

    const { rect, dx, dy } = state.drag;
    const x = clamp((event.clientX - rect.left - BORDER - INSET - dx) / RANGE_X, 0, 1);
    const y = clamp((event.clientY - rect.top - BORDER - INSET - dy) / RANGE_Y, 0, 1);
    // With no room up and down the saved row is kept.
    const row = vertical ? nearestSpot(y) : indexesOf(state.saved).row;
    const placement = placementAt(row, nearestSpot(x));

    moveSheet(x, y);

    if (placement !== state.shown) {
      show(placement);
      onPreview(placement);
    }
  };

  const endDrag = (event: PointerEvent): void => {
    pad.removeAttribute('data-blok-dragging');
    state.drag = null;

    if (pad.hasPointerCapture?.(event.pointerId)) {
      pad.releasePointerCapture(event.pointerId);
    }
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || state.drag !== null) {
      return;
    }

    const rect = pad.getBoundingClientRect();
    const { row, col } = indexesOf(state.saved);
    const sheetLeft = rect.left + BORDER + INSET + RANGE_X * col / 2;
    const sheetTop = rect.top + BORDER + INSET + (vertical ? RANGE_Y * row / 2 : 0);
    const onSheet = event.clientX >= sheetLeft && event.clientX <= sheetLeft + SHEET_WIDTH
      && event.clientY >= sheetTop && event.clientY <= sheetTop + SHEET_HEIGHT;

    // A press on the empty pad brings the sheet's centre under the pointer.
    state.drag = {
      rect,
      dx: onSheet ? event.clientX - sheetLeft : SHEET_WIDTH / 2,
      dy: onSheet ? event.clientY - sheetTop : SHEET_HEIGHT / 2,
    };
    pad.setAttribute('data-blok-dragging', onSheet ? 'sheet' : 'pad');
    pad.setPointerCapture?.(event.pointerId);
    follow(event);
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (state.drag === null) {
      return;
    }

    follow(event);
    endDrag(event);

    const picked = state.shown;

    rest(picked);

    if (picked === state.saved) {
      onPreview(null);

      return;
    }

    state.saved = picked;
    onCommit(picked);
  };

  const cancel = (event?: PointerEvent): void => {
    if (state.drag === null) {
      return;
    }

    pad.removeAttribute('data-blok-dragging');
    state.drag = null;

    if (event !== undefined && pad.hasPointerCapture?.(event.pointerId)) {
      pad.releasePointerCapture(event.pointerId);
    }

    rest(state.saved);
    onPreview(null);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const step = {
      ArrowLeft: { row: 0, col: -1 },
      ArrowRight: { row: 0, col: 1 },
      ArrowUp: { row: -1, col: 0 },
      ArrowDown: { row: 1, col: 0 },
    }[event.key];

    if (step === undefined) {
      return;
    }

    // The arrows belong to the pad even at an edge: the menu must not move its focus.
    event.preventDefault();
    event.stopPropagation();

    if (state.drag !== null) {
      return;
    }

    const { row, col } = indexesOf(state.saved);
    const next = placementAt(
      vertical ? clamp(row + step.row, 0, 2) : row,
      clamp(col + step.col, 0, 2),
    );

    if (next === state.saved) {
      return;
    }

    state.saved = next;
    rest(next);
    onCommit(next);
  };

  const onPointerCancel = (event: PointerEvent): void => cancel(event);

  pad.addEventListener('pointerdown', onPointerDown);
  pad.addEventListener('pointermove', follow);
  pad.addEventListener('pointerup', onPointerUp);
  pad.addEventListener('pointercancel', onPointerCancel);
  pad.addEventListener('lostpointercapture', onPointerCancel);
  pad.addEventListener('keydown', onKeyDown);

  rest(state.saved);

  return {
    element,
    focus: (): void => {
      // A mouse open must not paint a focus ring.
      if (isKeyboardModality()) {
        pad.focus({ preventScroll: true });
      }
    },
    destroy: (): void => cancel(),
  };
};
