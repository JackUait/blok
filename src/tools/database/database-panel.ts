import { IconArrowDiagonal16, IconArrowLeftSmall16, IconCheck16, IconChevronLeft16, IconChevronRight16, IconCross16, IconMenu16 } from '../../components/icons';
import { CellPopover } from './cells/cell-popover';
import { isKeyboardModality } from '../../components/utils/input-modality';
import { hide as hideTooltip } from '../../components/utils/tooltip';
import { startListReorder } from '../../components/utils/list-reorder';
import { isHistoryKey } from './database-keyboard';
import { menuWidth, type MenuWidthId } from '../../components/utils/popover/menu-width';
import { restUntilPointerMoves } from './rest-after-drop';

/**
 * One screen of a paged panel. `build` runs again on every refresh, so it
 * reads live state instead of capturing it.
 */
export interface PanelPage {
  title?: string;
  /** Draws the title as a small secondary label, like Notion's root "View settings" (research/26 §1a). */
  titleIsLabel?: boolean;
  /** A control at the header's end, built on every render. */
  headerAction?: (panel: DatabasePanel) => HTMLElement;
  /** `data-blok-testid` of the control that opened this page; leaving the page focuses it again. */
  returnFocus?: string;
  /** Set as the panel's `data-blok-database-panel-page`, for CSS that holds one page's measured offsets. */
  name?: string;
  /** The panel's width becomes a floor on this page: it grows to its widest row. */
  fitContent?: boolean;
  /** This page's id in the menu width table. With the panel's `locale` it fixes the width and beats `fitContent`. */
  menu?: MenuWidthId;
  /** This page's own width, when it is a different menu from the panel's first page. */
  width?: number;
  /** The undo and redo keys walk no history while this page shows, as {@link DatabasePanelOptions.ignoresHistoryKeys}. */
  ignoresHistoryKeys?: boolean;
  build: (panel: DatabasePanel) => HTMLElement[];
  /** All that `build` reads. While it is the same, a refresh keeps the elements a person may be pressing. */
  reads?: () => string | undefined;
}

export interface DatabasePanelOptions {
  anchor: HTMLElement;
  root: PanelPage;
  /** `data-blok-testid` of the panel. */
  testId: string;
  /** Measured widths: 290 for view settings, 220 for a filter (research/08). */
  width: number;
  /** The editor's locale. Set, a page with a `menu` id takes that menu's width in it. */
  locale?: string;
  /** The back button's accessible name. */
  backLabel: string;
  /** Docks at the window's end edge (view settings, research/26 §1a). */
  docked?: boolean;
  /** With `docked` as a floating card: opens this far under the anchor instead of level with its top. */
  dockGap?: number;
  /** What the panel follows on scroll, when the anchor may be redrawn away while it is open. */
  follows?: HTMLElement;
  /** With `docked`: every sub-page header ends in a × with this name (findings V25). */
  closeLabel?: string;
  /** On a phone its sheet opens over the whole height. */
  fullSheet?: boolean;
  /** Space under the anchor; the popover's usual gap when unset. */
  gap?: number;
  /** Opens beside the anchor, this far right of it, top level with it. */
  beside?: number;
  /** With `beside`: the element it sits beside, when not the anchor. */
  besideOf?: HTMLElement;
  /** With `beside`: opens on the left when only the left has room. */
  besideFlip?: boolean;
  /** Opens on this side of the anchor, `gap` from it, centred on it. `flip`: the other side when this one has no room. */
  aside?: { side: 'left' | 'right'; gap: number; flip?: boolean };
  /** Opens above the anchor, `gap` over it, when it does not fit below (notion-motion.md Round 21 §1). */
  flip?: boolean;
  /** The gap to the window's top and bottom, when it is not the usual 12. */
  verticalMargin?: number;
  /** Never taller than half the window. */
  halfWindow?: boolean;
  /** Under the anchor, its end edge on the anchor's end edge. */
  alignEnd?: boolean;
  /** An extra class on the popover surface, for motion only this panel has. */
  surfaceClass?: string;
  /**
   * The undo and redo keys walk no history while it is open (notion-motion.md Round 64 §2,
   * Round 65 §2: Notion's filter popovers). A text field keeps its native undo. Its flyouts inherit it.
   */
  ignoresHistoryKeys?: boolean;
  /** Opening leaves focus on this control outside the panel, which does not close it (notion-motion.md Round 83 §5). */
  focusHost?: HTMLElement;
  /** `escape` is true when Escape closed the first page; `away` when a press or focus outside closed it. */
  onClose?: (escape: boolean, away?: boolean) => void;
}

/** A full-page database docks as a side panel under its toolbar row (research/35 §2.3); any other as a floating card. */
const dockOf = (anchor: HTMLElement): { docked: true } | { docked: 'page'; dockRow: HTMLElement } => {
  const wrapper = anchor.closest('[data-blok-database-wrapper]');
  // A column header or filter pill opens it too; the panel still starts under the toolbar's row.
  const row = anchor.closest<HTMLElement>('[data-blok-database-title-row], [data-blok-database-view-bar]')
    ?? wrapper?.querySelector('[data-blok-database-view-toolbar]')?.parentElement ?? null;

  return wrapper?.hasAttribute('data-blok-database-page') === true && row !== null ? { docked: 'page', dockRow: row } : { docked: true };
};

/** A field with its own text undo; core leaves its history keys to it (keyboard.ts isTextEntry). */
const keepsNativeUndo = (target: EventTarget | null): boolean =>
  target instanceof HTMLTextAreaElement
  || (target instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(target.type))
  || (target instanceof Element && target.closest('[contenteditable]:not([contenteditable="false"])') !== null);

/** Each panel by its element, for {@link historyKeyStaysInPanel}. */
const panels = new WeakMap<Element, DatabasePanel>();
/** Open panels with a focus host: one that ignores history keys holds them on its host too. */
const hostedPanels = new Set<DatabasePanel>();

/**
 * True when a history key pressed at `target` walks no editor history: the panel
 * it is in ignores the key, or the key goes to a text field there, which keeps
 * its native undo (core walks no history from a text field), or it is pressed on
 * the focus host of an open panel that ignores the keys.
 */
export const historyKeyStaysInPanel = (target: EventTarget | null): boolean => {
  const element = target instanceof Element ? target.closest('[data-blok-database-panel]') : null;
  const panel = element === null ? undefined : panels.get(element);

  if (panel === undefined) return [...hostedPanels].some((open) => open.holdsHistoryKeyAt(target));

  return panel.ignoringHistoryKeys || keepsNativeUndo(target);
};

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex="0"]';

/**
 * A popover that pages forward and back like Notion's view settings: a row
 * with a chevron pushes a page, the header's back button or Escape pops it,
 * and Escape on the first page closes. The panel owns its keys.
 */
export class DatabasePanel {
  private readonly options: DatabasePanelOptions;
  private readonly element: HTMLElement;
  private readonly popover: CellPopover;
  private readonly stack: PanelPage[];
  /** Flyouts opened over this panel: they close with it. */
  private readonly owned = new Set<DatabasePanel>();
  private closed = false;
  /** The page last drawn, and what it read then. */
  private drawn: { page: PanelPage; reads: string | undefined } | undefined;
  private ignoresHistoryKeys: boolean;
  /** The width render() last wrote, so a width the opener set survives redraws. */
  private sizing: string;

  constructor(options: DatabasePanelOptions) {
    this.options = options;
    this.ignoresHistoryKeys = options.ignoresHistoryKeys === true;
    this.stack = [options.root];
    this.element = document.createElement('div');
    this.element.setAttribute('data-blok-database-panel', '');
    panels.set(this.element, this);
    this.element.setAttribute('data-blok-testid', options.testId);
    this.element.style.width = `${options.width}px`;
    this.sizing = this.element.style.width;
    if (options.docked === true) this.element.setAttribute('data-docked', '');
    if (options.halfWindow === true) this.element.style.maxHeight = '50vh';
    const dock = options.docked === true ? dockOf(options.anchor) : undefined;

    // The page dock runs to the window bottom; database.css lifts the usual height cap.
    if (dock?.docked === 'page') this.element.style.height = `calc(100dvh - ${dock.dockRow.getBoundingClientRect().bottom}px)`;
    this.element.addEventListener('keydown', this.handleKeydown);
    this.popover = new CellPopover({
      sheet: { title: options.root.title ?? '', close: options.closeLabel ?? '', full: options.docked === true || options.fullSheet === true },
      anchor: options.anchor,
      content: this.element,
      panel: true,
      ...(dock ?? {}),
      ...(options.dockGap !== undefined ? { dockGap: options.dockGap } : {}),
      ...(options.follows !== undefined ? { positionContext: options.follows } : {}),
      ...(options.gap !== undefined ? { gap: options.gap } : {}),
      ...(options.beside !== undefined ? { beside: options.beside } : {}),
      ...(options.besideOf !== undefined ? { besideOf: options.besideOf } : {}),
      ...(options.besideFlip === true ? { besideFlipWidth: options.width } : {}),
      ...(options.aside !== undefined ? { aside: options.aside } : {}),
      ...(options.flip === true ? { flip: true } : {}),
      ...(options.verticalMargin !== undefined ? { verticalMargin: options.verticalMargin } : {}),
      ...(options.alignEnd === true ? { alignEnd: true } : {}),
      ...(options.focusHost !== undefined ? { focusHost: options.focusHost } : {}),
      ...(options.surfaceClass !== undefined ? { surfaceClass: options.surfaceClass } : {}),
      onEscape: () => this.back(true),
      onDismiss: () => this.finish(false, true),
    });
    // The popover's thumb follows it and stays out of the card's round corners. A sheet scrolls as a whole.
    if (!this.popover.isSheet) this.element.setAttribute('data-blok-popover-scroller', '');
  }

  /** The undo and redo keys walk no history from this panel's page now shown. */
  get ignoringHistoryKeys(): boolean {
    return this.ignoresHistoryKeys || this.stack[this.stack.length - 1]?.ignoresHistoryKeys === true;
  }

  /** For a panel this one opens. */
  get closeLabel(): string {
    return this.options.closeLabel ?? '';
  }

  get depth(): number {
    return this.stack.length;
  }

  get root(): HTMLElement {
    return this.element;
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  open(): void {
    this.render();
    this.popover.show();
    if (this.options.focusHost === undefined) {
      this.focusFirst();

      return;
    }
    hostedPanels.add(this);
    // Window capture: before core's keyboard-owner check, which runs after the key bubbles.
    window.addEventListener('keydown', this.holdHistoryKeyOnHost, true);
    this.options.focusHost.focus();
  }

  /** Keeps this panel open under a panel it opens; outside presses, focus and Escape go there until the release. */
  hold(): () => void {
    return this.popover.hold();
  }

  /** Closes `child` when this panel closes. */
  own(child: DatabasePanel): void {
    this.owned.add(child);
    if (this.ignoresHistoryKeys) child.ignoreHistoryKeys();
  }

  private ignoreHistoryKeys(): void {
    this.ignoresHistoryKeys = true;
  }

  push(page: PanelPage): void {
    this.stack.push(page);
    this.render();
    this.focusFirst();
  }

  /** Steps back a page, or closes on the first one. */
  back(escape = false): void {
    if (this.stack.length <= 1) {
      this.close(escape);

      return;
    }
    const left = this.stack.pop();

    this.render();
    const opener = left?.returnFocus === undefined
      ? null
      : this.element.querySelector<HTMLElement>(`[data-blok-testid="${CSS.escape(left.returnFocus)}"]`);

    if (opener === null) {
      this.focusFirst();
    } else {
      opener.focus();
    }
  }

  /** Rebuilds the current page, keeping focus on the same control when it still exists. */
  refresh(): void {
    if (this.closed) return;
    const page = this.stack[this.stack.length - 1];
    const reads = page.reads?.();

    if (reads !== undefined && this.drawn?.page === page && this.drawn.reads === reads) return;
    const focusKey = document.activeElement instanceof HTMLElement && this.element.contains(document.activeElement)
      ? document.activeElement.getAttribute('data-blok-testid')
      : null;

    this.render();
    if (focusKey !== null) {
      this.element.querySelector<HTMLElement>(`[data-blok-testid="${CSS.escape(focusKey)}"]`)?.focus();
    }
  }

  close(escape = false): void {
    if (this.closed) return;
    this.popover.close();
    this.finish(escape);
  }

  /** Closes with no fade-out, as Notion's "No date" popover when a drop dates its row. */
  closeAtOnce(): void {
    if (this.closed) return;
    this.popover.close(true);
    this.finish();
  }

  private finish(escape = false, away = false): void {
    if (this.closed) return;
    this.closed = true;
    hostedPanels.delete(this);
    window.removeEventListener('keydown', this.holdHistoryKeyOnHost, true);
    this.owned.forEach((child) => child.close());
    this.options.onClose?.(escape, away);
  }

  private render(): void {
    const page = this.stack[this.stack.length - 1];

    // The page's hint triggers are replaced, so no mouseleave would hide a shown hint.
    hideTooltip();
    const children: HTMLElement[] = [];

    if (this.popover.isSheet) {
      const action = page.headerAction?.(this);

      // The head has its own word to close.
      if (action !== undefined && !action.matches('[data-blok-database-panel-close]')) children.push(action);
      this.popover.setHead({
        title: page.title ?? '',
        close: this.options.closeLabel ?? '',
        ...(this.stack.length > 1 ? { back: { label: this.options.backLabel, onClick: () => this.back() }, depth: this.stack.length - 1 } : {}),
      });
    } else if (this.stack.length > 1 || page.title !== undefined) {
      children.push(this.header(page.title ?? '', page.headerAction?.(this), page.titleIsLabel === true));
    }
    children.push(...page.build(this));
    this.drawn = { page, reads: page.reads?.() };
    if (page.name === undefined) {
      this.element.removeAttribute('data-blok-database-panel-page');
    } else {
      this.element.setAttribute('data-blok-database-panel-page', page.name);
    }
    const locale = this.options.locale;
    const menu = locale === undefined ? undefined : page.menu;
    const fit = menu === undefined && page.fitContent === true;
    const fixed = menu === undefined ? page.width ?? this.options.width : menuWidth(menu, locale);
    const width = fit ? 'max-content' : `${fixed}px`;

    // database.css lets the popover box follow the panel when a page swap or a refresh changes its width.
    if (width !== this.sizing) {
      this.sizing = width;
      this.element.toggleAttribute('data-fit-content', fit);
      this.element.style.width = width;
      this.element.style.minWidth = fit ? `${this.options.width}px` : '';
    }
    if (menu === undefined) {
      this.element.removeAttribute('data-blok-database-panel-menu');
    } else {
      this.element.setAttribute('data-blok-database-panel-menu', menu);
    }
    // A panel with a locale swaps pages of different widths, so the card follows every page, not only its first.
    this.element.toggleAttribute('data-page-width', menu === undefined && !fit && (page.width !== undefined || locale !== undefined));
    this.element.replaceChildren(...children);
    if (this.popover.isSheet) this.fillSheet();
  }

  /** A sheet is as wide as the window and scrolls as a whole. */
  private fillSheet(): void {
    this.element.style.removeProperty('width');
    this.element.style.removeProperty('min-width');
    this.element.style.removeProperty('height');
    this.element.style.removeProperty('max-height');
  }

  private header(title: string, action: HTMLElement | undefined, isLabel: boolean): HTMLElement {
    const header = document.createElement('div');

    header.setAttribute('data-blok-database-panel-header', isLabel ? 'label' : '');
    if (this.stack.length > 1) {
      const back = document.createElement('button');

      back.type = 'button';
      back.setAttribute('data-blok-database-panel-back', '');
      back.setAttribute('data-blok-testid', 'database-panel-back');
      back.setAttribute('aria-label', this.options.backLabel);
      // 11-notion-layout.png: the docked view settings goes back with a left arrow.
      back.innerHTML = this.options.docked === true ? IconArrowLeftSmall16 : IconChevronLeft16;
      back.addEventListener('click', () => this.back());
      header.appendChild(back);
    }
    const label = document.createElement('span');

    label.textContent = title;
    header.appendChild(label);
    if (action !== undefined) header.appendChild(action);
    const closeLabel = this.options.closeLabel;

    if (action === undefined && this.stack.length > 1 && this.options.docked === true && closeLabel !== undefined) {
      header.appendChild(panelCloseButton(this, closeLabel));
    }

    return header;
  }

  private focusFirst(): void {
    if (this.popover.isSheet && !isKeyboardModality()) {
      // A focused field would raise the keyboard over the sheet.
      this.element.tabIndex = -1;
      this.element.focus({ preventScroll: true });

      return;
    }
    const preferred = this.element.querySelector<HTMLElement>('[autofocus]');

    if (preferred !== null) {
      preferred.focus();

      return;
    }
    // The header × never takes first focus: opening lands on the first row.
    this.element.querySelector<HTMLElement>(`[data-blok-database-panel-row]:not([disabled]), :is(${FOCUSABLE}):not([data-blok-database-panel-close])`)?.focus();
  }

  /** True when this panel ignores history keys and `target` is in its focus host. */
  holdsHistoryKeyAt(target: EventTarget | null): boolean {
    const host = this.options.focusHost;

    return this.ignoringHistoryKeys && host !== undefined && target instanceof Node && host.contains(target);
  }

  /** {@link handleKeydown} covers keys pressed in the panel; this covers its focus host. */
  private readonly holdHistoryKeyOnHost = (event: KeyboardEvent): void => {
    if (isHistoryKey(event) && this.holdsHistoryKeyAt(event.target)) event.preventDefault();
  };

  private readonly handleKeydown = (event: KeyboardEvent): void => {
    // The panel is a keyboard owner: core walks history after the key bubbles unless it is prevented.
    if (this.ignoringHistoryKeys && isHistoryKey(event) && !keepsNativeUndo(event.target)) {
      event.preventDefault();

      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    // A control with its own arrow keys (a calendar grid) took the key.
    if (event.defaultPrevented) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    const items = [...this.element.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];

    event.preventDefault();
    next?.focus();
  };
}

// ─── Row builders ───

/** Notion's round header × (research/26 §1b): closes the panel, as Escape does on the first page. No hint. */
export const panelCloseButton = (panel: DatabasePanel, label: string): HTMLButtonElement => {
  const close = document.createElement('button');

  close.type = 'button';
  close.setAttribute('data-blok-database-panel-close', '');
  close.setAttribute('data-blok-testid', 'database-panel-close');
  close.setAttribute('aria-label', label);
  close.innerHTML = IconCross16;
  close.addEventListener('click', () => panel.close());

  return close;
};

export interface PanelRowOptions {
  label: string;
  testId: string;
  /** Trusted SVG markup only: it goes through innerHTML. */
  icon?: string;
  /** A user's own icon (an emoji, saved data): shown as text, never parsed. */
  iconText?: string;
  /** A gray line under the label. */
  description?: string;
  /** Gray text on the right (research/08: rgb(161,158,153)). */
  value?: string;
  /** Shows a chevron: the row opens a page. */
  opensPage?: boolean;
  /** Shows a diagonal arrow: the row leaves this app (research/26 §3d). */
  external?: boolean;
  /** A checkmark marks the chosen option, never a fill (no-blue law). */
  checked?: boolean;
  /** `checked` shows as a checkbox before the label instead of a trailing ✓ (Round 32 §3, the select filter). */
  checkbox?: boolean;
  danger?: boolean;
  /** Secondary ink, as Notion's "Add sort" and "Delete sort" (research/21 §1c). */
  muted?: boolean;
  disabled?: boolean;
  /** `event.detail` is 0 when Enter or Space pressed the row. */
  onClick: (event: MouseEvent) => void;
}

export const panelRow = (options: PanelRowOptions): HTMLButtonElement => {
  const row = document.createElement('button');

  row.type = 'button';
  row.setAttribute('data-blok-database-panel-row', '');
  row.setAttribute('data-blok-testid', options.testId);
  row.disabled = options.disabled === true;
  if (options.danger === true) row.setAttribute('data-danger', '');
  if (options.muted === true) row.setAttribute('data-muted', '');
  if (options.checked !== undefined) {
    row.setAttribute('role', 'menuitemradio');
    row.setAttribute('aria-checked', String(options.checked));
  }
  if (options.checkbox === true) {
    const box = document.createElement('span');

    box.setAttribute('data-blok-database-checkbox', '');
    box.setAttribute('data-state', options.checked === true ? 'checked' : 'unchecked');
    box.setAttribute('aria-hidden', 'true');
    if (options.checked === true) box.innerHTML = IconCheck16;
    row.appendChild(box);
  }
  if (options.icon !== undefined || options.iconText !== undefined) {
    const icon = document.createElement('span');

    icon.setAttribute('data-blok-database-panel-icon', '');
    if (options.iconText !== undefined) {
      icon.textContent = options.iconText;
    } else {
      icon.innerHTML = options.icon ?? '';
    }
    row.appendChild(icon);
  }
  const label = document.createElement('span');

  label.setAttribute('data-blok-database-panel-label', '');
  label.textContent = options.label;
  if (options.description === undefined) {
    row.appendChild(label);
  } else {
    const text = document.createElement('span');
    const description = document.createElement('span');

    text.setAttribute('data-blok-database-panel-text', '');
    description.setAttribute('data-blok-database-panel-description', '');
    description.textContent = options.description;
    text.append(label, description);
    row.appendChild(text);
  }
  if (options.value !== undefined) {
    const value = document.createElement('span');

    value.setAttribute('data-blok-database-panel-value', '');
    value.textContent = options.value;
    row.appendChild(value);
  }
  if (options.checked === true && options.checkbox !== true) {
    const check = document.createElement('span');

    check.setAttribute('data-blok-database-panel-check', '');
    check.innerHTML = IconCheck16;
    row.appendChild(check);
  }
  if (options.opensPage === true) {
    const chevron = document.createElement('span');

    chevron.setAttribute('data-blok-database-panel-chevron', '');
    chevron.innerHTML = IconChevronRight16;
    row.appendChild(chevron);
  }
  if (options.external === true) {
    const arrow = document.createElement('span');

    arrow.setAttribute('data-blok-database-panel-external', '');
    arrow.innerHTML = IconArrowDiagonal16;
    row.appendChild(arrow);
  }
  row.addEventListener('click', (event) => options.onClick(event));

  return row;
};

export const panelSwitch = (options: { label: string; testId: string; checked: boolean; icon?: string; disabled?: boolean; onToggle: (next: boolean) => void }): HTMLButtonElement => {
  const button = document.createElement('button');
  const track = document.createElement('span');

  button.type = 'button';
  button.setAttribute('role', 'switch');
  button.setAttribute('aria-checked', String(options.checked));
  button.setAttribute('data-blok-database-panel-row', '');
  button.setAttribute('data-blok-database-panel-switch', '');
  button.setAttribute('data-blok-testid', options.testId);
  button.disabled = options.disabled === true;
  const knob = document.createElement('span');

  track.setAttribute('data-blok-database-switch-track', '');
  knob.setAttribute('data-blok-database-switch-knob', '');
  track.appendChild(knob);

  const label = document.createElement('span');

  label.setAttribute('data-blok-database-panel-label', '');
  label.textContent = options.label;
  if (options.icon !== undefined) {
    const icon = document.createElement('span');

    icon.setAttribute('data-blok-database-panel-icon', '');
    icon.innerHTML = options.icon;
    button.appendChild(icon);
  }
  button.append(label, track);
  button.addEventListener('click', () => {
    const next = button.getAttribute('aria-checked') !== 'true';

    button.setAttribute('aria-checked', String(next));
    options.onToggle(next);
  });

  return button;
};

export const panelLabel = (text: string): HTMLElement => {
  const label = document.createElement('div');

  label.setAttribute('data-blok-database-panel-section', '');
  label.textContent = text;

  return label;
};

export const panelText = (text: string): HTMLElement => {
  const note = document.createElement('div');

  note.setAttribute('data-blok-database-panel-note', '');
  note.textContent = text;

  return note;
};

export const panelSeparator = (): HTMLElement => {
  const line = document.createElement('div');

  line.setAttribute('data-blok-database-panel-separator', '');
  line.setAttribute('aria-hidden', 'true');

  return line;
};

export const panelInput = (options: {
  value: string;
  placeholder: string;
  testId: string;
  label: string;
  onInput: (value: string) => void;
}): HTMLInputElement => {
  const input = document.createElement('input');

  input.type = 'text';
  input.value = options.value;
  input.placeholder = options.placeholder;
  input.setAttribute('aria-label', options.label);
  input.setAttribute('data-blok-database-panel-input', '');
  input.setAttribute('data-blok-testid', options.testId);
  input.addEventListener('input', () => options.onInput(input.value));

  return input;
};

/**
 * A list whose rows reorder by dragging their ⋮⋮ handle, or with Alt+Arrow
 * keys on the handle. `onMove(id, beforeId)` gets `null` for "to the end".
 * A `fixed` row keeps its place: its handle is an inert, unseen spacer, but others move past it.
 */
export const panelReorderList = (options: {
  testId: string;
  items: Array<{ id: string; element: HTMLElement; fixed?: boolean }>;
  handleLabel: string;
  onMove: (id: string, beforeId: string | null) => void;
  /** Eases a dropped row into its slot first (Notion's colour-rule cards). */
  settleMs?: number;
  /** After a drop the panel shows no hover controls until the pointer moves (Notion's colour-rule cards). */
  restAfterDrop?: boolean;
}): HTMLElement => {
  const list = document.createElement('div');

  list.setAttribute('data-blok-database-panel-list', '');
  list.setAttribute('data-blok-testid', options.testId);

  const ids = options.items.map((item) => item.id);
  const moveBy = (id: string, delta: number): void => {
    const from = ids.indexOf(id);
    const to = from + delta;

    if (to < 0 || to >= ids.length) return;
    const rest = ids.filter((other) => other !== id);

    options.onMove(id, rest[to] ?? null);
  };

  for (const { id, element, fixed } of options.items) {
    const row = document.createElement('div');
    const handle = document.createElement('button');

    row.setAttribute('data-blok-database-panel-list-item', '');
    row.setAttribute('data-item-id', id);
    handle.type = 'button';
    handle.setAttribute('data-blok-database-panel-handle', '');
    handle.setAttribute('data-blok-testid', `${options.testId}-handle-${id}`);
    handle.innerHTML = IconMenu16;
    if (fixed === true) {
      handle.disabled = true;
      handle.setAttribute('data-fixed', '');
      handle.setAttribute('aria-hidden', 'true');
    } else {
      handle.setAttribute('aria-label', options.handleLabel);
      handle.addEventListener('keydown', (event) => {
        if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
        event.preventDefault();
        event.stopPropagation();
        moveBy(id, event.key === 'ArrowUp' ? -1 : 1);
      });
      const onMove = options.restAfterDrop === true
        ? (moved: string, beforeId: string | null): void => {
          restUntilPointerMoves(list.closest<HTMLElement>('[data-blok-database-panel]'));
          options.onMove(moved, beforeId);
        }
        : options.onMove;

      handle.addEventListener('pointerdown', (event) => startReorderDrag(event, list, id, onMove, undefined, options.settleMs));
    }
    row.append(handle, element);
    list.appendChild(row);
  }

  return list;
};

/**
 * Pointer drag inside one list, Notion's sortable list (startListReorder): past
 * 6px the row follows the pointer, held inside the list, and the rows it passes
 * slide one place (Round 91 §1 #6: still at +6, moving at +8). Release commits
 * the order shown. Rows carry their id in `data-item-id`.
 */
export const startReorderDrag = (
  event: PointerEvent,
  list: HTMLElement,
  id: string,
  onMove: (id: string, beforeId: string | null) => void,
  rowSelector = '[data-blok-database-panel-list-item]',
  settleMs?: number
): void => {
  const rows = [...list.querySelectorAll<HTMLElement>(rowSelector)];
  const source = rows.find((row) => row.getAttribute('data-item-id') === id);

  if (source === undefined) return;
  startListReorder(event, {
    rows,
    source,
    ...(settleMs === undefined ? {} : { settleMs }),
    onDrop: (index) => onMove(id, rows.filter((row) => row !== source)[index]?.getAttribute('data-item-id') ?? null),
  });
};
