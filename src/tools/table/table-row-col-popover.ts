import type { I18n } from '../../../types/api';
import {
  IconCopy20,
  IconArrowUp20,
  IconClearContentsFilled20,
  IconMoveDown20,
  IconMoveLeft20,
  IconMoveRight20,
  IconPaintRoller20,
  IconTrash20,
  IconHeaderRow20,
  IconHeaderColumn20,
} from '../../components/icons';
import { MODIFIER_KEY } from '../../components/constants';
import { popoverOrSheet, PopoverItemType } from '../../components/utils/popover';
import type { PopoverDesktop } from '../../components/utils/popover';
import { getElementDirection } from '../../components/utils/direction';

import { createCellColorPicker } from './table-cell-color-picker';
import type { CellColorMode } from './table-cell-color-picker';
import { GRIP_HOVER_LENGTH, GRIP_HOVER_SIZE, sizeGrip } from './table-grip-visuals';
import { createHeadingToggle } from './table-heading-toggle';
import type { RowColAction } from './table-row-col-controls';

import { PopoverEvent } from '@/types/utils/popover/popover-event';
import type { PopoverItemParams } from '@/types/utils/popover/popover-item';
import { menuWidthPx } from '../../components/utils/popover/menu-width';

/**
 * State for the currently active grip popover.
 */
export interface PopoverState {
  popover: PopoverDesktop | null;
  grip: HTMLElement | null;
}

/**
 * Options for building popover menu items.
 */
export interface PopoverMenuOptions {
  getColumnCount: () => number;
  getRowCount: () => number;
  isHeadingRow: () => boolean;
  isHeadingColumn: () => boolean;
  onAction: (action: RowColAction) => void;
  /** Wipe the content of every cell in the grip's `count` rows/columns from `index` (colors survive). */
  onClearContents: (type: 'row' | 'col', index: number, count: number) => void;
  /** Paint every cell in the grip's `count` rows/columns from `index`. */
  onColorChange: (type: 'row' | 'col', index: number, color: string | null, mode: CellColorMode, count: number) => void;
  i18n: I18n;
}

/**
 * The grip menu's Color entry.
 *
 * It lives INSIDE the grip popover as a nested submenu rather than on the
 * drag-selection pill, which is a separate ROOT popover: opening the pill's
 * menu triggers the registry's mutual exclusion, hiding the grip popover and
 * firing its Closed handler while the colour menu is still being shown. A
 * nested submenu is mounted inside its opener and never registers, so the grip
 * popover stays open beneath it.
 */
const buildColorItem = (
  type: 'row' | 'col',
  index: number,
  count: number,
  options: PopoverMenuOptions
): PopoverItemParams => {
  const { element, focusActiveSwatch } = createCellColorPicker({
    i18n: options.i18n,
    onColorSelect: (color, mode) => {
      options.onColorChange(type, index, color, mode, count);
    },
  });

  return {
    icon: IconPaintRoller20,
    title: options.i18n.t('tools.table.cellColor'),
    name: 'cellColor',
    children: {
      items: [{
        type: PopoverItemType.Html,
        element,
      }],
      isFlippable: false,
      onOpen: () => {
        queueMicrotask(focusActiveSwatch);
      },
    },
  };
};

/**
 * Duplicate + Clear contents, shared by both menus. "Clear" reuses the
 * selection pill's own label: it is the same operation on the same cells.
 */
const buildEditItems = (
  type: 'row' | 'col',
  index: number,
  count: number,
  options: PopoverMenuOptions
): PopoverItemParams[] => [
  {
    icon: IconCopy20,
    name: `table-duplicate-${type}`,
    title: options.i18n.t(type === 'row' ? 'tools.table.duplicateRow' : 'tools.table.duplicateColumn'),
    secondaryLabel: MODIFIER_KEY === 'Meta' ? '⌘D' : 'Ctrl+D',
    closeOnActivate: true,
    onActivate: (): void => {
      options.onAction({ type: type === 'row' ? 'duplicate-row' : 'duplicate-col', index, ...spanCount(count) });
    },
  },
  {
    icon: IconClearContentsFilled20,
    name: `table-clear-${type}`,
    title: options.i18n.t('tools.table.clearSelection'),
    isDestructive: true,
    closeOnActivate: true,
    onActivate: (): void => {
      options.onClearContents(type, index, count);
    },
  },
];

/** No count means one row/column. */
const spanCount = (count: number): { count?: number } => (count > 1 ? { count } : {});

/**
 * Callbacks the popover needs from the controls class.
 */
export interface OpenPopoverCallbacks {
  clearHideTimeout: () => void;
  hideAllGripsExcept: (grip: HTMLElement) => void;
  applyActiveClasses: (grip: HTMLElement) => void;
  applyVisibleClasses: (grip: HTMLElement) => void;
  scheduleHideAll: () => void;
  destroyPopover: () => void;
  onGripPopoverClose?: () => void;
}

/**
 * Build the popover menu items for a column grip. A merged cell's grip stands
 * for all `count` columns it covers.
 */
export const buildColumnMenuItems = (colIndex: number, options: PopoverMenuOptions, count = 1): PopoverItemParams[] => {
  const headingItems: PopoverItemParams[] = colIndex === 0
    ? [
      {
        type: PopoverItemType.Html,
        element: createHeadingToggle({
          icon: IconHeaderColumn20,
          label: options.i18n.t('tools.table.headerColumn'),
          isActive: options.isHeadingColumn(),
          onToggle: () => {
            options.onAction({ type: 'toggle-heading-column' });
          },
        }),
      },
    ]
    : [];

  const baseItems: PopoverItemParams[] = [
    buildColorItem('col', colIndex, count, options),
    {
      icon: IconMoveLeft20,
      name: 'table-insert-column-left',
      title: options.i18n.t('tools.table.insertColumnLeft'),
      closeOnActivate: true,
      onActivate: (): void => {
        options.onAction({ type: 'insert-col-left', index: colIndex });
      },
    },
    {
      icon: IconMoveRight20,
      name: 'table-insert-column-right',
      title: options.i18n.t('tools.table.insertColumnRight'),
      closeOnActivate: true,
      onActivate: (): void => {
        options.onAction({ type: 'insert-col-right', index: colIndex + count - 1 });
      },
    },
    ...buildEditItems('col', colIndex, count, options),
  ];

  const canDelete = options.getColumnCount() > count;
  const deleteItems: PopoverItemParams[] = [
    {
      icon: IconTrash20,
      name: 'table-delete-column',
      title: options.i18n.t('tools.table.deleteColumn'),
      isDestructive: true,
      isDisabled: !canDelete,
      closeOnActivate: true,
      onActivate: (): void => {
        options.onAction({ type: 'delete-col', index: colIndex, ...spanCount(count) });
      },
    },
  ];

  return [...headingItems, ...baseItems, ...deleteItems];
};

/**
 * Build the popover menu items for a row grip. A merged cell's grip stands
 * for all `count` rows it covers.
 */
export const buildRowMenuItems = (rowIndex: number, options: PopoverMenuOptions, count = 1): PopoverItemParams[] => {
  const headingItems: PopoverItemParams[] = rowIndex === 0
    ? [
      {
        type: PopoverItemType.Html,
        element: createHeadingToggle({
          icon: IconHeaderRow20,
          label: options.i18n.t('tools.table.headerRow'),
          isActive: options.isHeadingRow(),
          onToggle: () => {
            options.onAction({ type: 'toggle-heading' });
          },
        }),
      },
    ]
    : [];

  const baseItems: PopoverItemParams[] = [
    buildColorItem('row', rowIndex, count, options),
    {
      icon: IconArrowUp20,
      name: 'table-insert-row-above',
      title: options.i18n.t('tools.table.insertRowAbove'),
      closeOnActivate: true,
      onActivate: (): void => {
        options.onAction({ type: 'insert-row-above', index: rowIndex });
      },
    },
    {
      icon: IconMoveDown20,
      name: 'table-insert-row-below',
      title: options.i18n.t('tools.table.insertRowBelow'),
      closeOnActivate: true,
      onActivate: (): void => {
        options.onAction({ type: 'insert-row-below', index: rowIndex + count - 1 });
      },
    },
    ...buildEditItems('row', rowIndex, count, options),
  ];

  const canDelete = options.getRowCount() > count;
  const deleteItems: PopoverItemParams[] = [
    {
      icon: IconTrash20,
      name: 'table-delete-row',
      title: options.i18n.t('tools.table.deleteRow'),
      isDestructive: true,
      isDisabled: !canDelete,
      closeOnActivate: true,
      onActivate: (): void => {
        options.onAction({ type: 'delete-row', index: rowIndex, ...spanCount(count) });
      },
    },
  ];

  return [...headingItems, ...baseItems, ...deleteItems];
};

// Notion's row menu, from the user's 2x screenshot: 2.5px past the grip, its top 1.5px under the grip's top.
const ROW_MENU_GAP = 2.5;
const ROW_MENU_TOP = 1.5;

/**
 * Beside the row grip, over the row, top level with the grip; on the other side only when that one has no room.
 * The grip grows to its open size with a transition, so the menu is placed on the open box, not the live one.
 * The box keeps the grip's centre.
 */
const rowMenuPlacement = (grip: HTMLElement) => {
  const rect = grip.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;

  return {
    position: new DOMRect(centerX - GRIP_HOVER_SIZE / 2, centerY - GRIP_HOVER_LENGTH / 2, GRIP_HOVER_SIZE, GRIP_HOVER_LENGTH),
    positionContext: grip.parentElement ?? grip,
    placeLeftOfAnchor: true,
    asideSide: getElementDirection(grip) === 'rtl' ? ('left' as const) : ('right' as const),
    asideFlip: true,
    asideTopOffset: ROW_MENU_TOP,
    offset: ROW_MENU_GAP,
    viewportMargin: 12,
  };
};

/**
 * Create a popover anchored to the given grip and prepare it for display.
 * Returns the new state. The caller must call `popover.show()` after
 * storing the state so that any callbacks fired during show see the
 * updated popover reference.
 */
export const createGripPopover = (
  type: 'row' | 'col',
  index: number,
  count: number,
  grips: { col: HTMLElement[]; row: HTMLElement[] },
  menuOptions: PopoverMenuOptions,
  callbacks: OpenPopoverCallbacks
): PopoverState => {
  callbacks.destroyPopover();
  callbacks.clearHideTimeout();

  const grip = type === 'col'
    ? grips.col[index]
    : grips.row[index];

  if (!grip) {
    return { popover: null, grip: null };
  }

  const items = type === 'col'
    ? buildColumnMenuItems(index, menuOptions, count)
    : buildRowMenuItems(index, menuOptions, count);

  const baseParams = {
    items,
    trigger: grip,
    flippable: true,
    searchable: true,
    class: 'blok-table-menu',
    width: menuWidthPx(type === 'col' ? 'table-column-menu' : 'table-row-menu', menuOptions.i18n.getLocale?.()),
    messages: {
      search: menuOptions.i18n.t('tools.database.searchActions'),
      nothingFound: menuOptions.i18n.t('popover.nothingFound'),
    },
  };
  const popover = popoverOrSheet(type === 'row' ? { ...baseParams, ...rowMenuPlacement(grip) } : baseParams, {
    // The grip's own label says how to use it, not what it is.
    title: menuOptions.i18n.t(type === 'row' ? 'tools.table.rows' : 'tools.table.columns'),
    close: menuOptions.i18n.t('find.close'),
    back: menuOptions.i18n.t('a11y.back'),
  });

  // Cmd/Ctrl+D runs Duplicate while the menu is open, as its label shows.
  popover.getElement().addEventListener('keydown', (event: KeyboardEvent) => {
    const modifier = MODIFIER_KEY === 'Meta' ? event.metaKey : event.ctrlKey;

    if (!modifier || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'd') {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    popover.activateItemByName(`table-duplicate-${type}`);
  });

  popover.on(PopoverEvent.Closed, () => {
    // The caller's destroyPopover handles nulling the shared state and
    // calling popover.destroy(). The re-entrant Closed event is caught
    // by the guard inside destroyPopover (checks if popover is already null).
    callbacks.destroyPopover();
    callbacks.applyVisibleClasses(grip);
    callbacks.scheduleHideAll();
    callbacks.onGripPopoverClose?.();
  });

  // Hide all other grips and make the active one blue
  callbacks.hideAllGripsExcept(grip);
  callbacks.applyActiveClasses(grip);

  // Expand the grip to hover size so it remains visible while popover is open
  sizeGrip(grip, type, true);

  return { popover, grip };
};
