interface Size {
  width: number;
  height: number;
}

/**
 * Tells when an element someone measured has another size than it had then.
 * For kept measurements: a picture loads, or a remote edit adds a line, and no
 * move, scroll or change of the block list says so.
 *
 * It tells once and forgets every element. Whoever keeps the measurements drops
 * them and watches again as it measures again.
 */
export class SizeWatch {
  private readonly sizes = new Map<Element, Size>();
  private readonly observer: ResizeObserver | null;

  /**
   * @param onChange - called before the frame is painted
   */
  constructor(onChange: () => void) {
    this.observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => {
      if (entries.some(({ target }) => this.hasChanged(target))) {
        this.clear();
        onChange();
      }
    });
  }

  /**
   * @param element - the measured element
   * @param size - its size at that moment, from getBoundingClientRect
   */
  watch(element: Element, { width, height }: Size): void {
    if (!this.sizes.has(element)) {
      this.sizes.set(element, { width, height });
      this.observer?.observe(element);
    }
  }

  clear(): void {
    this.sizes.clear();
    this.observer?.disconnect();
  }

  /** The first report comes for every element, changed or not, so the sizes decide. */
  private hasChanged(element: Element): boolean {
    const was = this.sizes.get(element);

    if (was === undefined) {
      return false;
    }
    const { width, height } = element.getBoundingClientRect();

    return Math.abs(width - was.width) > 0.01 || Math.abs(height - was.height) > 0.01;
  }
}
