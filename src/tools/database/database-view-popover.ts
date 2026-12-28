import { IconDatabase20 } from '../../components/icons';
import { VIEW_ICONS } from './database-tab-bar';
import { DATABASE_MENU_CLASS, DATABASE_SUBMENU_CLOSE_DELAY_MS, DATABASE_SUBMENU_OPEN_DELAY_MS } from './database-group-menu';
import type { PopoverDesktop } from '../../components/utils/popover';
import { PopoverItemType } from '../../components/utils/popover/components/popover-item';
import type { ArrowTarget } from '../../components/flipper';
import { PopoverEvent } from '@/types/utils/popover/popover-event';
import type { API } from '../../../types';
import type { ViewType } from './types';
import { databaseMenu } from './database-menu-sheet';

interface ViewTypeOption {
  type: ViewType;
  labelKey: string;
}

/**
 * Notion's add-view order (research/08:113). Tiles draw the tab glyphs
 * (VIEW_ICONS): Notion uses one glyph per layout in both places.
 */
const VIEW_TYPES: ViewTypeOption[] = [
  { type: 'table', labelKey: 'tools.database.viewTypeTable' },
  { type: 'board', labelKey: 'tools.database.viewTypeBoard' },
  { type: 'gallery', labelKey: 'tools.database.viewTypeGallery' },
  { type: 'list', labelKey: 'tools.database.viewTypeList' },
  { type: 'chart', labelKey: 'tools.database.viewTypeChart' },
  { type: 'dashboard', labelKey: 'tools.database.viewTypeDashboard' },
  { type: 'timeline', labelKey: 'tools.database.viewTypeTimeline' },
  { type: 'feed', labelKey: 'tools.database.viewTypeFeed' },
  // Form and map are Tier 3 (D6).
  { type: 'map', labelKey: 'tools.database.viewTypeMap' },
  { type: 'calendar', labelKey: 'tools.database.viewTypeCalendar' },
  { type: 'form', labelKey: 'tools.database.viewTypeForm' },
];

const VIEW_TILE = 'database-view-tile';

/** The tiles' columns (feel/findings-toolbar V04). */
const GRID_COLUMNS = 4;

/**
 * notion-motion.md Round 42 §5: Right and Left go in reading order and wrap; Down goes down the
 * column, from the last row to "New data source"; Up from it goes to the last row's first tile.
 * Up from the top row and Down from "New data source" were not measured: the cursor stays.
 */
const gridArrowTarget = (tiles: number): ArrowTarget => (arrow, index, count) => {
  if (index < 0) return undefined;
  if (arrow === 'right') return (index + 1) % count;
  if (arrow === 'left') return (index - 1 + count) % count;
  const newSource = count > tiles ? tiles : -1;

  if (index === newSource) return arrow === 'up' ? Math.floor((tiles - 1) / GRID_COLUMNS) * GRID_COLUMNS : index;
  if (arrow === 'up') return index >= GRID_COLUMNS ? index - GRID_COLUMNS : index;
  if (index + GRID_COLUMNS < tiles) return index + GRID_COLUMNS;

  return newSource >= 0 ? newSource : index;
};

/** Notion's card of view layouts is 390 wide (feel/findings-toolbar V04). */
export const ADD_VIEW_MENU_WIDTH = 390;

/** notion-motion.md Round 32 §1 (r32-a-more-newview-narrow.*): the flyout stops 11.8 above the window bottom. */
const ASIDE_WINDOW_MARGIN = 11.8;

/** notion-motion.md Round 38 §6 (r38-fold-card.raw): with room on neither side, the card's right edge is 12.2 from the window. */
const ASIDE_OVER_WINDOW_MARGIN = 12.2;

export type ViewPopoverPlacement = 'below' | 'aside' | 'aside-left' | 'aside-over';

export interface ViewPopoverOptions {
  onSelect: (type: ViewType) => void;
  onClose?: () => void;
  api?: API;
  /** Layouts to leave out. */
  hidden?: readonly ViewType[];
  /** "New data source", the last item (research/08:113, research/23 §10). */
  onNewSource?: () => void;
}

export class DatabaseViewPopover {
  private readonly onSelect: (type: ViewType) => void;
  private readonly onClose: (() => void) | undefined;
  private readonly api: API | undefined;
  private readonly hidden: readonly ViewType[];
  private readonly onNewSource: (() => void) | undefined;
  private popover: PopoverDesktop | null = null;

  constructor(options: ViewPopoverOptions) {
    this.onSelect = options.onSelect;
    this.onClose = options.onClose;
    this.api = options.api;
    this.hidden = options.hidden ?? [];
    this.onNewSource = options.onNewSource;
  }

  private translate(key: string, fallback: string): string {
    return this.api?.i18n.t(key) ?? fallback;
  }

  /**
   * `aside`: beside a menu row, vertically centred on it, its left on the row's
   * right (notion-motion.md Round 31 §3: the fold menu's right − 4, its padding).
   * `aside-left`: the mirror, its right on the row's left (Round 32 §1).
   * `aside-over`: `aside` with no room on either side, slid in over the menu (Round 38 §6).
   * Beside the fold menu it has no "New data source": the menu has its own (Round 31 §3).
   */
  open(anchor: HTMLElement, placement: ViewPopoverPlacement = 'below', focusFirst = false): void {
    this.close();
    const aside = placement !== 'below';

    const headingEl = document.createElement('div');

    headingEl.setAttribute('data-blok-database-view-popover-heading', '');
    headingEl.textContent = this.translate('tools.database.addNewView', 'Add a new view');

    const headingItem = {
      type: PopoverItemType.Html as const,
      element: headingEl,
    };

    const shown = VIEW_TYPES.filter((option) => !this.hidden.includes(option.type));
    const items = [
      headingItem,
      ...shown.map((option) => {
        const el = this.createViewItem(option);

        return {
          type: PopoverItemType.Html as const,
          name: VIEW_TILE,
          element: el,
          closeOnActivate: true,
        };
      }),
      ...(this.onNewSource === undefined || aside ? [] : [{ type: PopoverItemType.Separator as const }, {
        type: PopoverItemType.Html as const,
        element: this.createNewSourceItem(this.onNewSource),
        closeOnActivate: true,
      }]),
    ];

    this.popover = databaseMenu({
      // The second class lays the tiles out as Notion's 4-column grid (feel/findings-toolbar V04).
      class: `${DATABASE_MENU_CLASS} blok-database-add-view-menu`,
      animateClose: true,
      items,
      trigger: anchor,
      // motion-addview.json: Notion's card starts 4px under the "+".
      offset: aside ? 0 : 4,
      // The list it opens beside may still be scaling in.
      ...(aside ? { followTrigger: true, placeLeftOfAnchor: true, asideSide: placement === 'aside-left' ? 'left' as const : 'right' as const, viewportMargin: ASIDE_WINDOW_MARGIN } : {}),
      ...(placement === 'aside-over' ? { asideStayMargin: ASIDE_OVER_WINDOW_MARGIN } : {}),
      width: `${ADD_VIEW_MENU_WIDTH}px`,
      // A keyboard user lands on the first tile.
      autoFocusFirstItem: focusFirst,
    }, this.api?.i18n, { title: this.translate('tools.database.addNewView', 'Add a new view') });

    this.popover.on(PopoverEvent.Closed, () => {
      if (this.popover !== null) {
        const p = this.popover;
        this.popover = null;
        p.destroy();
        this.onClose?.();
      }
    });

    this.popover.nestedOpenDelay = DATABASE_SUBMENU_OPEN_DELAY_MS;

    this.popover.nestedCloseDelay = DATABASE_SUBMENU_CLOSE_DELAY_MS;
    this.popover.show();
    this.popover.setArrowTarget(gridArrowTarget(shown.length));
    // notion-motion.md Round 15 §A: Table is filled on open, and stays filled while another tile is hovered: the keyboard cursor.
    if (!focusFirst) this.popover.focusItemByName(VIEW_TILE);
  }

  /** A button, so the menu's arrow keys reach it and Enter picks it. */
  private createViewItem(option: ViewTypeOption): HTMLElement {
    const item = document.createElement('button');
    const iconEl = document.createElement('span');
    const labelEl = document.createElement('span');

    item.type = 'button';
    item.setAttribute('data-blok-database-view-option', option.type);
    iconEl.setAttribute('data-blok-database-view-option-icon', '');
    iconEl.innerHTML = VIEW_ICONS[option.type] ?? '';
    labelEl.setAttribute('data-blok-database-view-option-label', '');
    labelEl.textContent = this.translate(option.labelKey, '');
    item.append(iconEl, labelEl);
    item.addEventListener('click', () => {
      this.onSelect(option.type);
    });

    return item;
  }

  private createNewSourceItem(onNewSource: () => void): HTMLElement {
    const item = document.createElement('button');
    const iconEl = document.createElement('span');
    const labelEl = document.createElement('span');

    item.type = 'button';
    item.setAttribute('data-blok-database-view-option', 'new-source');
    item.setAttribute('data-blok-database-view-new-source', '');
    iconEl.setAttribute('data-blok-database-view-option-icon', '');
    iconEl.innerHTML = IconDatabase20;
    labelEl.setAttribute('data-blok-database-view-option-label', '');
    labelEl.textContent = this.translate('tools.database.newDataSource', 'New data source');
    item.append(iconEl, labelEl);
    item.addEventListener('click', () => onNewSource());

    return item;
  }

  /** A node of the open menu, or of a submenu. */
  contains(node: Node): boolean {
    return this.popover?.hasNode(node) === true;
  }

  close(): void {
    if (this.popover !== null) {
      const popover = this.popover;
      this.popover = null;
      popover.destroy();
      this.onClose?.();
    }
  }

  destroy(): void {
    this.close();
  }
}
