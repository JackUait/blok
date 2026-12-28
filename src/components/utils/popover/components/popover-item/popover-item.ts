import { hide, onHover } from '../../../../utils/tooltip';
import { type HintPosition, Hint } from '../hint';

import type { PopoverItemParams } from '@/types/utils/popover/popover-item';

/**
 * Popover item abstract class
 */
export abstract class PopoverItem {
  /**
   * Constructs the instance
   * @param params - instance parameters
   */
  constructor(protected readonly params?: PopoverItemParams) {}

  /**
   * Item name if exists
   */
  public get name(): string | undefined {
    if (this.params === undefined) {
      return;
    }
    if ('name' in this.params) {
      return this.params.name;
    }
  }

  /**
   * Destroys the instance
   */
  public destroy(): void {
    hide();
  }

  /**
   * Called when children popover is opened (if exists)
   */
  public onChildrenOpen(): void {
    if (this.params === undefined) {
      return;
    }

    if ('children' in this.params && typeof this.params.children?.onOpen === 'function') {
      this.params.children.onOpen();
    }
  }

  /**
   * Called when children popover is closed (if exists)
   */
  public onChildrenClose(): void {
    if (this.params === undefined) {
      return;
    }

    if ('children' in this.params && typeof this.params.children?.onClose === 'function') {
      this.params.children.onClose();
    }
  }

  /**
   * Called on popover item click
   */
  public handleClick(): void {
    if (this.params === undefined) {
      return;
    }

    if (!('onActivate' in this.params)) {
      return;
    }

    this.params.onActivate?.(this.params);
  }

  /**
   * Adds hint to the item element if hint data is provided
   * @param itemElement - popover item root element to add hint to
   * @param hintData - hint data
   */
  protected addHint(itemElement: HTMLElement, hintData: { title: string, description?: string; position: HintPosition; alignment?: 'start' | 'center' }): void {
    const content = new Hint(hintData);

    onHover(itemElement, content.getElement(), {
      placement: hintData.position,
    });
  }

  /**
   * Returns popover item root element
   */
  public abstract getElement(): HTMLElement | null;

  /**
   * Returns DOM element that should be mounted into the popover container.
   * Default implementation returns the main element; subclasses may override
   * when the mounted element differs from the focusable/root element.
   */
  public getMountElement(): HTMLElement | null {
    return this.getElement();
  }

  /**
   * Toggles item hidden state
   * @param isHidden - true if item should be hidden
   */
  public abstract toggleHidden(isHidden: boolean): void;


  /**
   * Returns item children that are represented as popover items
   */
  public get children(): PopoverItemParams[] {
    return this.params !== undefined && 'children' in this.params && this.params.children?.items !== undefined ? this.params.children.items : [];
  }

  /**
   * Returns true if item has any type of children
   */
  public get hasChildren(): boolean {
    return this.children.length > 0;
  }

  /**
   * Returns true if the item has its own onActivate handler
   */
  public get hasActivateHandler(): boolean {
    return this.params !== undefined && 'onActivate' in this.params && typeof this.params.onActivate === 'function';
  }

  /**
   * Returns true if item children should be open instantly after popover is opened and not on item click/hover
   */
  public get isChildrenOpen(): boolean {
    return this.params !== undefined && 'children' in this.params && this.params.children?.isOpen === true;
  }

  /**
   * Hint of the "…" that opens the children on click, when the item has one
   */
  public get moreButtonLabel(): string | undefined {
    return this.params !== undefined && 'children' in this.params && this.hasChildren ? this.params.children?.moreButton?.label : undefined;
  }

  /**
   * True if hovering the item opens its children
   */
  public get opensOnHover(): boolean {
    return this.hasChildren && this.moreButtonLabel === undefined && this.childrenPlacement !== 'dropdown' && !this.childrenClickOnly;
  }

  /**
   * True if the children open on a click or a key only, with the parent covered while open
   */
  public get childrenClickOnly(): boolean {
    return this.params !== undefined && 'children' in this.params && this.params.children?.clickOnly === true;
  }

  /**
   * True if Escape on the children puts DOM focus on this item
   */
  public get childrenEscapeFocusesRow(): boolean {
    return this.params !== undefined && 'children' in this.params && this.params.children?.escapeFocusesRow === true;
  }

  /**   * Returns true if the chevron icon should be hidden
   */
  public get isChevronHidden(): boolean {
    return this.params !== undefined && 'children' in this.params && this.params.children?.hideChevron === true;
  }

  /**   * True if item children items should be navigatable via keyboard
   */
  public get isChildrenFlippable(): boolean {
    if (this.params === undefined) {
      return false;
    }

    if (!('children' in this.params)) {
      return false;
    }

    if (this.params.children?.isFlippable === false) {
      return false;
    }

    return true;
  }

  /**
   * Returns true if item has children that should be searchable
   */
  public get isChildrenSearchable(): boolean {
    return this.params !== undefined && 'children' in this.params && this.params.children?.searchable === true;
  }

  /**
   * Returns the custom class for children popover, if specified
   */
  public get childrenClass(): string | undefined {
    if (this.params === undefined || !('children' in this.params)) {
      return undefined;
    }

    return this.params.children?.class;
  }

  /**
   * Returns the name of the children's sheet, if specified
   */
  public get childrenTitle(): string | undefined {
    return this.params === undefined || !('children' in this.params) ? undefined : this.params.children?.title;
  }

  /**
   * Returns the placeholder of the children's search field, if specified
   */
  public get childrenSearchPlaceholder(): string | undefined {
    if (this.params === undefined || !('children' in this.params)) {
      return undefined;
    }

    return this.params.children?.searchPlaceholder;
  }

  /**
   * Returns the width for children popover, if specified
   */
  public get childrenWidth(): string | undefined {
    if (this.params === undefined || !('children' in this.params)) {
      return undefined;
    }

    return this.params.children?.width;
  }

  /**
   * Returns how many columns the children popover lays its items out in, if specified
   */
  public get childrenColumns(): number | undefined {
    if (this.params === undefined || !('children' in this.params)) {
      return undefined;
    }

    return this.params.children?.columns;
  }

  /**
   * Returns the min-width for children popover, if specified
   */
  public get childrenMinWidth(): string | undefined {
    if (this.params === undefined || !('children' in this.params)) {
      return undefined;
    }

    return this.params.children?.minWidth;
  }

  /**
   * Where the children popover opens: beside the parent popover (default),
   * below it, as a dropdown on the item's value, under the item, or over the parent.
   */
  public get childrenPlacement(): 'beside' | 'below' | 'dropdown' | 'under' | 'over' {
    if (this.params === undefined || !('children' in this.params)) {
      return 'beside';
    }

    return this.params.children?.placement ?? 'beside';
  }

  /** True if a 'dropdown' list opens on the drawn button box, not the value. */
  public get childrenFromButton(): boolean {
    return this.params !== undefined && 'children' in this.params && this.params.children?.fromButton === true;
  }

  /** Where a 'beside' children popover sits on the vertical axis. */
  public get childrenAlign(): 'center' | 'start' {
    if (this.params === undefined || !('children' in this.params)) {
      return 'center';
    }

    return this.params.children?.align ?? 'center';
  }

  /**
   * True if popover should close once item is activated
   */
  public get closeOnActivate(): boolean | undefined {
    return this.params !== undefined && 'closeOnActivate' in this.params && this.params.closeOnActivate;
  }

  /**
   * True if item is active
   */
  public get isActive(): boolean {
    if (this.params === undefined) {
      return false;
    }

    if (!('isActive' in this.params)) {
      return false;
    }

    if (typeof this.params.isActive === 'function') {
      return this.params.isActive();
    }

    return this.params.isActive === true;
  }

  /**
   * True if the item computes its active state on every read, so it can go
   * stale when something else changes the document (e.g. clearing formatting
   * un-bolds the selection the bold item reports on)
   */
  public get hasDynamicActiveState(): boolean {
    return this.params !== undefined && 'isActive' in this.params && typeof this.params.isActive === 'function';
  }
}
