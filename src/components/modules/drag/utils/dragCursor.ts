import { DATA_ATTR } from '../../../constants/data-attributes';

/** Blocks marked on each side, so the next one already has the cursor when the pointer or a scroll reaches it. */
const NEIGHBORS = 40;

/**
 * Shows `grabbing` on the parts of the editor the pointer can reach next.
 * A cursor on every element would restyle the whole document twice per drag.
 */
export class DragCursor {
  private readonly marked = new Set<Element>();
  private current: Element | null = null;
  private pointer: { x: number; y: number } | null = null;

  constructor(private readonly wrapper: HTMLElement, private readonly redactor: HTMLElement) {
    document.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
  }

  /**
   * @param element - what is under the pointer now
   * @param pointer - where the pointer is, for a scroll that moves the page under it
   */
  public moveTo(element: Element | null, pointer: { x: number; y: number } | null = this.pointer): void {
    this.pointer = pointer;

    const part = this.partOf(element);

    if (part === null || part === this.current) {
      return;
    }

    this.current = part;
    this.mark(part);
    if (part.parentElement === this.redactor) {
      this.markSiblings(part, 'previousElementSibling');
      this.markSiblings(part, 'nextElementSibling');
    }
  }

  public clear(): void {
    document.removeEventListener('scroll', this.onScroll, { capture: true });
    this.marked.forEach((part) => part.removeAttribute(DATA_ATTR.dragCursor));
    this.marked.clear();
    this.current = null;
  }

  private readonly onScroll = (): void => {
    if (this.pointer !== null) {
      this.moveTo(document.elementFromPoint(this.pointer.x, this.pointer.y));
    }
  };

  /** The largest part of the editor around `element` that does not hold the blocks: a root block, or a toolbar. */
  private partOf(element: Element | null): Element | null {
    if (element === null || !this.wrapper.contains(element) || element.contains(this.redactor)) {
      return null;
    }

    const cursor = { part: element };

    while (cursor.part.parentElement !== null && !cursor.part.parentElement.contains(this.redactor)) {
      cursor.part = cursor.part.parentElement;
    }

    return cursor.part;
  }

  private markSiblings(part: Element, direction: 'previousElementSibling' | 'nextElementSibling'): void {
    const cursor = { part: part[direction], left: NEIGHBORS };

    while (cursor.part !== null && cursor.left > 0) {
      this.mark(cursor.part);
      cursor.part = cursor.part[direction];
      cursor.left--;
    }
  }

  /** Also public for the page title: it may live outside the wrapper. */
  public mark(part: Element): void {
    if (this.marked.has(part)) {
      return;
    }

    this.marked.add(part);
    part.setAttribute(DATA_ATTR.dragCursor, '');
  }
}
