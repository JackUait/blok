import { ScrollThumb } from './scroll-thumb';
import { IconCheck20, IconDotsHorizontal20, IconMenu20, IconPlus20 } from '../icons';
import { DATA_ATTR } from '../constants/data-attributes';
import { syncPortalDirection } from './portal-direction';
import { isKeyboardModality } from './input-modality';
import { SearchInput, SearchInputEvent } from './popover/components/search-input';
import { createPositionTracker, positionFixedAnchored, type PositionTracker } from './popover/anchored-position';
import { promoteToTopLayer, removeFromTopLayer } from './top-layer';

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
  labels: { search: string; handle: string; menu: string; newItem: string; noResults: string };
  /** Read-only rows only open their item: no handle, no "•••". */
  readOnly: boolean;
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
  private readonly options: OverflowListOptions;
  private element: HTMLElement | null = null;
  private search: SearchInput | null = null;
  private tracker: PositionTracker | null = null;
  private drag: { id: string; row: HTMLElement; moved: boolean } | null = null;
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
    const { anchor, prefix, rows, labels } = this.options;
    const dropdown = document.createElement('div');

    fading.get(prefix)?.();

    dropdown.setAttribute('data-blok-popover', '');
    dropdown.setAttribute(`${prefix}-dropdown`, '');
    dropdown.setAttribute(DATA_ATTR.keyboardOwner, '');
    dropdown.style.zIndex = '1000';
    if (this.options.width !== undefined) dropdown.style.width = this.options.width;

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
    // The native bar would run into the card's rounded corners.
    new ScrollThumb({ host: dropdown, scroller: listbox });

    document.body.appendChild(dropdown);
    // Above Customize layout, which is in the top layer too.
    promoteToTopLayer(dropdown);
    const reposition = (): void => {
      positionFixedAnchored(dropdown, anchor, { side: 'bottom', offset: 4 });
      const placeTop = this.options.placeTop;

      if (placeTop !== undefined) {
        // The opening scale shrinks the box; offsetHeight is the layout height (0 in jsdom).
        dropdown.style.setProperty('top', `${placeTop(anchor.getBoundingClientRect(), dropdown.offsetHeight || dropdown.getBoundingClientRect().height)}px`);
      }
    };

    // The anchor mirrors with the editor, so a flip re-places the dropdown.
    syncPortalDirection(dropdown, { source: anchor, onResync: reposition });
    this.element = dropdown;

    reposition();
    this.tracker = createPositionTracker(dropdown, reposition);
    this.tracker.attach();

    // Capture: runs before the popover registry's pointerdown closes the layer.
    document.addEventListener('pointerdown', this.handleOutsidePointerDown, true);
    document.addEventListener('mousedown', this.handleOutsideMouseDown);
    // Window capture runs before the popover registry's document-capture
    // Escape, so one press peels only the top layer.
    window.addEventListener('keydown', this.handleKeyDown, true);
    search.focus();
    // Keyboard-only focus law: a mouse open tints no row.
    this.highlight(isKeyboardModality() ? this.currentRow() : null);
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

    this.element = null;
    this.fadeOut(element);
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
    if (this.drag !== null) {
      this.endDrag();
      this.restoreOrder();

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

      handle.addEventListener('pointerdown', (event) => this.startDrag(event, row.id, item));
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

  /** Puts the rows back in the order they opened with (a cancelled drag). */
  private restoreOrder(): void {
    const order = this.options.rows.map((row) => row.id);
    const rows = this.rowElements();

    rows.sort((a, b) => order.indexOf(a.getAttribute(this.options.idAttribute) ?? '') - order.indexOf(b.getAttribute(this.options.idAttribute) ?? ''));
    rows[0]?.parentElement?.prepend(...rows);
  }

  /** The row follows the pointer through the list; the drop commits the order the list shows. */
  private startDrag(event: PointerEvent, id: string, row: HTMLElement): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.drag = { id, row, moved: false };
    row.setAttribute('data-dragging', '');
    document.addEventListener('pointermove', this.handleDragMove);
    document.addEventListener('pointerup', this.handleDragUp);
    document.addEventListener('pointercancel', this.handleDragCancel);
  }

  private readonly handleDragMove = (event: PointerEvent): void => {
    const drag = this.drag;

    if (drag === null) {
      return;
    }
    const fixed = new Set(this.options.rows.filter((row) => row.fixed === true).map((row) => row.id));
    const others = this.rowElements().filter((row) => row !== drag.row && !row.hidden);
    const pointed = others.findIndex((row) => {
      const rect = row.getBoundingClientRect();

      return event.clientY < (rect.top + rect.bottom) / 2;
    });
    // A fixed row keeps its place: a drop above it lands below it.
    const free = others.findIndex((row, index) => index >= pointed && !fixed.has(row.getAttribute(this.options.idAttribute) ?? ''));
    const before = pointed === -1 || free === -1 ? undefined : others[free];
    const last = others.at(-1);

    if (before !== undefined) {
      if (drag.row.nextElementSibling !== before) {
        before.before(drag.row);
        drag.moved = true;
      }
    } else if (last !== undefined && last.nextElementSibling !== drag.row) {
      last.after(drag.row);
      drag.moved = true;
    }
  };

  private readonly handleDragUp = (): void => {
    const drag = this.drag;

    this.endDrag();
    if (drag === null || !drag.moved) {
      return;
    }
    // The browser's click after the drop lands on the row and would open it.
    const swallow = (event: MouseEvent): void => {
      event.stopImmediatePropagation();
    };

    drag.row.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => drag.row.removeEventListener('click', swallow, { capture: true }), 0);
    const { prefix, idAttribute } = this.options;
    const neighbour = (step: 'previousElementSibling' | 'nextElementSibling'): string | null => {
      const next = drag.row[step];

      return next !== null && next.hasAttribute(`${prefix}-item`) ? next.getAttribute(idAttribute) : null;
    };

    this.options.onReorder?.(drag.id, neighbour('previousElementSibling'), neighbour('nextElementSibling'));
  };

  private readonly handleDragCancel = (): void => {
    this.endDrag();
    this.restoreOrder();
  };

  private endDrag(): void {
    this.drag?.row.removeAttribute('data-dragging');
    this.drag = null;
    document.removeEventListener('pointermove', this.handleDragMove);
    document.removeEventListener('pointerup', this.handleDragUp);
    document.removeEventListener('pointercancel', this.handleDragCancel);
  }
}
