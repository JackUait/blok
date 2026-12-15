import { prefersReducedMotion } from '../../components/utils/reduced-motion';

/** Matches the `transition: opacity` on the line in database.css. */
export const DROP_LINE_FADE_MS = 200;

const THICKNESS = 4;

/**
 * The 4px line that marks where a dragged card, row or column will land.
 * It lives on the page, not in the board, so showing it never moves a card
 * and never mutates the block.
 */
export class DatabaseDropLine {
  private el: HTMLElement | null = null;
  /** Lines fading out, each with the timer that removes it. */
  private readonly leaving = new Map<HTMLElement, number>();
  /** The notch each line has, so a move that keeps it writes nothing. */
  private readonly notches = new WeakMap<HTMLElement, string>();
  /** The slot the line marks, when the caller names one. */
  private slot: unknown = undefined;

  /**
   * @param tokenSource - an element inside the editor, where the colour token resolves
   * @param host - where the line mounts; a top-layer dialog needs it inside, or the line paints under it
   */
  constructor(private readonly tokenSource?: HTMLElement, private readonly host?: HTMLElement) {}

  /**
   * @param slot - names the drop slot. With one, a new line fades in and a change of slot crossfades,
   *   as Notion's row and card lines do (notion-live/motion-r14-listdrag.json, motion-carddrag.json)
   */
  public showHorizontal({ left, centerY, width, slot }: { left: number; centerY: number; width: number; slot?: unknown }): void {
    if (slot !== undefined) {
      this.crossfadeTo(slot);
    }
    this.place(left, centerY - THICKNESS / 2, width, THICKNESS);
    this.notch(true);
  }

  public showVertical({ centerX, top, height }: { centerX: number; top: number; height: number }): void {
    this.place(centerX - THICKNESS / 2, top, THICKNESS, height);
    this.notch(false);
  }

  /**
   * Notion's notch: a 2x4 cap in the page colour just before a horizontal line's start.
   * The line sits outside the editor, so the colour is read where the tokens resolve, which also follows dark.
   */
  private notch(on: boolean): void {
    const el = this.el;
    const page = on && this.tokenSource !== undefined
      ? window.getComputedStyle(this.tokenSource).getPropertyValue('--blok-bg-primary').trim()
      : '';
    const shadow = page === '' ? '' : `-2px 0 0 0 ${page}`;

    if (el !== null && this.notches.get(el) !== shadow) {
      this.notches.set(el, shadow);
      el.style.boxShadow = shadow;
    }
  }

  /** Fades the line out. Under reduced motion it goes at once. */
  public hide(): void {
    const el = this.el;

    if (el === null) {
      return;
    }
    this.el = null;
    this.slot = undefined;

    if (prefersReducedMotion()) {
      el.remove();

      return;
    }
    el.style.opacity = '0';
    this.leaving.set(el, window.setTimeout(() => {
      el.remove();
      this.leaving.delete(el);
    }, DROP_LINE_FADE_MS));
  }

  public destroy(): void {
    this.el?.remove();
    this.el = null;
    this.slot = undefined;
    this.leaving.forEach((timer, el) => {
      window.clearTimeout(timer);
      el.remove();
    });
    this.leaving.clear();
  }

  private crossfadeTo(slot: unknown): void {
    if (prefersReducedMotion()) {
      return;
    }
    const fresh = this.el === null || this.slot !== slot;

    if (this.el !== null && this.slot !== slot) {
      this.hide();
    }
    this.slot = slot;
    if (!fresh) {
      return;
    }
    const el = this.create();

    el.style.opacity = '0';
    // Resolve the 0 first, or the fade has no start.
    void window.getComputedStyle(el).getPropertyValue('opacity');
    el.style.opacity = '';
  }

  private place(left: number, top: number, width: number, height: number): void {
    const el = this.el ?? this.revive() ?? this.create();

    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.width = `${width}px`;
    el.style.height = `${height}px`;
  }

  /** A line still fading out comes back instead of a second line next to it. */
  private revive(): HTMLElement | null {
    const last = [...this.leaving.keys()].at(-1);

    if (last === undefined) {
      return null;
    }
    window.clearTimeout(this.leaving.get(last));
    this.leaving.delete(last);
    last.style.opacity = '';
    this.el = last;

    return last;
  }

  private create(): HTMLElement {
    const el = document.createElement('div');

    el.setAttribute('data-blok-database-drop-line', '');
    el.setAttribute('data-blok-testid', 'database-drop-line');
    el.setAttribute('aria-hidden', 'true');
    el.style.position = 'fixed';
    el.style.pointerEvents = 'none';

    const color = this.tokenSource === undefined
      ? ''
      : window.getComputedStyle(this.tokenSource).getPropertyValue('--blok-database-drop-line').trim();

    if (color !== '') {
      el.style.backgroundColor = color;
    }
    if (this.host === undefined) {
      document.body.appendChild(el);
    } else {
      this.host.appendChild(el);
    }
    this.el = el;

    return el;
  }
}
