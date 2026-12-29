import { ScrollThumb } from './scroll-thumb';
import { startListReorder } from './list-reorder';
import { IconCheck20, IconDotsHorizontal20, IconMenu20, IconPlus20 } from '../icons';
import { DATA_ATTR } from '../constants/data-attributes';
import { syncPortalDirection } from './portal-direction';
import { isKeyboardModality } from './input-modality';
import { SearchInput, SearchInputEvent } from './popover/components/search-input';
import { createPositionTracker, positionFixedAnchored, type PositionTracker } from './popover/anchored-position';
import { promoteToTopLayer, removeFromTopLayer } from './top-layer';
import { isMobileScreen } from './browser';
import { sheetAround } from './popover/popover-sheet';
import type { PopoverSheet } from './popover/popover-sheet';
import { markSheetCards } from './popover/sheet-form';
import { PopoverEvent } from '@/types/utils/popover/popover-event';

export interface OverflowListRow {
  id: string;
  name: string;
  /** Drawn before the name: a trusted SVG string, or plain text such as an emoji. */
  icon: { svg: string } | { text: string };
  active: boolean;
  /** Stays where it is: no handle, and no row drops above it. */
  fixed?: boolean;
}

export interface OverflowListOptions {
  /** The "N more…" button; the list hangs below it. */
  anchor: HTMLElement;
  /** Attribute prefix: `<prefix>-dropdown`, `-item`, `-name`, `-check`, `-handle`, `-menu`, `-separator`, `-new`, `-empty`. */
  prefix: string;
  /** The card's set width. Omitted: the stylesheet's. */
  width?: string;
  /** The row attribute that carries its id. */
  idAttribute: string;
  rows: OverflowListRow[];
  /** `close`: the way out of the sheet a phone shows. */
  labels: { search: string; handle: string; menu: string; newItem: string; noResults: string; close?: string };
  /** Read-only rows only open their item: no handle, no "•••". */
  readOnly: boolean;
  /** Each row, once it is drawn. */
  onRow?: (row: HTMLElement, id: string) => void;
  /** `byKeyboard`: Enter in the search field picked it. */
  onSelect: (id: string, byKeyboard: boolean) => void;
  /** A row dropped between two neighbours; null at either end. Omitted: no drag handle. */
  onReorder?: (id: string, afterId: string | null, beforeId: string | null) => void;
  /** "•••" on a row. The caller's menu lives outside the list. Omitted: no "•••". */
  onMenu?: (button: HTMLElement, id: string, row: HTMLElement) => void;
  /** Omitted: no new-item row. Gets the row, for a menu that opens beside it, and whether a key picked it. */
  onNew?: (row: HTMLElement, byKeyboard: boolean) => void;
  /** The list stays open when the new-item row opens something beside it. */
  keepOpenOnNew?: boolean;
  /** A second new-item row below the first ("New data source"). */
  onNewSecond?: { label: string; icon: string; activate: () => void };
  /** A node outside the list that still belongs to it (the row menu). */
  ownsNode: (target: Node) => boolean;
  /** Escape closes the caller's top layer first; true when it closed one. */
  closeLayer: () => boolean;
  /** A menu over the list (Add view beside it) takes the arrows and Enter while it is open. */
  yieldsKeys?: () => boolean;
  /** The list's top in the window, from the anchor's box and the list's height; unset: below the anchor, flipped by room. */
  placeTop?: (anchor: DOMRect, height: number) => number;
  /** True while a layer over the list is open: an outside press closes only that layer, not the list. */
  peelsOutsidePress?: () => boolean;
  /** An element whose own Escape must not close the list (a rename field). */
  ownsEscape: (target: EventTarget | null) => boolean;
  /** `escape`: Escape closed it. */
  onClose?: (escape: boolean) => void;
}

/**
 * The tabs a bar keeps, in order: the leading ones that fit in `budget`. The
 * current tab always stays (research/21 §2); when it is past them it takes the
 * place of the last ones, so the strip keeps view order. -1: no current tab.
 */
export const tabsThatFit = (widths: readonly number[], current: number, budget: number, gap: number): number[] => {
  const leading = (count: number): number[] => Array.from({ length: count }, (_, i) => i);
  const fits = (indices: number[]): boolean =>
    indices.reduce((sum, i) => sum + widths[i], 0) + gap * Math.max(0, indices.length - 1) <= budget;
  const longestRun = (limit: number, then: number[]): number => {
    const miss = leading(limit).findIndex((i) => !fits([...leading(i + 1), ...then]));

    return miss === -1 ? limit : miss;
  };
  const kept = longestRun(widths.length, []);

  if (current < kept || current >= widths.length) {
    return leading(kept);
  }

  return [...leading(longestRun(current, [current])), current];
};

/**
 * The "N more…" list (research/13 §3a): a search field, every item in order
 * with a drag handle and "•••", then a new-item row. Shared by the database
 * view tabs and the tabs block.
 */
const listIds = { next: 0 };
/** Past the 200ms close, for a fade that never settles. */
const CLOSE_FALLBACK_MS = 300;
/** Per prefix, the remover of a list still fading out. Owners make a new list per open, so this cannot live on the instance. */
const fading = new Map<string, () => void>();

export class OverflowList {
  private options: OverflowListOptions;
  private element: HTMLElement | null = null;
  /** Holds the list on a phone. */
  private sheet: PopoverSheet | null = null;
  private search: SearchInput | null = null;
  private tracker: PositionTracker | null = null;
  private cancelDrag: (() => void) | null = null;
  private highlighted: HTMLElement | null = null;
  /** A layer was open when the press began; the popover registry closes it before mousedown. */
  private pressPeeled = false;
  private readonly listId = `blok-overflow-list-${++listIds.next}`;

  constructor(options: OverflowListOptions) {
    this.options = options;
  }

  public get isOpen(): boolean {
    return this.element !== null;
  }

  /** The list mounts on body: an owner's outside-click check asks here. */
  public contains(node: Node): boolean {
    return this.element?.contains(node) === true;
  }

  public open(): void {
    const { prefix, rows, labels } = this.options;
    const dropdown = document.createElement('div');

    fading.get(prefix)?.();

    dropdown.setAttribute(DATA_ATTR.keyboardOwner, '');

    const searchItems = rows.map((row) => ({ title: row.name }));
    const search = new SearchInput({ items: searchItems, placeholder: labels.search, controlsId: this.listId });
    const rowElements = rows.map((row, index) => this.createRow(row, index));
    const listbox = document.createElement('div');
    const empty = document.createElement('div');

    listbox.id = this.listId;
    listbox.setAttribute('role', 'listbox');
    listbox.setAttribute('aria-label', labels.search);
    empty.setAttribute(`${prefix}-empty`, '');
    empty.hidden = true;
    empty.textContent = labels.noResults;

    // Matches stay in order; the shared search only decides which match.
    search.on(SearchInputEvent.Search, ({ query, items }) => {
      rowElements.forEach((row, index) => {
        row.toggleAttribute('hidden', query !== '' && !items.includes(searchItems[index]));
      });
      const shown = rowElements.filter((row) => !row.hidden);

      empty.hidden = shown.length > 0;
      this.markCards();
      this.highlight(query === '' ? this.currentRow() : shown[0] ?? null);
    });
    listbox.append(...rowElements);
    this.search = search;

    const onNew = this.options.onNew;

    if (onNew !== undefined) {
      listbox.appendChild(this.createNewRow(onNew));
    }
    if (this.options.onNewSecond !== undefined) {
      const second = this.options.onNewSecond;

      listbox.appendChild(this.createNewRow(() => second.activate(), { label: second.label, icon: second.icon, suffix: 'new-second' }));
    }
    // Outside the listbox: only options belong in it.
    dropdown.append(search.getElement(), empty, listbox);
    this.element = dropdown;

    if (isMobileScreen()) {
      this.openSheet(dropdown);
    } else {
      this.openCard(dropdown, listbox);
    }

    // Capture: runs before the popover registry's pointerdown closes the layer.
    document.addEventListener('pointerdown', this.handleOutsidePointerDown, true);
    document.addEventListener('mousedown', this.handleOutsideMouseDown);
    // Window capture runs before the popover registry's document-capture
    // Escape, so one press peels only the top layer.
    window.addEventListener('keydown', this.handleKeyDown, true);
    // On a sheet a field with focus brings the keyboard over the list.
    if (this.sheet === null || isKeyboardModality()) search.focus();
    // Keyboard-only focus law: a mouse open tints no row.
    this.highlight(isKeyboardModality() ? this.currentRow() : null);
  }

  private openSheet(content: HTMLElement): void {
    const { anchor, labels } = this.options;
    const sheet = sheetAround(content, anchor, { title: anchor.getAttribute('aria-label') ?? anchor.textContent?.trim() ?? '', close: labels.close ?? '' });

    content.setAttribute(DATA_ATTR.popoverSheetList, '');
    sheet.on(PopoverEvent.Closed, () => {
      if (this.sheet === sheet) this.close();
    });
    this.sheet = sheet;
    this.markCards();
    sheet.show();
  }

  /** The rows of a sheet stand in cards. */
  private markCards(): void {
    if (this.sheet === null) return;
    const parts = [...this.element?.querySelector('[role="listbox"]')?.children ?? []];

    markSheetCards(parts.filter((part) => !part.hasAttribute('hidden')), (part) => part.getAttribute('role') === 'option');
  }

  private openCard(dropdown: HTMLElement, listbox: HTMLElement): void {
    const { anchor, prefix } = this.options;

    dropdown.setAttribute('data-blok-popover', '');
    dropdown.setAttribute(`${prefix}-dropdown`, '');
    dropdown.style.setProperty('z-index', '1000');
    if (this.options.width !== undefined) dropdown.style.setProperty('width', this.options.width);
    // The native bar would run into the card's rounded corners.
    new ScrollThumb({ host: dropdown, scroller: listbox });

    document.body.appendChild(dropdown);
    // Above Customize layout, which is in the top layer too.
    promoteToTopLayer(dropdown);
    // Reads the anchor each time: an owner that redraws its button hands the new one over (reanchor).
    const reposition = (): void => {
      const current = this.options.anchor;

      positionFixedAnchored(dropdown, current, { side: 'bottom', offset: 4 });
      const placeTop = this.options.placeTop;

      if (placeTop !== undefined) {
        // The opening scale shrinks the box; offsetHeight is the layout height (0 in jsdom).
        dropdown.style.setProperty('top', `${placeTop(current.getBoundingClientRect(), dropdown.offsetHeight || dropdown.getBoundingClientRect().height)}px`);
      }
    };

    // The anchor mirrors with the editor, so a flip re-places the dropdown.
    syncPortalDirection(dropdown, { source: anchor, onResync: reposition });

    reposition();
    this.tracker = createPositionTracker(dropdown, reposition);
    this.tracker.attach();
  }

  /** The owner redrew the button the list hangs from. */
  public reanchor(anchor: HTMLElement): void {
    this.options = { ...this.options, anchor };
  }

  public close(escape = false): void {
    if (this.element === null) {
      return;
    }
    this.tracker?.detach();
    this.tracker = null;
    this.endDrag();
    this.search?.destroy();
    this.search = null;
    this.highlighted = null;
    window.removeEventListener('keydown', this.handleKeyDown, true);
    document.removeEventListener('pointerdown', this.handleOutsidePointerDown, true);
    document.removeEventListener('mousedown', this.handleOutsideMouseDown);
    const element = this.element;

    const { sheet } = this;

    this.element = null;
    this.sheet = null;
    if (sheet === null) {
      this.fadeOut(element);
    } else {
      sheet.hide();
      queueMicrotask(() => sheet.destroy());
    }
    this.options.onClose?.(escape);
  }

  /** notion-motion.md Round 75 §2: the open in reverse, then the list leaves. */
  private fadeOut(element: HTMLElement): void {
    const { prefix } = this.options;

    // Closed for every purpose but paint while it fades.
    element.setAttribute('data-blok-closing', '');
    element.setAttribute('inert', '');
    if (document.activeElement instanceof HTMLElement && element.contains(document.activeElement)) document.activeElement.blur();
    // No running animation (jsdom, reduced motion): nothing to wait for.
    const animations = element.getAnimations?.() ?? [];

    if (animations.length === 0) {
      removeFromTopLayer(element);
      element.remove();

      return;
    }
    const remove = (): void => {
      window.clearTimeout(timer);
      removeFromTopLayer(element);
      element.remove();
      if (fading.get(prefix) === remove) fading.delete(prefix);
    };
    // A cancelled animation never settles.
    const timer = window.setTimeout(remove, CLOSE_FALLBACK_MS);

    fading.set(prefix, remove);
    void Promise.all(animations.map((animation) => animation.finished)).then(remove, remove);
  }

  private readonly handleOutsidePointerDown = (): void => {
    this.pressPeeled = this.options.peelsOutsidePress?.() === true;
  };

  private readonly handleOutsideMouseDown = (event: MouseEvent): void => {
    const target = event.target;
    const peeled = this.pressPeeled;

    this.pressPeeled = false;
    if (!(target instanceof Node) || this.element === null || peeled) {
      return;
    }
    if (!this.element.contains(target) && !this.options.anchor.contains(target) && !this.options.ownsNode(target)) {
      this.close();
    }
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const input = this.search?.getInput();

    // Only the search field steers the highlight: a rename field or a row menu keeps its own keys.
    if (input !== undefined && event.target === input && !event.isComposing && this.options.yieldsKeys?.() !== true && this.handleNavigation(event)) {
      event.preventDefault();
      event.stopPropagation();

      return;
    }
    if (event.key !== 'Escape' || event.isComposing || this.options.ownsEscape(event.target)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (this.cancelDrag !== null) {
      this.endDrag();

      return;
    }
    if (this.options.closeLayer()) {
      // A layer that took the focus with it hands it back to the search field.
      if (!(document.activeElement instanceof Node) || this.element?.contains(document.activeElement) !== true) this.search?.focus();

      return;
    }
    this.close(true);
  };

  /** True when the key moved or activated the highlight. */
  private handleNavigation(event: KeyboardEvent): boolean {
    if (event.key === 'Enter') {
      this.highlighted?.click();

      return this.highlighted !== null;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return false;
    }
    const targets = Array.from(this.element?.querySelectorAll<HTMLElement>('[role="option"]') ?? []).filter((el) => !el.hidden);

    if (targets.length === 0) {
      return true;
    }
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const index = this.highlighted === null ? -1 : targets.indexOf(this.highlighted);
    // Nothing highlighted: Down starts at the top, Up at the bottom.
    const start = step === 1 ? -1 : 0;
    const from = index === -1 ? start : index;

    this.highlight(targets[(from + step + targets.length) % targets.length]);

    return true;
  }

  private currentRow(): HTMLElement | null {
    return this.rowElements().find((row) => row.hasAttribute('data-active')) ?? this.rowElements()[0] ?? null;
  }

  private highlight(target: HTMLElement | null): void {
    const input = this.search?.getInput();

    this.highlighted?.removeAttribute('data-highlighted');
    this.highlighted = target;
    target?.setAttribute('data-highlighted', '');
    if (target === null) {
      input?.removeAttribute('aria-activedescendant');
    } else {
      input?.setAttribute('aria-activedescendant', target.id);
      // The list scrolls once capped (database.css); jsdom has no scrollIntoView.
      target.scrollIntoView?.({ block: 'nearest' });
    }
  }

  private createRow(row: OverflowListRow, index: number): HTMLElement {
    const { prefix, idAttribute, labels } = this.options;
    const item = document.createElement('div');

    item.id = `${this.listId}-${index}`;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(row.active));
    item.setAttribute(`${prefix}-item`, '');
    item.setAttribute(idAttribute, row.id);
    item.toggleAttribute('data-active', row.active);

    const iconSpan = document.createElement('span');

    if ('svg' in row.icon) {
      iconSpan.innerHTML = row.icon.svg;
    } else {
      iconSpan.textContent = row.icon.text;
    }

    const nameSpan = document.createElement('span');

    nameSpan.setAttribute(`${prefix}-name`, '');
    nameSpan.textContent = row.name;

    const { onReorder, onMenu, readOnly } = this.options;

    if (!readOnly && onReorder !== undefined && row.fixed === true) {
      const space = document.createElement('span');

      space.setAttribute(`${prefix}-handle-space`, '');
      space.setAttribute('aria-hidden', 'true');
      // The handle's width, so names line up with the rows that have one.
      space.style.width = '20px';
      item.append(space);
    } else if (!readOnly && onReorder !== undefined) {
      const handle = this.rowButton(`${prefix}-handle`, IconMenu20, labels.handle);

      handle.addEventListener('pointerdown', (event) => {
        // Notion's search field loses its focus (and ring) when a row is picked up; the list stays open.
        handle.focus({ preventScroll: true });
        this.startDrag(event, row.id, item);
      });
      item.append(handle);
    }
    item.append(iconSpan, nameSpan);
    if (row.active) {
      const check = document.createElement('span');

      check.setAttribute(`${prefix}-check`, '');
      check.setAttribute('aria-hidden', 'true');
      check.innerHTML = IconCheck20;
      item.append(check);
    }
    if (!readOnly && onMenu !== undefined) {
      const menu = this.rowButton(`${prefix}-menu`, IconDotsHorizontal20, labels.menu);

      menu.addEventListener('click', () => onMenu(menu, row.id, item));
      item.append(menu);
    }

    item.addEventListener('click', (event) => {
      // Its buttons and a rename field act on the row; they do not open it.
      if (event.target instanceof Element && event.target.closest('button, input') !== null) {
        return;
      }
      // Enter in the search field clicks the row with no pointer: detail 0.
      this.options.onSelect(row.id, event.detail === 0);
      this.close();
    });
    this.options.onRow?.(item, row.id);

    return item;
  }

  private createNewRow(onNew: (row: HTMLElement, byKeyboard: boolean) => void, second?: { label: string; icon: string; suffix: string }): DocumentFragment {
    const { prefix, labels } = this.options;
    const fragment = document.createDocumentFragment();
    const separator = document.createElement('div');
    const button = document.createElement('div');
    const icon = document.createElement('span');
    const label = document.createElement('span');
    const activate = (byKeyboard: boolean): void => {
      if (second !== undefined || this.options.keepOpenOnNew !== true) this.close();
      onNew(button, byKeyboard);
    };

    separator.setAttribute(`${prefix}-separator`, '');
    separator.setAttribute('role', 'presentation');
    button.id = `${this.listId}-${second?.suffix ?? 'new'}`;
    // The second row shares the first one's look.
    button.setAttribute(`${prefix}-new`, '');
    if (second !== undefined) button.setAttribute(`${prefix}-${second.suffix}`, '');
    button.setAttribute('role', 'option');
    button.setAttribute('aria-selected', 'false');
    button.setAttribute('tabindex', '0');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = second?.icon ?? IconPlus20;
    label.textContent = second?.label ?? labels.newItem;
    button.append(icon, label);
    // Enter in the search field clicks the row with no pointer: detail 0.
    button.addEventListener('click', (event) => activate(event.detail === 0));
    button.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activate(true);
      }
    });
    // The second row shares the first one's separator.
    if (second === undefined) fragment.append(separator);
    fragment.append(button);

    return fragment;
  }

  private rowButton(attribute: string, icon: string, label: string): HTMLButtonElement {
    const button = document.createElement('button');

    button.type = 'button';
    button.setAttribute(attribute, '');
    button.setAttribute('aria-label', label);
    button.innerHTML = icon;

    return button;
  }

  private rowElements(): HTMLElement[] {
    return Array.from(this.element?.querySelectorAll<HTMLElement>(`[${this.options.prefix}-item]`) ?? []);
  }

  /**
   * Notion's sortable list: past 6px the row follows the pointer, held in the list, and the rows it
   * passes slide one place. The drop commits the order shown; a row lands after a leading fixed row.
   */
  private startDrag(event: PointerEvent, id: string, row: HTMLElement): void {
    const rows = this.rowElements().filter((other) => !other.hidden);

    this.endDrag();
    this.cancelDrag = startListReorder(event, {
      rows,
      source: row,
      onDrop: (index) => this.drop(id, row, rows.filter((other) => other !== row), index),
      onEnd: () => {
        this.cancelDrag = null;
      },
    });
  }

  private drop(id: string, row: HTMLElement, others: HTMLElement[], index: number): void {
    const fixed = new Set(this.options.rows.filter((entry) => entry.fixed === true).map((entry) => entry.id));
    const free = others.findIndex((other, at) => at >= index && !fixed.has(other.getAttribute(this.options.idAttribute) ?? ''));
    const before = free === -1 ? undefined : others[free];

    if (before !== undefined) {
      before.before(row);
    } else {
      others.at(-1)?.after(row);
    }
    const { prefix, idAttribute } = this.options;
    const neighbour = (step: 'previousElementSibling' | 'nextElementSibling'): string | null => {
      const next = row[step];

      return next !== null && next.hasAttribute(`${prefix}-item`) ? next.getAttribute(idAttribute) : null;
    };

    this.markCards();
    this.options.onReorder?.(id, neighbour('previousElementSibling'), neighbour('nextElementSibling'));
  }

  private endDrag(): void {
    this.cancelDrag?.();
    this.cancelDrag = null;
  }

}
