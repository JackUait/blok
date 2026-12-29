/**
 * The scroll thumb under a wide table: a slim bar on a rail of its own.
 *
 * The rail runs from where the table starts to where its end sits once
 * scrolled to the end, so the bar ends on the table's edge. tables.css shows
 * it while the table scrolls, and always on touch screens.
 */

import { DATA_ATTR } from '../../components/constants/data-attributes';
import { getElementDirection } from '../../components/utils/direction';
import { andThen, runLayoutSteps, watchLayout } from '../../components/utils/layout-steps';
import type { LayoutStep } from '../../components/utils/layout-steps';
import { ScrollThumb } from '../../components/utils/scroll-thumb';

const RAIL_ATTR = 'data-blok-table-thumb-rail';

const px = (value: string): number => parseFloat(value) || 0;

export class TableScrollThumb {
  private rail: HTMLDivElement | null = null;
  private thumb: ScrollThumb | null = null;
  private wrapper: HTMLElement | null = null;
  private scrollContainer: HTMLElement | null = null;
  private resizes: ReturnType<typeof watchLayout> | null = null;
  private onToggle: LayoutStep | null = null;
  private shown = false;

  /**
   * @param wrapper - The table root, the scroller's parent
   * @param scrollContainer - The scroll container with overflow-x: auto
   * @param onToggle - A layout job to run when the rail comes or goes: it changes the wrapper's height
   * @param options.underAddRow - The table has an add-row bar: the rail sits below it (tables.css)
   */
  public init(wrapper: HTMLElement, scrollContainer: HTMLElement, onToggle?: LayoutStep, options?: { underAddRow: boolean }): void {
    const rail = document.createElement('div');

    // A value, not a :has() on the root: that made opening full screen restyle every cell.
    rail.setAttribute(RAIL_ATTR, options?.underAddRow === true ? 'under-add-row' : '');
    // Chrome, not content: showing or placing it is not an edit.
    rail.setAttribute(DATA_ATTR.mutationFree, 'true');
    rail.setAttribute('aria-hidden', 'true');
    // In flow, right under the scroller: the rail's height is room the table keeps.
    scrollContainer.after(rail);

    this.rail = rail;
    this.wrapper = wrapper;
    this.scrollContainer = scrollContainer;
    this.onToggle = onToggle ?? null;
    this.thumb = new ScrollThumb({ host: rail, scroller: scrollContainer, axis: 'x' });
    // The thumb watches the scroller's box only. The page can change width with
    // that box unchanged, and the grid can outgrow it.
    this.resizes = watchLayout([wrapper, scrollContainer, scrollContainer.firstElementChild].filter((el) => el !== null), () => this.measure());
    this.update();
  }

  /** Measure again, e.g. after a column resize or add/delete. */
  public update(): void {
    runLayoutSteps([() => this.measure()]);
  }

  /** The thumb shows the rail, which cannot be placed while hidden, then follows the rail's new width. */
  private measure(): LayoutStep | undefined {
    const { thumb } = this;

    if (thumb === null) {
      return undefined;
    }
    const job = [() => this.place(), () => thumb.measure(), () => this.toggle()].reduce(andThen, () => thumb.measure());

    return job();
  }

  private toggle(): LayoutStep | undefined {
    const shown = this.rail !== null && !this.rail.hidden;

    if (shown === this.shown) {
      return undefined;
    }
    this.shown = shown;

    return this.onToggle?.();
  }

  public destroy(): void {
    this.resizes?.disconnect();
    this.thumb?.destroy();
    this.rail?.remove();
    this.resizes = null;
    this.onToggle = null;
    this.shown = false;
    this.thumb = null;
    this.rail = null;
    this.wrapper = null;
    this.scrollContainer = null;
  }

  /**
   * Offsets, not rects: the full-screen transforms would skew rects.
   * The grid's end margin is negative on a table that spans the editor.
   */
  private place(): LayoutStep {
    const { rail, wrapper, scrollContainer: sc } = this;
    const grid = sc?.firstElementChild;

    if (rail === null || wrapper === null || !sc || rail.hidden || !(grid instanceof HTMLElement)) {
      return () => undefined;
    }

    const isRtl = getElementDirection(wrapper) === 'rtl';
    const wrapperStyle = getComputedStyle(wrapper);
    const scStyle = getComputedStyle(sc);
    const gridStyle = getComputedStyle(grid);
    const gapLeft = sc.offsetLeft;
    const gapRight = wrapper.clientWidth - sc.offsetLeft - sc.offsetWidth;
    const start = isRtl
      ? gapRight + px(scStyle.paddingRight) - px(wrapperStyle.paddingRight)
      : gapLeft + px(scStyle.paddingLeft) - px(wrapperStyle.paddingLeft);
    const end = isRtl
      ? gapLeft + px(scStyle.paddingLeft) + px(gridStyle.marginLeft) - px(wrapperStyle.paddingLeft)
      : gapRight + px(scStyle.paddingRight) + px(gridStyle.marginRight) - px(wrapperStyle.paddingRight);

    return () => {
      rail.style.marginInlineStart = `${Math.round(start)}px`;
      rail.style.marginInlineEnd = `${Math.round(end)}px`;

      return undefined;
    };
  }
}
