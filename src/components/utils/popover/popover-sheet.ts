import { PopoverEvent } from '@/types/utils/popover/popover-event';

import { DATA_ATTR } from '../../constants/data-attributes';
import { isMobileScreen } from '../browser';
import { isKeyboardModality } from '../input-modality';

import { PopoverHeader } from './components/popover-header';
import type { PopoverItem } from './components/popover-item';
import { PopoverItemDefault, PopoverItemType } from './components/popover-item';
import { PopoverDesktop } from './popover-desktop';
import type { PopoverDesktopParams } from './popover-desktop';
import { markSheetCards, SHEET_EXIT_TIMEOUT, SheetForm } from './sheet-form';

export interface SheetHead {
  title: string;
  close: string;
  /** Absent on the first page. */
  back?: { label: string; onClick: () => void };
  /** How many pages lie under this one. Without it a page with a way back lies on one. */
  depth?: number;
}

/** A desktop menu as a sheet from the bottom of a phone. A submenu is a page over it. */
export class PopoverSheet extends PopoverDesktop {
  private readonly form: SheetForm;
  private readonly full: boolean;
  private header: PopoverHeader | null = null;
  private head: SheetHead | null = null;

  /** Set on a submenu: the sheet it lies on. */
  private base: SheetForm | null = null;

  /** The open submenu. */
  private page: PopoverSheet | null = null;

  /**
   * @param params - as for a desktop menu; pass `cover`, or the room around the anchor limits the height
   * @param full - opens over the whole height
   */
  constructor(params: PopoverDesktopParams, full: boolean) {
    super({ ...params, animateClose: true });
    this.full = full;
    this.form = new SheetForm({
      popover: this.nodes.popover,
      container: this.nodes.popoverContainer,
      canGrow: () => this.nodes.items.scrollHeight > this.nodes.items.clientHeight,
      onClose: () => this.closeMenu(),
      from: () => [params.trigger, params.positionContext],
    });
  }

  public setHead({ title, close, back, depth = 1 }: SheetHead): void {
    this.head = { title, close, back };
    // A submenu is a sheet of its own, so its way back is that sheet's.
    if (this.base === null) {
      this.form.setPages(back === undefined ? 0 : depth, () => back?.onClick());
    }
    this.header?.destroy();
    this.header = new PopoverHeader({
      text: title,
      ...(back === undefined ? {} : { backButtonLabel: back.label, onBackButtonClick: back.onClick }),
      close: { label: close, onClick: () => this.closeMenu() },
    });
    const element = this.header.getElement();

    if (element !== null) {
      this.form.head.append(element);
    }
  }

  public override show(): void {
    this.form.showOverlay();
    super.show();
    this.form.open(this.base === null ? undefined : { sheet: this.base, goBack: () => this.hide() });
    this.form.setFull(this.full);
  }

  public override hide(): void {
    this.page?.hide();
    this.form.close();
    super.hide();
  }

  public override destroy(): void {
    this.form.destroy();
    super.destroy();
  }

  public override hasNode(node: Node): boolean {
    return super.hasNode(node) || this.page?.hasNode(node) === true;
  }

  public override toggleItemHiddenByName(name: string, isHidden: boolean): void {
    super.toggleItemHiddenByName(name, isHidden);
    this.markCards();
  }

  public override filterItems(query: string): void {
    super.filterItems(query);
    this.markCards();
  }

  protected override appendItemElements(): void {
    super.appendItemElements();
    this.markCards();
  }

  private markCards(): void {
    markSheetCards(this.nodes.items.children, (part) => part.hasAttribute(DATA_ATTR.popoverItem) && !part.hasAttribute(DATA_ATTR.popoverItemHtml));
  }

  /** A field with focus brings the keyboard over the rows. */
  protected override get focusesSearch(): boolean {
    return isKeyboardModality();
  }

  /** A pointer over a row opens no page. */
  protected override handleHover(): void { /* a press does */ }

  protected override showNestedItems(item: PopoverItem): void {
    const trigger = item.getElement();

    if (this.page !== null || trigger === null) {
      return;
    }
    const page = new PopoverSheet({
      items: item.children.filter((child) => !('searchOnly' in child && child.searchOnly === true)),
      ...sheetPlace(trigger),
      class: item.childrenClass ?? this.params.class,
      flippable: item.isChildrenFlippable,
      searchable: item.isChildrenSearchable,
      messages: item.childrenSearchPlaceholder === undefined ? this.messages : { ...this.messages, search: item.childrenSearchPlaceholder },
      autoFocusFirstItem: false,
    }, true);

    page.base = this.form;
    page.setHead({
      title: item.childrenTitle ?? (item instanceof PopoverItemDefault ? item.title ?? '' : ''),
      close: this.head?.close ?? '',
      back: { label: this.messages.back ?? '', onClick: () => page.hide() },
    });
    page.closesAll = this.closeMenu;
    page.on(PopoverEvent.ClosedOnActivate, () => {
      this.emit(PopoverEvent.ClosedOnActivate);
      this.hide();
    });
    page.on(PopoverEvent.Closed, () => {
      if (this.page === page) {
        this.page = null;
        item.onChildrenClose();
        queueMicrotask(() => page.destroy());
      }
    });
    this.page = page;
    page.show();
    item.onChildrenOpen();
  }

  /** Set on a submenu: its close word and the page behind it close the whole menu. */
  private closesAll: (() => void) | null = null;

  private readonly closeMenu = (): void => (this.closesAll ?? ((): void => this.hide()))();

  protected override get exitTimeout(): number {
    return SHEET_EXIT_TIMEOUT;
  }

  protected override onCloseSettled(): void {
    super.onCloseSettled();
    this.form.reset();
  }
}

/** A sheet takes no height limit from the room around its anchor: only a menu that covers it is free of that. */
const sheetPlace = (trigger: HTMLElement): { trigger: HTMLElement; width: string; cover: true; position: DOMRect; positionContext: HTMLElement } => ({
  trigger, width: '100%', cover: true, position: trigger.getBoundingClientRect(), positionContext: trigger,
});

/**
 * A sheet that its owner closes.
 * It takes no `trigger`: a menu with one is closed by the next menu, and here one may open over the sheet.
 */
export const sheetOver = (anchor: HTMLElement, params: Pick<PopoverDesktopParams, 'items' | 'class' | 'flippable' | 'searchable' | 'messages'>, head: SheetHead, full = false): PopoverSheet => {
  const { trigger: _trigger, ...place } = sheetPlace(anchor);
  const sheet = new PopoverSheet({ ...params, autoFocusFirstItem: false, ...place }, full);

  sheet.setHead(head);

  return sheet;
};

/** A sheet around an element that has its own keys. */
export const sheetAround = (element: HTMLElement, anchor: HTMLElement, head: SheetHead, look: { full?: boolean; class?: string } = {}): PopoverSheet =>
  sheetOver(anchor, { items: [{ type: PopoverItemType.Html, element }], class: look.class, flippable: false }, head, look.full);

/** A desktop menu, or on a phone the same menu as a sheet. The control that opens it names it, unless `title` does. */
export const popoverOrSheet = (params: PopoverDesktopParams & { trigger: HTMLElement }, head: { title?: string; close: string; back: string; full?: boolean }): PopoverDesktop => {
  if (!isMobileScreen()) {
    return new PopoverDesktop(params);
  }
  const { trigger, items, class: className, searchable, messages, listbox, listboxId, flippable } = params;
  const sheet = new PopoverSheet({
    items, class: className, searchable, listbox, listboxId, flippable, autoFocusFirstItem: false,
    messages: { ...messages, back: head.back },
    ...sheetPlace(trigger),
  }, head.full === true);

  sheet.setHead({ title: head.title ?? trigger.getAttribute('aria-label') ?? trigger.textContent?.trim() ?? '', close: head.close });

  return sheet;
};
