import { DATA_ATTR } from '../../../constants/data-attributes';

/** Blocks marked on each side, so the next one already has the cursor when the pointer or a scroll reaches it. */
const NEIGHBORS = 40;
/** A scroll this many px short of the last marked block marks the next ones. */
const LEAD = 500;

/**
 * Shows `grabbing` on the parts of the editor the pointer can reach next.
 * A cursor on every element would restyle the whole document twice per drag.
 */
export class DragCursor {
  private readonly marked = new Set<Element>();
  private current: Element | null = null;
  /** The first and last root block marked around the pointer. */
  private run: { first: Element; last: Element } | null = null;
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
    this.run = part.parentElement !== this.redactor ? null : {
      first: this.markSiblings(part, 'previousElementSibling'),
      last: this.markSiblings(part, 'nextElementSibling'),
    };
  }

  public clear(): void {
    document.removeEventListener('scroll', this.onScroll, { capture: true });
    this.marked.forEach((part) => part.removeAttribute(DATA_ATTR.dragCursor));
    this.marked.clear();
    this.current = null;
    this.run = null;
  }

  private readonly onScroll = (): void => {
    if (this.pointer !== null && !this.isAhead(this.pointer.y)) {
      this.moveTo(document.elementFromPoint(this.pointer.x, this.pointer.y));
    }
  };

  /** Whether the marked blocks still reach well past the pointer on both sides. */
  private isAhead(y: number): boolean {
    if (this.run === null) {
      return false;
    }

    const { first, last } = this.run;

    return (first.previousElementSibling === null ? first.getBoundingClientRect().top <= y : first.getBoundingClientRect().top <= y - LEAD)
      && (last.nextElementSibling === null ? last.getBoundingClientRect().bottom >= y : last.getBoundingClientRect().bottom >= y + LEAD);
  }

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

  /** Marks the blocks next to `part` and returns the farthest one. */
  private markSiblings(part: Element, direction: 'previousElementSibling' | 'nextElementSibling'): Element {
    const cursor = { part: part[direction], left: NEIGHBORS, farthest: part };

    while (cursor.part !== null && cursor.left > 0) {
      this.mark(cursor.part);
      cursor.farthest = cursor.part;
      cursor.part = cursor.part[direction];
      cursor.left--;
    }

    return cursor.farthest;
  }

  private mark(part: Element): void {
    if (this.marked.has(part)) {
      return;
    }

    this.marked.add(part);
    part.setAttribute(DATA_ATTR.dragCursor, '');
  }
}
